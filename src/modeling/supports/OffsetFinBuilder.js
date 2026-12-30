import * as jscad from '@jscad/modeling'
import { sub3, add3, scale3, dot3, cross3, normalize3 } from '../../geometry/vectorMath.js'
import { loft } from './loft.js'

const { geom3, poly3 } = jscad.geometries

const FLARE_LENGTH = 1.5  // height over which a fin thins down to its contact edge (mm)
const NOTCH = 0.4         // how far the gaps of a perforated fin stay below the face (mm)
const MIN_LENGTH = 1      // shorter fins are left out (mm)

/**
 * Plan offset fins: walls that run parallel to each edge of the die's shallow
 * undersides, set in from the edge, and drop vertically to the raft.
 *
 * Fins stop short of the corners. If they met they would form a sealed cup,
 * trapping resin and adding suction on every layer.
 *
 * @returns {Array} [{ a, b, across, slope }] a and b are the contact line ends,
 *   across is the horizontal direction through the wall, slope the face's rise along it
 */
export function planOffsetFins(faceDescriptors, { offset, cornerGap }, overhangAngle) {
  const minDown = Math.cos(overhangAngle * Math.PI / 180) - 1e-6
  const fins = []
  for (const { vertices, normal, borderReach } of faceDescriptors) {
    if (-normal[1] < minDown || vertices.length < 3) continue
    // Stand on the plain face inside a border, not in its groove
    const setIn = borderReach ? Math.max(offset, borderReach + 0.3) : offset

    // Move each corner inwards so that both of its edges shift by `setIn`
    const n = vertices.length
    const inset = vertices.map((v, i) => {
      const d1 = normalize3(sub3(vertices[(i + 1) % n], v))
      const d2 = normalize3(sub3(vertices[(i - 1 + n) % n], v))
      const sin = Math.sqrt(Math.max(1e-6, 1 - dot3(d1, d2) ** 2))
      return add3(v, scale3(add3(d1, d2), setIn / sin))
    })

    const middle = scale3(vertices.reduce(add3), 1 / n)
    const sides = vertices.map((p, i) => {
      const inward = normalize3(cross3(normal, sub3(vertices[(i + 1) % n], p)))
      return { p, inward: dot3(sub3(middle, p), inward) < 0 ? scale3(inward, -1) : inward }
    })

    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n
      const along = normalize3(sub3(vertices[j], vertices[i]))
      // Where sides are short, one further round the face can cut the fin off sooner
      let from = 0, to = dot3(sub3(inset[j], inset[i]), along)
      for (const { p, inward } of sides) {
        const room = dot3(sub3(inset[i], p), inward) - setIn * 0.99
        const gain = dot3(along, inward)
        if (gain > 1e-6) from = Math.max(from, -room / gain)
        else if (gain < -1e-6) to = Math.min(to, -room / gain)
        else if (room < 0) to = -Infinity
      }
      const a = add3(inset[i], scale3(along, from + cornerGap / 2))
      const b = add3(inset[i], scale3(along, to - cornerGap / 2))
      if (dot3(sub3(b, a), along) < MIN_LENGTH) continue

      const flat = Math.hypot(along[0], along[2])
      const across = [-along[2] / flat, 0, along[0] / flat]
      const slope = -(normal[0] * across[0] + normal[2] * across[2]) / normal[1]
      fins.push({ a, b, across, slope, steep: -1 / normal[1] })
    }
  }
  return fins
}

/**
 * Where the teeth of a perforated fin start and end, as fractions of its length.
 * There is always one at each end, as that is where the fin starts to hold the face.
 */
export function finTeeth(length, { perforated, toothWidth, gapWidth }) {
  const count = Math.round((length + gapWidth) / (toothWidth + gapWidth))
  if (!perforated || count < 2) return [[0, 1]]
  const total = count * toothWidth + (count - 1) * gapWidth // then stretched or squeezed to fit
  return Array.from({ length: count }, (_, i) => {
    const start = i * (toothWidth + gapWidth)
    return [start / total, (start + toothWidth) / total]
  })
}

/** Points along the parts of a fin that touch the die, [x, y, z] every `step` mm */
export function finContacts({ a, b }, settings, step) {
  const length = Math.hypot(...sub3(b, a))
  return finTeeth(length, settings).flatMap(([from, to]) => {
    const n = Math.max(1, Math.round((to - from) * length / step))
    return Array.from({ length: n + 1 }, (_, i) => add3(a, scale3(sub3(b, a), from + (to - from) * i / n)))
  })
}

/** Build one fin, from the raft (or build plate) up to just inside the die face */
export function buildOffsetFin({ a, b, across, slope, steep }, settings, { raftTop, raftBottom }) {
  const { thickness, contactThickness } = settings
  const contact = Math.min(contactThickness, thickness)
  // Sink in far enough that both sides of the contact edge meet a sloping face
  const sink = Math.min(2, 0.05 + 0.05 * steep + (contact / 2) * Math.abs(slope))
  const teeth = finTeeth(Math.hypot(...sub3(b, a)), settings)
  /** Width of the fin this far below the face: it tapers all the way up, gaps or not */
  const widthAt = depth => contact + (thickness - contact) * Math.min(1, Math.max(0, depth) / FLARE_LENGTH)
  // Gaps are cut deep enough that the uphill side of the fin clears the face too
  let notch = 0
  if (teeth.length > 1) {
    const clear = Math.max(NOTCH, 0.2 * steep)
    for (let i = 0; i < 30; i++) notch = Math.min(3, clear + (widthAt(notch) / 2) * Math.abs(slope))
  }

  /** Four corners across the fin, from one point along it to another. The height is relative to the die, or fixed. */
  const ring = (width, from, to, { above, y }) => {
    const w = scale3(across, width / 2)
    const at = t => [0, 1, 2].map(k => a[k] + (b[k] - a[k]) * t)
    const [p, q] = [at(from), at(to)]
    const [yP, yQ] = y === undefined ? [p[1] + above, q[1] + above] : [y, y]
    return [
      [p[0] - w[0], yP, p[2] - w[2]],
      [q[0] - w[0], yQ, q[2] - w[2]],
      [q[0] + w[0], yQ, q[2] + w[2]],
      [p[0] + w[0], yP, p[2] + w[2]],
    ]
  }
  const inRaft = { y: (raftTop + raftBottom) / 2 } // the plate itself when there is no raft
  /** The fin's rings between two depths, over part of its length */
  const rings = (from, to, deepest, highest) => [deepest, FLARE_LENGTH, 0, highest]
    .filter((depth, i) => i === 0 || i === 3 || (depth < deepest - 1e-6 && depth > highest + 1e-6))
    .flatMap(depth => ring(widthAt(depth), from, to, { above: -depth }))

  const foot = ring(thickness, 0, 1, inRaft)
  if (teeth.length === 1) return loft([...foot, ...rings(0, 1, FLARE_LENGTH, -sink)], 4)

  const wall = [...foot, ...(notch < FLARE_LENGTH ? rings(0, 1, FLARE_LENGTH, notch) : ring(thickness, 0, 1, { above: -notch }))]
  // One closed shape: the wall without its top, the teeth without their bottoms,
  // and a floor in each gap
  const quad = (r, [i, j, k, l]) => [poly3.create([r[i], r[j], r[k]]), poly3.create([r[i], r[k], r[l]])]
  const isTop = poly => poly3.toPoints(poly).every(v => wall.slice(-4).some(w => v.every((x, k) => Math.abs(x - w[k]) < 1e-9)))
  const polygons = geom3.toPolygons(loft(wall, 4)).filter(poly => !isTop(poly))
  teeth.forEach(([from, to], i) => {
    const r = rings(from, to, notch, -sink)
    for (let k = 0; k < r.length - 4; k++) {
      const next = k % 4 === 3 ? k - 3 : k + 1
      polygons.push(...quad(r, [k, k + 4, next + 4, next]))
    }
    polygons.push(...quad(r.slice(-4), [3, 2, 1, 0]))
    if (teeth[i + 1]) polygons.push(...quad(ring(widthAt(notch), to, teeth[i + 1][0], { above: -notch }), [3, 2, 1, 0]))
  })
  return geom3.create(polygons)
}
