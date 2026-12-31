import { add, dot, unit, left, turn, sidesOf, inset } from './flat.js'

/*
 * Ornamental borders: vines, laurel, curling waves, Celtic knots, filigree and runes.
 *
 * Each fills a band just inside the edge of a face. All are drawn with strokes
 * that swell and taper. Strokes never touch each other, so each one is a simple
 * solid and the pattern can be carved cleanly.
 *
 * Lengths inside a pattern are fractions of the band width B, so that it keeps
 * its proportions at any size.
 */

const strokeWidth = B => Math.max(0.25, Math.min(0.6, B * 0.24))

/** A stroke along some points. widths: a number, or one for each point. */
function stroke(points, widths, { closed = false, corner } = {}) {
  const n = points.length
  const outer = [], inner = []
  points.forEach((p, i) => {
    const before = closed ? points[(i - 1 + n) % n] : points[Math.max(0, i - 1)]
    const after = closed ? points[(i + 1) % n] : points[Math.min(n - 1, i + 1)]
    const side = left(unit(add(after, before, -1)))
    const half = (Array.isArray(widths) ? widths[i] : widths) / 2
    outer.push(add(p, side, -half))
    inner.push(add(p, side, half))
  })
  return { outer, inner, closed, corner }
}

const steps = n => Array.from({ length: n + 1 }, (_, i) => i / n)

/** A pointed leaf, fullest nearer its base, bending by `bend` times its length */
function leaf(base, dir, length, width, bend = 0, corner) {
  const ts = steps(7)
  return stroke(
    ts.map(t => add(add(base, dir, t * length), left(dir), bend * length * 4 * t * (1 - t))),
    ts.map(t => Math.max(0.08, width * Math.sin(Math.PI * t ** 0.75))), { corner })
}

function berry(centre, r, corner) {
  const xs = [-0.92, -0.6, 0, 0.6, 0.92]
  return stroke(xs.map(x => add(centre, [r, 0], x)), xs.map(x => 2 * r * Math.sqrt(1 - x * x)), { corner })
}

/** The middle line of the band, with its sides and how sharp each corner is */
function middleLine(outline, distance) {
  const line = inset(outline, distance)
  if (!line) return null
  const sides = sidesOf(line)
  const n = sides.length
  return sides.map((side, i) => {
    const before = sides[(i - 1 + n) % n]
    const half = (Math.PI - Math.acos(Math.max(-1, Math.min(1, dot(before.dir, side.dir))))) / 2
    // spread: how fast the two sides move away from the line halfway between them
    return { ...side, half, spread: Math.tan(half), into: unit(add(side.inward, before.inward)) }
  })
}

/** Distance along a side from a corner before there is `room` on its inner side */
const clearOf = (corner, room) => room / corner.spread

/** A tapering line that ends in a curl. Placed by the centre of the curl. */
function curl({ centre, dir, inward }, B, tail, flip) {
  const t = strokeWidth(B)
  const at = (a, b) => add(add(centre, dir, flip ? -a : a), inward, b)
  const R = Math.min(0.37 * B, (B - t) / 2)
  const points = [], widths = []
  const straight = Math.max(2, Math.ceil(tail / (0.3 * B)))
  for (let i = 0; i < straight; i++) {
    points.push(at(-tail * (1 - i / straight), -R))
    widths.push(0.1 + (t - 0.1) * (i / straight))
  }
  for (const s of steps(14)) {
    const angle = -Math.PI / 2 + s * Math.PI * 1.55
    const r = R * (1 - 0.5 * s)
    points.push(at(r * Math.cos(angle), r * Math.sin(angle)))
    widths.push(t * (1 - 0.25 * s))
  }
  return stroke(points, widths)
}

/** Path around the band with rounded corners: at(side + 0..1, sideways offset outwards) */
function roundedPath(corners, radius) {
  const n = corners.length
  const bends = corners.map((c, i) => {
    const shortest = Math.min(c.length, corners[(i - 1 + n) % n].length)
    const r = Math.min(radius, 0.4 * shortest * c.spread)
    return { r, cut: r / c.spread, angle: Math.PI / 2 - c.half } // angle: half the turn
  })
  const lengths = corners.map((c, i) => {
    const a = bends[i], b = bends[(i + 1) % n]
    return a.r * a.angle + (c.length - a.cut - b.cut) + b.r * b.angle
  })
  /** margin: how much room to leave between the path and the line down the middle of a corner */
  const at = (u, offset, margin) => {
    const i = Math.floor(u + 1e-9) % n
    const { p, dir, inward, length, spread } = corners[i]
    const a = bends[i], b = bends[(i + 1) % n]
    const s = Math.max(0, u - Math.floor(u + 1e-9)) * lengths[i]
    const straight = length - a.cut - b.cut
    let point, normal = inward, room
    if (s < a.r * a.angle) {
      const angle = s / a.r - a.angle
      const c = add(add(p, dir, a.cut), inward, a.r)
      normal = turn(inward, angle)
      point = add(c, normal, -a.r)
      room = a.r
    } else if (s > a.r * a.angle + straight) {
      const angle = (s - a.r * a.angle - straight) / b.r
      const c = add(add(p, dir, length - b.cut), inward, b.r)
      normal = turn(inward, angle)
      point = add(c, normal, -b.r)
      room = b.r
    } else {
      const x = a.cut + s - a.r * a.angle
      point = add(p, dir, x)
      room = Math.min(x * spread, (length - x) * corners[(i + 1) % n].spread)
    }
    // Moving inwards near a sharp corner must not cross to the other side
    return add(point, normal, -Math.max(offset, -Math.max(0, room - margin)))
  }
  /** How far in from its corner the path passes */
  const cornerDepth = i => bends[i].r * (1 / Math.sin(corners[i].half) - 1)
  return { at, lengths, cornerDepth }
}

/** An even number of half waves on each side, so that every corner looks the same */
const evenCount = (length, half) => Math.max(2, 2 * Math.round(length / half / 2))

function vine(outline, gap, B) {
  const corners = middleLine(outline, gap + B / 2)
  if (!corners) return []
  const t = strokeWidth(B)
  const A = Math.min(0.27 * B, (B - t) / 2)
  const { at, lengths, cornerDepth } = roundedPath(corners, 0.7 * B)
  const margin = t / 2 + 0.3 * B // room for the leaf in each corner
  const stem = [], leaves = []
  corners.forEach((c, i) => {
    const k = evenCount(lengths[i], 1.35 * B)
    for (let s = 0; s < k * 7; s++) stem.push(at(i + s / (k * 7), A * Math.cos(Math.PI * s / 7), margin))
    // A leaf in the hollow of each bend, swept along the stem
    for (let j = 1; j < k; j++) {
      const inwards = j % 2 === 0
      const x = lengths[i] * j / k
      const next = corners[(i + 1) % corners.length]
      if (inwards && Math.min(x * c.spread, (lengths[i] - x) * next.spread) < 0.75 * B) continue
      const middle = at(i + j / k, inwards ? -0.22 * B : 0.22 * B, 0)
      const dir = turn(unit(add(at(i + (j + 0.1) / k, 0, 0), at(i + (j - 0.1) / k, 0, 0), -1)), inwards ? 0.45 : -0.45)
      leaves.push(leaf(add(middle, dir, -0.31 * B), dir, 0.62 * B, 0.3 * B, inwards ? -0.08 : 0.08))
    }
    // And one growing out of each corner
    const start = Math.max((0.5 * t + 0.32 * B) / Math.sin(c.half) - 0.1 * B, cornerDepth(i) - A + t / 2 + 0.16 * B)
    leaves.push(leaf(add(c.p, c.into, start), c.into, 0.7 * B, 0.34 * B, 0, i))
  })
  return [stroke(stem, t, { closed: true }), ...leaves]
}

function laurel(outline, gap, B) {
  const corners = middleLine(outline, gap + B / 2)
  if (!corners) return []
  const tilt = 0.6
  const strips = []
  corners.forEach((c, i) => {
    const next = corners[(i + 1) % corners.length]
    const middle = c.length / 2
    strips.push(berry(c.p, 0.17 * B, i))
    let paired = false
    // Two sprays, each growing from a corner towards the middle of the side
    for (const [corner, from, way] of [[c, 0, 1], [next, c.length, -1]]) {
      const start = Math.max(0.42 * B, clearOf(corner, 0.62 * B) - 0.3 * B)
      const room = middle - 0.24 * B - start
      const count = Math.floor((room - 0.6 * B) / (0.78 * B)) + 1
      if (room < 0.6 * B) continue
      paired = true
      const pitch = count > 1 ? (room - 0.6 * B) / (count - 1) : 0
      for (let k = 0; k < count; k++) {
        const base = add(c.p, c.dir, from + way * (start + k * pitch))
        for (const side of [1, -1]) {
          const dir = turn([c.dir[0] * way, c.dir[1] * way], side * tilt)
          strips.push(leaf(add(base, left(c.dir), side * way * 0.12 * B), dir, 0.64 * B, 0.27 * B, side * -0.06))
        }
      }
    }
    if (paired || c.length > B) strips.push(berry(add(c.p, c.dir, middle), 0.15 * B))
  })
  return strips
}

function waves(outline, gap, B) {
  const corners = middleLine(outline, gap + B / 2)
  if (!corners) return []
  const strips = []
  corners.forEach((c, i) => {
    const next = corners[(i + 1) % corners.length]
    strips.push(berry(c.p, 0.2 * B, i))
    const start = Math.max(0.45 * B, clearOf(c, 0.6 * B) - 0.6 * B)
    const end = c.length - Math.max(0.42 * B, clearOf(next, 0.6 * B) - 0.3 * B)
    const pitch = 1.3 * B
    const count = Math.floor((end - start) / pitch)
    if (count < 1) return
    const spacing = (end - start) / count
    for (let k = 0; k < count; k++) {
      const x = start + (k + 1) * spacing - 0.5 * B
      strips.push(curl({ centre: add(c.p, c.dir, x), dir: c.dir, inward: c.inward }, B, spacing - 0.62 * B, false))
    }
  })
  return strips
}

function knot(outline, gap, B) {
  const corners = middleLine(outline, gap + B / 2)
  if (!corners) return []
  const t = strokeWidth(B)
  const A = (B - t) / 2
  const { at, lengths } = roundedPath(corners, 0.8 * B)
  const n = corners.length
  const counts = lengths.map(l => evenCount(l, 1.3 * B))
  // Tighter bends than this would run into each other
  if (lengths.some((l, i) => l / counts[i] < 1.1 * B)) return []
  const swing = u => {
    const i = Math.floor(u + 1e-9) % n
    return A * Math.cos(Math.PI * counts[i] * (u - Math.floor(u + 1e-9)))
  }
  // Two strands cross between every bend, taking turns to pass underneath
  const crossings = counts.flatMap((k, i) => Array.from({ length: k }, (_, j) => {
    const half = lengths[i] / k
    const slope = Math.atan(A * Math.PI / half)
    return { u: i + (j + 0.5) / k, gap: (t / 2 + Math.max(0.15, 0.13 * B) + t / 2 / Math.abs(Math.tan(2 * slope))) / Math.sin(2 * slope) * Math.cos(slope) / lengths[i] }
  }))
  return [1, -1].flatMap(strand => {
    const under = crossings.filter((_, j) => j % 2 === (strand > 0 ? 1 : 0))
    return under.map((from, j) => {
      const to = under[(j + 1) % under.length]
      const a = from.u + from.gap
      const b = (to.u <= from.u ? to.u + n : to.u) - to.gap
      // Sample each side in proportion, as the piece may run round a corner
      const points = steps(20).map(s => { const u = a + (b - a) * s; return at(u, strand * swing(u), t * 0.65) })
      return stroke(points, t)
    })
  })
}

function filigree(outline, gap, B) {
  const corners = middleLine(outline, gap + B / 2)
  if (!corners) return []
  let scrolls = 0
  const t = strokeWidth(B)
  const strips = []
  corners.forEach((c, i) => {
    const before = corners[(i - 1 + corners.length) % corners.length]
    strips.push(leaf(add(c.p, c.into, -0.05 * B), c.into, 1.15 * B, 0.36 * B, 0, i))
    // A scroll along both sides of the corner, each the mirror image of the other
    for (const [side, from, flip] of [[c, 0, false], [before, before.length, true]]) {
      const way = flip ? -1 : 1
      const first = Math.max(0.42 * B, clearOf(c, 0.3 * B + t))
      const least = Math.max(first + 0.5 * B, clearOf(c, 0.72 * B))
      const reach = Math.min(side.length / 2 - 0.62 * B, Math.max(least, first + Math.min(2 * B, side.length * 0.22)))
      if (reach < least) continue
      const centre = add(side.p, side.dir, from + way * reach)
      strips.push(curl({ centre, dir: side.dir, inward: side.inward }, B, reach - first, flip))
      scrolls++
      // A small leaf trails off towards the middle of the side
      const spare = side.length / 2 - 0.12 * B - (reach + 0.62 * B)
      if (spare > 0.45 * B) {
        const dir = [side.dir[0] * way, side.dir[1] * way]
        const base = add(add(centre, dir, 0.62 * B), side.inward, -0.24 * B)
        strips.push(leaf(base, dir, Math.min(spare, 1.4 * B), 0.24 * B, flip ? -0.08 : 0.08))
      }
    }
  })
  return scrolls ? strips : [] // the corners look lost on their own
}

/*
 * Runes of the Elder Futhark, as strokes on a grid one high. They spell "pure
 * luck", with one rune for the ck, as runes go by sound. Perthro, the p, is
 * often thought to mean a dice cup.
 *
 * If you change the words, keep to runes that can be cut without strokes meeting,
 * and avoid those that extremist groups use (such as sowilo, othala, tiwaz and algiz).
 */
const P = [[0.84, 1], [0.42, 0.75], [0, 1], [0, 0], [0.42, 0.25], [0.84, 0]]
const U = [[0, 0], [0, 1], [0.6, 0.66], [0.6, 0]]
const R = [[0, 0], [0, 1], [0.76, 0.76], [0.45, 0.48], [0.78, 0]]
const E = [[0, 0], [0, 1], [0.36, 0.62], [0.72, 1], [0.72, 0]]
const L = [[0, 0], [0, 1], [0.5, 0.62]]
const K = [[0.46, 0.96], [0, 0.5], [0.46, 0.04]]
const WORDS = [P, U, R, E, null, L, U, K, null] // null: the dot between words

/** Straight cuts that keep their width round corners */
function chisel(points, t) {
  const outer = [], inner = []
  points.forEach((p, i) => {
    const before = i ? unit(add(p, points[i - 1], -1)) : null
    const after = i < points.length - 1 ? unit(add(points[i + 1], p, -1)) : null
    const side = left(unit(add(before ?? after, after ?? before)))
    const reach = t / 2 / Math.max(0.6, dot(side, left(before ?? after)))
    outer.push(add(p, side, -reach))
    inner.push(add(p, side, reach))
  })
  return { outer, inner, closed: false }
}

/** A diamond, pointing along `up` */
const diamond = (centre, up, r, corner) => ({
  outer: [add(centre, up, -r), add(centre, left(up), -r * 0.8)], inner: [add(centre, left(up), r * 0.8), add(centre, up, r)], closed: false, corner,
})

/** A rune, or the dot between words, filling a height from 0 to B and starting at x = 0 */
function rune(points, B, t) {
  if (!points) {
    const r = Math.max(0.15, 0.12 * B)
    return { width: 1.6 * r, strip: diamond([0.8 * r, B / 2], [0, 1], r) }
  }
  let scale = B - t, strip, low, high
  for (let i = 0; i < 4; i++) {
    strip = chisel(points.map(([x, y]) => [x * scale, y * scale]), t)
    const ys = [...strip.outer, ...strip.inner].map(p => p[1])
    low = Math.min(...ys)
    high = Math.max(...ys)
    if (high - low > B) scale -= high - low - B
  }
  const xs = [...strip.outer, ...strip.inner].map(p => p[0])
  const from = Math.min(...xs)
  const move = p => [p[0] - from, p[1] - (low + high) / 2 + B / 2]
  return { width: Math.max(...xs) - from, strip: { ...strip, outer: strip.outer.map(move), inner: strip.inner.map(move) } }
}

/** The words cut as small as this, thinner if the strokes would otherwise run together */
function wordsAt(B) {
  for (let t = Math.max(0.25, Math.min(0.5, 0.19 * B)); t > 0.1; t *= 0.88) {
    const runes = WORDS.map(points => rune(points, B, t))
    if (!runes.some(r => tangled([r.strip]))) return runes
  }
  return null
}

function runic(outline, gap, B) {
  const corners = middleLine(outline, gap + B / 2)
  const words = corners && wordsAt(B)
  if (!words) return []
  const least = Math.max(0.3, 0.2 * B) // between runes
  const clear = corner => Math.max(0.3 * B + least, clearOf(corner, 0.5 * B) + least / 2)
  const sides = corners.map((c, i) => ({ start: clear(c), room: c.length - clear(c) - clear(corners[(i + 1) % corners.length]) }))

  // As many as fit along each side, reading on from one to the next
  const most = sides.map(() => Infinity)
  const layOut = () => {
    let next = 0
    return sides.map(({ room }, i) => {
      const runes = []
      let used = -least
      while (runes.length < most[i] && used + least + words[next % words.length].width <= room) {
        used += least + words[next % words.length].width
        runes.push(words[next++ % words.length])
      }
      return { runes, used }
    })
  }
  let lines = layOut()
  const count = () => lines.reduce((sum, l) => sum + l.runes.length, 0)
  // Then fewer, taken from the fullest sides, until the words come out whole. The last dot isn't needed.
  const whole = () => [0, words.length - 1].includes(count() % words.length)
  const full = lines
  while (count() >= words.length - 1 && !whole()) {
    const crowded = lines.map((l, i) => (l.runes.length ? l.used / sides[i].room : -1))
    const i = crowded.indexOf(Math.max(...crowded))
    most[i] = lines[i].runes.length - 1
    lines = layOut()
  }
  if (count() < words.length - 1) lines = full // no room for all of it
  if (!count()) return []

  return corners.flatMap((c, i) => {
    const { runes, used } = lines[i]
    // Spread out, with their feet to the edge of the face
    const spare = (sides[i].room - used) / (runes.length + 1)
    let x = sides[i].start + spare
    return [diamond(c.p, c.into, 0.3 * B, i), ...runes.map(({ width, strip }) => {
      const at = x
      const place = ([a, b]) => add(add(c.p, c.dir, at + a), c.inward, b - B / 2)
      x += width + least + spare
      return { ...strip, outer: strip.outer.map(place), inner: strip.inner.map(place) }
    })]
  })
}

const APART = 0.05 // least gap between strokes (mm)

const side = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
const cross = (a, b, c, d) => side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0

/** The edge of a stroke, as pairs of points */
function edgesOf({ outer, inner, closed }) {
  const loops = closed ? [outer, inner] : [[...outer, ...[...inner].reverse()]]
  return loops.flatMap(l => l.map((p, i) => [p, l[(i + 1) % l.length]]))
}

/** Does a stroke turn so tightly that its inner edge runs backwards? */
function folded({ outer, inner, closed }) {
  const n = outer.length
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const j = (i + 1) % n
    const [a, b, c, d] = [outer[i], outer[j], inner[j], inner[i]]
    if (Math.min(side(a, b, c), side(b, c, d), side(c, d, a), side(d, a, b)) < -0.001) return true
  }
  return false
}

/** Do any strokes touch each other, or fold back onto themselves? */
function tangled(strips) {
  if (strips.some(folded)) return true
  const shapes = strips.map(({ outer, inner, closed }) => {
    const points = [...outer, ...inner]
    const xs = points.map(p => p[0]), ys = points.map(p => p[1])
    return { outer, inner, closed, points, edges: edgesOf({ outer, inner, closed }), box: [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)] }
  })
  const near = (p, q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 < APART ** 2
  for (let i = 0; i < shapes.length; i++) {
    const a = shapes[i]
    for (let j = i + 1; j < shapes.length; j++) {
      const b = shapes[j]
      if (a.box[0] > b.box[1] + APART || b.box[0] > a.box[1] + APART || a.box[2] > b.box[3] + APART || b.box[2] > a.box[3] + APART) continue
      if (a.points.some(p => b.points.some(q => near(p, q)))) return true
      if (a.edges.some(([p, q]) => b.edges.some(([r, t]) => cross(p, q, r, t)))) return true
    }
    if (a.edges.some(([p, q], k) => a.edges.some(([r, t], m) => m > k && cross(p, q, r, t)))) return true
  }
  return false
}

/** Draw a pattern as large as it can be on a face, up to a given width */
const largest = draw => (outline, gap, width) => {
  for (const k of [1, 0.9, 0.8, 0.72, 0.64, 0.57, 0.5, 0.44]) {
    const strips = draw(outline, gap, width * k)
    if (strips.length && !tangled(strips)) return strips
  }
  return []
}

export const ORNATE = Object.fromEntries(Object.entries({ vine, laurel, waves, knot, filigree, runic })
  .map(([style, draw]) => [style, largest(draw)]))
