import { add3, sub3, scale3, dot3, cross3, normalize3 } from './vectorMath.js'

/*
 * Which way up a die is printed.
 *
 * A pose is { stand, on, tilt }, or null to stand on a point at full height.
 *   stand  'point', 'edge' or 'face', or null for the usual point
 *   on     the faces that meet at the part it stands on. These stay the same
 *          when the die changes size, so it keeps standing squarely.
 *   tilt   extra degrees [forwards, sideways, round]
 */

const DOWN = [0, -1, 0]
const same = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-3

/** Parts a die can stand on: [{ on: face indices, way: the direction to turn downwards }] */
export function partsOf(faces, stand) {
  if (stand === 'face') return faces.map((f, i) => ({ on: [i], way: f.normal }))
  if (stand === 'edge') {
    return faces.flatMap((f, i) => faces.slice(i + 1).flatMap((g, k) => {
      const shared = f.vertices.filter(v => g.vertices.some(w => same(v, w)))
      return shared.length === 2 ? [{ on: [i, i + 1 + k], way: normalize3(add3(f.normal, g.normal)) }] : []
    }))
  }
  const corners = []
  faces.forEach((f, i) => f.vertices.forEach(v => {
    const known = corners.find(c => same(c.at, v))
    if (known) known.on.push(i)
    else corners.push({ on: [i], at: v, way: normalize3(v) })
  }))
  return corners.map(c => {
    // On a long die, a corner on its waist is not the lowest when it hangs straight below the middle
    const reach = dot3(c.at, c.way)
    return corners.some(o => dot3(o.at, c.way) > reach + 1e-6)
      ? { ...c, way: normalize3(c.on.map(i => faces[i].normal).reduce(add3)) } : c
  })
}

/**
 * The face, edge or corner of a die that someone is pointing at.
 *
 * @param {Array} faces      every face, as the die is now turned
 * @param {number[]} from    where they look from, and `way` they look
 * @param {function} pixel   size of a screen pixel (mm) at a distance
 * @returns {{ stand, on, points }|null} points: its corners
 */
export function partAt(faces, from, way, pixel) {
  // Where the line of sight enters the die: the last of the planes facing the viewer
  let enter = -Infinity, leave = Infinity, hit = -1
  faces.forEach(({ normal, center }, i) => {
    const speed = dot3(normal, way), gap = dot3(normal, sub3(center, from))
    if (Math.abs(speed) < 1e-9) { if (gap < 0) leave = -Infinity; return }
    const t = gap / speed
    if (speed > 0) leave = Math.min(leave, t)
    else if (t > enter) { enter = t; hit = i }
  })
  if (hit < 0 || enter > leave || enter < 0) return null

  const p = add3(from, scale3(way, enter))
  const { vertices } = faces[hit]
  const apart = (a, b) => Math.hypot(...sub3(a, b))
  const meeting = (...points) => faces.flatMap((f, i) => points.every(q => f.vertices.some(v => same(v, q))) ? [i] : [])
  const sides = vertices.map((a, i) => {
    const b = vertices[(i + 1) % vertices.length], length = apart(a, b), along = normalize3(sub3(b, a))
    const t = Math.max(0, Math.min(length, dot3(sub3(p, a), along)))
    return { a, b, length, off: apart(p, add3(a, scale3(along, t))) }
  })
  const px = pixel(enter)
  // On small faces, always leave room to point at the face itself
  const roomy = Math.min(...sides.map(s => dot3(cross3(faces[hit].normal, normalize3(sub3(s.b, s.a))), sub3(faces[hit].center, s.a))).map(Math.abs))
  const corner = vertices.reduce((best, v) => (apart(v, p) < apart(best, p) ? v : best))
  if (apart(corner, p) < Math.min(16 * px, 0.6 * roomy)) return { stand: 'point', on: meeting(corner), points: [corner] }
  const side = sides.reduce((best, s) => (s.off < best.off ? s : best))
  if (side.off < Math.min(10 * px, 0.35 * roomy)) return { stand: 'edge', on: meeting(side.a, side.b), points: [side.a, side.b] }
  return { stand: 'face', on: [hit], points: vertices }
}

/**
 * Which edge or face to stand a die on so that its highest number is as near
 * the top as it can be, then its lowest as near the bottom.
 *
 * @param {number[][]} values  what the numbers on each face are worth
 * @returns {number[]} the faces that meet there
 */
export function standOn(faces, stand, values) {
  const all = values.flat()
  const height = (n, way) => {
    const on = faces.filter((_, i) => values[i]?.includes(n))
    return on.reduce((sum, f) => sum - dot3(f.normal, way), 0) / (on.length || 1)
  }
  const score = ({ on, way }) => [
    on.filter(i => !values[i]?.length).length, // unnumbered faces are not made to be stood on
    -height(Math.max(...all), way), height(Math.min(...all), way), way[1],
  ]
  let best = null
  for (const part of partsOf(faces, stand)) {
    const s = score(part)
    const k = best ? s.findIndex((x, i) => Math.abs(x - best.s[i]) > 1e-6) : 0
    if (!best || (k >= 0 && s[k] < best.s[k])) best = { s, on: part.on }
  }
  return best && best.on
}

/**
 * Turns a die so that it stands on a point at its full height, or null if it
 * already does. This is how every die starts out.
 */
export function uprightTurn(faces) {
  const corners = partsOf(faces, 'point')
  const tall = corners.map(({ way }) => {
    const along = corners.map(c => dot3(c.at, way))
    return Math.max(...along) - Math.min(...along)
  })
  // Points within a hair of the tallest count too, so that a D10 stands on its tip and not its waist
  const most = Math.max(...tall) * 0.99
  const { way } = corners.filter((_, i) => tall[i] >= most)
    .reduce((best, c) => (c.way[1] < best.way[1] - 1e-6 ? c : best))
  if (way[1] < -1 + 1e-9) return null
  const m = turnBetween(way, DOWN)
  return p => m.map(row => dot3(row, p))
}

/** Rows of the smallest rotation that takes one direction to another */
export function turnBetween(from, to) {
  const c = dot3(from, to)
  if (c > 1 - 1e-12) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
  if (c < -1 + 1e-9) return [[1, 0, 0], [0, -1, 0], [0, 0, -1]] // straight over, towards the viewer
  const [x, y, z] = cross3(from, to)
  const k = 1 / (1 + c)
  return [
    [c + k * x * x, k * x * y - z, k * x * z + y],
    [k * x * y + z, c + k * y * y, k * y * z - x],
    [k * x * z - y, k * y * z + x, c + k * z * z],
  ]
}

const times = (a, b) => a.map(row => [0, 1, 2].map(j => row[0] * b[0][j] + row[1] * b[1][j] + row[2] * b[2][j]))

/** @returns {function|null} turns a point or direction, or null if the die stays as it is */
export function poseTurn(pose, faces) {
  if (!pose) return null
  let m = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
  if (pose.stand && pose.on) {
    const part = partsOf(faces, pose.stand).find(p => pose.on.every(i => p.on.includes(i)))
    if (part) m = turnBetween(part.way, DOWN)
  }
  const [forwards = 0, sideways = 0, round = 0] = (pose.tilt ?? []).map(d => d * Math.PI / 180)
  const [c1, s1, c2, s2, c3, s3] = [forwards, sideways, round].flatMap(a => [Math.cos(a), Math.sin(a)])
  m = times([[c3, 0, s3], [0, 1, 0], [-s3, 0, c3]], m)
  m = times([[1, 0, 0], [0, c1, -s1], [0, s1, c1]], m)
  m = times([[c2, s2, 0], [-s2, c2, 0], [0, 0, 1]], m)
  return p => m.map(row => dot3(row, p))
}

/** Turn a face, or anything else described by the same fields */
export function turnFace(face, turn) {
  const out = { ...face }
  for (const k of ['center', 'normal', 'uBasis', 'vBasis']) if (face[k]) out[k] = turn(face[k])
  if (face.vertices) out.vertices = face.vertices.map(turn)
  return out
}

