import * as jscad from '@jscad/modeling'
import { ShapeUtils } from 'three'

const { geom3, poly3 } = jscad.geometries

const TOLERANCE = 0.004 // how far simplifying may move an outline (mm)

export function areaOf(loop) {
  let sum = 0
  loop.forEach(([x, y], i) => {
    const [u, v] = loop[(i + 1) % loop.length]
    sum += x * v - u * y
  })
  return sum / 2
}

const side = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
const crosses = (a, b, c, d) => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0

function toSegment(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const l = dx * dx + dy * dy
  const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
}

/** Leave out points that make no visible difference (Douglas-Peucker) */
function simplify(loop) {
  const far = loop.reduce((best, p, i) =>
    Math.hypot(p[0] - loop[0][0], p[1] - loop[0][1]) > Math.hypot(loop[best][0] - loop[0][0], loop[best][1] - loop[0][1]) ? i : best, 0)
  const reduce = points => {
    let worst = 0, at = 0
    for (let i = 1; i < points.length - 1; i++) {
      const d = toSegment(points[i], points[0], points[points.length - 1])
      if (d > worst) { worst = d; at = i }
    }
    if (worst < TOLERANCE) return [points[0], points[points.length - 1]]
    return [...reduce(points.slice(0, at + 1)).slice(0, -1), ...reduce(points.slice(at))]
  }
  return [...reduce(loop.slice(0, far + 1)).slice(0, -1), ...reduce([...loop.slice(far), loop[0]]).slice(0, -1)]
}

/** Split a loop wherever it crosses itself */
function untangle(loop) {
  const n = loop.length
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      const [a, b, c, d] = [loop[i], loop[i + 1], loop[j], loop[(j + 1) % n]]
      if (!crosses(a, b, c, d)) continue
      const t = side(c, d, a) / (side(c, d, a) - side(c, d, b))
      const p = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]
      return [...untangle([p, ...loop.slice(i + 1, j + 1)]), ...untangle([p, ...loop.slice(j + 1), ...loop.slice(0, i + 1)])]
    }
  }
  return [loop]
}

/** Simplified outlines without crossings or specks, given in mm */
export function cleanLoops(loops) {
  return loops.flatMap(loop => {
    const whole = Math.abs(areaOf(loop))
    return untangle(simplify(loop)).filter(l => l.length >= 3 && Math.abs(areaOf(l)) > Math.max(1e-4, whole * 0.002))
  })
}

function contains(loop, [x, y]) {
  let inside = false
  loop.forEach(([x1, y1], i) => {
    const [x2, y2] = loop[(i + 1) % loop.length]
    if ((y1 > y) !== (y2 > y) && x < x1 + (y - y1) * (x2 - x1) / (y2 - y1)) inside = !inside
  })
  return inside
}

/**
 * Solids with straight walls from z = 0 to z = height. Outlines that go round
 * the opposite way to the largest one are holes in whichever outline is around them.
 *
 * Built directly, with each flat end triangulated once. Extruding outlines one
 * by one and cutting the holes out afterwards leaves slivers in some fonts.
 */
export function buildPrisms(loops, height) {
  const sign = Math.sign(areaOf(loops.reduce((best, l) => (Math.abs(areaOf(l)) > Math.abs(areaOf(best)) ? l : best))))
  const outers = [], holes = []
  for (const loop of loops) {
    const area = areaOf(loop)
    if (Math.sign(area) === sign) outers.push({ loop: area > 0 ? loop : [...loop].reverse(), holes: [] })
    else holes.push(area < 0 ? loop : [...loop].reverse())
  }
  for (const hole of holes) {
    outers.filter(o => contains(o.loop, hole[0]))
      .sort((a, b) => areaOf(a.loop) - areaOf(b.loop))[0]?.holes.push(hole)
  }
  return outers.map(({ loop, holes: inner }) => {
    const all = [loop, ...inner]
    const points = all.flat()
    const vec = l => l.map(([x, y]) => ({ x, y, equals: q => q.x === x && q.y === y }))
    const polygons = []
    for (const triangle of ShapeUtils.triangulateShape(vec(loop), inner.map(vec))) {
      let [a, b, c] = triangle.map(i => points[i])
      const turn = side(a, b, c)
      if (Math.abs(turn) < 1e-9) continue
      if (turn < 0) [b, c] = [c, b]
      polygons.push(poly3.create([[...a, height], [...b, height], [...c, height]]))
      polygons.push(poly3.create([[...c, 0], [...b, 0], [...a, 0]]))
    }
    for (const l of all) {
      l.forEach((a, i) => {
        const b = l[(i + 1) % l.length]
        polygons.push(poly3.create([[...a, 0], [...b, 0], [...b, height], [...a, height]]))
      })
    }
    return geom3.create(polygons)
  })
}
