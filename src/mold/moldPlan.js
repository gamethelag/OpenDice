import { dot3, normalize3 } from '../geometry/vectorMath.js'
import { turnBetween } from '../geometry/diePose.js'
import { faceValue } from '../geometry/dieNumbering.js'
import { outlineAround } from '../geometry/outlineAround.js'
import { volumeMl } from '../geometry/dieInfo.js'
import { sharpFaces } from '../modeling/buildDie.js'
import { packRound, packRectangle } from './packRound.js'
import { areaWithin, sideHalf } from './stations.js'

/*
 * Where everything goes in a cap mold, which is poured in two steps with the
 * same parts:
 *
 *   1. The body, or bottom half. Clear tape is stuck across the flat side of
 *      the key ring, the ring goes on the base, and the dice are stuck to the
 *      tape by the face that the cap will form. The two halves of the mold
 *      close round the base and ring, and are filled up to a line.
 *   2. The cap, or top half. The base and key ring are turned over, together,
 *      so that the keys point down and stand on the table. The block of
 *      silicone stands on the base the other way up, and the rest of the mold
 *      is filled, which also fills the notches that the keys left.
 *
 * Everything is laid out as for step 1. The dice stand at a height of 0, with
 * their cap faces down. The edge of the base and ring is a wedge that is the
 * same both ways up, held in a groove inside the halves by the squeeze of what
 * goes round them. The base doesn't touch the table.
 *
 * A round mold is squeezed by a ring that screws down, or by bulldog clips or printed clamps over fins at the joins, see FIN. A rectangular one can't have a ring.
 * See stations.js for how both shapes are described.
 *
 * This folder uses the geometry of the dice, but nothing from the dice case, so
 * that it could move elsewhere.
 */

export const BED = 256 // the FDM printer's bed, each way (mm)
export const WALL = 4    // of the halves (mm)
export const EDGE = { thick: 3, out: 2.5 } // the wedge: thickness of the base, and of the key ring, and how far they reach into the wall (mm)
/*
 * The key ring: how far it reaches in and how high the keys stand on it at most (mm), and the middle and length of each key at
 * its tip (degrees). One is twice as long, to see which way round the cap goes, and they are unevenly spaced, so that it only
 * goes on that way. The keys are narrower where they meet the ring: `lean` is how far their inside leans in, and `flare` how far
 * each end leans out at most, for each mm up. The cap has the same shape, so it hooks into the bottom half, and the stretch of
 * the silicone holds the two together.
 */
export const KEYS = { width: 3.5, high: 10, lean: 0.12, flare: 0.27, each: [[0, 52], [90, 26], [180, 26], [250, 26]] }
/** How much narrower a key is at each end where it meets the ring than at its tip (mm). Less in a small mold, whose keys are short. */
export const keyInset = (radius, keyHigh) => Math.min(KEYS.flare * keyHigh, 0.22 * Math.min(...KEYS.each.map(k => k[1])) * Math.PI / 180 * radius)
/** How far from the middle the inside of the key ring is at a height */
export const keyInside = (radius, y) => radius - KEYS.width - KEYS.lean * y
/** The thinnest that silicone may be anywhere round a die (mm) */
export const THINNEST = 5
/** The thinnest that either half of the silicone may be, so that it doesn't bend (mm) */
export const LEAST_HALF = 25
/** How far in from the wall the tips of the tallest keys reach (mm), which leaves that much less silicone at the notches */
export const KEY_REACH = KEYS.width + KEYS.lean * (EDGE.thick + KEYS.high)
/** The least from a die to the wall, so that it is thick enough at the notches too (mm) */
export const LEAST_SIDE = Math.ceil(THINNEST + KEY_REACH)
export const LUG_OUT = 15.5 // the same where the two halves of a split ring join, from the outside of the halves (mm)
export const RING_OUT = 8.3 // from the outside of the halves to the outside of the screw ring (mm)
const LEAST_RADIUS = 20 // so that there is room for the thread (mm)
const CORNER = 8, LEAST_FLAT = 11 // of a rectangular mold: the radius of its corners, and half the shortest straight side, with room for the fins and marks (mm)
/**
 * The fins of a mold that is held by bulldog clips or by printed clamps, in mm. They are the same for both, so that one can be used in place of the
 * other. There is one on each side of both joins, which `reach` out and stop `under` the brim. Each is `thick` at the top, and thicker by `taper` for
 * each mm down, which is shallow enough for a clamp to stay where it is pushed. The outer edge has a square `lip`, `edge` wide, that a clamp hooks
 * behind, and the top is chamfered by `lead` to guide one on. The halves are thicker by `rib` at the foot, to keep them stiff.
 * Two together are at most about 10 mm. Clips sold as 41 mm hold about 19 mm of paper, 32 mm ones 16 and 19 mm ones 8 to 10, so 25 mm ones should have room.
 */
export const FIN = { thick: 2.5, taper: 0.025, reach: 16, lip: 0.9, edge: 2.5, lead: 1, under: 3, rib: 3 }
/** The clips there are to choose from, by their width (mm) */
export const CLIP_SIZES = [41, 25]
/**
 * The clamps, one at each join, in mm: how thick the `arm`s are, how far `short` of the wall they stop, clear of the foot, the `room` between the
 * back and the fins, how high `above` the table one is when it first touches them, and the `slack` round the lip.
 */
export const CLAMP = { arm: 9, short: 4, room: 0.5, above: 10, slack: 0.4 }
/** How thick each fin is at a height, without its lip */
export const finThick = ({ top }, y) => FIN.thick + FIN.taper * (top - FIN.under - y)
/** How far a clip has to open (mm) */
export const finPair = plan => 2 * (finThick(plan, -plan.legs) + FIN.lip)
/** How many clips or clamps go down each join, one above the other */
export const clipsEach = ({ legs, top, clipWide, isClamped }) => isClamped ? 1 : Math.max(1, Math.floor((legs + top - FIN.under) / (clipWide + 2)))
/** The keys of a rectangular mold, one in the middle of each side: [{ side, long }], in mm at their tips. The one on +z is widest. */
const keysOf = flat => {
  const widest = Math.min(50, 1.2 * flat[0])
  return [0, 1, 2, 3].map(side => ({ side, long: side === 1 ? widest : Math.min(widest / 2, 0.6 * sideHalf(flat, side)) }))
}
/** The same as keyInset for those */
const flatInset = (keys, keyHigh) => Math.min(KEYS.flare * keyHigh, 0.22 * Math.min(...keys.map(k => k.long)))

const spanOf = (points, k) => [Math.min(...points.map(p => p[k])), Math.max(...points.map(p => p[k]))]
const spun = angle => {
  const c = Math.cos(angle), s = Math.sin(angle)
  return ([x, y, z]) => [c * x + s * z, y, c * z - s * x]
}
const turner = (from, to) => { const m = turnBetween(from, to); return p => m.map(row => dot3(row, p)) }

/** The highest number on each face, or null where there is none */
const faceValues = die => {
  const value = faceValue(die.diceType)
  return die.faces.map(f => f.texts.map(t => value(parseFloat(t.text))).filter(n => !isNaN(n))).map(list => (list.length ? Math.max(...list) : null))
}
/** The face with the highest number, which is on top when a die is measured */
export const topFace = die => { const all = faceValues(die).map(v => v ?? -Infinity); return all.indexOf(Math.max(...all)) }
/** The face that the cap forms: the lowest number, as any mark from the seam matters least there. On a D4 it is the one without the 4. */
const capFaceOf = die => { const all = faceValues(die).map(v => v ?? Infinity); return all.indexOf(Math.min(...all)) }

const areaIn = outline => Math.abs(outline.reduce((sum, [x, z], i) => { const [u, v] = outline[(i + 1) % outline.length]; return sum + x * v - u * z }, 0)) / 2

/**
 * How hard a die is to pull out of the silicone (mm): how far, on average, it bulges out past its opening, which has to
 * stretch over it. Those that don't bulge at all are easier the more they taper, like a D4, than with straight sides, like a D6.
 */
const hardToPull = (silhouette, window, height, volume) =>
  Math.sqrt(areaIn(silhouette) / Math.PI) - Math.sqrt(areaIn(window) / Math.PI) + 0.5 * volume / (areaIn(silhouette) * height)

const SLICES = 40
/** How much of a convex shape is below each of SLICES + 1 even heights, from 0 to 1 */
function filling(faces, height) {
  const areas = Array.from({ length: SLICES }, (_, k) => {
    const y = height * (k + 0.5) / SLICES
    const cut = faces.flatMap(f => f.flatMap((a, i) => {
      const b = f[(i + 1) % f.length], t = (y - a[1]) / (b[1] - a[1])
      return (a[1] < y) === (b[1] < y) ? [] : [[a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t]]
    }))
    return cut.length > 2 ? areaIn(outlineAround(cut)) : 0
  })
  const all = areas.reduce((a, b) => a + b, 0)
  let sum = 0
  return [0, ...areas.map(a => (sum += a) / all)]
}
/** How much of a die is below a height, in mm³ */
const below = ({ filled, height, volume }, y) => {
  const at = Math.max(0, Math.min(SLICES, SLICES * y / height)), k = Math.min(SLICES - 1, Math.floor(at))
  return volume * (filled[k] + (filled[k + 1] - filled[k]) * (at - k))
}

const MARK_STEPS = [5, 10, 20, 25, 50, 100, 200, 250, 500, 1000] // between marks (ml)
const MARK_ROOM = 3.2 // from a mark to any other line, the keys or the brim, so that there is room for its number (mm)
/**
 * Marks up the inside wall for how much silicone is in, at round amounts: [{ pour, ml, y }], from the bottom.
 * Those for the bottom half are below its line, and those for the top half above it. Left out where there is no room.
 */
function fillMarks(shape, { depth, top, dice, volumes }) {
  const { keyHigh } = shape, area = areaWithin(shape.flat, shape.radius)
  const step = MARK_STEPS.find(s => volumes.body / s <= 9) ?? MARK_STEPS.at(-1)
  const inKeys = keysVolume(shape)
  const body = y => (area * y - keysVolume(shape, y) - dice.reduce((sum, d) => sum + below(d, y), 0)) / 1000
  const marks = []
  const add = (pour, ml, y, low, high) => { if (y > Math.max(low, (marks.at(-1)?.y ?? 0) + (marks.at(-1)?.pour === pour ? MARK_ROOM : 0)) && y < high) marks.push({ pour, ml, y }) }
  for (let ml = step; ml < volumes.body; ml += step) {
    let [low, high] = [0, depth]
    for (let i = 0; i < 30; i++) { const y = (low + high) / 2; if (body(y) < ml) low = y; else high = y }
    add('body', ml, low, EDGE.thick + keyHigh + MARK_ROOM - 1, depth - MARK_ROOM)
  }
  for (let ml = step; ml < volumes.cap; ml += step) {
    add('cap', ml, depth + EDGE.thick + (ml * 1000 - inKeys) / area, depth + MARK_ROOM, top - MARK_ROOM)
  }
  return marks
}

/** Stand a die on its cap face, at a height of 0, turned to take up little room */
function standDie(die, own) {
  const sharp = sharpFaces({ ...die, pose: null })
  const highest = topFace(die)
  const cap = capFaceOf(die)

  // Real dice are measured with their highest number on top, so make them that size before turning them
  const upright = turner(sharp[highest].normal, [0, 1, 0])
  const points = sharp.flatMap(f => f.vertices.map(upright))
  const [low, high] = spanOf(points, 1)
  const natural = { height: high - low, width: Math.max(...points.map(a => Math.max(...points.map(b => Math.hypot(a[0] - b[0], a[2] - b[2]))))) }
  const [tall, wide] = [(own?.height ?? natural.height) / natural.height, (own?.width ?? natural.width) / natural.width]
  const sized = p => { const [x, y, z] = upright(p); return [x * wide, y * tall, z * wide] }

  const n = upright(sharp[cap].normal)
  const down = turner(normalize3([n[0] / wide, n[1] / tall, n[2] / wide]), [0, -1, 0])
  const stood = p => down(sized(p))
  const faces = sharp.map(f => f.vertices.map(stood))
  const all = faces.flat()

  const outline = outlineAround(all.map(([x, , z]) => [x, z]))
  const angle = outline.map(([x, z], i) => {
    const [x2, z2] = outline[(i + 1) % outline.length]
    const a = Math.atan2(z2 - z, x2 - x)
    const turned = outline.map(([u, v]) => spun(a)([u, 0, v]))
    const [w, d] = [0, 2].map(k => spanOf(turned, k)).map(([lo, hi]) => hi - lo)
    return { angle: w < d - 1e-6 ? a + Math.PI / 2 : a, area: w * d }
  }).reduce((a, b) => (b.area < a.area - 1e-6 ? b : a)).angle
  const spin = spun(angle)
  const lift = -spanOf(all, 1)[0]
  const place = p => { const [x, y, z] = spin(stood(p)); return [x, y + lift, z] }

  const flat = list => outlineAround(list.map(place).map(([x, , z]) => [x, z]))
  const silhouette = flat(sharp.flatMap(f => f.vertices))
  const window = flat(sharp[cap].vertices) // the cap face itself, where it touches the tape
  const height = spanOf(all, 1)[1] + lift
  const volume = volumeMl({ ...die, pose: null }) * 1000 * tall * wide * wide // without its engraving
  const face = die.faces[cap]
  const isRaised = [...(face?.texts ?? []).filter(t => t.text), ...(face?.svgs ?? []), ...(face?.border ? [face.border] : [])].some(e => e.mode === 'emboss')
  return {
    id: die.id, label: die.diceType.toUpperCase(), cap, isRaised, natural, place, silhouette, window, height, volume,
    filled: filling(sharp.map(f => f.vertices.map(place)), height),
    hard: hardToPull(silhouette, window, height, volume),
    x: spanOf(silhouette, 0), z: spanOf(silhouette, 1),
  }
}

/** How much of the pour the key ring takes up below a height (mm³), or altogether, which the cap fills instead */
function keysVolume({ radius, flat, keys, inset, keyHigh }, upTo = Infinity) {
  const slices = 30
  /** The area of all or part of it, between two heights */
  const between = (from, to, area) => {
    let sum = 0
    for (let i = 0; i < slices && to > from; i++) sum += area(from + (to - from) * (i + 0.5) / slices) * (to - from) / slices
    return sum
  }
  const arcs = KEYS.each.reduce((all, [, arc]) => all + arc, 0) / 360
  const short = y => 2 * inset * (1 - (y - EDGE.thick) / keyHigh) // how much less of a key there is than at its tip
  return between(0, Math.min(upTo, EDGE.thick), y => areaWithin(flat, radius) - areaWithin(flat, keyInside(radius, y)))
    + between(EDGE.thick, Math.min(upTo, EDGE.thick + keyHigh), y => (keys
      ? keys.reduce((all, k) => all + k.long - short(y), 0) * (radius - 0.1 - keyInside(radius, y))
      : Math.PI * ((radius - 0.1) ** 2 - keyInside(radius, y) ** 2) * (arcs - KEYS.each.length * short(y) / (2 * Math.PI * radius))))
}

/**
 * Lay out a mold for some dice.
 *
 * @param {Array}  dice      as from getSetDice
 * @param {object} settings  shape is 'round' or 'rectangle', and hold 'printed' for a screw ring, 'clips' or 'clamps'. A rectangle has clips instead of a ring. The rest are in mm: { side: silicone round the outside, between: dice, beyond: the tallest die, capPercent: thickness of the cap as a percentage of the bottom half's, though never less than LEAST_HALF,
 *   clipWide: width of the clips, one of CLIP_SIZES, gap: in the thread and between parts, potDiameter, potHeight: inside of a pressure pot, or 0 for none }
 * @param {object} ownSizes  { height, width } by id (mm), of real dice, measured with the highest number on top
 * @returns {object} radius is the inside of the mold, or of its corners, and flat half the length of its straight parts, see stations.js, depth the height of the bottom half, and top the brim, from where the dice stand.
 *   Each die has `place`, which takes a point on the die to where it goes. volumes are in ml. keyHigh is how high the keys stand on their ring, and legs how far down the halves reach. marks are the fill marks, see fillMarks. across and tall are the outside of it all, with across being its widest, and outer its size each way.
 */
export function planMold(dice, settings, ownSizes = {}) {
  const { side, between, beyond, potDiameter = 0, potHeight = 0, gap = 0.3, clipWide = 41 } = settings
  const stood = dice.map(d => standDie(d, ownSizes[d.id]))
  const isRound = settings.shape !== 'rectangle', isClamped = settings.hold === 'clamps', isClipped = !isRound || isClamped || settings.hold === 'clips'
  const outlines = stood.map(d => d.silhouette), hard = stood.map(d => d.hard)
  const packed = isRound ? packRound(outlines, between, hard) : packRectangle(outlines, between, hard, side)
  const radius = isRound ? Math.max(LEAST_RADIUS, packed.radius + side) : Math.min(CORNER, side)
  const flat = isRound ? [0, 0] : packed.half.map(v => Math.max(LEAST_FLAT, v + side - radius))
  const depth = Math.max(LEAST_HALF, Math.max(...stood.map(d => d.height)) + beyond)
  const cap = Math.max(LEAST_HALF, depth * settings.capPercent / 100)
  const top = depth + cap + EDGE.thick // the base is higher by its thickness once it is turned over
  const keyHigh = Math.max(2, Math.min(KEYS.high, depth / 3, depth - EDGE.thick - THINNEST)) // leaving plenty of silicone behind the notches
  const legs = EDGE.thick + keyHigh // the halves reach down to the tips of the keys when those are turned over

  const placed = stood.map((d, i) => {
    const [u, v] = packed.moves[i]
    const move = list => list.map(([a, b]) => [a + u, b + v])
    return {
      ...d, silhouette: move(d.silhouette), window: move(d.window), x: d.x.map(a => a + u), z: d.z.map(b => b + v),
      place: p => { const [a, b, c] = d.place(p); return [a + u, b, c + v] },
    }
  })

  const keys = isRound ? null : keysOf(flat)
  const shape = { radius, flat, keys, keyHigh, inset: isRound ? keyInset(radius, keyHigh) : flatInset(keys, keyHigh) }
  const area = areaWithin(flat, radius), inKeys = keysVolume(shape)
  const inDice = placed.reduce((sum, d) => sum + d.volume, 0)
  const isSplit = isRound && !isClipped && 2 * (radius + WALL + RING_OUT) > BED - 6 // too wide a screw ring to print in one piece
  const around = radius + WALL + (isClipped ? FIN.rib : isSplit ? LUG_OUT : RING_OUT)
  const fins = isClipped ? flat[0] + radius + WALL + FIN.reach : 0 // how far out they go from the middle
  const ends = isClamped ? fins + CLAMP.room + CLAMP.arm : fins, thickest = finThick({ top }, -legs) + (isClamped ? CLAMP.arm : FIN.lip)
  const across = 2 * Math.max(Math.hypot(...flat) + around, Math.hypot(ends, thickest)), tall = legs + top
  const outer = flat.map((v, i) => 2 * Math.max(v + around, i ? 0 : ends))
  const volumes = { body: (area * depth - inDice - inKeys) / 1000, cap: (area * cap + inKeys) / 1000 }
  return {
    ...shape, isRound, isClipped, isClamped, clipWide, depth, top, cap, gap, dice: placed, across, outer, tall, volumes, legs,
    marks: fillMarks(shape, { depth, top, dice: placed, volumes }),
    isSplit, tooBig: (!isClipped ? 2 * (radius + EDGE.out) : Math.max(2 * fins, 2 * (flat[0] + around), outer[1])) > BED - 6, // the base can't be split, as silicone would get into the join
    tooWide: potDiameter > 0 && across > potDiameter,
    tooTall: potHeight > 0 && tall > potHeight,
  }
}

/**
 * A short, round mold without dice, to try the fit of the parts before printing a whole one. Its seam, the groove for its base and what
 * holds it together are the same as in the real one, though lower, and tall enough for any clip.
 */
export const planFitTest = plan => ({
  ...plan, radius: LEAST_RADIUS, flat: [0, 0], isRound: true, isSplit: false, keys: null, dice: [], marks: [],
  legs: 5, depth: 15, top: plan.isClipped ? CLIP_SIZES[0] + FIN.under - 4 : 29,
})

/** The molds to make: one for all the dice, or one for each */
export const planMolds = (dice, settings, ownSizes) =>
  (settings.layout === 'each' ? dice.map(d => [d]) : [dice]).map(list => ({ ...planMold(list, settings, ownSizes), of: list }))

/** From where the block and its dice are for the first pour to where they are for the second: turned over, on the base */
export const blockOver = ({ depth }) => ([x, y, z]) => [x, EDGE.thick + depth - y, -z]
/** The same for the base and key ring, which turn over where they are */
export const baseOver = ([x, y, z]) => [x, -y, -z]

const APART = 18 // between parts in the exploded view (mm)
/** How far to move each part in the exploded view of a pour, in mm: `halves` out to each side, and the rest up. They stay in the order they go together. */
export function explode({ depth, radius, flat, dice, keyHigh }, pour) {
  const halves = flat[1] + radius + 2 * APART
  // From the bottom: the key ring, the base, then the block with the dice in it
  if (pour === 'cap') return { halves, keys: 0, base: APART, dice: 2 * APART, screw: 3 * APART + EDGE.thick + depth }
  const tallest = Math.max(...dice.map(d => d.height))
  return { halves, base: 0, keys: APART, dice: 2 * APART + keyHigh, screw: 3 * APART + keyHigh + tallest }
}
