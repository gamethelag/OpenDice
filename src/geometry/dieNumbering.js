import { oppositeFaces, facingAway } from './convexDie.js'
import { sub3, dot3, cross3, normalize3 } from './vectorMath.js'

const corner = v => v.map(x => x.toFixed(3)).join(',')

/**
 * Number a die so that opposite faces add up to N + 1, with high and low
 * numbers spread as evenly as possible around the corners.
 */
export function balancedNumbers(faces) {
  const n = faces.length
  const opposite = facingAway(faces)
  const pairs = faces.map((_, i) => i).filter(i => i < opposite[i]).map(i => [i, opposite[i]])

  const corners = new Map()
  faces.forEach((f, i) => f.vertices.forEach(v => {
    const key = corner(v)
    corners.set(key, [...(corners.get(key) ?? []), i])
  }))
  const groups = [...corners.values()]
  const numbers = new Array(n)
  const unevenness = () => groups.reduce((sum, g) => {
    const average = g.reduce((s, i) => s + numbers[i], 0) / g.length
    return sum + g.length * (average - (n + 1) / 2) ** 2
  }, 0)

  pairs.forEach(([a, b], p) => {
    numbers[a] = p % 2 ? n - p : p + 1
    numbers[b] = n + 1 - numbers[a]
  })

  // Keep trying small swaps that even things out. The fixed seed makes the
  // layout identical every time.
  let seed = 12345
  const random = max => (seed = (seed * 1103515245 + 12345) % 2147483648) % 65536 % max
  let best = unevenness()
  for (let i = 0; i < 6000; i++) {
    const [a, b] = pairs[random(pairs.length)]
    const [c, d] = pairs[random(pairs.length)]
    const before = [numbers[a], numbers[b], numbers[c], numbers[d]]
    if (a === c) [numbers[a], numbers[b]] = [before[1], before[0]]
    else [numbers[a], numbers[b], numbers[c], numbers[d]] = [before[2], before[3], before[0], before[1]]
    const now = unevenness()
    if (now <= best) best = now
    else [numbers[a], numbers[b], numbers[c], numbers[d]] = before
  }
  return numbers
}

/**
 * Number a twisted crystal with an even number of faces at each end. The face
 * on top is then at the same end as the one it rests on, so high can't always
 * be opposite low. Instead even numbers go at the top end and odd at the
 * bottom, and faces across from each other add up to the same at each end.
 */
export function endedNumbers(faces) {
  const count = faces.length
  const numbers = []
  for (const [top, lowest] of [[true, 2], [false, 1]]) {
    const end = faces.map((_, i) => i).filter(i => (faces[i].normal[1] > 0) === top)
    const half = end.length / 2
    for (let p = 0; p < half; p++) {
      const low = lowest + 2 * p, high = count - 2 + lowest - 2 * p
      numbers[end[p]] = p % 2 ? low : high
      numbers[end[p + half]] = p % 2 ? high : low
    }
  }
  return numbers
}

/**
 * Turn a number layout so that the highest number is on an uppermost face.
 *
 * This only ever rotates the layout as a whole, as if turning a real die, so
 * its balance is unchanged. Of the possible turns it prefers the lowest number
 * furthest down, then the highest number facing the viewer.
 *
 * @param {function} valueOf  what a printed number is worth (0 can mean 10)
 */
export function highestUp(faces, numbers, valueOf = n => n) {
  const values = numbers.map(valueOf)
  const high = values.indexOf(Math.max(...values))
  const low = Math.min(...values)
  const top = Math.max(...faces.map(f => f.normal[1]))
  const frame = (normal, towards) => {
    const a = normalize3(sub3(towards, normal.map(x => x * dot3(towards, normal))))
    return [normal, a, cross3(normal, a)]
  }
  const from = frame(faces[high].normal, sub3(faces[high].vertices[0], faces[high].center))

  let best = null, bestScore = Infinity
  for (const target of faces) {
    if (target.normal[1] < top - 1e-6) continue
    for (const v of target.vertices) {
      const to = frame(target.normal, sub3(v, target.center))
      const turn = p => [0, 1, 2].map(k => from.reduce((sum, axis, i) => sum + dot3(axis, p) * to[i][k], 0))
      const landsOn = faces.map(f => {
        const c = turn(f.center)
        return faces.findIndex(g => Math.hypot(...sub3(g.center, c)) < 1e-2)
      })
      if (landsOn.includes(-1)) continue // the die does not look the same after this turn
      const turned = []
      landsOn.forEach((to, i) => { turned[to] = numbers[i] })
      const lowest = Math.min(...faces.filter((_, i) => valueOf(turned[i]) === low).map(f => f.normal[1]))
      const score = lowest * 100 - target.normal[2]
      if (score < bestScore - 1e-6) { best = turned; bestScore = score }
    }
  }
  return best ?? numbers
}

/** On a D10 the 0 counts as 10, and on a D% the 00 counts as 100 */
export const faceValue = diceType => n =>
  n === 0 ? (diceType === 'd%' ? 100 : diceType === 'd10' ? 10 : 0) : n

/** 1 to N/2 twice over, with the same number on opposite faces */
export function doubledNumbers(faces) {
  const opposite = oppositeFaces(faces)
  const numbers = []
  let next = 1
  faces.forEach((_, i) => { numbers[i] = opposite[i] < i ? numbers[opposite[i]] : next++ })
  return numbers
}

/** Consecutive numbers on touching faces, for counting down */
export function spindownNumbers(faces) {
  const touching = faces.map((f, i) => faces.flatMap((g, j) => {
    const shared = g.vertices.filter(v => f.vertices.some(w => corner(v) === corner(w))).length
    return i !== j && shared >= 2 ? [j] : []
  }))
  const path = [0]
  const used = new Set(path)
  const extend = () => {
    if (path.length === faces.length) return true
    const free = i => touching[i].filter(j => !used.has(j))
    // Visit the most hemmed-in face first, which rarely needs any backtracking
    for (const j of free(path[path.length - 1]).sort((a, b) => free(a).length - free(b).length)) {
      path.push(j); used.add(j)
      if (extend()) return true
      path.pop(); used.delete(j)
    }
    return false
  }
  if (!extend()) return null
  const numbers = []
  path.forEach((face, i) => { numbers[face] = i + 1 })
  return numbers
}
