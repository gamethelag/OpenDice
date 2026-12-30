import * as jscad from '@jscad/modeling'
import { outlineAround } from '../geometry/outlineAround.js'
import { block, circle } from './blocks.js'

/*
 * Closed cases stack by a ridge round the lid, which fits a groove under the
 * tray above.
 *
 * Both of those faces are printed on the bed, so neither can have a raised line
 * without the rest of it hanging in the air. The ridge is therefore a ring of its
 * own, pressed into a groove in the lid to stay. Narrow grooves print cleanly.
 */

const GROOVE = 1.5  // depth (mm)
const WIDTH = 2.6   // of the groove (mm)
const IN = 4.2      // from the edge of the case to the groove, which clears the clip's slot (mm)
const PLAY = 0.3    // between the ridge and the groove of the case above, on each side (mm)
const TIGHT = 0.1   // the same in the lid, where it has to stay put (mm)
const FOOT = 0.3    // height of its narrower first layer, which spreads a little on the bed (mm)
const ROUND = 3     // outer corners of the groove (mm)
const TOP_PLAY = 0.3 // so that the cases rest on each other, not on the ring (mm)

export const RING_ROOM = 1 // how much thicker the floor and roof are, for the groove (mm)
export const RING_HEIGHT = 2 * GROOVE - TOP_PLAY
const APART = 5 // between the ring and the case on the bed (mm)

const { subtract, union } = jscad.booleans
const { translate } = jscad.transforms

const loop = ([width, depth], inset, round, middle) => {
  const [x, z] = [width / 2 - inset - round, depth / 2 - inset - round]
  return outlineAround([[x, z], [-x, z], [-x, -z], [x, -z]].flatMap(([a, b]) => circle(a, b + middle, round, 48)))
}
const band = (size, from, to, round, middle, low, high) => subtract(
  block(loop(size, from, round, middle), low, high),
  block(loop(size, to, Math.max(0.2, round - (to - from)), middle), low - 1, high + 1))

/** What to cut from the side of a tray or lid that lies on the bed: its size as [width, depth], and z of its middle */
export const ringGroove = (size, middle) => band(size, IN, IN + WIDTH, ROUND, middle, -0.5, GROOVE)

/** The ring, lying on the bed with the side down that goes into the lid */
export const buildRing = ([width, , depth]) => {
  const part = (play, low, high) => band([width, depth], IN + play, IN + WIDTH - play, ROUND - play, 0, low, high)
  return union(part(PLAY, 0, RING_HEIGHT), part(TIGHT, FOOT, GROOVE - 0.1))
}

/** Width, height and depth of the ring for a case of this size */
export const ringSize = ([width, , depth]) => [width - 2 * (IN + TIGHT), RING_HEIGHT, depth - 2 * (IN + TIGHT)]

/** The ring pressed into the lid of a closed case */
export const ringOnLid = ([, height]) => ([x, y, z]) => [x, 2 * height - GROOVE + y, z]

/** Where to print the ring next to its case, as { by, print }, or null if the bed has no room for both */
export function ringBeside({ size, print: [width, height, depth], lid }, bed) {
  const [ringWidth, , ringDepth] = ringSize(size)
  const options = [
    { print: [width + APART + ringWidth, height, depth], by: [width / 2 + APART + ringWidth / 2, 0, lid.axis.z] },
    { print: [width, height, depth + APART + ringDepth], by: [0, 0, size[2] / 2 + lid.front + APART + ringDepth / 2] },
  ]
  const best = options.filter(o => Math.max(o.print[0], o.print[2]) <= bed)
    .sort((a, b) => Math.max(a.print[0], a.print[2]) - Math.max(b.print[0], b.print[2]))[0]
  return best ? { print: best.print, by: best.by } : null
}

/** The ring where it is printed, for a plan that has room for it */
export const placedRing = ({ size, ring }) => translate(ring.by, buildRing(size))
