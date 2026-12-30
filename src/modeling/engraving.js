import * as jscad from '@jscad/modeling'
import { toMesh, openEdges } from '../export/writeSTL.js'
import { buildTextShape, textCorners } from './TextEmbosser.js'
import { buildSVGShape } from './SVGEmbosser.js'
import { borderStrips, borderReach, fitTextToFaces } from '../geometry/faceBorders.js'

const { subtract, union } = jscad.booleans
const { geom3, poly3 } = jscad.geometries
const { measureBoundingBox } = jscad.measurements
const { rotate } = jscad.transforms

const MAX_GAP = 1e-3 // surface that can go missing to rounding (mm²)

/** Solid for a border, already in position on its face. Null if it does not fit. */
export function buildBorderShape(face, border) {
  const strips = borderStrips(face, border)
  if (!strips.length) return null
  const raised = border.mode === 'emboss'
  const low = raised ? -0.05 : -border.depth
  const high = raised ? border.depth : 0.1
  const at = ([u, v], h) => face.center.map((c, k) => c + face.uBasis[k] * u + face.vBasis[k] * v + face.normal[k] * h)
  const polygons = []
  const quad = (...points) => polygons.push(poly3.create(points))

  for (const { outer, inner, closed } of strips) {
    const n = outer.length
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const j = (i + 1) % n
      const [a, b, c, d] = [outer[i], outer[j], inner[j], inner[i]]
      quad(at(a, high), at(b, high), at(c, high), at(d, high))
      quad(at(d, low), at(c, low), at(b, low), at(a, low))
      quad(at(a, low), at(b, low), at(b, high), at(a, high))
      quad(at(c, low), at(d, low), at(d, high), at(c, high))
    }
    if (!closed) {
      const o = outer[n - 1], e = inner[n - 1]
      quad(at(inner[0], low), at(outer[0], low), at(outer[0], high), at(inner[0], high))
      quad(at(o, low), at(e, low), at(e, high), at(o, high))
    }
  }
  return geom3.create(polygons)
}

/** How deep the deepest engraving on a die goes (mm). Raised decoration does not count. */
export const deepestEngraving = faces => Math.max(0, ...faces.flatMap(({ texts = [], svgs = [], border }) =>
  [...texts.filter(t => t.text), ...svgs.filter(s => s.svgData), ...(border ? [border] : [])]
    .filter(e => e.mode !== 'emboss').map(e => e.depth ?? 0.8)))

/** Every number, piece of artwork and border: [{ faceIndex, kind, raised, shape }] */
export function buildEngravings(faceDescriptors, faces, fonts) {
  const found = []
  fitTextToFaces(faceDescriptors, faces, fonts).forEach((content, faceIndex) => {
    const face = faceDescriptors[faceIndex]
    if (!content || !face) return
    const add = (kind, entry, build) => {
      try {
        const shape = build()
        if (shape) found.push({ faceIndex, kind, raised: entry.mode === 'emboss', shape })
      } catch (e) {
        console.warn(`[engraving] ${kind} failed on face ${faceIndex}:`, e)
      }
    }
    for (const t of content.texts ?? []) {
      if (t.text && fonts[t.fontIndex]) add('text', t, () => buildTextShape(face, t, fonts[t.fontIndex]))
    }
    for (const s of content.svgs ?? []) {
      if (s.svgData) add('artwork', s, () => buildSVGShape(face, s))
    }
    if (content.border) add('border', content.border, () => buildBorderShape(face, content.border))
  })
  return found
}

/** Group shapes that are clear of each other, so that a whole group can be cut in one go */
function groupApart(shapes) {
  const groups = []
  for (const shape of shapes) {
    const box = measureBoundingBox(shape)
    const clear = b => [0, 1, 2].some(k => box[0][k] > b[1][k] + 0.01 || box[1][k] < b[0][k] - 0.01)
    let group = groups.find(g => g.boxes.every(clear))
    if (!group) groups.push(group = { boxes: [], polygons: [] })
    group.boxes.push(box)
    for (const p of geom3.toPolygons(shape)) group.polygons.push(p)
  }
  return groups.map(g => geom3.create(g.polygons))
}

/**
 * Whether a piece of the surface is missing. All the areas of a closed surface,
 * each pointing the way it faces, cancel out. Far quicker than matching up edges.
 */
function hasGap(solid) {
  const sum = [0, 0, 0]
  for (const { vertices: v } of geom3.toPolygons(solid)) {
    for (let i = 1; i < v.length - 1; i++) {
      const a = v[i].map((x, k) => x - v[0][k]), b = v[i + 1].map((x, k) => x - v[0][k])
      for (let k = 0; k < 3; k++) sum[k] += (a[(k + 1) % 3] * b[(k + 2) % 3] - a[(k + 2) % 3] * b[(k + 1) % 3]) / 2
    }
  }
  return Math.hypot(...sum) > MAX_GAP
}

/** Cut and raise everything on the faces of a die */
export function applyEngravings(solid, engravings) {
  // Cut first, so that nothing raised is cut away
  for (const raised of [false, true]) {
    const apply = raised ? union : subtract
    const shapes = engravings.filter(e => e.raised === raised).map(e => e.shape)
    try {
      const together = groupApart(shapes).reduce((s, group) => apply(s, group), solid)
      // Very rarely, cutting many at once loses a piece of a face. One at a time is slower, but does not.
      solid = hasGap(together) ? shapes.reduce((s, shape) => apply(s, shape), solid) : together
    } catch (err) {
      console.warn('[engraving] cutting together failed, so trying one at a time:', err)
      for (const shape of shapes) {
        try {
          solid = apply(solid, shape)
        } catch (e) {
          console.warn('[engraving] an engraving could not be applied:', e)
        }
      }
    }
  }
  return solid
}

/** Tell the support builder how much of each face its border takes up, and where the corners of its numbers are */
export function withDecoration(allFaces, faces, fonts) {
  const fitted = fitTextToFaces(allFaces, faces, fonts)
  return allFaces.map((f, i) => {
    if (f.cap || !fitted[i]) return f
    const { border, texts = [] } = fitted[i]
    return {
      ...f,
      numberCorners: texts.flatMap(t => textCorners(f, t, fonts[t.fontIndex])),
      ...(border && borderStrips(f, border).length && { borderReach: borderReach(border) }),
    }
  })
}

/**
 * Engrave a die for export, making sure that the result is completely closed.
 *
 * Very rarely, surfaces that line up are cut badly. The same cuts come out
 * clean with the die turned another way, so turn it, cut, and turn it back.
 */
export function applyEngravingsSealed(solid, engravings) {
  let cut
  for (const angle of [0, 0.37, 1.13, 2.41]) {
    const turned = (shape, sign) => rotate([sign * angle, 0, 0], shape)
    cut = angle
      ? turned(applyEngravings(turned(solid, 1), engravings.map(e => ({ ...e, shape: turned(e.shape, 1) }))), -1)
      : applyEngravings(solid, engravings)
    if (!openEdges(toMesh(cut).triangles)) return cut
  }
  console.warn('[engraving] the engraved die is not completely closed')
  return cut
}
