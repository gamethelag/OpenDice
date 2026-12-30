import * as jscad from '@jscad/modeling'
import { buildFaceEmbossMatrix } from './embossMatrix.js'
import { buildPrisms, cleanLoops } from './prism.js'

const { subtract, union } = jscad.booleans
const { extrudeLinear } = jscad.extrusions
const { geom2 } = jscad.geometries
const { transform } = jscad.transforms
const { vec3 } = jscad.maths

const CORNER_CLEARANCE = 0.35 // from a corner's outline to the middle of its support (mm)

function dedupe(pts) {
  const out = [pts[0]]
  for (let i = 1; i < pts.length; i++) {
    const prev = out[out.length - 1]
    if (Math.abs(pts[i][0] - prev[0]) > 1e-6 || Math.abs(pts[i][1] - prev[1]) > 1e-6) {
      out.push(pts[i])
    }
  }
  return out
}

function cubicBezier(p0, p1, p2, p3, steps) {
  const pts = []
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, mt = 1 - t
    pts.push([
      mt*mt*mt*p0[0] + 3*mt*mt*t*p1[0] + 3*mt*t*t*p2[0] + t*t*t*p3[0],
      mt*mt*mt*p0[1] + 3*mt*mt*t*p1[1] + 3*mt*t*t*p2[1] + t*t*t*p3[1],
    ])
  }
  return pts
}

function quadBezier(p0, p1, p2, steps) {
  const pts = []
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, mt = 1 - t
    pts.push([
      mt*mt*p0[0] + 2*mt*t*p1[0] + t*t*p2[0],
      mt*mt*p0[1] + 2*mt*t*p1[1] + t*t*p2[1],
    ])
  }
  return pts
}

/**
 * Convert opentype.js path.commands directly to contours — no SVG string round-trip.
 * Handles M, L, C (cubic), Q (quadratic), Z.
 */
function opentypePathToContours(path) {
  const contours = []
  let current = null
  let cx = 0, cy = 0, startX = 0, startY = 0

  const finishContour = (pts) => {
    if (!pts || pts.length < 3) return
    // CFF/OTF fonts often close paths with an explicit L back to the start point
    // before Z, leaving a duplicate first/last point. Remove it to avoid a
    // zero-length edge that causes JSCAD to reject the polygon.
    const [fx, fy] = pts[0]
    const [lx, ly] = pts[pts.length - 1]
    if (Math.abs(lx - fx) < 1e-6 && Math.abs(ly - fy) < 1e-6) pts.pop()
    if (pts.length >= 3) contours.push(pts)
  }

  for (const cmd of path.commands) {
    switch (cmd.type) {
      case 'M':
        finishContour(current)
        current = [[cmd.x, cmd.y]]
        cx = cmd.x; cy = cmd.y
        startX = cmd.x; startY = cmd.y
        break
      case 'L':
        current?.push([cmd.x, cmd.y])
        cx = cmd.x; cy = cmd.y
        break
      case 'C': {
        const pts = cubicBezier([cx,cy],[cmd.x1,cmd.y1],[cmd.x2,cmd.y2],[cmd.x,cmd.y], 16)
        current?.push(...pts)
        cx = cmd.x; cy = cmd.y
        break
      }
      case 'Q': {
        const pts = quadBezier([cx,cy],[cmd.x1,cmd.y1],[cmd.x,cmd.y], 12)
        current?.push(...pts)
        cx = cmd.x; cy = cmd.y
        break
      }
      case 'Z':
        finishContour(current)
        current = null
        cx = startX; cy = startY
        break
    }
  }
  finishContour(current)
  return contours.map(points => ({ points, closed: true }))
}

/** The outlines of a text entry, centred, with Y upwards */
export function textLoops({ text, size = 8 }, font) {
  const path = font.getPath(text, 0, 0, size)
  if (!path.commands?.length) return { loops: [] }
  const bbox = path.getBoundingBox()
  const cx = (bbox.x1 + bbox.x2) / 2
  const cy = (bbox.y1 + bbox.y2) / 2
  const contours = opentypePathToContours(path)
  if (!contours.length) return { loops: [] }
  return { bbox, cx, cy, loops: cleanLoops(contours.map(({ points }) => dedupe(points.map(([px, py]) => [px - cx, -(py - cy)])))) }
}

const SHARP = 35 * Math.PI / 180 // an outline that turns more than this has a corner

/**
 * Where to hold the main corners of a text entry: beside each corner of an
 * engraving, on the plain face, or just inside each corner of raised text.
 * Round outlines are held at their top, bottom and sides instead.
 *
 * @returns {number[][]} points on the face
 */
export function textCorners(face, entry, fontObj) {
  if (!entry.text || !fontObj?.font) return []
  const { loops } = textLoops(entry, fontObj.font)
  const raised = entry.mode === 'emboss'
  const inText = ([x, y]) => loops.reduce((inside, loop) => loop.reduce((is, [ax, ay], i) => {
    const [bx, by] = loop[(i + 1) % loop.length]
    return (ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax ? !is : is
  }, inside), false)
  const unit = ([x, y]) => { const l = Math.hypot(x, y) || 1; return [x / l, y / l] }
  const found = []
  /** Step off the outline, to whichever side the support belongs on */
  const hold = (p, dir, clear) => {
    // Nearer, if the stroke is too thin for the usual distance
    for (const way of [clear, -CORNER_CLEARANCE, clear / 2, -CORNER_CLEARANCE / 2]) {
      const q = [p[0] + dir[0] * way, p[1] + dir[1] * way]
      if (inText(q) === raised) { found.push(q); return }
    }
  }
  for (const loop of loops) {
    const corners = loop.flatMap((p, i) => {
      const a = unit([loop.at(i - 1)[0] - p[0], loop.at(i - 1)[1] - p[1]])
      const next = loop[(i + 1) % loop.length]
      const b = unit([next[0] - p[0], next[1] - p[1]])
      const angle = Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1])))
      return Math.PI - angle > SHARP ? [{ p, dir: unit([a[0] + b[0], a[1] + b[1]]), clear: Math.min(1, CORNER_CLEARANCE / Math.sin(angle / 2)) }] : []
    })
    corners.forEach(({ p, dir, clear }) => hold(p, dir, clear))
    if (corners.length < 3) {
      for (const way of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const far = loop.reduce((best, p) => (p[0] * way[0] + p[1] * way[1] > best[0] * way[0] + best[1] * way[1] ? p : best))
        hold(far, way, CORNER_CLEARANCE)
      }
    }
  }
  const { x = 0, y = 0, rot = 0 } = entry
  const m = buildFaceEmbossMatrix(face, x * face.faceRadius, y * face.faceRadius, rot, 0)
  return found.map(([u, v]) => vec3.transform([], [u, v, 0], m))
}

/**
 * Build the 3D extrusion shape for a text entry positioned on a die face.
 * Returns the world-space JSCAD solid (not yet subtracted/unioned with the die).
 * Returns null if the shape cannot be built.
 */
export function buildTextShape(face, entry, fontObj) {
  if (!fontObj?.font) return null

  const { x = 0, y = 0, rot = 0, depth = 0.8, mode = 'cut' } = entry
  // Raised text is rooted slightly inside the face; engraved text is cut from slightly outside it
  const height = depth + (mode === 'emboss' ? 0.05 : 0.1)
  const font = fontObj.font

  const { bbox, cx, cy, loops } = textLoops(entry, font)
  if (!loops.length) return null
  // Letters are usually separate; in some fonts they overlap
  let embossShape = buildPrisms(loops, height).reduce((acc, s) => union(acc, s))

  // Build decorator shape in the same 2D coordinate space (after Y-flip, centered)
  const decorator = entry.decorator || 'none'
  if (decorator !== 'none') {
    const decoratorSize = entry.decoratorSize ?? 1.0
    const decoratorX = entry.decoratorX ?? 0
    const decoratorY = entry.decoratorY ?? 0
    // bbox in original opentype SVG coords (Y-down screen space)
    const x1 = bbox.x1, y1 = bbox.y1, x2 = bbox.x2, y2 = bbox.y2
    // In JSCAD 2D after Y-flip: text spans x in [x1-cx, x2-cx], y in [cy-y2, cy-y1]
    const jscadBottom = cy - y2   // bottom of text in JSCAD 2D (most negative Y)
    const textW = x2 - x1
    const textH = y2 - y1  // height in font units

    try {
      let decShape = null
      if (decorator === 'underline') {
        const ulW = textW * decoratorSize
        const ulH = Math.max(0.3, textH * 0.07)
        const ulGap = textH * 0.05
        const ulY0 = jscadBottom - ulGap - ulH + decoratorY
        const ulY1 = jscadBottom - ulGap + decoratorY
        const ulX0 = -ulW / 2 + decoratorX
        const ulX1 =  ulW / 2 + decoratorX
        // CCW rectangle (Y-up): bottom-left → bottom-right → top-right → top-left
        const pts = [[ulX0, ulY0], [ulX1, ulY0], [ulX1, ulY1], [ulX0, ulY1]]
        const g2 = geom2.fromPoints(pts)
        decShape = extrudeLinear({ height }, g2)
      } else if (decorator === 'dot') {
        const r2 = Math.max(0.3, textH * 0.08) * decoratorSize
        const dotX = (x2 - cx) + r2 * 2 + decoratorX
        const dotY = jscadBottom + r2 + decoratorY
        // Octagon approximation for circle
        const pts = Array.from({ length: 8 }, (_, i) => {
          const a = (i / 8) * Math.PI * 2
          return [dotX + Math.cos(a) * r2, dotY + Math.sin(a) * r2]
        })
        const g2 = geom2.fromPoints(pts)
        decShape = extrudeLinear({ height }, g2)
      }
      if (decShape) embossShape = union(embossShape, decShape)
    } catch (e) {
      console.warn('TextEmbosser: decorator failed:', e.message)
    }
  }

  const r = face.faceRadius
  const outward = mode === 'emboss'
  const pushBack = outward ? -0.05 : -depth
  const m = buildFaceEmbossMatrix(face, x * r, y * r, rot, pushBack)
  return transform(m, embossShape)
}

/**
 * Emboss one text entry onto a die solid.
 * Supports mode: "cut" (subtract) or "emboss" (union, raised).
 */
export function embossText(solid, face, entry, fontObj) {
  const shape = buildTextShape(face, entry, fontObj)
  if (!shape) return solid

  const outward = (entry.mode || 'cut') === 'emboss'
  try {
    return outward ? union(solid, shape) : subtract(solid, shape)
  } catch (e) {
    console.warn('CSG text op failed:', e)
    return solid
  }
}
