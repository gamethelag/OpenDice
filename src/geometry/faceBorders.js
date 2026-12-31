import { sub3, dot3 } from './vectorMath.js'
import { add, dot, unit, left, sidesOf, inset } from './flat.js'
import { ORNATE } from './ornateBorders.js'

/*
 * Decorative borders that follow the real outline of a face.
 *
 * A border is a list of strips: two matching lines of points, outer and inner,
 * with the strip between them. Everything is in mm, flat on the face, measured
 * from its centre along uBasis and vBasis. A strip that belongs to one corner
 * says which, as it may reach further in than the rest of the border.
 *
 * A face stores { style, inset, width, depth, mode }, or nothing for no border.
 */

export const BORDER_STYLES = [
  { id: 'line', name: 'Line' },
  { id: 'double', name: 'Double' },
  { id: 'corners', name: 'Corners' },
  { id: 'dashes', name: 'Dashes' },
  { id: 'gems', name: 'Gems' },
  { id: 'vine', name: 'Vine' },
  { id: 'laurel', name: 'Laurel' },
  { id: 'waves', name: 'Waves' },
  { id: 'knot', name: 'Celtic knot' },
  { id: 'filigree', name: 'Filigree' },
  { id: 'runic', name: 'Runic' },
]

/** Ornamental patterns fill a band, so for them "width" is the width of the whole pattern */
export const isOrnate = style => style in ORNATE

const CLEARANCE = 0.3 // gap between a border and the numbers inside it (mm)

/** Corners of a face as [u, v], anticlockwise */
export function faceOutline({ vertices, center, uBasis, vBasis }) {
  const points = vertices.map(p => { const d = sub3(p, center); return [dot3(d, uBasis), dot3(d, vBasis)] })
  const area = points.reduce((sum, [x, y], i) => {
    const [x2, y2] = points[(i + 1) % points.length]
    return sum + x * y2 - x2 * y
  }, 0)
  return area < 0 ? points.reverse() : points
}

export function insideRadius(face) {
  return Math.min(...sidesOf(faceOutline(face)).map(s => -dot(s.p, s.inward)))
}

/** A border that suits the size of a face */
export function defaultBorder(face, style) {
  const room = insideRadius(face)
  const between = (lo, x, hi) => +Math.max(lo, Math.min(hi, x)).toFixed(2)
  // Runes have to be larger to be told apart
  if (style === 'runic') return { style, inset: 0.5, width: between(1.15, room * 0.34, 2.5), depth: 0.4, mode: 'cut' }
  if (isOrnate(style)) return { style, inset: 0.5, width: between(0.9, room * 0.3, 2.4), depth: 0.4, mode: 'cut' }
  return { style, inset: between(0.5, room * 0.13, 1), width: between(0.3, room * (style === 'double' ? 0.07 : 0.1), 0.6), depth: 0.4, mode: 'cut' }
}

const gemRadius = width => Math.max(0.4, width * 1.2)

/** How far in the lines along the edges come. Gems reach further, but only at the corners. */
const lineReach = ({ style, inset, width }) => inset + width * (style === 'double' ? 2.7 : 1)

/** How far a border comes in from the edge of its face */
export function borderReach({ style, inset, width }) {
  return inset + (style === 'double' ? width * 2.7 : style === 'gems' ? gemRadius(width) * 2 : width)
}

/**
 * The outline a border follows. If a side is too short for the border to turn
 * its corners, as at the narrow end of a kite, that side is drawn as a point.
 */
function borderOutline(face, border) {
  let outline = faceOutline(face)
  const reach = isOrnate(border.style) ? border.inset + border.width : lineReach(border)
  while (outline.length > 3 && !inset(outline, reach)) {
    const lengths = sidesOf(outline).map(s => s.length)
    const i = lengths.indexOf(Math.min(...lengths)), j = (i + 1) % outline.length
    if (lengths[i] > 0.35 * Math.max(...lengths)) break
    const middle = add(outline[i], add(outline[j], outline[i], -1), 0.5)
    outline = outline.map((p, k) => (k === i ? middle : p)).filter((_, k) => k !== j)
  }
  return outline
}

/** @returns {Array} [{ outer, inner, closed }], empty if the border does not fit */
export function borderStrips(face, border) {
  const { style, inset: gap, width } = border
  const outline = borderOutline(face, border)
  if (borderReach(border) > insideRadius(face) * 0.75) return []
  const outer = inset(outline, gap)
  const inner = inset(outline, gap + width)
  if (!outer || !inner) return []

  if (isOrnate(style)) return ORNATE[style](outline, gap, width)
  if (style === 'line') return [{ outer, inner, closed: true }]
  if (style === 'double') {
    const second = [inset(outline, gap + width * 2), inset(outline, gap + width * 2.7)]
    return second.every(Boolean)
      ? [{ outer, inner, closed: true }, { outer: second[0], inner: second[1], closed: true }]
      : []
  }

  const sides = sidesOf(outer)
  const n = sides.length
  // How far the inner line starts after the outer one, at the beginning of each side
  const setback = sides.map((s, i) => dot(add(inner[i], outer[i], -1), s.dir))
  /** Strip along one side, from and to measured from the side's outer corner */
  const along = (i, from, to) => {
    const { p, dir, inward } = sides[i]
    const line = [add(p, dir, from), add(p, dir, to)]
    return { outer: line, inner: line.map(q => add(q, inward, width)), closed: false }
  }

  if (style === 'corners') {
    return sides.map((side, i) => {
      const before = sides[(i - 1 + n) % n]
      const leg = s => Math.min(s.length * 0.45, Math.max(s.length * 0.26, setback[i] + 0.4))
      const a = add(side.p, before.dir, -leg(before))
      const b = add(side.p, side.dir, leg(side))
      return {
        outer: [a, side.p, b],
        inner: [add(a, before.inward, width), inner[i], add(b, side.inward, width)],
        closed: false,
      }
    })
  }

  if (style === 'dashes') {
    return sides.flatMap((side, i) => {
      const start = setback[i] + 0.15
      const room = side.length - start - setback[(i + 1) % n] - 0.15
      if (room < 0.4) return []
      const count = Math.max(1, Math.round(room / (width * 4.5)))
      const step = room / (count - 0.35) // the last dash has no gap after it
      return Array.from({ length: count }, (_, k) => along(i, start + k * step, start + (k + 0.65) * step))
    })
  }

  // Gems: a diamond in each corner, joined by lines
  const r = gemRadius(width)
  const middles = inset(outline, gap + r)
  if (!middles) return []
  const gems = middles.map((c, i) => {
    const out = unit(add(outline[i], c, -1))
    const across = left(out)
    return { outer: [add(c, out, r), add(c, across, r * 0.7)], inner: [add(c, across, -r * 0.7), add(c, out, -r)], closed: false, corner: i }
  })
  const reachAlong = middles.map((c, i) => dot(add(c, outer[i], -1), sides[i].dir) + r + 0.25)
  const lines = sides.flatMap((side, i) => {
    const from = reachAlong[i], to = side.length - reachAlong[(i + 1) % n]
    return to - from > 0.5 ? [along(i, from, to)] : []
  })
  return [...gems, ...lines]
}

/** Outline of a strip as one closed loop, for drawing. A closed strip gives two loops. */
export const stripLoops = ({ outer, inner, closed }) =>
  closed ? [outer, [...inner].reverse()] : [[...outer, ...[...inner].reverse()]]

const EDGE_MARGIN = 0.1 // least gap between a number and the edge of its face (mm)

/**
 * How much the numbers on each face have to shrink to stay on it, and clear of
 * any border. Numbers match, so they all shrink as much as the one that needs
 * it most. Faces edited one at a time only answer for themselves.
 */
export function textScales(faceDescriptors, faces, fonts) {
  let shared = 1
  const scales = faces.map((content, i) => {
    const face = faceDescriptors[i]
    if (!content || !face) return 1
    const strips = content.border ? borderStrips(face, content.border) : []
    const keepOut = strips.length ? lineReach(content.border) + CLEARANCE + (isOrnate(content.border.style) ? 0.05 : 0) : EDGE_MARGIN
    const outline = strips.length ? borderOutline(face, content.border) : faceOutline(face)
    const limits = sidesOf(outline).map(s => ({ out: [-s.inward[0], -s.inward[1]], at: -dot(s.p, s.inward) - keepOut }))
    for (const { outer, inner, corner } of strips) {
      if (corner === undefined) continue
      const out = unit(outline[corner])
      limits.push({ out, at: Math.min(...[...outer, ...inner].map(p => dot(p, out))) - CLEARANCE })
    }
    let scale = 1
    for (const entry of content.texts) {
      for (const p of textExtent(entry, fonts[entry.fontIndex], face.faceRadius)) {
        for (const { out, at } of limits) {
          const reach = dot(p, out)
          if (reach > at) scale = Math.min(scale, Math.max(0.2, at / reach))
        }
      }
    }
    if (!content.custom) shared = Math.min(shared, scale)
    return scale
  })
  return scales.map((scale, i) => (faces[i]?.custom ? scale : shared))
}

/** Shrink numbers towards the middle of their faces where needed. Saved sizes are left alone. */
export function fitTextToFaces(faceDescriptors, faces, fonts) {
  const scales = textScales(faceDescriptors, faces, fonts)
  return faces.map((content, i) => scales[i] === 1 ? content : {
    ...content,
    texts: content.texts.map(t => ({
      ...t, size: t.size * scales[i], x: t.x * scales[i], y: t.y * scales[i],
      decoratorX: (t.decoratorX ?? 0) * scales[i], decoratorY: (t.decoratorY ?? 0) * scales[i],
    })),
  })
}

/** Points that enclose a text entry, on its face */
function textExtent({ text, size, x, y, rot, decorator, decoratorSize = 1, decoratorX = 0, decoratorY = 0 }, fontObj, faceRadius) {
  if (!text || !fontObj?.font) return []
  const path = fontObj.font.getPath(text, 0, 0, size)
  const box = path.getBoundingBox()
  const cx = (box.x1 + box.x2) / 2, cy = (box.y1 + box.y2) / 2
  const points = path.commands.flatMap(c => [[c.x, c.y], [c.x1, c.y1], [c.x2, c.y2]])
    .filter(([a]) => a !== undefined).map(([a, b]) => [a - cx, cy - b])
  const high = box.y2 - box.y1
  if (decorator === 'underline') {
    const half = (box.x2 - box.x1) * decoratorSize / 2
    const low = -high / 2 - high * 0.05 - Math.max(0.3, high * 0.07) + decoratorY
    points.push([decoratorX - half, low], [decoratorX + half, low])
  } else if (decorator === 'dot') {
    const r = Math.max(0.3, high * 0.08) * decoratorSize
    const right = box.x2 - cx + r * 3 + decoratorX
    points.push([right, -high / 2 + decoratorY], [right, -high / 2 + 2 * r + decoratorY])
  }
  const a = (rot ?? 0) * Math.PI / 180 // clockwise, as in the editor
  return points.map(([u, v]) => [
    x * faceRadius + u * Math.cos(a) + v * Math.sin(a),
    y * faceRadius + v * Math.cos(a) - u * Math.sin(a),
  ])
}
