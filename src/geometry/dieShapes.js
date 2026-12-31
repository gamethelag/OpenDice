import { normalize3, dot3, scale3, add3 } from './vectorMath.js'
import { facesFromPlanes } from './convexDie.js'
import { balancedNumbers, endedNumbers, doubledNumbers, spindownNumbers, highestUp, faceValue } from './dieNumbering.js'
import { uprightTurn, turnFace } from './diePose.js'
import { computeD4FaceDescriptors } from './D4Geometry.js'

/*
 * Extra dice: new values, and variant shapes of the classic ones.
 *
 * Every shape here is fair: each numbered face can be turned onto any other by
 * a symmetry of the die. Most also have a parallel face opposite each one, so
 * one number ends up on top. The rest land with a corner or an edge on top, and
 * carry their numbers beside it: `labels` says which.
 */

const PHI = (1 + Math.sqrt(5)) / 2
const circle = (n, offset = 0) => Array.from({ length: n }, (_, i) => (2 * Math.PI * (i + offset)) / n)

/** Kite-faced die with n faces above and n below (like a D10). n must be odd. */
function kites(n) {
  return (height, width) => {
    const h = height / 2, r = width / 2
    const ring = h * Math.tan(Math.PI / (2 * n)) ** 2 // the ring height that keeps kites flat
    const [out, up] = [h - ring, r * Math.cos(Math.PI / n)]
    return [1, -1].flatMap(side => circle(n, side > 0 ? 0 : 0.5).map(a => {
      const normal = normalize3([out * Math.cos(a), side * up, out * Math.sin(a)])
      return { normal, d: h * Math.abs(normal[1]), up: [0, side, 0] }
    }))
  }
}

/** Two n-sided pyramids joined at the base. n must be even. */
function doublePyramid(n) {
  return (height, width) => {
    const h = height / 2, up = (width / 2) * Math.cos(Math.PI / n)
    return [1, -1].flatMap(side => circle(n, 0.5).map(a => {
      const normal = normalize3([h * Math.cos(a), side * up, h * Math.sin(a)])
      return { normal, d: h * Math.abs(normal[1]), up: [0, side, 0] }
    }))
  }
}

/**
 * Long n-sided prism that rolls on its sides, with points so it can't stand on end.
 *
 * One side (or edge, if n is odd) faces the viewer.
 */
function crystal(n) {
  return (length, width) => {
    const w = width / 2
    const point = Math.min(width * 0.45, length * 0.3)
    const angles = circle(n, n % 2 ? 0.5 : 0).map(a => a + Math.PI / 2)
    const sides = angles.map(a => ({ normal: [Math.cos(a), 0, Math.sin(a)], d: w, up: [0, 1, 0] }))
    const caps = [1, -1].flatMap(side => angles.map(a => {
      const normal = normalize3([point * Math.cos(a), side * w, point * Math.sin(a)])
      return { normal, d: (length / 2) * Math.abs(normal[1]), cap: true }
    }))
    return [...sides, ...caps]
  }
}

// How much more the bevels of a twisted crystal slope than its n kites. More than
// 1 / cos(180° / n) would hide them, and less would let the die rest on them.
const BEVELS = { 2: 2.5, 3: 1.7, 4: 1.39, 5: 1.222, 6: 1.15 }

/**
 * Pointed crystal with n kite faces leaning one way and n the other, the two
 * ends twisted half a step apart. Bevels between the kites are placed so that it
 * can't come to rest on one.
 *
 * Twisted crystals have kites and bevels that all run to one sharp tip. That
 * only works if the die is slender, more so the more faces it has, so it stops
 * at a D12. Faceted crystals have separate bevels cut across their ends.
 *
 * With an odd n each face has a parallel one opposite. With an even n the face
 * that ends up on top leans a little, but by less than any of its neighbours.
 *
 * @param {number} [leaning]  for a faceted crystal, how far kites lean, as a slope
 */
function twisted(n, leaning) {
  return (length, width) => {
    const h = length / 2
    const cos = Math.cos(Math.PI / n)
    let tip = h     // height at which the kites would meet
    let slope, bevel
    if (leaning) {
      slope = leaning
      tip = width * (1 + cos) / 4 / slope
      // How far up the edge between two kites a bevel starts, above the spot it could rest on
      const spare = k => (h * k * cos - tip * slope) / (k * cos - slope) - h * k * k / (1 + k * k)
      bevel = Array.from({ length: 25 }, (_, i) => 0.6 + i * 0.05).reduce((a, b) => (spare(b) > spare(a) ? b : a))
    } else {
      const more = BEVELS[n]
      slope = width / (length * (1 + (more - 1) / (more + 1)))
      bevel = slope * more
    }
    const plane = (a, side, height, k) => {
      const normal = normalize3([Math.cos(a), side * k, Math.sin(a)])
      return { normal, d: height * Math.abs(normal[1]), up: [0, side, 0] }
    }
    // The first face points at the viewer
    const ends = [[1, circle(n)], [-1, circle(n, 0.5)]].map(([side, angles]) => [side, angles.map(a => a + Math.PI / 2)])
    return [
      ...ends.flatMap(([side, angles]) => angles.map(a => plane(a, side, tip, slope))),
      ...ends.flatMap(([side, angles]) => angles.map(a => ({ ...plane(a + Math.PI / n, side, h, bevel), cap: true }))),
    ]
  }
}

const signs = ([x, y, z]) => [x, -x].flatMap(a => [y, -y].flatMap(b => [z, -z].map(c => [a, b, c])))
const turns = ([x, y, z]) => [[x, y, z], [y, z, x], [z, x, y]]
const unique = list => list.filter((p, i) => i === list.findIndex(q => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 1e-9))

/**
 * Die whose faces all sit the same distance from the middle.
 * @param {Array} directions  the way each face points
 * @param {function} upFor    which way text on that face points
 */
function catalan(directions, upFor) {
  const planes = unique(directions).map(v => ({ normal: normalize3(v), d: 1, up: upFor(v) }))
  const reach = Math.max(...facesFromPlanes(planes).flatMap(f => f.vertices.map(v => Math.hypot(...v))))
  return size => planes.map(p => ({ ...p, d: size / 2 / reach }))
}

// Text on a rhombus points at a blunt corner, so that it runs along the long diagonal
const nearest = (corners, v) => corners.reduce((best, c) =>
  dot3(normalize3(c), v) > dot3(normalize3(best), v) + 1e-9 ? c : best)
const AXES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
const CUBE = signs([1, 1, 1])
const DODECAHEDRON = [...CUBE, ...turns([0, 1 / PHI, PHI]).flatMap(signs)]

const rhombic12 = catalan(turns([1, 1, 0]).flatMap(signs), v => nearest(CUBE, v))
const rhombic30 = catalan(
  [...turns([PHI, 0, 0]).flatMap(signs), ...turns([1 / 2, PHI / 2, (PHI * PHI) / 2]).flatMap(signs)],
  v => nearest(DODECAHEDRON, v))
const kite24 = catalan(turns([1, 1, 1 + Math.SQRT2]).flatMap(signs), v => nearest(AXES, v))
const triangle24 = catalan([...turns([0, 1, 2]), ...turns([0, 2, 1])].flatMap(signs), v => nearest(AXES, v))

/** The classic pyramid with its points cut off */
function bluntPyramid(edge, cutPercent) {
  const base = computeD4FaceDescriptors(edge)
  const up = base.map(f => f.vBasis)
  const d = dot3(base[0].normal, base[0].center)
  const corners = [...new Map(base.flatMap(f => f.vertices).map(v => [v.map(x => x.toFixed(4)).join(), v])).values()]
  return [
    ...base.map((f, i) => ({ normal: f.normal, d, up: up[i] })),
    // Moving a cut plane down a corner shortens each edge in proportion
    ...corners.map(c => {
      const reach = Math.hypot(...c)
      return { normal: scale3(c, 1 / reach), d: reach - (reach + d) * cutPercent / 100, cap: true }
    }),
  ]
}

const FIXED_SIZE = { label: 'Point-to-point', min: 10, max: 50 }
const HEIGHT = { label: 'Height', min: 10, max: 60 }
const WIDTH = { label: 'Width', min: 8, max: 60 }
const LENGTH = { label: 'Length', min: 12, max: 70 }

const crystalShape = (n, length, width, extra) => ({
  id: 'crystal', name: 'Crystal', planes: crystal(n),
  size: { ...LENGTH, initial: length }, second: { ...WIDTH, label: 'Width', initial: width }, ...extra,
})

const stretched = (planes, height, width) => ({
  id: 'stretched', name: 'Stretched', planes,
  size: { ...HEIGHT, initial: height }, second: { ...WIDTH, initial: width },
})

const twistedShape = (planes, length, width, id = 'twisted') => ({
  id, name: 'Twisted crystal', planes, leans: true,
  size: { ...LENGTH, initial: length }, second: { ...WIDTH, initial: width },
})

// These came first on the larger dice, so 'twisted' in a saved one means this shape
const facetedShape = (planes, length, width) => ({ ...twistedShape(planes, length, width), name: 'Faceted crystal' })

// With an odd number of sides there is always an edge on top, never a face
const oddCrystal = (n, length, width) => crystalShape(n, length, width, { labels: 'edges' })

/**
 * Shapes by dice type. The first is the default; 'standard' marks the classic
 * dice that have their own geometry files.
 *
 * size and second describe the sliders; doubled dice carry each number twice.
 */
const STANDARD = { id: 'standard', name: 'Standard' }
export const DIE_SHAPES = {
  d2: [STANDARD],
  d3: [oddCrystal(3, 28, 11)],
  d4: [
    STANDARD,
    crystalShape(4, 24, 11),
    twistedShape(twisted(2), 30, 13),
    {
      id: 'blunt', name: 'Blunt', planes: bluntPyramid, labels: 'corners',
      size: { label: 'Full edge length', min: 10, max: 50, initial: 24 },
      second: { label: 'Point cut', unit: '%', min: 5, max: 30, initial: 16 },
    },
  ],
  d5: [oddCrystal(5, 28, 17), { id: 'kite', name: 'Kite', planes: kites(5), doubled: true, size: { ...HEIGHT, initial: 25 }, second: { ...WIDTH, initial: 25 } }],
  d6: [
    STANDARD,
    // Three kites above and three below always come out as matching rhombuses
    { id: 'rhombic', name: 'Rhombic', planes: kites(3), size: { ...HEIGHT, initial: 22 }, second: { ...WIDTH, initial: 27 } },
    stretched(kites(3), 32, 21),
    crystalShape(6, 26, 14),
    twistedShape(twisted(3), 34, 14),
  ],
  d7: [oddCrystal(7, 30, 22), { id: 'kite', name: 'Kite', planes: kites(7), doubled: true, size: { ...HEIGHT, initial: 26 }, second: { ...WIDTH, initial: 28 } }],
  d8: [STANDARD, stretched(doublePyramid(4), 34, 20), crystalShape(8, 28, 17), twistedShape(twisted(4), 40, 12.5, 'kite-crystal'), facetedShape(twisted(4, 0.25), 32, 16)],
  d10: [STANDARD, stretched(kites(5), 36, 22), crystalShape(10, 30, 21), twistedShape(twisted(5), 48, 12, 'kite-crystal'), facetedShape(twisted(5, 0.24), 34, 18)],
  'd%': [STANDARD, stretched(kites(5), 36, 22), crystalShape(10, 30, 21), twistedShape(twisted(5), 48, 12, 'kite-crystal'), facetedShape(twisted(5, 0.24), 34, 18)],
  d12: [
    STANDARD,
    { id: 'rhombic', name: 'Rhombic', planes: rhombic12, size: { ...FIXED_SIZE, initial: 25 } },
    { id: 'pyramid', name: 'Double pyramid', planes: doublePyramid(6), size: { ...HEIGHT, initial: 28 }, second: { ...WIDTH, initial: 26 } },
    stretched(doublePyramid(6), 38, 24),
    crystalShape(12, 32, 25),
    twistedShape(twisted(6), 58, 12, 'kite-crystal'),
    facetedShape(twisted(6, 0.2), 38, 20),
  ],
  d14: [{ id: 'kite', name: 'Kite', planes: kites(7), size: { ...HEIGHT, initial: 26 }, second: { ...WIDTH, initial: 28 } }],
  d16: [{ id: 'pyramid', name: 'Double pyramid', planes: doublePyramid(8), size: { ...HEIGHT, initial: 28 }, second: { ...WIDTH, initial: 28 } }],
  d20: [
    STANDARD,
    { id: 'chonk', name: 'Chonk', classicSize: 45 },
    { id: 'pyramid', name: 'Double pyramid', planes: doublePyramid(10), size: { ...HEIGHT, initial: 32 }, second: { ...WIDTH, initial: 32 } },
    stretched(doublePyramid(10), 44, 30),
    facetedShape(twisted(10, 0.1), 52, 24),
  ],
  d24: [
    { id: 'kite', name: 'Kite', planes: kite24, size: { ...FIXED_SIZE, initial: 29 } },
    { id: 'triangle', name: 'Triangle', planes: triangle24, size: { ...FIXED_SIZE, initial: 30 } },
  ],
  d30: [{ id: 'rhombic', name: 'Rhombic', planes: rhombic30, size: { ...FIXED_SIZE, initial: 32 } }],
}
export const DICE_TYPES = Object.keys(DIE_SHAPES)

/** The chosen shape, or null for a classic die that has its own geometry file */
export function getShape(diceType, shapeId) {
  const shapes = DIE_SHAPES[diceType] ?? DIE_SHAPES.d20
  const shape = shapes.find(s => s.id === shapeId) ?? shapes[0]
  return shape === STANDARD || shape.classicSize ? null : shape
}

/** The size that a preset of a classic die starts at, or undefined */
export const presetSize = (diceType, shapeId) => DIE_SHAPES[diceType]?.find(s => s.id === shapeId)?.classicSize

/** Numbered faces first, then the unnumbered ones. The die stands on a point. */
export function describeShape(shape, size, second) {
  let faces = facesFromPlanes(shape.planes(size, second ?? shape.second?.initial))
  const turn = uprightTurn(faces)
  if (turn) faces = faces.map(f => turnFace(f, turn))
  return { allFaces: faces, faceDescriptors: faces.filter(f => !f.cap) }
}

const layouts = new Map()
/** Default and spindown numbers for a shape; spindown is null where it makes no sense */
export function getShapeNumbers(diceType, shape) {
  const key = `${diceType}/${shape.id}`
  if (!layouts.has(key)) {
    const { faceDescriptors: faces } = describeShape(shape, shape.size.initial)
    const percent = list => diceType === 'd%' ? list?.map(n => (n % 10) * 10)
      : diceType === 'd10' ? list?.map(n => n % 10) : list
    const turned = list => list && highestUp(faces, percent(list), faceValue(diceType))
    layouts.set(key, shape.labels
      ? { standard: null, spindown: null } // several numbers per face, so no simple layout
      : {
        standard: turned((shape.doubled ? doubledNumbers : shape.leans && faces.length % 4 === 0 ? endedNumbers : balancedNumbers)(faces)),
        spindown: shape.doubled || faces.length < 6 ? null : turned(spindownNumbers(faces)),
      })
  }
  return layouts.get(key)
}

/** Largest text (mm) that fits two digits, or one, comfortably on a face */
export function textSizeFor(face, digits) {
  const perMm = digits > 1 ? 1.35 : 1.6
  return +Math.min(8, face.inradius * perMm).toFixed(1)
}

/** For corner-labelled dice: text position on a face, pointing towards one corner */
export function cornerLabelSpots(face, corners) {
  return corners.filter(c => dot3(c.normal, face.normal) > 0).map(c => {
    const flat = add3(c.normal, scale3(face.normal, -dot3(c.normal, face.normal)))
    const u = dot3(flat, face.uBasis), v = dot3(flat, face.vBasis), len = Math.hypot(u, v)
    return { corner: c.index, u: u / len, v: v / len }
  })
}

/**
 * For edge-labelled crystals: where a side carries the numbers of its two long
 * edges. Each edge has its number on both sides, reading upright when on top.
 */
export function edgeLabelSpots(sides, index) {
  const n = sides.length
  const face = sides[index]
  return [index, (index + 1) % n].map(edge => {
    const neighbour = sides[edge === index ? (index - 1 + n) % n : edge]
    const u = Math.sign(dot3(neighbour.normal, face.uBasis))
    // Edge 0 faces the viewer, so it gets the highest number, and 1 lands behind.
    // Stepping by two keeps neighbouring edges from being consecutive.
    return { number: (edge * 2 + n - 1) % n + 1, u, v: 0 }
  })
}
