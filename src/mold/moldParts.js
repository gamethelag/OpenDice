import * as jscad from '@jscad/modeling'
import { ShapeUtils } from 'three'
import { buildTextShape, textLoops } from '../modeling/TextEmbosser.js'
import { BED, WALL, LUG_OUT, EDGE, KEYS, FRAME, WEDGE, wedgePlaces, keyInside, baseOver } from './moldPlan.js'
import { fontFrom, boxOf, isIn } from './labelStamp.js'
import { at, onSide, roundRectangle, outAt } from './stations.js'

/*
 * The printed parts of a cap mold, for an FDM printer without supports.
 * See moldPlan.js for how they are used.
 *
 * The body is two halves, the same as each other, one turned half round. A
 * tongue down one side of each goes in a groove in the other. The screw ring
 * goes over both from the top. Below its thread is a cone, as there is on the
 * halves, so the further down it is screwed the harder it squeezes them
 * together, all the way round, at the height where the base has to be sealed.
 * A rectangular mold has a frame and wedges instead.
 *
 * The halves and the ring are described by their radius at each height and
 * angle, and made directly from that. Cutting threads out of solids is slow.
 */

const SEGMENTS = 240 // round a whole circle
/*
 * The tongue down the join of the halves, in mm: half its width at its root and tip, how far it stands out, and the gap round it.
 * It runs from just under the brim, in the middle of the wall. Before the groove that holds the base it steps outward, and
 * carries on past it to below the base, so there is no straight way out through the join at any height that is filled.
 * `path` is its middle, as [out from the inside of the mold, height], from its lower end; the top follows from the mold.
 */
const TONGUE = { half: 0.9, tip: 0.5, out: 1.6, gap: 0.12, below: 1, path: [[4.6, -6.2], [4.6, 5], [2, 7.6]] }
const LINE = 0.5 // depth of the line to fill to, all the way round, with sides of 45° so that silicone lets go of it (mm)
const MARK = { deep: 0.4, long: 14 } // the marks for how much silicone is in, in the middle of each half (mm)
const NUMBER = { high: 4, room: 1.2, behind: 1.4 } // the amounts beside them: their height, how far they are from the mark, and how much wall is worked on to cut them (mm)
const THREAD = { pitch: 4, starts: 2, high: 1.5, from: 14, to: 26, ringFrom: 16.5 } // two starts, so that both halves are the same (mm)
const CONE = { slope: 0.25, from: 5, to: 13, least: 1.9 } // how much wider it gets for each mm down, and its narrowest, out from the wall (mm)
/** The line round each die on the base, in mm: its distance from the die as seen from above, so that it shows while the die is put down, and its width and depth */
export const OUTLINE = { room: 0.4, wide: 1.2, deep: 0.6 }
/** The kind of die inside it, in mm: the height of its letters at most, and at least or they are left out, and how far they stay from the outline of the die */
export const KIND = { high: 7, least: 2.5, clear: 1 }
/** What the mold is printed in, and the lines round the dice */
export const MOLD_COLORS = [{ name: 'Mold', hex: '#DFE4EE' }, { name: 'Dice outlines', hex: '#E8590C' }]
const RING_TOP = 28, RING_WALL = 7.6, GRIP = 6.5, BUMP = 0.7 // the ring's height, and how far its outside and the grip of the halves are from the wall (mm)
const SHOULDER = 3 // top of the grip, 2 mm under the ring to leave it room to tighten (mm)

const { geom3, poly3 } = jscad.geometries
const { subtract } = jscad.booleans

/** A solid with every point moved. The move must not mirror it. */
export const moved = (solid, place) => geom3.create(geom3.toPolygons(solid).map(p => poly3.create(poly3.toPoints(p).map(place))))

const range = (from, to, step) => { const n = Math.ceil((to - from) / step); return Array.from({ length: n + 1 }, (_, i) => from + (to - from) * i / n) }
const isFlat = (a, b, c) => {
  const u = b.map((v, i) => v - a[i]), v = c.map((w, i) => w - a[i])
  return Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) < 1e-7
}
const triangle = (...points) => (isFlat(...points) ? [] : [poly3.create(points)])

/**
 * The surface between sections at different stations.
 * @param {Array} sections  stations, each with points: [[radius, height, further round (optional, mm)], ...], with the points in the same order and number, anticlockwise.
 *   Two at the same station make a step.
 * @param {Function} [isLeftOut]  whether to leave a hole for a face, by the numbers of its section and point
 */
function sweep(sections, isClosed, isLeftOut = () => false) {
  const polygons = []
  sections.forEach((section, i) => {
    if (!isClosed && i === sections.length - 1) return
    const next = sections[(i + 1) % sections.length], { points } = section
    points.forEach((p, k) => {
      if (isLeftOut(i, k)) return
      const m = (k + 1) % points.length
      const [a, b, c, d] = [at(p, section), at(points[m], section), at(next.points[m], next), at(next.points[k], next)]
      polygons.push(...triangle(a, b, c), ...triangle(a, c, d))
    })
  })
  return polygons
}

/** The flat end of a sweep, at its first station or its last */
const endOf = (points, station, isLast) => ShapeUtils.triangulateShape(points.map(([x, y]) => ({ x, y, equals: q => q.x === x && q.y === y })), [])
  .flatMap(ids => triangle(...(isLast ? ids : [...ids].reverse()).map(i => at(points[i], station))))

/** Height of the thread at a point, from 0 to its full height: slopes of 45° with narrow flats between. It is right-handed. */
function threadAt(angle, y) {
  const { pitch, starts, high } = THREAD
  const phase = ((y + starts * pitch * angle / (2 * Math.PI)) % pitch + pitch) % pitch
  const flat = (pitch - 2 * high) / 2
  return phase < high ? phase : phase < high + flat ? high : phase < 2 * high + flat ? 2 * high + flat - phase : 0
}
/** How far the thread of the halves stands out from the wall, fading at its ends */
export const bodyThread = (angle, y) => {
  const { from, to, high } = THREAD
  return Math.min(threadAt(angle, y), Math.max(0, Math.min(high, y - from, to - y)))
}
const cone = y => CONE.least + CONE.slope * (CONE.to - Math.min(y, CONE.to))
/** The inside of the ring, out from the wall of the halves, when it is just touching their cone */
export const ringInside = (angle, y, gap) => (y <= CONE.to ? cone(y)
  : Math.max(threadAt(angle, y) + gap, Math.min(CONE.least, CONE.least - (y - THREAD.ringFrom))))
/** The outside of the halves, out from their wall, above the grip */
export const bodyOutside = (angle, y) => (y <= CONE.to ? cone(y) : bodyThread(angle, y))

/** Rounded ridges to hold on to, always an even number */
const bumps = (radius, angle) => BUMP * Math.cos(2 * Math.round(radius * Math.PI / 10) * angle)

/** How far round a station is from the middle of its half (mm) */
const fromMiddle = ({ isRound, radius }, { angle, side, along }) => (isRound ? radius * Math.abs(angle - Math.PI / 2) : side === 1 ? Math.abs(along) : Infinity)
/** How long the fill marks are, leaving room for the numbers on a short side (mm) */
const markLong = ({ isRound, flat }) => (isRound ? MARK.long : Math.min(MARK.long, 2 * (flat[0] - 8.5)))

/** The outline of a half at a station, anticlockwise: down the inside, then up the outside */
function halfSection(plan, station) {
  const { radius: r, depth, top, gap, marks, legs, isRound } = plan, { angle } = station
  const notch = MARK.deep * Math.max(0, Math.min(1, (markLong(plan) / 2 - fromMiddle(plan, station)) / 2 + 1)) // fades out at both ends
  const cuts = pour => marks.filter(m => m.pour === pour).reverse().flatMap(({ y }) => [[r, y + MARK.deep], [r + notch, y], [r, y - MARK.deep]])
  const wall = r + WALL, wedge = EDGE.thick + gap / 2, deep = EDGE.out + 0.2, grip = wall + GRIP + (isRound ? bumps(r, angle) : 0)
  return [
    [r, top], ...cuts('cap'), [r, depth + LINE], [r + LINE, depth], [r, depth - LINE], ...cuts('body'),
    [r, wedge], [r + deep, wedge - deep], [r + deep, deep - wedge], [r, -wedge], [r, -legs],
    [grip - 0.6, -legs], [grip, -legs + 0.6],
    ...(isRound ? [
      [grip, SHOULDER], [wall + cone(SHOULDER), SHOULDER], [wall + cone(CONE.to), CONE.to], [wall, CONE.to],
      ...range(THREAD.from, THREAD.to, 0.25).map(y => [wall + bodyThread(angle, y), y]),
    ] : [[grip, FRAME.from], [wall, FRAME.from]]), // a ledge for the frame to rest on
    [wall, top - 0.6], [wall - 0.6, top],
  ]
}

/** The numbers beside the fill marks, as solids to cut out of the inside of a half, and how far round they reach from its middle */
function markNumbers(plan, fonts) {
  const { radius, marks, isRound, flat } = plan
  const font = fonts.find(f => f.name === 'Arimo') ?? fonts[0]
  if (!font || !marks.length) return { solids: [], reach: 0 }
  const box = font.font.getPath('0', 0, 0, 100).getBoundingBox()
  const size = 100 * NUMBER.high / (box.y2 - box.y1)
  const wide = c => font.font.getAdvanceWidth(c, size)
  let reach = 0
  const solids = marks.flatMap(({ ml, y }, i) => { // on either side by turns, to have more room
    const digits = [...String(ml)], length = digits.reduce((sum, c) => sum + wide(c), 0), from = markLong(plan) / 2 + NUMBER.room
    if (!isRound && from + length + 1 > flat[0]) return [] // no room on this side
    reach = Math.max(reach, from + length)
    let along = i % 2 ? -from - length : from // to the right, seen from inside
    return digits.map(c => {
      const middle = along + wide(c) / 2
      along += wide(c)
      const station = isRound ? { angle: Math.PI / 2 + middle / radius } : onSide(flat, 1, middle)
      const [x, z] = isRound ? [Math.cos(station.angle), Math.sin(station.angle)] : [0, 1]
      return buildTextShape({ center: at([radius, y], station), normal: [-x, 0, -z], uBasis: [-z, 0, x], vBasis: [0, 1, 0], faceRadius: 1 },
        { text: c, size, depth: MARK.deep, mode: 'cut' }, font)
    }).filter(Boolean)
  })
  return { solids, reach }
}

/**
 * The part of the inside wall that has numbers, with them cut into it. Only a thin slice of wall behind it is worked on,
 * which is far quicker than cutting the whole half, and then only its inside is kept.
 * @param {Array} sections  those of the half that it covers
 * @param {number} count    how many of their points are on the inside wall, from the brim down
 */
function numberedWall(sections, count, { radius, flat }, numbers) {
  const slice = sections.map(({ points, ...station }) => {
    const inside = points.slice(0, count), back = radius + NUMBER.behind
    return { ...station, points: [...inside, [back, inside.at(-1)[1]], [back, inside[0][1]]] }
  })
  const polygons = sweep(slice, false)
  const ends = [slice[0], slice.at(-1)].map((section, e) => {
    polygons.push(...endOf(section.points, section, e === 1))
    const across = [-Math.sin(section.angle), Math.cos(section.angle)], [x, , z] = at([radius, 0], section)
    return p => (p[0] - x) * across[0] + (p[2] - z) * across[1] // how far a point is from this end
  })
  const [low, high] = [slice[0].points[count - 1][1], slice[0].points[0][1]]
  const isKept = points => !(
    points.every(p => Math.abs(p[1] - low) < 1e-5) || points.every(p => Math.abs(p[1] - high) < 1e-5)
    || ends.some(from => points.every(p => Math.abs(from(p)) < 1e-5))
    || points.every(p => outAt(flat, p[0], p[2]) > radius + NUMBER.behind - 0.05))
  // They are clear of each other, so they can be cut as one solid, which is far quicker than one at a time
  const cut = subtract(geom3.create(polygons), geom3.create(numbers.flatMap(n => geom3.toPolygons(n))))
  return geom3.toPolygons(cut).filter(p => isKept(poly3.toPoints(p)))
}

/** One half of the body, where it goes: the one with z above 0. It is printed twice. */
export function buildHalf(plan, fonts = []) {
  const { radius, top, legs, isRound, flat } = plan
  const { solids: numbers, reach } = markNumbers(plan, fonts)
  const step = 2 * Math.PI / SEGMENTS, long = markLong(plan) / 2
  const stations = isRound ? Array.from({ length: SEGMENTS / 2 + 1 }, (_, i) => ({ angle: i * step }))
    : roundRectangle(flat, [[], [long, long + 2, ...(numbers.length ? [reach + 1] : [])].flatMap(v => [-v, v])], true)
  const sections = stations.map(station => ({ ...station, points: halfSection(plan, station) }))
  const onWall = 1 + sections[0].points.findIndex(([r, y]) => r === radius && Math.abs(y - EDGE.thick) < 1) // down to the groove for the base
  const near = stations.map((station, i) => (fromMiddle(plan, station) < reach + 1 + (isRound ? radius * step : 1e-6) ? i : -1)).filter(i => i > 0 && i < stations.length - 1)
  const [first, last] = numbers.length ? [near[0], near.at(-1)] : [0, 0]
  const polygons = sweep(sections, false, (i, k) => k < onWall - 1 && i >= first && i < last)
  if (numbers.length) polygons.push(...numberedWall(sections.slice(first, last + 1), onWall, plan, numbers))

  // The flat sides, with the tongue on one and its groove in the other. Both are drawn as [x, y] and `into` the half.
  const side = (section, way, extra) => {
    /** The band round the path, anticlockwise, `wide` to each side of it. Its bends are of 45°. */
    const band = (wide, low, high) => {
      const [end, ...bends] = TONGUE.path.map(([out, y]) => [radius + out, Math.max(y, 1.2 - legs)]), across = wide * (Math.SQRT2 - 1)
      const edge = s => [[end[0] + s * wide, end[1] + low], ...bends.map(([x, y]) => [x + s * wide, y + s * across]), [bends.at(-1)[0] + s * wide, top - TONGUE.below + high]]
      return [...edge(1), ...edge(-1).reverse()]
    }
    const reach = TONGUE.out + extra, out = extra ? reach : -reach
    const mouth = band(TONGUE.half + extra, -extra, extra)
    const end = band(TONGUE.tip + extra, TONGUE.out - extra, extra - (TONGUE.half - TONGUE.tip)) // its lower end slopes by 45°, to print without supports
    const outline = section.filter((p, i) => { const q = section[(i + 1) % section.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-9 })
    const vec = list => list.map(([x, y]) => ({ x, y, equals: q => q.x === x && q.y === y }))
    const all = [...outline, ...mouth]
    const put = ([x, y], z = 0) => [way * (x + flat[0]), y, z]
    // Every face here looks away from the half, towards -z, however it was drawn
    const facing = points => { const [a, b, c] = points; return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) < 0 ? points : [...points].reverse() }
    for (const ids of ShapeUtils.triangulateShape(vec(outline), [vec(mouth)])) polygons.push(...triangle(...facing(ids.map(i => put(all[i])))))
    const n = mouth.length
    for (let i = 0; i < n / 2 - 1; i++) polygons.push(poly3.create(facing([end[i], end[i + 1], end[n - 2 - i], end[n - 1 - i]].map(p => put(p, out)))))
    mouth.forEach((_, i) => {
      const j = (i + 1) % n
      const wall = [put(mouth[i]), put(mouth[j]), put(end[j], out), put(end[i], out)]
      polygons.push(poly3.create(way > 0 ? wall.reverse() : wall))
    })
  }
  side(sections[0].points, 1, 0)
  side(sections.at(-1).points, -1, TONGUE.gap)
  return geom3.create(polygons)
}
/** Where the other half goes */
export const otherHalf = ([x, y, z]) => [-x, y, -z]

/** The inside of the screw ring at an angle, from the top down */
const ringInner = ({ radius, gap }, angle) =>
  [CONE.from, CONE.to, ...range(THREAD.ringFrom - 0.25, RING_TOP, 0.25)].map(y => [radius + WALL + ringInside(angle, y, gap), y]).reverse()
/** Its outside, from the bottom up */
const ringOuter = out => [[out - 0.6, CONE.from], [out, CONE.from + 0.6], [out, RING_TOP - 0.6], [out - 0.6, RING_TOP]]
const ringOut = (radius, angle) => radius + WALL + RING_WALL + bumps(radius, angle)

/** The ring that screws down over both halves, where it is when it first touches their cone. It is printed as it stands. */
export function buildScrewRing(plan) {
  return geom3.create(sweep(Array.from({ length: SEGMENTS }, (_, i) => {
    const angle = 2 * Math.PI * i / SEGMENTS
    return { angle, points: [...ringInner(plan, angle), ...ringOuter(ringOut(plan.radius, angle))] }
  }), true))
}

/*
 * A ring too wide for the printer is in two halves, the same as each other. Where they meet it is thicker, with an upright slot
 * across the join. A key goes in each slot from above. It is narrow in the middle and wide at both ends, with shoulders of 45°
 * for the halves to pull against, and a head that stops it falling through.
 */
const JOIN = {
  middle: 9.2, // of the slot, out from the wall
  shape: [[0, 1.6], [3.5, 1.6], [5.1, 3.2], [7.5, 3.2]], // half the width of the key, at distances from the join
  gap: 0.12, head: 5, headHigh: 2,
  lug: 11.5, ramp: 9, // how far the thicker part goes from the join, and how long it takes to get thinner
} // all in mm

/** Half of a split screw ring, from an angle of 0 to 180°. The other is turned as otherHalf. */
export function buildRingHalf(plan) {
  const { radius } = plan, wall = radius + WALL, slot = JOIN.shape.at(-1)[0]
  const fromJoin = angle => Math.min(angle, Math.PI - angle) * wall
  const outAt = angle => {
    const thick = Math.max(0, Math.min(1, (JOIN.lug + JOIN.ramp - fromJoin(angle)) / JOIN.ramp)), out = ringOut(radius, angle)
    return out + (wall + LUG_OUT - out) * thick
  }
  const special = [...JOIN.shape.map(p => p[0]), JOIN.lug, JOIN.lug + JOIN.ramp].map(d => d / wall)
  const step = 2 * Math.PI / SEGMENTS
  const marked = [...special, ...special.map(a => Math.PI - a)]
  const angles = [...marked, ...Array.from({ length: SEGMENTS / 2 + 1 }, (_, i) => i * step).filter(a => marked.every(m => Math.abs(m - a) > step / 10))].sort((a, b) => a - b)
  const wide = JOIN.shape.at(-1)[1] + JOIN.gap
  const [start, end] = [slot / wall, Math.PI - slot / wall]

  // Between the slots it is all one. The points where a slot starts are in every section, so that the faces meet.
  const main = angles.filter(a => a >= start && a <= end).map(angle => {
    const out = outAt(angle), [a, b] = [Math.min(wall + JOIN.middle - wide, out - 1.4), Math.min(wall + JOIN.middle + wide, out - 1)]
    return { angle, points: [...ringInner(plan, angle), [a, CONE.from], [b, CONE.from], ...ringOuter(out), [b, RING_TOP], [a, RING_TOP]] }
  })
  const polygons = sweep(main, false)
  for (const [from, to, isLast] of [[0, start, false], [end, Math.PI, true]]) {
    // Beside a slot there is a strip of ring on each side of it
    const strips = angles.filter(a => a >= from && a <= to).map(angle => {
      const k = JOIN.shape.findIndex(p => p[0] >= fromJoin(angle) - 1e-6), [p, q] = [JOIN.shape[Math.max(0, k - 1)], JOIN.shape[Math.max(0, k)]]
      const w = JOIN.gap + (q === p ? p[1] : p[1] + (q[1] - p[1]) * (fromJoin(angle) - p[0]) / (q[0] - p[0]))
      const [a, b] = [wall + JOIN.middle - w, wall + JOIN.middle + w]
      return [
        { angle, points: [...ringInner(plan, angle), [a, CONE.from], [a, RING_TOP]] },
        { angle, points: [[b, RING_TOP], [b, CONE.from], ...ringOuter(outAt(angle))] },
      ]
    })
    for (const n of [0, 1]) {
      const list = strips.map(s => s[n]), last = isLast ? list.at(-1) : list[0]
      polygons.push(...sweep(list, false), ...endOf(last.points, last, isLast))
    }
    const [a, b] = [wall + JOIN.middle - wide, wall + JOIN.middle + wide]
    polygons.push(...endOf([[a, CONE.from], [b, CONE.from], [b, RING_TOP], [a, RING_TOP]], { angle: isLast ? end : start }, isLast)) // the end of the slot
  }
  return geom3.create(polygons)
}

/** The key for the join of a split ring at an angle of 0. The other is turned as otherHalf. */
export function buildRingKey({ radius }) {
  const wall = radius + WALL, middle = wall + JOIN.middle, [low, high] = [CONE.from, RING_TOP]
  const side = JOIN.shape.map(([d, w], i) => [i === JOIN.shape.length - 1 ? d - JOIN.gap : d, w])
  const sections = [...side.slice(1).reverse().map(([d, w]) => [-d, w]), ...side].map(([d, w]) => ({
    angle: d / wall,
    points: [
      [middle - w, low], [middle + w, low], [middle + w, high], [middle + JOIN.head, high], [middle + JOIN.head, high + JOIN.headHigh],
      [middle - JOIN.head, high + JOIN.headHigh], [middle - JOIN.head, high], [middle - w, high],
    ],
  }))
  return geom3.create([...sweep(sections, false), ...endOf(sections[0].points, sections[0], false), ...endOf(sections.at(-1).points, sections.at(-1), true)])
}

/** The frame of a rectangular mold, where it rests on the halves. It is printed as it stands. */
export function buildFrame({ radius, flat }) {
  const wall = radius + WALL, { from, to, room, least, slope } = FRAME, out = wall + FRAME.out
  const slots = wedgePlaces(flat), ends = side => slots.filter(s => s.side === side).flatMap(s => [s.along - s.wide / 2, s.along + s.wide / 2])
  const outside = [[out - 0.6, from], [out, from + 0.6], [out, to - 0.6], [out - 0.6, to]]
  const plain = [[wall + room, to], [wall + room, from], ...outside]
  const slot = [[wall + least + slope * (to - from), to], [wall + least, from], ...outside]
  const inSlot = ({ side, along }, by) => slots.some(s => s.side === side && Math.abs(along + by - s.along) < s.wide / 2)
  return geom3.create(sweep(roundRectangle(flat, [0, 1, 2, 3].map(ends)).flatMap(station => {
    if (station.side === undefined) return [{ ...station, points: plain }]
    const [before, after] = [-0.01, 0.01].map(by => (inSlot(station, by) ? slot : plain))
    return before === after ? [{ ...station, points: before }] : [{ ...station, points: before }, { ...station, points: after }]
  }), true))
}

/** A wedge where it is when it first touches both the frame and the halves */
export function buildWedge({ radius, flat }, { side, along, wide }) {
  const wall = radius + WALL, thick = y => FRAME.least + FRAME.slope * (y - FRAME.from), { from, head, high, out, room } = WEDGE
  const points = [[wall, from], [wall + thick(from), from], [wall + thick(head), head], [wall + out, head], [wall + out, head + high], [wall, head + high]]
  const sections = [-1, 1].map(s => ({ ...onSide(flat, side, along + s * (wide - room) / 2), points }))
  return geom3.create([...sweep(sections, false), ...endOf(points, sections[0], false), ...endOf(points, sections[1], true)])
}

/** What squeezes the halves together, where it goes, in as many pieces as it needs. */
export function ringPieces(plan) {
  if (!plan.isRound) return [buildFrame(plan), ...wedgePlaces(plan.flat).map(w => buildWedge(plan, w))]
  if (!plan.isSplit) return [buildScrewRing(plan)]
  return [buildRingHalf(plan), buildRingKey(plan)].flatMap(s => [s, moved(s, otherHalf)])
}

/** The ring with the keys on it, where it goes on the base. Tape is stuck across its flat underside. */
export function buildKeyRing({ radius: r, keyHigh: high, inset, flat, keys }) {
  const { thick, out } = EDGE, { each } = KEYS, narrow = 2 * inset / r * 180 / Math.PI
  const inner = y => keyInside(r, y), wall = r - 0.1
  const plain = [[inner(0), 0], [r + out, 0], [r + out, thick - out], [r, thick], [wall, thick], [wall, thick], [inner(thick), thick], [inner(thick), thick]]
  const turn = at => (keys ? 1 : at / r) // on a circle the ends of a key point at its middle
  /** At a key, whose tip reaches further round at each end */
  const key = by => plain.map((p, i) => (i === 5 ? [wall, thick + high, by * turn(wall)] : i === 6 ? [inner(thick + high), thick + high, by * turn(inner(thick + high))] : p))
  /** The sections at a station, given whether there is a key just before and after it */
  const both = (station, before, after) => (before === after ? [{ ...station, points: after ? key(0) : plain }]
    : [{ ...station, points: before ? key(inset) : plain }, { ...station, points: after ? key(-inset) : plain }])

  if (keys) {
    const half = side => keys[side].long / 2 - inset
    return geom3.create(sweep(roundRectangle(flat, keys.map((_, side) => [-half(side), half(side)])).flatMap(station => {
      const inKey = by => station.side !== undefined && Math.abs(station.along + by) < half(station.side)
      return both(station, inKey(-0.001), inKey(0.001))
    }), true))
  }
  const step = 360 / SEGMENTS, inKey = d => each.some(([a, arc]) => Math.abs(((d - a + 540) % 360) - 180) < (arc - narrow) / 2 - 1e-6)
  const edges = each.flatMap(([a, arc]) => [a - (arc - narrow) / 2, a + (arc - narrow) / 2]).map(a => +((a + 360) % 360).toFixed(5))
  const angles = [...new Set([...Array.from({ length: SEGMENTS }, (_, i) => i * step), ...edges])].sort((a, b) => a - b)
  return geom3.create(sweep(angles.flatMap(d => both({ angle: d * Math.PI / 180 }, inKey((d - 0.01 + 360) % 360), inKey(d + 0.01))), true))
}

/** A line at a distance out from a convex outline, round at its corners. Those at different distances have matching points. */
function lineRound(outline, out) {
  const facing = outline.map(([x, z], i) => { const [x2, z2] = outline[(i + 1) % outline.length]; return Math.atan2(x - x2, z2 - z) })
  return outline.flatMap(([x, z], i) => {
    const from = facing.at(i - 1), turn = ((facing[i] - from) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI), steps = Math.ceil(turn / (Math.PI / 12))
    return Array.from({ length: steps + 1 }, (_, k) => from + turn * k / steps).map(a => [x + out * Math.cos(a), z + out * Math.sin(a)])
  })
}
/** The kind of a die in the middle of its outline, as loops of [x, z], to be read from above with x to the right */
function kindLoops({ label, silhouette }, font) {
  if (!font) return []
  let area = 0, middle = [0, 0]
  silhouette.forEach(([x, z], i) => {
    const [u, v] = silhouette[(i + 1) % silhouette.length], a = x * v - u * z
    area += a
    middle = [middle[0] + a * (x + u) / 3, middle[1] + a * (z + v) / 3]
  })
  middle = middle.map(v => v / area)
  const room = Math.min(...silhouette.map(([x, z], i) => { // to its nearest side
    const [u, v] = silhouette[(i + 1) % silhouette.length]
    return ((u - x) * (middle[1] - z) - (v - z) * (middle[0] - x)) / Math.hypot(u - x, v - z)
  }).filter(Number.isFinite))
  const tall = boxOf(font, 'H')[1], size = Math.min(KIND.high / tall, 2 * (room - KIND.clear) / Math.hypot(...boxOf(font, label)))
  if (size * tall < KIND.least) return []
  const { loops } = textLoops({ text: label, size }, font), all = loops.flat()
  const [cx, cy] = [0, 1].map(k => (Math.min(...all.map(p => p[k])) + Math.max(...all.map(p => p[k]))) / 2)
  return loops.map(loop => loop.map(([x, y]) => [middle[0] + x - cx, middle[1] - y + cy]))
}

/** What is on the top of the base within the outside of each line, as areas: { edge, holes }, `colored` or `plain` */
function topAreas({ dice }, fonts) {
  const font = fontFrom(fonts)
  return dice.map(die => {
    const [inside, outside] = [OUTLINE.room, OUTLINE.room + OUTLINE.wide].map(out => lineRound(die.silhouette, out))
    const loops = kindLoops(die, font), depth = loops.map((loop, i) => loops.filter((other, k) => k !== i && isIn(loop[0], other)).length)
    const areas = loops.map((edge, i) => ({ edge, holes: loops.filter((loop, k) => depth[k] === depth[i] + 1 && isIn(loop[0], edge)) }))
    return {
      outside,
      colored: [{ edge: outside, holes: [inside] }, ...areas.filter((_, i) => depth[i] % 2 === 0)],
      plain: [{ edge: inside, holes: loops.filter((_, i) => depth[i] === 0) }, ...areas.filter((_, i) => depth[i] % 2)],
    }
  })
}
/** An area as a flat surface at a height, facing up or down */
function flatArea({ edge, holes }, y, isUp) {
  const all = [edge, ...holes].flat(), vec = list => list.map(([x, y]) => ({ x, y, equals: q => q.x === x && q.y === y }))
  return ShapeUtils.triangulateShape(vec(edge), holes.map(vec)).flatMap(ids => {
    const [a, b, c] = ids.map(i => all[i]), up = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) > 0
    return triangle(...(up === isUp ? [a, b, c] : [a, c, b]).map(([x, z]) => [x, y, z]))
  })
}
/** The upright sides of an area, from the top of the base to the bottom of its colored parts. They look out of the area, or into it. */
const sidesOf = ({ edge, holes }, isInward) => [edge, ...holes].flatMap((loop, n) => {
  const area = loop.reduce((sum, [x, z], i) => { const [u, v] = loop[(i + 1) % loop.length]; return sum + x * v - u * z }, 0)
  const list = (area > 0) === ((n === 0) !== isInward) ? loop : [...loop].reverse()
  return list.flatMap((p, i) => {
    const q = list[(i + 1) % list.length], [a, b, c, d] = [[p[0], 0, p[1]], [q[0], 0, q[1]], [q[0], -OUTLINE.deep, q[1]], [p[0], -OUTLINE.deep, p[1]]]
    return [...triangle(a, b, c), ...triangle(a, c, d)]
  })
})

/** The lines round the dice and the kind of each, which fill the dips in the base in another color */
export const buildOutlines = (plan, fonts = []) => geom3.create(topAreas(plan, fonts).flatMap(t => t.colored)
  .flatMap(a => [...flatArea(a, 0, true), ...flatArea(a, -OUTLINE.deep, false), ...sidesOf(a, false)]))

/**
 * The base, where it goes for the first pour. Its edge is held by the groove in
 * the halves, and fits either way up. Its surface has to be plain: silicone under pressure pushes the tape into any dip, and a cap face
 * that isn't level with the silicone round it leaves a hollow in the cap that resin can't fill. So the lines and letters that show where the
 * dice go are set into it, level with the rest, and see-through tape goes over them. They only work printed together with it.
 */
export function buildBase(plan, fonts = []) {
  const { radius: r, isRound, flat } = plan
  const { thick, out } = EDGE
  const stations = isRound ? Array.from({ length: SEGMENTS / 2 }, (_, i) => ({ angle: 4 * Math.PI * i / SEGMENTS })) : roundRectangle(flat)
  const loop = (radius, y) => stations.map(station => at([radius, y], station))
  const levels = [loop(r, -thick), loop(r + out, out - thick), loop(r + out, 0)]
  const tops = topAreas(plan, fonts), colored = tops.flatMap(t => t.colored)
  return geom3.create([
    poly3.create(levels[0]), ...flatArea({ edge: levels.at(-1).map(([x, , z]) => [x, z]), holes: tops.map(t => t.outside) }, 0, true),
    ...tops.flatMap(t => t.plain).flatMap(a => flatArea(a, 0, true)),
    ...colored.flatMap(a => [...flatArea(a, -OUTLINE.deep, true), ...sidesOf(a, true)]), // the dips
    ...[0, 1].flatMap(l => levels[l].map((p, i) => { const j = (i + 1) % levels[l].length; return poly3.create([p, levels[l + 1][i], levels[l + 1][j], levels[l][j]]) })),
  ])
}

/** Turned by 45° on the bed, where something half round takes up least of its width */
const diagonal = ([x, y, z]) => [(x - z) * Math.SQRT1_2, y, (x + z) * Math.SQRT1_2]

/** Everything to print for a mold: [{ name, solid, inlay }], where only the base has an inlay, see exportThings. All of it is used for both pours. */
export function moldParts(plan, fonts) {
  const half = buildHalf(plan, fonts), wide = plan.isRound && 2 * (plan.radius + WALL + GRIP + BUMP) > BED - 6
  const body = wide ? moved(half, diagonal) : half
  const [ringHalf, ringKey] = plan.isSplit ? [moved(buildRingHalf(plan), diagonal), moved(buildRingKey(plan), baseOver)] : []
  const onItsSide = ([x, y, z]) => [x, z, -y] // where a wedge needs no supports, and is strongest
  const named = (name, ...solids) => solids.map((solid, i) => ({ name: solids.length > 1 ? `${name} ${i + 1}` : name, solid }))
  const ring = !plan.isRound ? [...named('Frame', buildFrame(plan)), ...named('Wedge', ...wedgePlaces(plan.flat).map(w => moved(buildWedge(plan, { ...w, side: 0 }), onItsSide)))]
    : plan.isSplit ? [...named('Screw ring half', ringHalf, ringHalf), ...named('Ring join key', ringKey, ringKey)] : named('Screw ring', buildScrewRing(plan))
  // The base is printed upside down, so that the side the dice go on is against the bed, where it comes out smoothest. The second color is only in its first layers.
  const base = { name: 'Base', solid: moved(buildBase(plan, fonts), baseOver), inlay: { name: 'Dice outlines', solid: moved(buildOutlines(plan, fonts), baseOver) } }
  return [...named('Mold half', body, body), ...ring, base, ...named('Key ring', buildKeyRing(plan))]
}
