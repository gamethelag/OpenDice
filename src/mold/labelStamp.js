import * as jscad from '@jscad/modeling'
import { ShapeUtils } from 'three'
import { textLoops } from '../modeling/TextEmbosser.js'
import { BED, WALL } from './moldPlan.js'

/*
 * A stamp that puts a label in the silicone. Cured silicone can't be stamped, so
 * this is a bar that lies across the brim while the top half cures, with letters
 * under it that hang down into the silicone.
 *
 * It isn't made for one mold. Two thin rails under the bar, from the ends of the
 * text outwards, rest on the brim wherever that crosses them, so it goes on any
 * mold that is wide enough for the text and no wider than the bar, round or
 * rectangular. They keep the bar clear of the silicone, and it has a hole above
 * the closed-in part of each letter such as O, to let the air out.
 *
 * The label is also sunk into the back, to be read from above. Raised letters
 * there would need supports, as the back is what lies on the printer's bed.
 *
 * Here the brim is at a height of 0.
 */

const { geom3, poly3 } = jscad.geometries

/** How far the bar is above the brim, how thick it is, how far its letters go into the silicone, and how deep they are in its back (mm) */
export const STAMP = { rise: 1.5, thick: 4, sink: 2, back: 0.8 }
const LONGEST = BED - 10
const EDGE = 4     // of the bar beyond the text at the front and back (mm)
const RAIL = 1.5   // width of the rails (mm)
const INSET = 0.5  // from the edges of the bar to the rails (mm)
const CLEAR = 3    // from the ends of the text to the rails, and at least that to the wall (mm)
const REST = 10    // the least of the rails there is at each end (mm)

export const fontFrom = fonts => (fonts.find(f => f.name === 'Arimo') ?? fonts[0])?.font
/** The width and height of some text, for each mm of its size */
export const boxOf = (font, text) => { const b = font.getPath(text, 0, 0, 100).getBoundingBox(); return [(b.x2 - b.x1) / 100, (b.y2 - b.y1) / 100] }
/** Whether a point is in a loop */
export const isIn = ([x, y], loop) => loop.reduce((is, [ax, ay], i) => {
  const [bx, by] = loop[(i + 1) % loop.length]
  return (ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax ? !is : is
}, false)

/**
 * Lay out a stamp: { size, length, least, most } with the length of the bar, and the inside of the narrowest and the outside of
 * the widest mold it goes on (mm), or { problem }, or null without a label.
 * @param {object} settings  { label, labelHigh: height of a capital, labelSpan: the widest mold to go across, in mm }
 */
export function planStamp({ label, labelHigh, labelSpan }, fonts) {
  const font = fontFrom(fonts), text = label.trim()
  if (!font || !text) return null
  const unknown = [...text].filter(c => c !== ' ' && font.charToGlyphIndex(c) === 0)
  if (unknown.length) return { problem: `The label can\u2019t have ${[...new Set(unknown)].join(' ')} in it` }
  const size = labelHigh / boxOf(font, 'H')[1], wide = size * boxOf(font, text)[0], least = wide + 2 * CLEAR
  const length = Math.max(labelSpan + 2 * INSET, least + 2 * REST)
  return length > LONGEST ? { problem: 'The label is too long to print in one piece. Try fewer words or smaller letters' } : { text, size, length, least, most: length - 2 * INSET }
}

/** Whether a stamp goes on a mold. The bar lies along x. */
export const stampFits = (stamp, { radius, flat }) => 2 * (flat[0] + radius) >= stamp.least && 2 * (flat[0] + radius + WALL) <= stamp.most

const areaOf = loop => loop.reduce((sum, [x, y], i) => { const [u, v] = loop[(i + 1) % loop.length]; return sum + x * v - u * y }, 0)
const forward = loop => (areaOf(loop) > 0 ? loop : [...loop].reverse())

/** A smaller shape within one, for the air to come out of, which leaves enough round it to print */
function airHole(loop) {
  const middle = [0, 1].map(k => loop.reduce((sum, p) => sum + p[k], 0) / loop.length)
  for (const by of [0.5, 0.35, 0.2]) {
    const hole = loop.map(p => p.map((v, k) => middle[k] + (v - middle[k]) * by))
    if (hole.every(p => isIn(p, loop))) return hole
  }
  return null
}

/**
 * The stamp as it lies on a brim, from a plan without problems. It is printed the other way up.
 * Its surfaces are made directly: cutting the holes out of a solid can leave a skin across them.
 */
export function buildStamp({ text, size, length, least }, fonts) {
  const { rise, thick, sink, back } = STAMP, polygons = []
  const loops = textLoops({ text, size }, fontFrom(fonts)).loops.map(forward)
  const half = Math.max(...loops.flat().map(p => Math.abs(p[1]))) + EDGE, end = length / 2
  const box = (x0, x1, y0, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]

  // Outlines are drawn as [right, up] by someone looking down on the stamp
  const add = points => { const [a, b, c] = points; if (Math.hypot(...cross(a, b, c)) > 1e-9) polygons.push(poly3.create(points)) }
  const cross = (a, b, c) => { const [u, v] = [b, c].map(p => p.map((n, i) => n - a[i])); return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]] }
  const flat = (outline, holes, height, isUp) => {
    const all = [outline, ...holes].flat(), vec = list => list.map(([x, y]) => ({ x, y, equals: q => q.x === x && q.y === y }))
    for (const ids of ShapeUtils.triangulateShape(vec(outline), holes.map(vec))) {
      const points = ids.map(i => all[i])
      add((areaOf(points) > 0 === isUp ? points : points.reverse()).map(([x, y]) => [x, height, -y]))
    }
  }
  /** The sides of a solid from one height to another, or of a hole through one */
  const sides = (outline, low, high, isHole) => (isHole ? [...outline].reverse() : outline).forEach((a, i, list) => {
    const b = list[(i + 1) % list.length]
    add([[a[0], low, -a[1]], [b[0], low, -b[1]], [b[0], high, -b[1]], [a[0], high, -a[1]]])
  })

  // Letters are solid between an outline and any directly inside it, which are closed in
  const depth = loops.map((loop, i) => loops.filter((other, k) => k !== i && isIn(loop[0], other)).length)
  const within = i => loops.filter((loop, k) => depth[k] === depth[i] + 1 && isIn(loop[0], loops[i]))
  const bar = box(-end, end, -half, half), top = rise + thick, letters = loops.filter((_, i) => depth[i] === 0)
  // Just in from the edges of the bar, so that no two surfaces touch
  const rails = [-1, 1].flatMap(way => [-1, 1].map(front => forward(box(way * least / 2, way * (end - INSET), front * (half - INSET - RAIL), front * (half - INSET)))))
  loops.forEach((loop, i) => {
    const inside = within(i), isLetter = depth[i] % 2 === 0
    sides(loop, -sink, rise, !isLetter)
    sides(loop, top - back, top, isLetter)
    if (isLetter) {
      flat(loop, inside, -sink, false)
      flat(loop, inside, top - back, true)
      return
    }
    const hole = inside.length ? null : airHole(loop)
    if (hole) sides(hole, rise, top, true)
    flat(loop, hole ? [hole] : inside, rise, false)
    flat(loop, hole ? [hole] : inside, top, true)
  })
  for (const rail of rails) { sides(rail, 0, rise, false); flat(rail, [], 0, false) }
  flat(bar, [...rails, ...letters], rise, false)
  flat(bar, letters, top, true)
  sides(bar, rise, top, false)
  return geom3.create(polygons)
}

/** The stamp as it is printed, with its letters up */
export const printedStamp = (stamp, fonts) => geom3.create(geom3.toPolygons(buildStamp(stamp, fonts)).map(p => poly3.create(poly3.toPoints(p).map(([x, y, z]) => [x, -y, -z]))))
