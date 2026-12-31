import { add3, sub3, scale3, dot3, cross3, normalize3 } from './vectorMath.js'
import { facesFromPlanes } from './convexDie.js'

/*
 * Rounded dice. A die stores { style, amount }, or null for sharp.
 *   edges    every edge and corner is a curve of radius `amount` (mm)
 *   corners  a ball shape trims `amount` (mm) off the furthest corners, like casino dice
 *
 * The flat part of each face stays exactly where it was, so sizes across the
 * faces, and the depth of the numbers, don't change.
 */

const FLATNESS = 0.01 // furthest that facets may fall short of the true curve (mm)
const key = v => v.map(x => Math.round(x * 1e4) || 0).join()

const planesOf = faces => faces.map(f => ({ normal: f.normal, d: dot3(f.normal, f.center) }))
const reachOf = faces => Math.max(...faces.flatMap(f => f.vertices.map(v => Math.hypot(...v))))

/** Most rounding that leaves a good flat area for the numbers (mm) */
export function mostRounding(faces, numbered, style) {
  const planes = planesOf(faces)
  const near = Math.min(...planes.map(p => p.d))
  if (style === 'edges') {
    // On a coin the nearest faces are the big flat ones, which hardly shrink
    const coin = faces.length > 2 && numbered.length === 2
    return Math.floor(near * (coin ? 0.8 : 0.3) * 10) / 10
  }
  const least = Math.max(...numbered.map(f => {
    const d = dot3(f.normal, f.center)
    const foot = scale3(f.normal, d)
    const n = f.vertices.length
    const inradius = Math.min(...f.vertices.map((a, i) => {
      const along = normalize3(sub3(f.vertices[(i + 1) % n], a))
      const to = sub3(f.center, a)
      return Math.hypot(...sub3(to, scale3(along, dot3(to, along))))
    }))
    return Math.hypot(d, Math.hypot(...sub3(f.center, foot)) + inradius * 0.85)
  }))
  return Math.max(0, Math.floor((reachOf(faces) - least) * 10) / 10)
}

/**
 * @param {Array} faces  every face of the sharp die
 * @returns {{ flats: Array, facets: Array, outlines: Array }} what is left flat on each
 *   face, and polygons for the curves between them, which together are closed. The
 *   outlines are of the flat parts too, but tidy enough for a border to follow.
 */
export function roundDie(faces, { style, amount }) {
  return style === 'corners' ? trimCorners(faces, reachOf(faces) - amount) : roundEdges(faces, amount)
}

const slerp = (a, b, t) => {
  const angle = Math.acos(Math.max(-1, Math.min(1, dot3(a, b))))
  if (angle < 1e-9) return a
  return normalize3(add3(scale3(a, Math.sin((1 - t) * angle)), scale3(b, Math.sin(t * angle))))
}

function roundEdges(faces, r) {
  // Shrink the die by r, then grow it back as a ball would, rolled around it
  const inner = facesFromPlanes(planesOf(faces).map(p => ({ ...p, d: p.d - r })))
  const step = 2 * Math.acos(1 - Math.min(0.5, FLATNESS / r))
  const facets = []
  const out = (v, way) => add3(v, scale3(way, r))

  const edges = new Map() // "from>to" -> face
  inner.forEach((f, i) => f.vertices.forEach((v, k) => edges.set(`${key(v)}>${key(f.vertices[(k + 1) % f.vertices.length])}`, i)))
  const arcs = new Map()
  /** Directions from face i to face j. The same points are used by everything that meets there. */
  const arc = (i, j) => {
    if (i > j) return [...arc(j, i)].reverse()
    const k = `${i},${j}`
    if (!arcs.has(k)) {
      const [a, b] = [inner[i].normal, inner[j].normal]
      const n = Math.max(2, Math.ceil(Math.acos(Math.max(-1, Math.min(1, dot3(a, b)))) / step))
      arcs.set(k, Array.from({ length: n + 1 }, (_, s) => s === 0 ? a : s === n ? b : slerp(a, b, s / n)))
    }
    return arcs.get(k)
  }

  const corners = new Map()
  inner.forEach((f, i) => f.vertices.forEach((a, k) => {
    const b = f.vertices[(k + 1) % f.vertices.length]
    const j = edges.get(`${key(b)}>${key(a)}`)
    if (!corners.has(key(a))) corners.set(key(a), { at: a, before: new Map() })
    corners.get(key(a)).before.set(j, i) // going round the corner anticlockwise, i follows j
    if (i > j) return
    const ways = arc(i, j)
    for (let s = 0; s < ways.length - 1; s++) {
      facets.push([out(b, ways[s]), out(a, ways[s]), out(a, ways[s + 1]), out(b, ways[s + 1])])
    }
  }))

  for (const { at, before } of corners.values()) {
    const [first] = before.keys()
    const rim = []
    let face = first
    do {
      const next = before.get(face)
      rim.push(...arc(face, next).slice(0, -1))
      face = next
    } while (face !== first)
    const middle = normalize3(rim.reduce(add3))
    const widest = Math.max(...rim.map(w => Math.acos(Math.min(1, dot3(w, middle)))))
    const rings = Math.max(1, Math.ceil(widest / step))
    const ring = t => rim.map(w => t === rings ? w : slerp(middle, w, t / rings))
    let last = ring(1)
    last.forEach((w, k) => facets.push([out(at, middle), out(at, w), out(at, last[(k + 1) % last.length])]))
    for (let t = 2; t <= rings; t++) {
      const now = ring(t)
      now.forEach((w, k) => {
        const n = (k + 1) % now.length
        facets.push([out(at, last[k]), out(at, w), out(at, now[n])], [out(at, last[k]), out(at, now[n]), out(at, last[n])])
      })
      last = now
    }
  }
  const flats = inner.map(f => f.vertices.map(v => out(v, f.normal)))
  return { flats, facets, outlines: flats }
}

/** Points all over a ball, as triangles split evenly from an icosahedron */
function ballFacets(radius) {
  const p = (1 + Math.sqrt(5)) / 2
  const v = [[-1, p, 0], [1, p, 0], [-1, -p, 0], [1, -p, 0], [0, -1, p], [0, 1, p], [0, -1, -p], [0, 1, -p], [p, 0, -1], [p, 0, 1], [-p, 0, -1], [-p, 0, 1]].map(normalize3)
  let list = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]]
    .map(t => t.map(i => v[i]))
  for (let i = 0; i < (radius > 12 ? 4 : 3); i++) {
    list = list.flatMap(([a, b, c]) => {
      const [ab, bc, ca] = [[a, b], [b, c], [c, a]].map(([m, n]) => normalize3(add3(m, n)))
      return [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]]
    })
  }
  return list.map(t => t.map(q => scale3(q, radius)))
}

/** The part of a flat polygon on the inner side of a plane, with new points kept exactly on it */
function clip(points, normal, d) {
  const side = points.map(p => { const s = dot3(p, normal) - d; return Math.abs(s) < 1e-7 ? 0 : s })
  const kept = []
  points.forEach((p, i) => {
    const j = (i + 1) % points.length
    if (side[i] <= 0) kept.push(p)
    if (side[i] * side[j] < 0) {
      // Always work from the same end, so that neighbours get exactly the same point
      const [a, b, sa, sb] = side[i] < 0 ? [p, points[j], side[i], side[j]] : [points[j], p, side[j], side[i]]
      kept.push(add3(a, scale3(sub3(b, a), sa / (sa - sb))))
    }
  })
  return kept.length >= 3 ? kept : null
}

function trimCorners(faces, radius) {
  const planes = planesOf(faces)
  // Clip the ball's surface to the die, then see what that leaves of each face
  const facets = []
  for (const triangle of ballFacets(radius)) {
    let piece = triangle
    for (const { normal, d } of planes) {
      if (!piece) break
      if (piece.some(p => dot3(p, normal) > d + 1e-7)) piece = clip(piece, normal, d)
    }
    if (piece && Math.hypot(...cross3(sub3(piece[1], piece[0]), sub3(piece[2], piece[0]))) > 1e-9) facets.push(piece)
  }
  const flats = faces.map((f, i) => {
    const { normal, d } = planes[i]
    if (d >= radius) return []
    const ring = []
    const put = p => { if (!ring.some(q => Math.hypot(...sub3(p, q)) < 1e-5)) ring.push(p) }
    for (const v of f.vertices) if (Math.hypot(...v) <= radius) put(v)
    for (const piece of facets) for (const p of piece) if (Math.abs(dot3(p, normal) - d) < 1e-6) put(p)
    if (ring.length < 3) return []
    const mean = scale3(ring.reduce(add3), 1 / ring.length)
    const u = normalize3(sub3(ring[0], mean)), w = cross3(normal, u)
    const angle = p => Math.atan2(dot3(sub3(p, mean), w), dot3(sub3(p, mean), u))
    return ring.sort((a, b) => angle(a) - angle(b))
  })
  return { flats, facets, outlines: faces.map((f, i) => trimmedOutline(f, planes[i].d, radius)) }
}

/** A face with everything outside the ball cut off, its round parts drawn with a few even sides */
function trimmedOutline({ vertices, normal, center }, d, radius) {
  if (d >= radius) return []
  const foot = scale3(normal, d), r = Math.sqrt(radius ** 2 - d ** 2) * 0.998
  const u = normalize3(sub3(vertices[0], center)), w = cross3(normal, u)
  const flat = vertices.map(v => { const p = sub3(v, foot); return [dot3(p, u), dot3(p, w)] })
  const area = flat.reduce((sum, [x, y], i) => { const [a, b] = flat[(i + 1) % flat.length]; return sum + x * b - a * y }, 0)
  if (area < 0) flat.reverse()

  // Follow the sides, noting where they leave the circle and come back
  const points = []
  flat.forEach(([x, y], i) => {
    const [x2, y2] = flat[(i + 1) % flat.length]
    const [dx, dy] = [x2 - x, y2 - y]
    const a = dx * dx + dy * dy, b = x * dx + y * dy, c = x * x + y * y - r * r
    if (c <= 0) points.push({ p: [x, y] })
    const root = b * b - a * c
    if (root <= 0) return
    const [t1, t2] = [(-b - Math.sqrt(root)) / a, (-b + Math.sqrt(root)) / a]
    if (t1 > 0 && t1 < 1) points.push({ p: [x + dx * t1, y + dy * t1] })
    if (t2 > 0 && t2 < 1) points.push({ p: [x + dx * t2, y + dy * t2], leaves: true })
  })
  const round = (from, sweep) => {
    const n = Math.max(1, Math.round(sweep / (Math.PI / 10)))
    return Array.from({ length: n - 1 }, (_, k) => { const t = from + sweep * (k + 1) / n; return [r * Math.cos(t), r * Math.sin(t)] })
  }
  const ring = !points.length
    ? Array.from({ length: 20 }, (_, k) => [r * Math.cos(k * Math.PI / 10), r * Math.sin(k * Math.PI / 10)])
    : points.flatMap(({ p, leaves }, i) => {
      if (!leaves) return [p]
      const q = points[(i + 1) % points.length].p
      const from = Math.atan2(p[1], p[0])
      return [p, ...round(from, (Math.atan2(q[1], q[0]) - from + 4 * Math.PI) % (2 * Math.PI))]
    })
  // Very short sides are no use to a border
  const tidy = ring.filter((p, i) => { const q = ring[(i + 1) % ring.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.3 })
  return tidy.map(([x, y]) => add3(foot, add3(scale3(u, x), scale3(w, y))))
}
