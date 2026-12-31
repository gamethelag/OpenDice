import * as jscad from '@jscad/modeling'
import { toMesh } from './writeSTL.js'

/*
 * Several dice on one build plate, in rows, each standing on the plate with a
 * gap round it. More plates are started when one is full.
 */

/** One way of filling plates: in rows, deepest first. Turned, if any, are laid the other way round. */
function fill(boxes, { width, depth, gap }, isTurned) {
  const items = boxes.map(([w, d], index) => (isTurned(w, d) ? { index, w: d, d: w, turned: true } : { index, w, d, turned: false }))
  if (items.some(i => i.w > width || i.d > depth)) return null
  items.sort((a, b) => b.d - a.d)
  const plates = []
  for (const item of items) {
    let row = null
    for (const plate of plates) {
      row = plate.find(r => r.width + gap + item.w <= width)
      const used = plate.reduce((sum, r) => sum + r.depth + gap, 0)
      if (!row && used + item.d <= depth) plate.push(row = { width: -gap, depth: item.d, items: [] })
      if (row) break
    }
    if (!row) plates.push([row = { width: -gap, depth: item.d, items: [] }])
    row.items.push({ ...item, left: row.width + gap })
    row.width += gap + item.w
  }
  return plates.map(rows => {
    const whole = rows.reduce((sum, r) => sum + r.depth, 0) + gap * (rows.length - 1)
    let front = -whole / 2
    return rows.flatMap(r => {
      const middle = front + r.depth / 2
      front += r.depth + gap
      return r.items.map(({ index, turned, left, w }) => ({ index, turned, x: left + w / 2 - r.width / 2, z: middle }))
    })
  })
}

/**
 * Where to put things on as few plates as possible.
 * @param {number[][]} boxes  how much room each takes, as [width, depth]
 * @param {object} plate      { width, depth, gap } in mm
 * @returns {Array[]} for each plate, [{ index, turned, x, z }] with the middle of each thing from the middle of the plate
 */
export function layoutPlates(boxes, plate) {
  const ways = [() => false, () => true, (w, d) => d > w, (w, d) => w > d]
  // A thing that only fits one way round has to go that way
  const fits = (w, d) => w <= plate.width && d <= plate.depth
  const best = ways.map(way => fill(boxes, plate, (w, d) => (way(w, d) ? fits(d, w) || !fits(w, d) : !fits(w, d)))).filter(Boolean)
    .sort((a, b) => a.length - b.length)[0]
  if (!best) throw new Error(`something is too big for a ${plate.width} × ${plate.depth} mm build plate`)
  return best
}

/** Solids laid out on plates, as meshes to write: one list for each plate. Each also has its `index` in solids, and `place`, which moves a point of it to where it goes. */
export function arrangeOnPlates(solids, plate) {
  const bounds = solids.map(s => jscad.measurements.measureBoundingBox(s))
  const boxes = bounds.map(([lo, hi]) => [hi[0] - lo[0], hi[2] - lo[2]])
  return layoutPlates(boxes, plate).map(items => items.map(({ index, turned, x, z }) => {
    const [lo, hi] = bounds[index]
    const [cx, cz] = [(lo[0] + hi[0]) / 2, (lo[2] + hi[2]) / 2]
    const place = ([a, b, c]) => (turned ? [x + (c - cz), b - lo[1], z - (a - cx)] : [x + (a - cx), b - lo[1], z + (c - cz)])
    const { points, triangles } = toMesh(solids[index])
    return { index, place, triangles, points: points.map(place) }
  }))
}
