import * as jscad from '@jscad/modeling'
import { outlineAround } from '../geometry/outlineAround.js'
import { buildTextShape } from './TextEmbosser.js'
import { buildSVGShape } from './SVGEmbosser.js'

/*
 * Engraving on a dice case: a name or logo on the lid, and which die goes in
 * each pocket.
 *
 * The lid is printed with its top on the bed, so its engraving is in the first
 * layers. Labels are at the bottom of the pockets, where they can be read once
 * the die is out, or beside a pocket that has no flat bottom.
 */

export const NAME_DEPTH = 0.6 // (mm)
const LABEL_DEPTH = 0.4      // (mm)
const LARGEST_LABEL = 9, SMALLEST_LABEL = 5 // sizes of label (mm)
const LABEL_ROOM = 0.5       // between a label and anything round it (mm)
const LABEL_FONT = 'Arimo'   // plain, with strokes a nozzle can print this small

/** Size of a text in a font, as [width, height] at a size of 1 */
function extent(text, { font }) {
  const { x1, y1, x2, y2 } = font.getPath(text, 0, 0, 100).getBoundingBox()
  return [(x2 - x1) / 100, (y2 - y1) / 100]
}

const cutText = (face, text, size, depth, font) => buildTextShape(face, { text, size, depth, mode: 'cut' }, font)

/**
 * What to cut out of the top of the lid, where it is printed. Nothing reaches beyond the room there is.
 * @param {number[]} room  width and depth of the clear part of the lid
 * @param {number} middle  z of the middle of the lid
 * @param {object} mark    { name: { text, font, size, x, y }, logo: { svgData, size, x, y } }, either of which may be null.
 *   Sizes are in % of the most that fits; x and y go from -100 to 100, from one edge of the room to the other.
 */
export function lidMark(room, middle, { name, logo }) {
  // Seen from above on the closed case, with the clip towards you
  const face = reach => ({ center: [0, 0, 0], normal: [0, -1, 0], uBasis: [1, 0, 0], vBasis: [0, 0, 1], faceRadius: reach })
  /** build(k) makes the shape k times as large as build(1) */
  const fit = (build, { size, x = 0, y = 0 }) => {
    const span = shape => { const [lo, hi] = jscad.measurements.measureBoundingBox(shape); return [[lo[0], hi[0]], [lo[2], hi[2]]] }
    const first = build(1)
    if (!first) return []
    const most = Math.min(...span(first).map(([lo, hi], k) => room[k] / (hi - lo)))
    if (!Number.isFinite(most)) return []
    const shape = build(most * Math.min(100, size) / 100)
    const [dx, dz] = span(shape).map(([lo, hi], k) => [x, y][k] / 100 * (room[k] - (hi - lo)) / 2 - (lo + hi) / 2)
    return [jscad.transforms.translate([dx, 0, middle + dz], shape)]
  }
  return [
    ...(logo ? fit(k => buildSVGShape(face(5 * k), { svgData: logo.svgData, scale: 1, depth: NAME_DEPTH - 0.1, mode: 'cut' }), logo) : []),
    ...(name?.text?.trim() && name.font ? fit(k => cutText(face(1), name.text, 10 * k, NAME_DEPTH, name.font), name) : []),
  ]
}

/** Whether two convex outlines overlap */
function overlap(a, b) {
  for (const [p, q] of [[a, b], [b, a]]) {
    for (let i = 0; i < p.length; i++) {
      const [x, y] = p[i], [x2, y2] = p[(i + 1) % p.length]
      const n = [y2 - y, x - x2]
      const along = list => list.map(v => v[0] * n[0] + v[1] * n[1])
      if (Math.min(...along(q)) >= Math.max(...along(p)) - 1e-9) return false
    }
  }
  return true
}

const isInside = (outline, [x, z]) => outline.every(([a, b], i) => {
  const [c, d] = outline[(i + 1) % outline.length]
  return (c - a) * (z - b) - (d - b) * (x - a) >= 0
})
const box = (x, z, w, h) => [[x - w, z - h], [x + w, z - h], [x + w, z + h], [x - w, z + h]]

/**
 * What to cut out of the tray to label the pockets.
 * @param {Array} dice       from planCase
 * @param {number} height    of the tray
 * @param {Array} openings   outlines of everything else cut out of its top
 * @param {number[]} solid   [least x, greatest x, least z, greatest z] of the part that can be written on
 * @returns {{ cuts: Array, missing: string[] }} missing: labels there is no room for
 */
export function pocketLabels(dice, height, openings, solid, fonts) {
  const font = fonts.find(f => f.name === LABEL_FONT) ?? fonts[0]
  const cuts = [], missing = [], taken = [...openings]
  if (!font) return { cuts, missing }
  for (const { label, at, floor, rim, pocketDepth, x, z } of dice) {
    const face = (px, y, pz) => ({ center: [px, y, pz], normal: [0, 1, 0], uBasis: [1, 0, 0], vBasis: [0, 0, -1], faceRadius: 1 })
    const onFloor = text => {
      const [w, h] = extent(text, font)
      const outline = floor && outlineAround(floor)
      if (outline) {
        const middle = [0, 1].map(k => outline.reduce((sum, p) => sum + p[k], 0) / outline.length)
        for (let size = LARGEST_LABEL; size >= SMALLEST_LABEL; size -= 0.5) {
          if (box(...middle, w * size / 2 + LABEL_ROOM, h * size / 2 + LABEL_ROOM).every(p => isInside(outline, p))) {
            return { text, size, face: face(middle[0] + at[0], height - pocketDepth, middle[1] + at[2]) }
          }
        }
      }
      return null
    }
    const beside = text => {
      const [w, h] = extent(text, font)
      const pocket = rim.map(([a, b]) => [a + at[0], b + at[2]])
      const own = [0, 1].map(k => (Math.min(...pocket.map(p => p[k])) + Math.max(...pocket.map(p => p[k]))) / 2)
      for (let size = 6; size >= SMALLEST_LABEL; size -= 0.5) {
        const [a, b] = [w * size / 2 + LABEL_ROOM, h * size / 2 + LABEL_ROOM]
        const spots = []
        for (let px = x[0] + at[0] - 4; px <= x[1] + at[0] + 4; px += 0.5) for (let pz = z[0] + at[2] - 7; pz <= z[1] + at[2] + 7; pz += 0.5) {
          if (px - a >= solid[0] && px + a <= solid[1] && pz - b >= solid[2] && pz + b <= solid[3]) spots.push([px, pz])
        }
        spots.sort((p, q) => Math.hypot(p[0] - own[0], p[1] - own[1]) - Math.hypot(q[0] - own[0], q[1] - own[1]))
        const free = spots.find(p => !taken.some(o => overlap(o, box(...p, a, b))))
        if (free) {
          taken.push(box(...free, a, b))
          return { text, size, face: face(free[0], height, free[1]) }
        }
      }
      return null
    }
    // Some dice rest on a face too small for more than their number. Beside a pocket, it is less clear which die is meant.
    const found = onFloor(label) ?? onFloor(label.slice(1)) ?? beside(label)
    if (found) cuts.push(cutText(found.face, found.text, found.size, LABEL_DEPTH, font))
    else missing.push(label)
  }
  return { cuts: cuts.filter(Boolean), missing }
}

/** Several shapes that are clear of each other, as one */
export const asOne = shapes => jscad.geometries.geom3.create(shapes.flatMap(s => jscad.geometries.geom3.toPolygons(s)))
