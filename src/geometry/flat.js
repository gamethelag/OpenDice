/* Small helpers for shapes drawn flat on a face, as [u, v] points in mm */

export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k]
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1]
export const unit = a => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l] }
export const left = ([x, y]) => [-y, x]
export const turn = ([x, y], angle) => [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)]

/** Each side of an anticlockwise outline: its start, direction, inward normal and length */
export const sidesOf = outline => outline.map((p, i) => {
  const along = add(outline[(i + 1) % outline.length], p, -1)
  const dir = unit(along)
  return { p, dir, inward: left(dir), length: Math.hypot(...along) }
})

/** The outline moved inwards, corner for corner, or null if there is no room */
export function inset(outline, distance) {
  const sides = sidesOf(outline)
  const moved = sides.map((side, i) => {
    const before = sides[(i - 1 + sides.length) % sides.length]
    const bisector = add(side.inward, before.inward)
    return add(side.p, bisector, distance / dot(bisector, side.inward))
  })
  const fits = sidesOf(moved).every((s, i) => dot(s.dir, sides[i].dir) > 0.5 && s.length > 0.2)
  return fits ? moved : null
}
