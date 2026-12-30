import * as jscad from '@jscad/modeling'
import { getShape, describeShape } from '../geometry/dieShapes.js'
import { facesFromPlanes } from '../geometry/convexDie.js'
import { poseTurn, turnFace, uprightTurn } from '../geometry/diePose.js'
import { roundDie, mostRounding } from '../geometry/dieRounding.js'
import { computeFaceDescriptors } from '../geometry/D20Geometry.js'
import { computeD2FaceDescriptors, computeD2ClassificationDescriptors } from '../geometry/D2Geometry.js'
import { computeD4FaceDescriptors } from '../geometry/D4Geometry.js'
import { computeD6FaceDescriptors } from '../geometry/D6Geometry.js'
import { computeD8FaceDescriptors } from '../geometry/D8Geometry.js'
import { computeD10FaceDescriptors } from '../geometry/D10Geometry.js'
import { computeD12FaceDescriptors } from '../geometry/D12Geometry.js'
import { buildD20Solid } from './buildD20Solid.js'
import { buildD2Solid } from './buildD2Solid.js'
import { buildD4Solid } from './buildD4Solid.js'
import { buildD6Solid } from './buildD6Solid.js'
import { buildD8Solid } from './buildD8Solid.js'
import { buildD10Solid } from './buildD10Solid.js'
import { buildD12Solid } from './buildD12Solid.js'

/**
 * Everything that defines a die's shape:
 * { diceType, diceShape, sizeInMM, secondSize, d2Sides, d2Height, d8Height, d10Radius, pose, rounding }
 *
 * describeDie returns
 *   faceDescriptors            the numbered faces
 *   allFaces                   every face with an outline, numbered ones first
 *   classificationDescriptors  every face plane, for telling surface from engraving
 * On a rounded die, the outlines are of the parts that are still flat.
 */
export function describeDie(die) {
  const sharp = describeSharpDie(die)
  const rounded = roundedParts(die, sharp)
  const turn = die.pose && poseTurn(die.pose, wholeDie(sharp))
  if (!rounded && !turn) return sharp

  const change = list => list.map((f, i) => {
    const flat = rounded && f.vertices ? { ...f, vertices: rounded.outlines[i], rounded: true } : f
    return turn ? turnFace(flat, turn) : flat
  })
  const curves = (rounded?.facets ?? []).map(points => ({ normal: facetNormal(points), center: points[0] }))
  return {
    faceDescriptors: change(sharp.faceDescriptors),
    allFaces: change(sharp.allFaces),
    classificationDescriptors: [
      ...change(sharp.classificationDescriptors),
      ...(turn ? curves.map(f => turnFace(f, turn)) : curves),
    ],
  }
}

function facetNormal(points) {
  // Newell's method, as some facets have corners that nearly line up
  const n = [0, 0, 0]
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length]
    n[0] += (a[1] - b[1]) * (a[2] + b[2])
    n[1] += (a[2] - b[2]) * (a[0] + b[0])
    n[2] += (a[0] - b[0]) * (a[1] + b[1])
  })
  const length = Math.hypot(...n)
  return n.map(x => x / length)
}

/** Every face with an outline, including the rim of a coin, which allFaces leaves out */
function wholeDie({ allFaces, classificationDescriptors: planes }) {
  if (planes.length === allFaces.length) return allFaces
  return facesFromPlanes(planes.map(({ normal, center }) => ({ normal, d: normal.reduce((s, x, i) => s + x * center[i], 0) })))
}

/** Every face of a die before it is rounded or turned */
export const sharpFaces = die => wholeDie(describeSharpDie(die))

/** Every face as the die is now turned, but with sharp edges, for picking the part it stands on */
export function turnedFaces(die) {
  const faces = sharpFaces(die)
  const turn = poseTurn(die.pose, faces)
  return turn ? faces.map(f => turnFace(f, turn)) : faces
}

/** The most a die can be rounded in a style (mm) */
export function roundingLimit(die, style) {
  const sharp = describeSharpDie(die)
  return mostRounding(wholeDie(sharp), sharp.faceDescriptors, style)
}

let lastRounded = {} // describing and building a die both need this
function roundedParts(die, sharp) {
  const { style, amount } = die.rounding ?? {}
  if (!style) return null
  const limited = Math.min(amount, roundingLimit(die, style))
  if (limited < 0.05) return null
  const { diceType, diceShape, sizeInMM, secondSize, d2Sides, d2Height, d8Height, d10Radius } = die
  const key = JSON.stringify([diceType, diceShape, sizeInMM, secondSize, d2Sides, d2Height, d8Height, d10Radius, style, limited])
  if (lastRounded.key !== key) lastRounded = { key, parts: roundDie(wholeDie(sharp), { style, amount: limited }) }
  return lastRounded.parts
}

function describeSharpDie(die) {
  const { diceType, diceShape, sizeInMM, secondSize } = die
  const shape = getShape(diceType, diceShape)
  if (shape) {
    const { faceDescriptors, allFaces } = describeShape(shape, sizeInMM, secondSize)
    return { faceDescriptors, allFaces, classificationDescriptors: allFaces }
  }
  const classic = describeClassicDie(die)
  // A D8 always stands on one of its tips, even if made squat enough to be taller on its waist
  const turn = die.diceType !== 'd8' && uprightTurn(wholeDie(classic))
  if (!turn) return classic
  const change = list => list.map(f => turnFace(f, turn))
  return { ...Object.fromEntries(Object.entries(classic).map(([k, list]) => [k, change(list)])), turn }
}

/** The classic dice as their own files lay them out, which is not always standing on a point */
function describeClassicDie({ diceType, sizeInMM, d2Sides, d2Height, d8Height, d10Radius }) {
  if (diceType === 'd2') {
    const faceDescriptors = computeD2FaceDescriptors(sizeInMM, d2Sides, d2Height)
    // The rim is only needed for classification, and has no outline of its own
    return {
      faceDescriptors,
      allFaces: faceDescriptors,
      classificationDescriptors: computeD2ClassificationDescriptors(sizeInMM, d2Sides, d2Height),
    }
  }
  const faces = diceType === 'd4' ? computeD4FaceDescriptors(sizeInMM)
    : diceType === 'd6' ? computeD6FaceDescriptors(sizeInMM)
    : diceType === 'd8' ? computeD8FaceDescriptors(sizeInMM, d8Height)
    : diceType === 'd10' || diceType === 'd%' ? computeD10FaceDescriptors(sizeInMM, d10Radius)
    : diceType === 'd12' ? computeD12FaceDescriptors(sizeInMM)
    : computeFaceDescriptors(sizeInMM)
  return { faceDescriptors: faces, allFaces: faces, classificationDescriptors: faces }
}

/** The blank die as a JSCAD solid */
export function buildDieSolid(die) {
  const { geom3, poly3 } = jscad.geometries
  const sharp = describeSharpDie(die)
  const rounded = roundedParts(die, sharp)
  const turn = die.pose && poseTurn(die.pose, wholeDie(sharp))
  const solid = rounded
    ? geom3.create([...rounded.flats.filter(f => f.length), ...rounded.facets].map(f => poly3.create(f.map(v => [...v]))))
    : buildSharpSolid(die, sharp)
  return turn ? turnSolid(solid, turn) : solid
}

/**
 * A smaller die to cast inside this one, with every face moved in by the same amount.
 * @returns {{ solid: object, allFaces: Array } | null} null if nothing would be left
 */
export function buildInnerBlank(die, inset) {
  const { geom3, poly3 } = jscad.geometries
  const faces = facesFromPlanes(turnedFaces(die).map(({ normal, vertices, vBasis, cap }) => ({
    normal, up: vBasis, cap, d: normal.reduce((s, x, i) => s + x * vertices[0][i], 0) - inset,
  }))).filter(f => f.vertices.length)
  if (faces.length < 4) return null
  const { style, amount } = die.rounding ?? {}
  let less = 0 // rounding that keeps the blank the same distance inside the curves
  if (style) {
    const outer = Math.min(amount, roundingLimit(die, style))
    const reach = list => Math.max(...list.flatMap(f => f.vertices.map(v => Math.hypot(...v))))
    less = style === 'edges' ? outer - inset : reach(faces) - (reach(sharpFaces(die)) - outer - inset)
  }
  const rounded = less >= 0.05 ? roundDie(faces, { style, amount: less }) : null
  const outlines = rounded ? [...rounded.flats.filter(f => f.length), ...rounded.facets] : faces.map(f => f.vertices)
  return {
    solid: geom3.create(outlines.map(f => poly3.create(f.map(v => [...v])))),
    allFaces: rounded ? faces.map((f, i) => ({ ...f, vertices: rounded.outlines[i], rounded: true })) : faces,
  }
}

function turnSolid(solid, turn) {
  const { geom3, poly3 } = jscad.geometries
  return geom3.create(geom3.toPolygons(solid).map(p => poly3.create(poly3.toPoints(p).map(turn))))
}

function buildSharpSolid(die, sharp) {
  if (getShape(die.diceType, die.diceShape)) {
    return jscad.geometries.geom3.create(sharp.allFaces.map(f =>
      jscad.geometries.poly3.create(f.vertices.map(v => [...v]))))
  }
  const solid = buildClassicSolid(die)
  return sharp.turn ? turnSolid(solid, sharp.turn) : solid
}

function buildClassicSolid({ diceType, sizeInMM, d2Sides, d2Height, d8Height, d10Radius }) {
  if (diceType === 'd2')  return buildD2Solid(sizeInMM, d2Sides, d2Height)
  if (diceType === 'd4')  return buildD4Solid(sizeInMM)
  if (diceType === 'd6')  return buildD6Solid(sizeInMM)
  if (diceType === 'd8')  return buildD8Solid(sizeInMM, d8Height)
  if (diceType === 'd10' || diceType === 'd%') return buildD10Solid(sizeInMM, d10Radius)
  if (diceType === 'd12') return buildD12Solid(sizeInMM)
  return buildD20Solid(sizeInMM)
}
