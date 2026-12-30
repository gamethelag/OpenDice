import * as jscad from '@jscad/modeling'
import { outlineAround } from '../geometry/outlineAround.js'
import { block, circle, bar, sealed } from './blocks.js'
import { ringGroove, RING_ROOM, clearOfRing } from './caseRing.js'
import { lidMark } from './caseMarks.js'

/*
 * A lid for the dice case, printed in one go with it: open, flat on the bed
 * behind the tray, already joined by its hinge.
 *
 * Tray and lid are equally tall and the hinge turns about the level of their
 * rims, so the lid folds over exactly onto the tray. The hinge's pins and
 * sockets are 45° cones and everything that sticks out slopes at 45°, so
 * nothing needs supports.
 *
 * The clip's hook is on the lid and stiff. What gives is a strip of the tray's
 * front wall, loose all along but for its ends: it bends along the printed
 * lines, where an upright tongue would bend across the layers and snap.
 */

export const CORNER = 4     // rounding of the corners of tray and lid (mm)
export const LID_WALL = 2.4 // walls of the lid, and behind the tray (mm)
const ROOF = 2              // thickness of the lid's top (mm)
const HEADROOM = 0.6        // between the dice and the lid (mm)
const SEAM = 0.2            // between the rims, so that they don't keep the clip from closing (mm)

const PLAY = 0.2            // round the dice in the lid, besides the play in the hinge (mm)
const THIN = 0.8            // walls between recesses that would be thinner than this are left out (mm)

const BARREL = 4            // radius of the hinge (mm)
const PIN = 2.6, PIN_TIP = 0.6 // radius of the pins (mm)
const KNUCKLES = [6, 9, 6]  // lengths of the hinge's parts: tray, lid, tray (mm)
const TWO_HINGES = 70       // trays at least this wide have two, and others one long one, so that the lid can't twist (mm)
const BESIDE = 5            // from the side of the tray to the hinge (mm)

const STRIP = 1.2           // thickness of the strip that bends (mm)
const STRIP_LENGTH = 40     // (mm)
const SLOT = 1.8            // room behind it (mm)
const GRIP = 0.6            // how far the hook catches, once the hinge's play is taken up (mm)
const RIDGE_AT = 3.2        // middle of the ridge below the rim (mm)
const RIDGE_WIDTH = 14, HOOK_WIDTH = 18 // (mm)
export const CLIP_WALL = STRIP + SLOT + 1.6 // all of the front wall, with the slot in it (mm)

const LEAST_HEIGHT = 12     // for the hinge and clip to fit (mm)
export const LEAST_WIDTH = 50 // for a strip that is long enough to bend (mm)

const { geom3 } = jscad.geometries
const { union, subtract } = jscad.booleans
const { translate, rotateY } = jscad.transforms

/** How tall both halves have to be for the dice to fit */
export const heightWithLid = (trayHeight, dice, stackable) => {
  const extra = stackable ? RING_ROOM : 0
  return Math.max(LEAST_HEIGHT, trayHeight + extra, ...dice.map(d => d.top - d.pocketDepth + HEADROOM + ROOF + extra))
}

/** How far the lid can shift in its hinge: the pins are 45° cones, so more than the gap between them and their sockets */
const shift = gap => gap * Math.SQRT2

/** Where the hinge turns, and how much room tray and lid take on the bed as [width, height, depth] */
export function planLid([width, height, depth], gap, stackable) {
  const out = BARREL + gap + 0.1 // from the back of the tray to the middle of the hinge
  const { reach, top } = clipSizes(gap)
  return { gap, out, stackable, front: ridgeOut(gap), axis: { y: height, z: -depth / 2 - out }, print: [width, height + top, 2 * depth + 2 * out + reach + ridgeOut(gap)] }
}

const ridgeOut = gap => GRIP + shift(gap) + 0.4
function clipSizes(gap) {
  const inner = ridgeOut(gap) + 0.3 // from the front of the tray to the inside of the hook
  const bump = inner - 0.4
  const at = RIDGE_AT + GRIP + shift(gap) + 0.2 // middle of the hook's bump below the rim
  return { inner, bump, at, reach: inner + 3.6, top: at + bump + 1.7 }
}

/** Turn a point from where the lid is printed to where it is when it has closed by this angle (radians; π is shut) */
export const closeLid = ({ axis }, angle) => ([x, y, z]) => {
  const c = Math.cos(angle), s = Math.sin(angle)
  const up = y - axis.y, back = axis.z - z
  return [x, axis.y + up * c + back * s, axis.z - back * c + up * s]
}

/** A cone along x, from radius r at x to a blunt end */
function cone(x, way, r, length, { y, z }) {
  const solid = jscad.primitives.cylinderElliptic({
    height: length, startRadius: [r, r], endRadius: [r - length, r - length], center: [0, 0, length / 2], segments: 32,
  })
  return translate([x, y, z], rotateY(way * Math.PI / 2, solid))
}

/** Section of a part of the hinge: a barrel on a bracket that rises from the wall at 45° */
function knuckle(out, height) {
  const inset = 0.3 // below the rim, so as not to line up with it
  const end = Math.PI + Math.asin(inset / BARREL)
  const arc = Array.from({ length: 41 }, (_, i) => {
    const a = -Math.PI / 4 + (end + Math.PI / 4) * i / 40
    return [out + BARREL * Math.cos(a), height + BARREL * Math.sin(a)]
  })
  return [[-1, height - inset], [-1, height - out - 1 - BARREL * Math.SQRT2], ...arc]
}

/** Where the outline of a convex shape is at this z, as [least x, greatest x], or null if it isn't there */
function across(outline, z) {
  const xs = outline.flatMap(([x, y], i) => {
    const [x2, y2] = outline[(i + 1) % outline.length]
    return (y <= z) !== (y2 <= z) ? [x + (x2 - x) * (z - y) / (y2 - y)] : []
  })
  return xs.length ? [Math.min(...xs), Math.max(...xs)] : null
}

/**
 * What to cut out of a solid lid for the dice, as outlines with the level of their floor, where the lid is printed.
 * The floors keep the dice in their pockets. As the lid swings, the top of a die
 * comes in further from the hinge than where it ends up, so there is room for that too.
 */
function recesses(dice, height, axis, play) {
  const cuts = dice.filter(d => d.above.length).map(({ at, above, top, pocketDepth, clearance }) => {
    const extra = Math.max(clearance, play) + PLAY - clearance
    const points = above.flatMap(([x, y, z]) => {
      const away = z + at[2] - axis.z
      return [away, Math.hypot(away, y)].flatMap(r => circle(x + at[0], axis.z - r, extra, 16))
    })
    return { outline: outlineAround(points), floor: height - (top - pocketDepth) - HEADROOM }
  })
  const openings = []
  for (const a of cuts) for (const b of cuts) {
    // Where the wall between a and b, on its right, is too thin to print
    const middle = c => c.outline.reduce((sum, p) => sum + p[0], 0) / c.outline.length
    if (a === b || middle(a) >= middle(b)) continue
    const sides = []
    for (let z = Math.min(...a.outline.map(p => p[1])); z < Math.max(...a.outline.map(p => p[1])); z += 0.1) {
      const [l, r] = [across(a.outline, z), across(b.outline, z)]
      if (l && r && r[0] - l[1] > 0 && r[0] - l[1] < THIN) sides.push([l[1] - 0.3, z], [r[0] + 0.3, z])
    }
    const long = sides.length ? sides.at(-1)[1] - sides[0][1] : 0
    if (long > 0.3) openings.push({ outline: outlineAround(sides), floor: Math.max(a.floor, b.floor) + 0.02 })
  }
  return [...cuts, ...openings]
}

/** What to add to a tray and cut out of it for the hinge and clip, and the lid itself. `mark` is what to engrave on it, see lidMark. */
export function lidParts({ size: [width, height, depth], dice, lid: { gap, out, stackable, axis } }, mark = null) {
  const back = -depth / 2, front = depth / 2
  const lidNear = back - 2 * out, lidFar = lidNear - depth
  const add = [], lidAdd = [], lidCuts = []

  // Hinge
  const [first, short, last] = KNUCKLES
  const two = width >= TWO_HINGES
  const whole = two ? first + short + last + 2 * gap : width - 2 * BESIDE
  const side = width / 2 - BESIDE - whole / 2
  const section = knuckle(out, height)
  const pin = PIN - PIN_TIP
  for (const x of two ? [-side, side] : [0]) {
    const a = x - whole / 2 + first, b = x + whole / 2 - last // where the tray's parts end
    add.push(bar(section, [a - first, a], back, -1), bar(section, [b, b + last], back, -1),
      cone(a - 0.1, 1, PIN + 0.1, pin + 0.1, axis), cone(b + 0.1, -1, PIN + 0.1, pin + 0.1, axis))
    lidAdd.push(bar(section, [a + gap, b - gap], lidNear, 1))
    // The same cones, larger by the gap all over
    const larger = PIN + shift(gap)
    lidCuts.push(cone(a, 1, larger, pin + gap * 1.5, axis), cone(b, -1, larger, pin + gap * 1.5, axis))
  }

  // Clip
  const { inner, bump, at, reach, top } = clipSizes(gap)
  const ridge = ridgeOut(gap), y = height - RIDGE_AT
  add.push(bar([[-0.5, y - ridge - 0.5], [ridge, y], [-0.5, y + ridge + 0.5]], [-RIDGE_WIDTH / 2, RIDGE_WIDTH / 2], front, 1))
  const strip = Math.min(STRIP_LENGTH, width - 12) / 2
  const slot = block(outlineAround([-strip, strip].flatMap(x => [[x, front - STRIP], [x, front - STRIP - SLOT]])), -1, height + 1)
  const thick = inner + 2.4
  lidAdd.push(bar([
    [-1, -SEAM - 0.1], [-1, -thick - 4], [thick, -3], [thick, top - 1 - (reach - thick)], [reach, top - 1], [reach, top],
    [inner, top], [inner, at + bump], [inner - bump, at], [inner, at - bump], [inner, -SEAM - 0.1],
  ].map(([u, v]) => [u, v + height]), [-HOOK_WIDTH / 2, HOOK_WIDTH / 2], lidFar, -1))

  // Lid
  const [cx, cz] = [width / 2 - CORNER, depth / 2 - CORNER]
  const shell = outlineAround([[cx, cz], [-cx, cz], [-cx, -cz], [cx, -cz]].flatMap(([x, z]) => circle(x, z + (lidNear + lidFar) / 2, CORNER, 48)))
  const roof = ROOF + (stackable ? RING_ROOM : 0)
  // Cut one by one, as a name and a logo can overlap
  const engraved = mark ? lidMark(clearOfRing([width, height, depth], stackable), (lidNear + lidFar) / 2, mark) : []
  const room = recesses(dice, height, axis, gap).map(({ outline, floor }) => block(outline, Math.max(roof, floor), height + 1))
  return {
    add, cut: [slot, ...(stackable ? [ringGroove([width, depth], 0)] : [])],
    buildLid: () => sealed(nudge => {
      const box = subtract(block(shell, 0, height - SEAM), ...room.map(nudge))
      return subtract(union(box, ...lidAdd.map(nudge)), ...lidCuts, ...engraved.map(nudge), ...(stackable ? [ringGroove([width, depth], (lidNear + lidFar) / 2)] : []))
    }, 'lid'),
  }
}

/** All the parts of a case as one shape, to print */
export const together = ({ tray, lid, ring }) => geom3.create([tray, lid, ring].filter(Boolean).flatMap(g => geom3.toPolygons(g)))
