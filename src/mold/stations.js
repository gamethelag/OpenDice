/*
 * Going round a mold. Its inside is a circle of some radius, or a rectangle whose corners have that radius, with straight
 * parts between them. `flat` is half the length of those along x and z, so a circle has [0, 0]. Whatever is a distance out
 * from the inside is that much further from it all the way round, on either shape.
 *
 * A station is a place to draw a section: { angle: the way out from there, shift: where the corner is centered }, and on a
 * straight part also { side: 0 to 3 for +x, +z, -x and -z, along: how far from the middle of that side }.
 */

const CORNER = 18 // steps round each corner

/** The point `r` out and `y` up at a station, and `on` further round (mm) */
export function at([r, y, on = 0], { angle, shift: [x, z] = [0, 0], side }) {
  if (side === undefined) return [x + r * Math.cos(angle + on / r), y, z + r * Math.sin(angle + on / r)]
  const [c, s] = WAYS[side]
  return [x + r * c - on * s, y, z + r * s + on * c]
}
const WAYS = [[1, 0], [0, 1], [-1, 0], [0, -1]]

/** Half the length of a side */
export const sideHalf = ([x, z], side) => (side % 2 ? x : z)

export function onSide(flat, side, along) {
  const [c, s] = WAYS[side]
  return { angle: side * Math.PI / 2, side, along, shift: [c * flat[0] - s * along, s * flat[1] + c * along] }
}

/**
 * All the way round a rectangle, or the half of it with z above 0, from the middle of the +x side.
 * @param {number[][]} extra  for each side, more places to stop at along it
 */
export function roundRectangle(flat, extra = [], isHalf = false) {
  return (isHalf ? [0, 1, 2] : [0, 1, 2, 3]).flatMap(side => {
    const half = sideHalf(flat, side)
    const [from, to] = [isHalf && side === 0 ? 0 : -half, isHalf && side === 2 ? 0 : half]
    const stops = [...new Set([from, ...(extra[side] ?? []).filter(v => v > from + 1e-6 && v < to - 1e-6), to])].sort((a, b) => a - b)
    const last = onSide(flat, side, half)
    const corner = isHalf && side === 2 ? [] : Array.from({ length: CORNER - 1 }, (_, i) => ({ angle: (side + (i + 1) / CORNER) * Math.PI / 2, shift: last.shift }))
    return [...stops.map(along => onSide(flat, side, along)), ...corner]
  })
}

/** How far a point is from the lines or point that the corners are centered on: the radius it is at */
export const outAt = ([fx, fz], x, z) => Math.hypot(Math.max(0, Math.abs(x) - fx), Math.max(0, Math.abs(z) - fz))

/** The area within a radius */
export const areaWithin = ([fx, fz], r) => 4 * fx * fz + 4 * r * (fx + fz) + Math.PI * r * r
