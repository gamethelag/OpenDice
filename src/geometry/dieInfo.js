import { D20_NUMBERS, SPINDOWN_NUMBERS } from './D20Geometry.js'
import { D2_NUMBERS, D2_DEFAULT_SIDES, D2_DEFAULT_HEIGHT } from './D2Geometry.js'
import { D6_NUMBERS, D6_SPINDOWN } from './D6Geometry.js'
import { D8_NUMBERS, D8_SPINDOWN } from './D8Geometry.js'
import { D10_NUMBERS, D10_SPINDOWN, D_PERCENT_NUMBERS, D_PERCENT_SPINDOWN } from './D10Geometry.js'
import { D12_NUMBERS, D12_SPINDOWN } from './D12Geometry.js'
import { DIE_SHAPES, getShape, getShapeNumbers } from './dieShapes.js'
import { highestUp, faceValue } from './dieNumbering.js'
import { facesFromPlanes, volumeOf } from './convexDie.js'
import * as jscad from '@jscad/modeling'
import { describeDie, buildDieSolid } from '../modeling/buildDie.js'

export const COMMON_DICE = ['d4', 'd6', 'd8', 'd10', 'd%', 'd12', 'd20']
export const MORE_DICE = Object.keys(DIE_SHAPES).filter(t => !COMMON_DICE.includes(t))

const CLASSIC_LAYOUTS = {
  d2: { standard: D2_NUMBERS },
  d6: { standard: D6_NUMBERS, spindown: D6_SPINDOWN },
  d8: { standard: D8_NUMBERS, spindown: D8_SPINDOWN },
  d10: { standard: D10_NUMBERS, spindown: D10_SPINDOWN },
  'd%': { standard: D_PERCENT_NUMBERS, spindown: D_PERCENT_SPINDOWN },
  d12: { standard: D12_NUMBERS, spindown: D12_SPINDOWN },
  d20: { standard: D20_NUMBERS, spindown: SPINDOWN_NUMBERS },
}

const turnedLayouts = new Map()
/** { standard, spindown }, either of which may be missing. The highest number is always on top. */
export function layoutsFor(diceType, diceShape) {
  const shape = getShape(diceType, diceShape)
  if (shape) return getShapeNumbers(diceType, shape)
  if (!turnedLayouts.has(diceType)) {
    const { faceDescriptors } = describeDie({ diceType, sizeInMM: 20 })
    turnedLayouts.set(diceType, Object.fromEntries(Object.entries(CLASSIC_LAYOUTS[diceType] ?? {})
      .map(([name, numbers]) => [name, highestUp(faceDescriptors, numbers, faceValue(diceType))])))
  }
  return turnedLayouts.get(diceType)
}

/** e.g. "D20" or "D12 rhombic" */
export function dieName({ diceType, diceShape }) {
  const shapes = DIE_SHAPES[diceType] ?? []
  const index = shapes.findIndex(s => s.id === diceShape)
  return diceType.toUpperCase() + (index > 0 ? ` ${shapes[index].name.toLowerCase()}` : '')
}

/** Suggested file name, without the extension */
export const fileNameFor = die =>
  `${dieName(die).toLowerCase().replace('%', 'percent').replaceAll(' ', '-')}-${die.sizeInMM}mm`

export function volumeMl(die) {
  if (die.rounding) return jscad.measurements.measureVolume(buildDieSolid(die)) / 1000
  if (die.diceType === 'd2') {
    const sides = die.d2Sides ?? D2_DEFAULT_SIDES
    const r = die.sizeInMM / 2
    return (sides / 2) * r * r * Math.sin(2 * Math.PI / sides) * (die.d2Height ?? D2_DEFAULT_HEIGHT) / 1000
  }
  return volumeOf(describeDie(die).allFaces) / 1000
}

const drawings = new Map()
/**
 * Line drawing of a die, seen from slightly above.
 * @returns {string[]} one SVG points list per visible face, in a -1..1 box
 */
export function dieDrawing(diceType, diceShape) {
  const key = `${diceType}/${diceShape ?? ''}`
  if (!drawings.has(key)) drawings.set(key, draw(diceType, diceShape))
  return drawings.get(key)
}

function draw(diceType, diceShape) {
  const shape = getShape(diceType, diceShape)
  // The coin's own description leaves out its rim, so draw it from its planes
  const faces = diceType === 'd2'
    ? facesFromPlanes([
      { normal: [0, 1, 0], d: 0.15 }, { normal: [0, -1, 0], d: 0.15 },
      ...Array.from({ length: 12 }, (_, i) => ({ normal: [Math.cos(i * Math.PI / 6), 0, Math.sin(i * Math.PI / 6)], d: 1 })),
    ])
    : describeDie({ diceType, diceShape, sizeInMM: shape?.size.initial ?? 20 }).allFaces

  const pitch = diceType === 'd2' ? 0.9 : 0.35
  const yaw = 0.3
  const look = ([x, y, z]) => {
    const x1 = x * Math.cos(yaw) + z * Math.sin(yaw)
    const z1 = z * Math.cos(yaw) - x * Math.sin(yaw)
    return [x1, y * Math.cos(pitch) - z1 * Math.sin(pitch), y * Math.sin(pitch) + z1 * Math.cos(pitch)]
  }
  const visible = faces.filter(f => look(f.normal)[2] > 1e-6).map(f => f.vertices.map(look))
  const all = visible.flat()
  const range = k => [Math.min(...all.map(p => p[k])), Math.max(...all.map(p => p[k]))]
  const [x0, x1] = range(0), [y0, y1] = range(1)
  const scale = 1.84 / Math.max(x1 - x0, y1 - y0)
  return visible.map(f => f.map(([x, y]) =>
    `${((x - (x0 + x1) / 2) * scale).toFixed(3)},${(-(y - (y0 + y1) / 2) * scale).toFixed(3)}`).join(' '))
}
