import * as jscad from '@jscad/modeling'
import { dot3, normalize3 } from '../geometry/vectorMath.js'
import { facesFromPlanes } from '../geometry/convexDie.js'
import { poseTurn, standOn, turnFace, turnBetween } from '../geometry/diePose.js'
import { faceValue } from '../geometry/dieNumbering.js'
import { outlineAround } from '../geometry/outlineAround.js'
import { sharpFaces } from './buildDie.js'
import { block, circle, sealed } from './blocks.js'
import { pocketLabels, asOne } from './caseMarks.js'
import { ringBeside, placedRing } from './caseRing.js'
import { planLid, lidParts, heightWithLid, CORNER, LID_WALL, CLIP_WALL, LEAST_WIDTH } from './caseLid.js'

/*
 * A tray to keep a set in, for printing on an FDM printer without supports.
 *
 * Every die has its highest number up, in a pocket of its own shape. Most lie on
 * a face. Those with no face opposite another, like a D4, sit point down instead
 * so that they still have a flat side up. Pockets only ever get wider upwards,
 * so dice lift straight out.
 *
 * Fingers go in a channel between rows, or in from the edge of the tray. With a
 * lid (see caseLid.js) the edges are closed, with room for fingers inside them.
 */

export const BED = 256 // the printer bed that cases should fit on, each way (mm)

const FLOOR = 2.4      // under the deepest pocket (mm)
const MARGIN = 2       // round the outside (mm)
const WALL = 1.6       // between dice, where they are widest (mm)
const CHANNEL = 10     // width of the finger channel between rows (mm)
const NOTCH = 14       // width of the opening for a finger beside each die (mm)
const NOTCH_SHARE = 0.6 // but no more than this much of the die's width, so that it can't slide out
const UNDER = 3        // how far notches reach in under the widest part of a die (mm)
const LIP = 0.6        // channels and notches stop this far above the bottom of the pocket (mm)
const SCOOP = 6.5      // with a lid, room for a finger between a die and the front or back wall (mm)
const LONG = 1.35      // a die this much longer than it is wide lies along the row
const EXACT = 1e-6     // rounding errors when comparing sizes (mm)
const LEAST_FLAT = 0.9 // how level the face on top has to be, as the upward part of its direction

const { geom3, poly3 } = jscad.geometries
const { union, subtract } = jscad.booleans
const { translate } = jscad.transforms

/** How far decoration stands out from the faces (mm) */
const raisedBy = faces => Math.max(0, ...faces.flatMap(({ texts = [], svgs = [], border }) =>
  [...texts.filter(t => t.text), ...svgs.filter(s => s.svgData), ...(border ? [border] : [])]
    .filter(e => e.mode === 'emboss').map(e => e.depth ?? 0.8)))

const spun = angle => {
  const c = Math.cos(angle), s = Math.sin(angle)
  return ([x, y, z]) => [c * x + s * z, y, c * z - s * x]
}
const spanOf = (points, k) => [Math.min(...points.map(p => p[k])), Math.max(...points.map(p => p[k]))]

/** Height of a die as it lies, and its widest point seen from above (mm) */
function sizeOf(faces) {
  const points = faces.flatMap(f => f.vertices)
  const [low, high] = spanOf(points, 1)
  return { height: high - low, width: Math.max(...points.map(a => Math.max(...points.map(b => Math.hypot(a[0] - b[0], a[2] - b[2]))))) }
}

/** Lay a die down, turned to be read from the front, and shape its pocket. The bottom of both is at a height of 0. */
function layDie(die, { clearance, depth, ownSizes }) {
  const sharp = sharpFaces({ ...die, pose: null })
  const value = faceValue(die.diceType)
  const values = die.faces.map(f => f.texts.map(t => parseFloat(t.text)).filter(n => !isNaN(n)).map(value))
  const [bottom] = standOn(sharp, 'face', values)
  let lay = poseTurn({ stand: 'face', on: [bottom] }, sharp) ?? (p => p)
  let laid = sharp.map(f => turnFace(f, lay))
  const highest = Math.max(...values.flat())
  const findTop = () => laid.map((f, i) => ({ f, i })).filter(({ i }) => values[i]?.includes(highest))
    .reduce((a, b) => (!a || b.f.normal[1] > a.f.normal[1] + 1e-6 ? b : a), null)
  let top = findTop()
  const tipDown = Boolean(top) && top.f.normal[1] < LEAST_FLAT
  if (tipDown) {
    const m = turnBetween(sharp[top.i].normal, [0, 1, 0])
    lay = p => m.map(row => dot3(row, p))
    laid = sharp.map(f => turnFace(f, lay))
    top = findTop()
  }

  // Which way round: long dice along the row, others so that the number on top reads upright
  let up = null // the top of the number, seen from above
  if (top) {
    const rot = (die.faces[top.i].texts.find(t => value(parseFloat(t.text)) === highest)?.rot ?? 0) * Math.PI / 180
    up = [0, 1, 2].map(k => top.f.uBasis[k] * Math.sin(rot) + top.f.vBasis[k] * Math.cos(rot))
  }
  const upright = up ? Math.atan2(up[0], up[2]) : 0
  const outline = outlineAround(laid.flatMap(f => f.vertices.map(v => [v[0], v[2]])))
  const boxes = outline.map(([x, z], i) => {
    const [x2, z2] = outline[(i + 1) % outline.length]
    const angle = Math.atan2(z2 - z, x2 - x)
    const points = outline.map(([a, b]) => spun(angle)([a, 0, b]))
    const [wide, deep] = [0, 2].map(k => spanOf(points, k)).map(([lo, hi]) => hi - lo)
    return { angle, area: wide * deep, ratio: wide / deep }
  })
  const snug = boxes.reduce((a, b) => (b.area < a.area - 1e-6 ? b : a))
  const isLong = Math.max(snug.ratio, 1 / snug.ratio) > LONG
  let angle = Math.PI - upright // the number's top points away from you
  if (isLong || !up) {
    angle = snug.angle + (snug.ratio < 1 ? Math.PI / 2 : 0)
    if (up && spun(angle)(up)[2] > 0.01) angle += Math.PI
  }
  const spin = spun(angle)

  let faces = laid.map(f => turnFace(f, spin))
  // A die you already have can be another size, or taller or wider for its size
  const natural = sizeOf(faces)
  const own = ownSizes?.[die.id]
  const [tall, wide] = [(own?.height ?? natural.height) / natural.height, (own?.width ?? natural.width) / natural.width]
  const scaled = ([x, y, z]) => [x * wide, y * tall, z * wide]
  if (own) {
    faces = faces.map(f => ({
      ...f, vertices: f.vertices.map(scaled), center: scaled(f.center),
      normal: normalize3([f.normal[0] / wide, f.normal[1] / tall, f.normal[2] / wide]),
    }))
  }
  const [low, high] = spanOf(faces.flatMap(f => f.vertices), 1)
  const height = high - low
  const raised = raisedBy(die.faces)
  const grown = facesFromPlanes(faces.map((f, i) => ({
    normal: f.normal, d: dot3(f.normal, f.vertices[0]) + raised + (i === bottom && !tipDown ? 0 : clearance),
  }))).filter(f => f.vertices.length)
  // Without a flat bottom, it sinks into the gap until it rests on the walls below it
  const sink = tipDown ? Math.min(...faces.filter(f => f.normal[1] < -0.01).map(f => clearance / -f.normal[1])) : 0
  const lift = -Math.min(...grown.flatMap(f => f.vertices.map(v => v[1])))
  const points = grown.flatMap(f => f.vertices).map(([x, y, z]) => [x, y + lift, z])
  const pocketDepth = Math.max(1, depth / 100 * height)

  // The space the die sweeps as it is lifted out: its undersides, then straight up from its widest outline
  // (outlines are slightly rounded, so go back to the exact corners, where the walls have to meet)
  const rim = outlineAround(points.map(([x, , z]) => [x, z])).map(([x, z]) => {
    const p = points.reduce((a, b) => (Math.hypot(b[0] - x, b[2] - z) < Math.hypot(a[0] - x, a[2] - z) ? b : a))
    return [p[0], p[2]]
  })
  const sides = rim.map(([x, z], i) => {
    const [x2, z2] = rim[(i + 1) % rim.length]
    const normal = normalize3([z2 - z, 0, x - x2])
    return { normal, d: normal[0] * x + normal[2] * z }
  })
  const under = grown.filter(f => f.normal[1] < -1e-4).map(f => ({ normal: f.normal, d: dot3(f.normal, f.vertices[0]) + f.normal[1] * lift }))
  const pocket = facesFromPlanes([...under, ...sides, { normal: [0, 1, 0], d: pocketDepth + 1 }]).filter(f => f.vertices.length)
  // Corners of what stands out of the pocket, with heights measured from the rim
  const above = grown.flatMap(f => f.vertices.flatMap((v, i) => {
    const a = [v[0], v[1] + lift - pocketDepth, v[2]]
    const w = f.vertices[(i + 1) % f.vertices.length], b = [w[0], w[1] + lift - pocketDepth, w[2]]
    const crossing = a[1] * b[1] < 0 ? [a.map((x, k) => (k === 1 ? 0 : x + (b[k] - x) * a[1] / (a[1] - b[1])))] : []
    return [...(a[1] >= 0 ? [a] : []), ...crossing]
  }))
  return {
    top: high + lift - sink + raised, // the highest point of the die
    above,
    label: die.diceType.toUpperCase(),
    natural, // its height and width as designed
    rim,
    // The flat bottom of the pocket, if it has one
    floor: tipDown ? null : grown.find(f => f.normal[1] < -0.9999)?.vertices.map(([x, , z]) => [x, z]) ?? null,
    place: p => { const [x, y, z] = scaled(spin(lay(p))); return [x, y + lift - sink, z] },
    pocket, pocketDepth, height, clearance,
    x: spanOf(rim, 0), z: spanOf(rim, 1),
  }
}

/**
 * Lay out a tray for some dice.
 *
 * @param {Array}  dice      as from getSetDice
 * @param {object} settings  { clearance: gap all round each die (mm), depth: how much of its height is in the pocket (%),
 *   lid: whether it has a hinged lid, hingeGap: between the moving parts of the hinge (mm),
 *   stackable: whether it has a ridge and grooves for stacking, if it has a lid,
 *   ridgeSqueeze: how far the ridge's ribs are squeezed by the lid (mm), labels: whether each pocket says what goes in it,
 *   ownSizes: { height, width } by id (mm), of real dice that differ from the ones here,
 *   sized: whether to make it caseWidth x caseDepth x caseHeight (mm), as closedSize gives them, if the dice fit }
 * @returns {{ size: number[], dice: Array, print: number[], lid: object, ring: object }} `print` is the room the case takes on the printer,
 *   and `ring.print` with its stacking ridge beside it. `ring` is null if there is none, or no room for it on the bed. size is [width, height, depth] in mm. The tray is centred on x = z = 0, with
 *   its underside at a height of 0. `least` is the smallest closed size
 *   these dice need, if they don't fit in the size asked for: the case is then larger. Each die has `place`, which takes a point on the die to where it goes in the tray.
 */
export function planCase(dice, settings) {
  const hinged = Boolean(settings.lid)
  const margin = hinged ? LID_WALL + 0.6 : MARGIN // at the sides
  const behind = hinged ? LID_WALL + SCOOP : MARGIN, before = hinged ? CLIP_WALL + SCOOP : MARGIN
  const laid = dice.map(d => layDie(d, settings))
  const wide = d => d.x[1] - d.x[0], deep = d => d.z[1] - d.z[0]
  const rowWidth = row => row.reduce((sum, d) => sum + wide(d), 0) + WALL * (row.length - 1)
  const rowDepth = row => Math.max(...row.map(deep))
  const between = CHANNEL + 2 * WALL
  const sizeOf = rows => [Math.max(hinged ? LEAST_WIDTH : 0, ...rows.map(r => rowWidth(r) + 2 * margin)),
    rows.reduce((sum, row) => sum + rowDepth(row), 0) + between * (rows.length - 1) + behind + before]

  const alone = FLOOR + Math.max(...laid.map(d => d.pocketDepth))
  const leastHeight = hinged ? heightWithLid(alone, laid, settings.stackable) : alone
  const asked = settings.sized ? [settings.caseWidth, settings.caseHeight / (hinged ? 2 : 1), settings.caseDepth] : null

  // Keep the dice in order, but break them into rows wherever makes the smallest tray that isn't a long strip
  let best = null
  const tryRows = (rows, rest) => {
    if (rest.length) {
      if (rows.length < 4) for (let n = 1; n <= rest.length; n++) tryRows([...rows, rest.slice(0, n)], rest.slice(n))
      return
    }
    const [w, tray] = sizeOf(rows)
    const d = hinged ? 2 * tray : tray // the lid lies behind it
    const long = (a, b) => Math.max(1, Math.max(a, b) / Math.min(a, b) / 1.8)
    const score = w * d * long(w, d) * (hinged ? long(w, tray) : 1)
      * (Math.max(w, d + (hinged ? 20 : 0)) > BED ? 1000 : 1) // with the hinge and clip
      * (asked && (w > asked[0] + EXACT || tray > asked[2] + EXACT) ? 1e6 : 1)
    if (!best || score < best.score - 1e-6) best = { score, rows }
  }
  tryRows([], laid)
  const { rows } = best
  const [leastWidth, leastDepth] = sizeOf(rows)
  const least = [leastWidth, leastHeight, leastDepth]
  const size = asked ? least.map((v, k) => Math.max(v, asked[k])) : least
  const [width, height, depth] = size
  const isShort = Boolean(asked) && least.some((v, k) => v > asked[k] + EXACT)

  const placed = [], channels = []
  let z = -depth / 2 + behind + (depth - leastDepth) / 2 // any spare depth is shared by the front and back
  rows.forEach((row, r) => {
    // Share out any spare width evenly
    const spare = (width - 2 * margin - rowWidth(row)) / (row.length + 1)
    const last = r === rows.length - 1
    const front = z + rowDepth(row) // of this row
    let x = -width / 2 + margin + spare
    for (const d of row) {
      // The first and last rows keep close to the channel, those between go in the middle
      const middle = rows.length > 1 && r === 0 ? front - deep(d) / 2 : rows.length > 1 && last ? z + deep(d) / 2 : (z + front) / 2
      const at = [x - d.x[0], height - d.pocketDepth, middle - (d.z[0] + d.z[1]) / 2]
      placed.push({
        ...d, at, place: p => d.place(p).map((v, k) => v + at[k]),
        // How far its notches go: into the channel, or out through the side of the tray
        reach: [r ? z - WALL - CHANNEL / 2 : hinged ? -depth / 2 + LID_WALL : -depth / 2 - 1, last ? (hinged ? depth / 2 - CLIP_WALL : depth / 2 + 1) : front + WALL + CHANNEL / 2],
      })
      x += wide(d) + WALL + spare
    }
    if (!last) {
      const beside = [...row, ...rows[r + 1]]
      channels.push({ z: front + WALL + CHANNEL / 2, down: Math.max(...beside.map(d => d.pocketDepth)) })
    }
    z = front + between
  })
  return { ...finish(size, placed, channels, margin, settings), least: isShort ? closedSize({ size: least, lid: hinged }) : null }
}

/** Width, depth and height of a case when it is shut, without its hinge, clip and ridge: what to measure to match one (mm) */
export const closedSize = ({ size: [width, height, depth], lid }) => [width, depth, lid ? 2 * height : height]

function finish(size, dice, channels, margin, settings) {
  const lid = settings.lid ? planLid(size, settings.hingeGap, Boolean(settings.stackable)) : null
  const plan = { size, dice, channels, margin, lid, print: lid?.print ?? size, ridgeSqueeze: settings.ridgeSqueeze ?? 0.15, labels: Boolean(settings.labels) }
  return { ...plan, ring: lid?.stackable ? ringBeside(plan, BED) : null }
}

/** A short piece of hinge and clip, to find out which gap suits a printer before printing a whole case */
export const planHingeTest = settings => finish([LEAST_WIDTH, 14, 16], [], [], 0, { ...settings, lid: true })

/** The tray before anything is cut out of it, and what to cut */
function caseParts({ size: [width, height, depth], dice, channels, margin, labels, lid }, fonts) {
  const [cx, cz] = [width / 2 - CORNER, depth / 2 - CORNER]
  const tray = block(outlineAround([[cx, cz], [-cx, cz], [-cx, -cz], [cx, -cz]].flatMap(([x, z]) => circle(x, z, CORNER, 48))), 0, height)
  const openings = [] // outlines of what is cut out of the top
  const cuts = dice.flatMap(({ rim, pocket, pocketDepth, x, z, at, reach }) => {
    const middle = (x[0] + x[1]) / 2 + at[0]
    const half = Math.min(NOTCH, NOTCH_SHARE * (x[1] - x[0])) / 2
    const notch = (from, to) => {
      const outline = outlineAround([[middle - half, from], [middle + half, from], [middle + half, to], [middle - half, to]])
      openings.push(outline)
      return block(outline, height - pocketDepth + Math.min(LIP, pocketDepth / 3), height + 1)
    }
    openings.push(outlineAround(rim.map(([a, b]) => [a + at[0], b + at[2]])))
    return [
      translate(at, geom3.create(pocket.map(f => poly3.create(f.vertices.map(v => [...v]))))),
      notch(reach[0], z[0] + at[2] + UNDER),
      notch(z[1] + at[2] - UNDER, reach[1]),
    ]
  })
  // Channels run almost from side to side, with rounded ends
  const end = width / 2 - margin - CHANNEL / 2
  for (const { z, down } of channels) {
    const outline = outlineAround([-end, end].flatMap(x => circle(x, z, CHANNEL / 2, 48)))
    openings.push(outline)
    cuts.push(block(outline, height - down + LIP, height + 1))
  }
  let unlabelled = []
  if (labels) {
    const side = 1.5
    const { cuts: marks, missing } = pocketLabels(dice, height, openings,
      [side - width / 2, width / 2 - side, side - depth / 2, depth / 2 - (lid ? CLIP_WALL + 0.5 : side)], fonts)
    if (marks.length) cuts.push(asOne(marks))
    unlabelled = missing
  }
  return { tray, cuts, unlabelled }
}

/**
 * The case as JSCAD solids, { tray, lid, ring }, where they are printed. The lid and ring are null if it has none.
 * `unlabelled` lists any dice whose label has no room.
 * @param {Array} fonts  needed for labels
 * @param {object} mark  what to engrave on the lid: see lidMark
 */
export function buildCase(plan, fonts = [], mark = null) {
  const { tray, cuts, unlabelled } = caseParts(plan, fonts)
  if (!plan.lid) return { tray: sealed(nudge => subtract(tray, ...cuts.map(nudge)), 'tray'), lid: null, ring: null, unlabelled }
  const { add, cut, buildLid } = lidParts(plan, mark)
  return {
    tray: sealed(nudge => union(subtract(tray, ...cut, ...cuts.map(nudge)), ...add.map(nudge)), 'tray'),
    lid: buildLid(),
    ring: plan.ring && placedRing(plan),
    unlabelled,
  }
}
