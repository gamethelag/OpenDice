/*
 * Fitting flat, convex outlines into as small a circle as possible, a set
 * distance apart. They are pushed out of each other's way while the circle
 * closes in, from a few different starts. Always gives the same answer.
 *
 * Silicone gives least in the middle of a mold, so what is hardest to pull out
 * is kept away from there, even if the circle has to be slightly larger.
 */

const NEAR = 0.01 // how exactly things are kept apart (mm)

const middleOf = outline => {
  const span = k => [Math.min(...outline.map(p => p[k])), Math.max(...outline.map(p => p[k]))]
  return [0, 1].map(k => { const [a, b] = span(k); return (a + b) / 2 })
}

/** How far apart two outlines are along the direction that separates them best, as { gap, way } with `way` from a to b */
function between(a, at, b, bt) {
  let best = { gap: -Infinity, way: [1, 0] }
  const apart = [bt[0] - at[0], bt[1] - at[1]]
  const test = (x, z) => {
    const l = Math.hypot(x, z)
    if (l < 1e-9) return
    let [u, v] = [x / l, z / l]
    if (u * apart[0] + v * apart[1] < 0) { u = -u; v = -v }
    let most = -Infinity, least = Infinity
    for (const [p, q] of a.points) most = Math.max(most, u * p + v * q)
    for (const [p, q] of b.points) least = Math.min(least, u * p + v * q)
    const gap = least + u * apart[0] + v * apart[1] - most
    if (gap > best.gap) best = { gap, way: [u, v] }
  }
  test(...apart)
  for (const [u, v] of a.normals) test(u, v)
  for (const [u, v] of b.normals) test(u, v)
  return best
}

/** What keeps things in a circle: gives how far out something is, and the way back in */
const inCircle = radius => (a, [px, pz]) => {
  let far = 0, corner = null
  for (const [x, z] of a.points) {
    const r = Math.hypot(x + px, z + pz)
    if (r > far) { far = r; corner = [(x + px) / r, (z + pz) / r] }
  }
  const over = far - radius
  return over > 0 ? [over, -corner[0] * over, -corner[1] * over] : null
}
/** The same for a rectangle, given half its size */
const inRectangle = ([w, d]) => (a, [px, pz]) => {
  const back = (p, half, size) => (Math.abs(p) + half > size ? Math.sign(p || 1) * (size - half) - p : 0)
  const [x, z] = [back(px, a.half[0], w), back(pz, a.half[1], d)]
  if (a.half[0] > w + NEAR || a.half[1] > d + NEAR) return [Infinity, 0, 0]
  return x || z ? [Math.max(Math.abs(x), Math.abs(z)), x, z] : null
}

/** Push things apart and into a shape. Returns whether they all fit, moving `at` either way. */
function settle(items, at, keepIn, gap) {
  let before = Infinity
  for (let step = 0; step < 160; step++) {
    let worst = 0
    items.forEach((a, i) => {
      for (let j = 0; j < i; j++) {
        const b = items[j]
        if (Math.hypot(at[i][0] - at[j][0], at[i][1] - at[j][1]) > a.reach + b.reach + gap) continue
        const { gap: now, way } = between(b, at[j], a, at[i])
        const short = gap - now
        if (short <= 0) continue
        worst = Math.max(worst, short)
        const push = short / 2 + NEAR / 4
        at[i] = [at[i][0] + way[0] * push, at[i][1] + way[1] * push]
        at[j] = [at[j][0] - way[0] * push, at[j][1] - way[1] * push]
      }
    })
    items.forEach((a, i) => {
      const out = keepIn(a, at[i])
      if (!out) return
      worst = Math.max(worst, out[0])
      at[i] = [at[i][0] + out[1], at[i][1] + out[2]]
    })
    if (worst < NEAR) return true
    if (step % 20 === 19) {
      if (worst > before * 0.8) return false // it isn't getting anywhere
      before = worst
    }
  }
  return false
}

/** The outlines about their own middles, with what is needed to compare them */
function prepare(outlines) {
  const middles = outlines.map(middleOf)
  return { middles, items: outlines.map((o, i) => {
    const points = o.map(([x, z]) => [x - middles[i][0], z - middles[i][1]])
    return {
      points, reach: Math.max(...points.map(p => Math.hypot(...p))), half: [0, 1].map(k => Math.max(...points.map(p => p[k]))),
      normals: points.map(([x, z], k) => { const [u, v] = points[(k + 1) % points.length]; return [v - z, x - u] }),
    }
  }) }
}

const known = new Map()
/**
 * @param {number[][][]} outlines  convex, as [x, z] points in mm
 * @param {number} gap             least distance between any two
 * @param {number[]} hard          how hard each is to pull out of the silicone (mm), see hardToPull in moldPlan.js
 * @returns {{ radius: number, moves: number[][] }} the circle round the origin, and how far to move each outline
 */
export function packRound(outlines, gap, hard = outlines.map(() => 0)) {
  const key = JSON.stringify([outlines.map(o => o.map(p => p.map(v => +v.toFixed(3)))), gap, hard.map(h => +h.toFixed(3))])
  if (known.has(key)) return known.get(key)
  const { items, middles } = prepare(outlines)
  const widest = Math.max(...items.map(i => i.reach)) * 2 + gap
  const inRing = (list, r, turn) => list.map((i, k) => [i, [r * Math.cos(2 * Math.PI * k / list.length + turn), r * Math.sin(2 * Math.PI * k / list.length + turn)]])
  const order = items.map((_, i) => i), n = order.length
  const easiest = [...order].sort((a, b) => hard[a] - hard[b] || a - b)
  // Large and small by turns, which often fits closer than the order they came in
  const byTurns = list => { const s = [...list].sort((a, b) => items[b].reach - items[a].reach || a - b); return s.flatMap((_, k) => (k % 2 ? [] : [s[k], ...(s.length - 1 - k > k ? [s[s.length - 1 - k]] : [])])).filter((v, k, all) => all.indexOf(v) === k) }
  const starts = n === 1 ? [[[0, [0, 0]]]] : [inRing(order, widest * n / 5, 0)]
  if (n > 4) {
    const inside = Math.max(1, Math.round((n - 4.5) / 2.9)) // about how many the rest go round
    for (const m of new Set([inside, n > 8 ? inside + 1 : inside])) {
      const middle = easiest.slice(0, m), rest = order.filter(i => !middle.includes(i)), mixed = byTurns(rest)
      for (const list of [rest, [...mixed, ...rest.filter(i => !mixed.includes(i))]]) {
        starts.push([...(m > 1 ? inRing(middle, widest * m / 5, 0) : [[middle[0], [0, 0]]]), ...inRing(list, widest * (n - m) / 6 + (m > 1 ? widest / 2 : 0), 0.3)])
      }
    }
  }
  let best = null
  for (const start of starts) {
    let at = []
    start.forEach(([i, p]) => { at[i] = p })
    let radius = Math.max(...at.map(p => Math.hypot(...p))) + widest
    let shrink = 0.9
    while (shrink < 0.998) {
      const next = at.map(p => p.map(v => v * shrink))
      if (settle(items, next, inCircle(radius * shrink), gap)) { at = next; radius *= shrink }
      else shrink = Math.sqrt(shrink)
      if (best && shrink > 0.97 && radius > best.score * 1.15) break
    }
    const real = Math.max(...items.flatMap((a, i) => a.points.map(([x, z]) => Math.hypot(x + at[i][0], z + at[i][1]))))
    // How near the middle each is, from 1 there to 0 half way out, counts by how hard it is to pull out
    const inMiddle = items.reduce((sum, _, i) => sum + hard[i] * Math.max(0, 1 - Math.hypot(...at[i]) / (real / 2)), 0)
    const score = real + (n > 4 ? 2 * inMiddle : 0)
    if (!best || score < best.score - 1e-6) best = { score, radius: real, at }
  }
  const result = { radius: best.radius, moves: best.at.map((p, i) => [p[0] - middles[i][0], p[1] - middles[i][1]]) }
  if (known.size > 60) known.clear()
  known.set(key, result)
  return result
}

/** The easiest third first, then the rest from the smallest up, which leaves the largest for the corners */
const byReach = (items, easiest) => {
  const some = Math.ceil(easiest.length / 3)
  return [...easiest.slice(0, some), ...easiest.slice(some).sort((a, b) => items[a].reach - items[b].reach || a - b)]
}

/**
 * The same into as small a rectangle as possible, not much longer than it is wide.
 * @param {number} side  how much there will be round the outside, which counts towards the size
 * @returns {{ half: number[], moves: number[][] }} half the size of the rectangle, and how far to move each outline
 */
export function packRectangle(outlines, gap, hard, side) {
  const key = JSON.stringify(['rectangle', outlines.map(o => o.map(p => p.map(v => +v.toFixed(3)))), gap, hard.map(h => +h.toFixed(3))])
  const { items, middles } = prepare(outlines)
  const n = items.length, order = items.map((_, i) => i)
  const easiest = [...order].sort((a, b) => hard[a] - hard[b] || a - b)
  const cell = Math.max(...items.map(i => i.reach)) * 2 + gap
  const starts = [], easyInside = byReach(items, easiest)
  for (let rows = 1; rows <= Math.min(n, 5); rows++) {
    if (n / rows > 2.5 * rows + 1) continue // too long
    // As even as possible, with any more in the middle rows
    const counts = Array(rows).fill(Math.floor(n / rows))
    const fromMiddle = counts.map((_, r) => r).sort((a, b) => Math.abs(a - (rows - 1) / 2) - Math.abs(b - (rows - 1) / 2) || a - b)
    for (let k = 0; k < n % rows; k++) counts[fromMiddle[k]]++
    const places = counts.flatMap((count, r) => Array.from({ length: count }, (_, c) => [(c - (count - 1) / 2) * cell, (r - (rows - 1) / 2) * cell]))
    const inner = [...places].sort((a, b) => Math.hypot(...a) - Math.hypot(...b))
    starts.push(easiest.map((i, k) => [i, inner[k]])) // the easiest nearest the middle
    if (n > 2) starts.push(order.map(i => [i, places[i]]))
    if (n > 4) starts.push(easyInside.map((i, k) => [i, inner[k]]))
  }
  const scoreOf = ([w, d], at) => {
    const [a, b] = [w + side, d + side]
    const inMiddle = items.reduce((sum, _, i) => sum + hard[i] * Math.max(0, 1 - 2 * Math.hypot(at[i][0] / a, at[i][1] / b)), 0)
    const long = Math.max(a, b) / Math.min(a, b)
    return Math.sqrt(a * b) * (1 + 0.2 * (long - 1) + Math.max(0, long - 1.7)) + (n > 4 ? 3 * inMiddle : 0)
  }
  const ways = known.get(key) ?? starts.map(start => {
    let at = []
    start.forEach(([i, p]) => { at[i] = p })
    let half = [0, 1].map(k => Math.max(...items.map((a, i) => Math.abs(at[i][k]) + a.half[k])))
    let shrink = 0.9
    while (shrink < 0.997) {
      const fits = [[shrink, shrink], [shrink, 1], [1, shrink]].some(by => {
        const size = half.map((v, k) => v * by[k]), next = at.map(p => p.map((v, k) => v * by[k]))
        if (!settle(items, next, inRectangle(size), gap)) return false
        at = next; half = size
        return true
      })
      if (!fits) shrink = Math.sqrt(shrink)
    }
    // About the middle, and as small as it can be with things where they are
    const trim = places => {
      const spans = [0, 1].map(k => [Math.min(...items.map((a, i) => places[i][k] - a.half[k])), Math.max(...items.map((a, i) => places[i][k] + a.half[k]))])
      return { half: spans.map(([lo, hi]) => (hi - lo) / 2), at: places.map(p => p.map((v, k) => v - (spans[k][0] + spans[k][1]) / 2)) }
    }
    ;({ half, at } = trim(at))
    // Things move about as they are packed, so swap any that are hard to pull out with easier ones further from the middle
    if (n > 4) {
      const away = i => Math.hypot(at[i][0] / (half[0] + side), at[i][1] / (half[1] + side))
      for (const i of [...order].sort((a, b) => away(a) - away(b)).slice(0, Math.ceil(n / 3))) {
        for (const j of easiest) {
          if (hard[j] > hard[i] - 0.3 || away(j) < away(i)) continue
          for (const more of [1, 1.04, 1.08]) {
            const next = at.map(p => p.map(v => v * more)), size = half.map(v => v * more)
            ;[next[i], next[j]] = [next[j], next[i]]
            if (!settle(items, next, inRectangle(size), gap)) continue
            const swapped = trim(next)
            if (scoreOf(swapped.half, swapped.at) < scoreOf(half, at) - 1e-6) ({ half, at } = swapped)
            break
          }
        }
      }
    }
    return { half, at }
  })
  if (known.size > 60) known.clear()
  known.set(key, ways) // which is best depends on the side, but finding them is what takes time
  const best = ways.map(way => ({ ...way, score: scoreOf(way.half, way.at) })).reduce((a, b) => (b.score < a.score - 1e-6 ? b : a))
  return { half: best.half, moves: best.at.map((p, i) => [p[0] - middles[i][0], p[1] - middles[i][1]]) }
}
