import { sub3, add3, scale3, dot3, cross3, normalize3 } from './vectorMath.js'

/**
 * Build a convex solid from the planes of its faces.
 *
 * Describing a die by its planes keeps every face exactly flat, whatever the shape.
 *
 * @param {Array} planes  [{ normal, d, up?, cap? }], solid is where normal·p <= d
 *   up:  direction that text on the face should point towards
 *   cap: true for faces that carry no number (e.g. the points of a crystal)
 * @returns {Array} face descriptors in plane order, with vertices running
 *   anticlockwise seen from outside
 */
export function facesFromPlanes(planes) {
  const size = Math.max(...planes.map(p => p.d))
  const eps = size * 1e-6
  const vertices = []
  for (let i = 0; i < planes.length; i++) {
    for (let j = i + 1; j < planes.length; j++) {
      const axis = cross3(planes[i].normal, planes[j].normal)
      for (let k = j + 1; k < planes.length; k++) {
        const det = dot3(axis, planes[k].normal)
        if (Math.abs(det) < 1e-9) continue
        const p = scale3(add3(add3(
          scale3(cross3(planes[j].normal, planes[k].normal), planes[i].d),
          scale3(cross3(planes[k].normal, planes[i].normal), planes[j].d)),
          scale3(axis, planes[k].d)), 1 / det)
        if (planes.some(q => dot3(q.normal, p) > q.d + eps)) continue
        if (!vertices.some(v => dist(v, p) < eps * 10)) vertices.push(p)
      }
    }
  }

  return planes.map(({ normal, d, up = [0, 1, 0], cap = false }, index) => {
    const own = vertices.filter(v => Math.abs(dot3(normal, v) - d) < eps * 10)
    // Shrinking a die can leave nothing of its narrowest faces
    if (own.length < 3) return { index, cap, normal, vertices: [] }
    const mean = scale3(own.reduce(add3), 1 / own.length)
    let vBasis = sub3(up, scale3(normal, dot3(up, normal)))
    if (Math.hypot(...vBasis) < 1e-3) vBasis = sub3([0, 0, -1], scale3(normal, -normal[2]))
    vBasis = normalize3(vBasis)
    const uBasis = normalize3(cross3(vBasis, normal))
    const angle = v => Math.atan2(dot3(sub3(v, mean), vBasis), dot3(sub3(v, mean), uBasis))
    const ring = [...own].sort((a, b) => angle(a) - angle(b))

    const { center, inradius } = roomiestPoint(ring, mean, uBasis, vBasis)
    return {
      index, cap, vertices: ring, normal, uBasis, vBasis, center, inradius,
      faceRadius: Math.max(...ring.map(v => dist(v, center))),
    }
  })
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/** The point on a face furthest from its edges, which is the best place for a number */
function roomiestPoint(ring, start, uBasis, vBasis) {
  const room = p => Math.min(...ring.map((a, i) => {
    const along = normalize3(sub3(ring[(i + 1) % ring.length], a))
    const toP = sub3(p, a)
    return Math.hypot(...sub3(toP, scale3(along, dot3(toP, along))))
  }))
  let center = start, inradius = room(start)
  for (let step = inradius / 2; step > inradius * 1e-4; step /= 2) {
    for (let moved = true; moved;) {
      moved = false
      for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const p = add3(center, add3(scale3(uBasis, u * step), scale3(vBasis, v * step)))
        const r = room(p)
        if (r > inradius * (1 + 1e-9)) { center = p; inradius = r; moved = true }
      }
    }
  }
  return { center, inradius }
}

/** Volume in mm³ */
export function volumeOf(faces) {
  return faces.reduce((sum, { vertices: v, normal }) => {
    let area = 0
    for (let i = 1; i < v.length - 1; i++) {
      area += dot3(cross3(sub3(v[i], v[0]), sub3(v[i + 1], v[0])), normal) / 2
    }
    return sum + Math.abs(area) * dot3(v[0], normal) / 3 // outlines may run either way round
  }, 0)
}

/** For each face, the one that is on top when the die rests on it. Not always quite parallel. */
export function facingAway(faces) {
  return faces.map(f => faces.reduce((best, g, i) =>
    dot3(f.normal, g.normal) < dot3(f.normal, faces[best].normal) - 1e-9 ? i : best, 0))
}

/** For each face, the index of the parallel face on the far side, or -1 */
export function oppositeFaces(faces) {
  return faces.map(f => faces.findIndex(g => dot3(f.normal, g.normal) < -1 + 1e-6))
}
