import { create } from 'zustand'
import { getD4Vertices, D4_FACE_INDICES, computeD4FaceDescriptors } from '../geometry/D4Geometry.js'
import { layoutsFor } from '../geometry/dieInfo.js'
import { faceValue } from '../geometry/dieNumbering.js'
import { describeDie, sharpFaces, roundingLimit } from '../modeling/buildDie.js'
import { standOn } from '../geometry/diePose.js'
import { defaultBorder } from '../geometry/faceBorders.js'
import { designKey, DESIGN_FIELDS, getSetDice, nameFonts, findFonts } from './setDice.js'
import { readStored, store, mergeSettings } from './stored.js'
import { readBackup, mergeLibrary } from './libraryFile.js'
import { getShape, presetSize, getShapeNumbers, describeShape, textSizeFor, cornerLabelSpots, edgeLabelSpots } from '../geometry/dieShapes.js'

let _nextId = Date.now() // saved dice bring back ids from earlier visits, so never start over
const uid = () => String(_nextId++)

// Gang of Three's master dice, except for the D2, which has none
const DEFAULT_SIZES = { d2: 20, d4: 25.72, d6: 18, d8: 21, d10: 26, 'd%': 26, d12: 25.17, d20: 28 }
const DEFAULT_D8_HEIGHT = 28
const DEFAULT_TEXT_SIZES = { d8: 7, d10: 6.2, 'd%': 6.2, d12: 6.8, d20: 6.7 } // the rest use 6
const defaultSize = (diceType, diceShape) => presetSize(diceType, diceShape) ?? DEFAULT_SIZES[diceType]
const defaultTextSize = (diceType, diceShape) =>
  +((DEFAULT_TEXT_SIZES[diceType] ?? 6) * defaultSize(diceType, diceShape) / DEFAULT_SIZES[diceType]).toFixed(1)
const DEFAULT_D10_RADIUS = 13

function makeDefaultFace(index, numbers, diceType) {
  const num = numbers[index]
  const underline = !['d2', 'd3', 'd4', 'd5', 'd6', 'd7', 'd8', 'd%'].includes(diceType) && (num === 6 || num === 9)
  const text = (diceType === 'd%' && num === 0) ? '00' : String(num)
  return {
    index,
    texts: [{
      id: uid(),
      text,
      fontIndex: 0,
      size: 6,
      x: 0,
      y: 0,
      rot: 0,
      depth: 0.8,
      mode: 'cut',
      decorator: underline ? 'underline' : 'none',
      decoratorSize: 1.0,
      decoratorX: 0,
      decoratorY: 0,
    }],
    svgs: [],
  }
}

// D4: each face shows 3 vertex-labels (one per corner), rotated toward their vertex
function makeD4DefaultFaces(sizeInMM) {
  const a = sizeInMM ?? DEFAULT_SIZES.d4
  const verts = getD4Vertices(a)
  const faceDescs = computeD4FaceDescriptors(a)
  const vertexLabel = ['1', '2', '3', '4']
  const OFFSET_FRAC = 0.55  // place label 55% of faceRadius from face center

  return D4_FACE_INDICES.map((faceVertIndices, fi) => {
    const { center, uBasis, vBasis } = faceDescs[fi]
    const texts = faceVertIndices.map(vi => {
      const v  = verts[vi]
      const dx = v[0] - center[0], dy = v[1] - center[1], dz = v[2] - center[2]
      const len = Math.sqrt(dx*dx + dy*dy + dz*dz)
      const uComp = (dx*uBasis[0] + dy*uBasis[1] + dz*uBasis[2]) / len
      const vComp = (dx*vBasis[0] + dy*vBasis[1] + dz*vBasis[2]) / len
      // x/y are normalised — TextEmbosser multiplies by faceRadius to get mm offset
      return {
        id: uid(),
        text:  vertexLabel[vi],
        fontIndex: 0,
        size:  +(a * 0.18).toFixed(1),  // ~4mm for 22mm die
        x:     +(uComp * OFFSET_FRAC).toFixed(3),
        y:     +(vComp * OFFSET_FRAC).toFixed(3),
        rot:   +(Math.atan2(uComp, vComp) * (180 / Math.PI)).toFixed(1),
        depth: 0.8,
        mode:  'cut',
        decorator:     'none',
        decoratorSize: 1.0,
        decoratorX: 0,
        decoratorY: 0,
      }
    })
    return { index: fi, texts, svgs: [] }
  })
}

function makeShapeFaces(diceType, shape, sizeInMM, secondSize) {
  const { faceDescriptors, allFaces } = describeShape(shape, sizeInMM, secondSize)
  if (shape.labels === 'corners') {
    const corners = allFaces.filter(f => f.cap)
    return faceDescriptors.map((face, i) => makeLabelledFace(i, 0.55, face.inradius * 0.6,
      cornerLabelSpots(face, corners).map(({ corner, u, v }) =>
        ({ number: corners.findIndex(c => c.index === corner) + 1, u, v }))))
  }
  if (shape.labels === 'edges') {
    return faceDescriptors.map((face, i) => {
      const { uBasis, center } = face
      const halfWidth = Math.max(...face.vertices.map(p =>
        p.reduce((sum, x, k) => sum + (x - center[k]) * uBasis[k], 0)))
      return makeLabelledFace(i, 0.5 * halfWidth / face.faceRadius, Math.min(7, halfWidth * 0.8),
        edgeLabelSpots(faceDescriptors, i))
    })
  }
  const numbers = getShapeNumbers(diceType, shape).standard
  const digits = Math.max(...numbers).toString().length
  return faceDescriptors.map((face, i) => {
    const entry = makeDefaultFace(i, numbers, diceType)
    entry.texts[0].size = textSizeFor(face, digits)
    return entry
  })
}

/** Several numbers on one face, each set out from the middle with its top pointing outwards */
function makeLabelledFace(index, distance, size, spots) {
  return {
    index,
    svgs: [],
    texts: spots.map(({ number, u, v }) => ({
      id: uid(),
      text: String(number),
      fontIndex: 0,
      size: +size.toFixed(1),
      x: +(u * distance).toFixed(3),
      y: +(v * distance).toFixed(3),
      rot: +(Math.atan2(u, v) * (180 / Math.PI)).toFixed(1),
      depth: 0.8,
      mode: 'cut',
      decorator: 'none',
      decoratorSize: 1.0,
      decoratorX: 0,
      decoratorY: 0,
    })),
  }
}

function makeDefaultFaces(diceType = 'd20', sizeInMM = null, diceShape = null, secondSize = null) {
  const shape = getShape(diceType, diceShape)
  if (shape) return makeShapeFaces(diceType, shape, sizeInMM ?? shape.size.initial, secondSize)
  if (diceType === 'd4') return makeD4DefaultFaces(sizeInMM)
  const numbers = layoutsFor(diceType, null).standard
  const size = defaultTextSize(diceType, diceShape)
  return numbers.map((_, i) => {
    const face = makeDefaultFace(i, numbers, diceType)
    return { ...face, texts: face.texts.map(t => ({ ...t, size })) }
  })
}

// Library: named saves with thumbnails (persisted to localStorage)
const persistLibrary = list => store('library', list)

// What suits a printer belongs to the printer, not to a die, so it is remembered between visits
const loadZStretch = () => Math.min(5, Math.max(0, Number(readStored('zStretch', 0)) || 0))
const USUAL_PRINTER = { plateWidth: 218, plateDepth: 122, plateGap: 3, onePlate: true, resinPrice: 30, currency: '£' }

// Tuned for resin printing. Dice only weigh a few grams, so supports are light:
// tips at the 0.25-0.3 mm usually advised for detailed parts, and fins on teeth of a similar area
const USUAL_SUPPORTS = {
  base:    { raft: true, lift: 3, raftThickness: 1, overhangAngle: 60 },
  fins:    { enabled: true, offset: 1, thickness: 0.6, contactThickness: 0.2, cornerGap: 1.5, perforated: true, toothWidth: 0.6, gapWidth: 1 },
  columns: { enabled: true, spacing: 2.5, tipShape: 'cone', tipDiameter: 0.25, ballDiameter: 0.5, columnDiameter: 0.6, numberCorners: false, square: false },
  placed: { enabled: true },
  bumpers: { enabled: false, radius: 0.6 },
}
// How a case is made (see planCase), and what is particular to one case
const USUAL_CASE = { clearance: 0.4, depth: 50, lid: true, hingeGap: 0.3, stackable: true, ridgeSqueeze: 0.15, labels: false, sized: false, caseWidth: 0, caseDepth: 0, caseHeight: 0 }
const ONE_CASE = { named: false, name: null, nameFont: null, nameSize: 70, nameX: 0, nameY: 0, logo: null, logoSize: 80, logoX: 0, logoY: 0, ownSizes: {} }

/** Where the name and logo go until you move them: the logo above the name, or either one in the middle */
const lidLayout = ({ named, logo }) => (named && logo
  ? { nameX: 0, nameY: -80, logoX: 0, logoY: 80, logoSize: 50 }
  : { nameX: 0, nameY: 0, logoX: 0, logoY: 0, logoSize: 80 })
/** Change what is on the lid, and lay it out again. Anything you have moved or resized stays as it is. */
function arrangeLid(settings, change) {
  const before = lidLayout(settings), next = { ...settings, ...change }, after = lidLayout(next)
  for (const keys of [['nameX', 'nameY'], ['logoX', 'logoY'], ['logoSize']]) {
    if (keys.every(k => settings[k] === before[k])) keys.forEach(k => { next[k] = after[k] })
  }
  return next
}

const savedDefaults = readStored('defaults', {})
/** The part of the settings that defaults and print notes are about */
const settingsOf = (state, kind) => (kind === 'supports' ? state.supportSettings
  : Object.fromEntries(Object.keys(USUAL_CASE).map(k => [k, state.caseSettings[k]])))
const withSettings = (state, kind, settings) => (kind === 'supports'
  ? { supportSettings: mergeSettings(USUAL_SUPPORTS, settings) }
  : { caseSettings: { ...state.caseSettings, ...mergeSettings(USUAL_CASE, settings) } })

let _nextPinId = 1
const pinUid = () => String(_nextPinId++)

/** Store the design being edited. Dice keep theirs while the page is open, so switching never loses work. */
function rememberDesign(state) {
  const { activeMember, diceType, diceShape } = state
  const design = Object.fromEntries(DESIGN_FIELDS.map(k => [k, state[k]]))
  return {
    designs: { ...state.designs, [designKey(activeMember, diceType, diceShape)]: design },
    ...(!activeMember && {
      lastSingle: { diceType, diceShape },
      lastShapes: { ...state.lastShapes, [diceType]: diceShape },
    }),
  }
}

/** Change the border on some faces of a die. Choosing a style starts one; a null style removes it. */
function changeBorders(die, change, applies) {
  const { faceDescriptors } = describeDie(die)
  return die.faces.map((face, i) => {
    if (!applies(face, i)) return face
    if (change.style === null) return { ...face, border: null }
    if (!face.border && !change.style) return face
    // Each style has its own natural size, but keeps the depth and finish you chose
    const kept = face.border && { depth: face.border.depth, mode: face.border.mode }
    const base = change.style ? { ...defaultBorder(faceDescriptors[i], change.style), ...kept } : face.border
    return { ...face, border: { ...base, ...change } }
  })
}

/** Change the die being edited, and every other die in its set if wanted. edit(die, isOther) returns new faces. */
function changeDice(state, wholeSet, edit) {
  const faces = edit(state, false)
  if (!wholeSet || !state.activeMember) return { faces }
  const designs = { ...state.designs }
  for (const { id, diceType, diceShape } of state.dieSet.members) {
    if (id === state.activeMember) continue
    const key = designKey(id, diceType, diceShape)
    designs[key] = { ...designs[key], faces: edit({ diceType, diceShape, ...designs[key] }, true) }
  }
  return { faces, designs }
}

function newDesign(diceType, diceShape) {
  const shape = getShape(diceType, diceShape)
  const size = shape?.size.initial ?? defaultSize(diceType, diceShape)
  return {
    sizeInMM: size,
    secondSize: null,
    d2Sides: null,
    d2Height: null,
    d8Height: !shape && diceType === 'd8' ? DEFAULT_D8_HEIGHT : null,
    d10Radius: !shape && (diceType === 'd10' || diceType === 'd%') ? DEFAULT_D10_RADIUS : null,
    pose: null,
    rounding: null,
    faces: makeDefaultFaces(diceType, size, diceShape),
    pinLocations: [],
  }
}

/** Change to another die, bringing back its design or starting from the defaults */
function switchDie(state, diceType, diceShape, member = state.activeMember) {
  const remembered = rememberDesign(state)
  return {
    ...remembered,
    activeMember: member,
    diceType,
    diceShape,
    selectedFaceIndex: null,
    pinMode: false,
    ...(remembered.designs[designKey(member, diceType, diceShape)] ?? newDesign(diceType, diceShape)),
  }
}

/** Text and other entries get new ids each time, which make no difference */
const looksOf = value => JSON.stringify(value, (key, v) => (key === 'id' || v === false ? undefined : v))

/** What resetting a step puts back: 'die', 'faces' (or only the selected one) or 'supports' */
function startOf(state, step) {
  if (step === 'die') {
    const { faces: _, ...start } = newDesign(state.diceType, state.diceShape)
    // Columns placed by hand only move if the die does
    const { pinLocations, ...rest } = start
    return Object.keys(rest).some(k => looksOf(rest[k]) !== looksOf(state[k])) ? { ...rest, pinLocations } : {}
  }
  if (step === 'supports') {
    const start = { supportSettings: mergeSettings(USUAL_SUPPORTS, state.defaults.supports), pinLocations: [] }
    return Object.keys(start).some(k => looksOf(start[k]) !== looksOf(state[k])) ? { ...start, pinMode: false } : {}
  }
  const usual = makeDefaultFaces(state.diceType, state.sizeInMM, state.diceShape, state.secondSize)
  const only = state.selectedFaceIndex
  const faces = state.faces.map((f, i) => ((only === null || i === only) && looksOf(f) !== looksOf(usual[i]) ? usual[i] : f))
  return faces.some((f, i) => f !== state.faces[i]) ? { faces } : {}
}

/** Whether anything in a step differs from how it started */
export const canReset = (state, step) => Object.keys(startOf(state, step)).length > 0

/** What is saved of a die */
const savedDie = (die, fonts) => ({
  diceType: die.diceType,
  diceShape: die.diceShape,
  ...Object.fromEntries(DESIGN_FIELDS.filter(k => k !== 'pinLocations').map(k => [k, die[k]])),
  faces: nameFonts(die.faces, fonts),
})

/** The design in a saved die. Older ones may lack some fields. */
const openedDesign = (saved, fonts) => ({
  ...Object.fromEntries(DESIGN_FIELDS.map(k => [k, saved[k] ?? null])),
  faces: findFonts(saved.faces, fonts),
  pinLocations: [],
})

export const useDiceStore = create((set) => ({
  showStart: false,   // the "Make a set" screen
  viewSet: false,     // the view shows the whole set side by side
  dieSet: null,       // { name, members: [{ id, diceType, diceShape }], savedId, owned: whether it is only a case for real dice }
  activeMember: null, // which die of the set is being edited; null = a single die
  designs: {},        // see designKey
  lastShapes: {},
  lastSingle: { diceType: 'd20', diceShape: null },
  diceType: 'd20',
  diceShape: null, // null = the first shape listed for this type in dieShapes.js
  sizeInMM: DEFAULT_SIZES.d20,
  secondSize: null, // width etc. for shapes with two sizes; null = the shape's default
  d2Sides:  null,  // null = D2_DEFAULT_SIDES (8)
  d2Height: null,  // null = D2_DEFAULT_HEIGHT (4mm)
  d8Height: null,  // null = regular octahedron; set to mm for custom height
  d10Radius: null, // null = R_FRAC * (sizeInMM/2); set to mm for custom ring radius
  pose: null,      // which way up it is printed, see diePose.js; null = on a point
  rounding: null,  // { style, amount }, see dieRounding.js; null = sharp
  selectedFaceIndex: null,
  faces: makeDefaultFaces('d20'),
  loadedFonts: [],
  activeFontIndex: 0,
  diceLibrary: readStored('library', []), // named saves with thumbnails
  dieColor: '#FF8826',
  engraveColor: '#3a2a18',

  // --- Print supports ---
  supportsEnabled: false,
  supportSettings: mergeSettings(USUAL_SUPPORTS, savedDefaults.supports),
  pinLocations: [],  // manually placed columns, or automatic ones removed: [{ id, faceIndex, u, v, removed }]
  pickingLowest: false, // choosing on the die which part of it is lowest
  hiddenSupports: [], // kinds of support left out of the preview; they are still exported
  fadeDie: false, // see through the die while arranging supports
  pinMode: false, // or 'place' or 'remove', while clicking to do so

  setDiceType: (type) => set(state =>
    type === state.diceType ? {} : switchDie(state, type, state.lastShapes[type] ?? null)),

  setDiceShape: (shape) => set(state =>
    shape === state.diceShape ? {} : {
      ...switchDie(state, state.diceType, shape),
      dieSet: state.activeMember ? {
        ...state.dieSet,
        members: state.dieSet.members.map(m => m.id === state.activeMember ? { ...m, diceShape: shape } : m),
      } : state.dieSet,
    }),

  // --- Sets ---
  setViewSet: (viewSet) => set({ viewSet, ...(viewSet && { selectedFaceIndex: null, pickingLowest: false }) }),

  openStart: () => set({ showStart: true, pinMode: false, selectedFaceIndex: null }),

  /** dice: [[type, shape]], as in diceSets.js. owned: they are real dice, which only need a case. */
  createSet: ({ name, dice, owned = false }) => set(state => {
    const setId = uid()
    const members = dice.map(([diceType, diceShape], i) => ({ id: `${setId}-${i}`, diceType, diceShape }))
    const remembered = { ...state, ...rememberDesign(state) }
    // Single dice stay; the set being replaced goes
    const designs = Object.fromEntries(Object.entries(remembered.designs).filter(([key]) => key.startsWith('|')))
    members.forEach(m => { designs[designKey(m.id, m.diceType, m.diceShape)] = newDesign(m.diceType, m.diceShape) })
    const first = members[0]
    return {
      ...remembered,
      dieSet: { name, members, ...(owned && { owned }) },
      caseSettings: { ...state.caseSettings, ...ONE_CASE },
      activeMember: first.id,
      diceType: first.diceType,
      diceShape: first.diceShape,
      ...designs[designKey(first.id, first.diceType, first.diceShape)],
      designs,
      selectedFaceIndex: null,
      pinMode: false,
      showStart: false,
    }
  }),

  openSetMember: (id) => set(state => {
    if (id === state.activeMember) return { showStart: false, viewSet: false }
    const { diceType, diceShape } = state.dieSet.members.find(m => m.id === id)
    return { ...switchDie(state, diceType, diceShape, id), showStart: false }
  }),

  /** Copy the single die being made into the set, starting one if there is none, and carry on there */
  addSingleToSet: () => set(state => {
    if (state.activeMember) return {}
    const { diceType, diceShape } = state
    const id = uid()
    const { designs, ...remembered } = rememberDesign(state)
    return {
      ...remembered,
      designs: { ...designs, [designKey(id, diceType, diceShape)]: designs[designKey(null, diceType, diceShape)] },
      dieSet: {
        name: state.dieSet?.name ?? 'Custom',
        members: [...(state.dieSet?.members ?? []), { id, diceType, diceShape }],
      },
      activeMember: id,
    }
  }),

  /** Add a new die to the set and open it. Its numbers and border match the die that was open. */
  addDieToSet: (diceType) => set(state => {
    if (!state.activeMember) return {}
    const id = uid()
    const design = { diceType, diceShape: null, ...newDesign(diceType, null) }
    const like = state.faces.find(f => !f.custom && f.texts.length)
    if (like) {
      const { fontIndex, depth, mode } = like.texts[0]
      design.faces = design.faces.map(f => ({ ...f, texts: f.texts.map(t => ({ ...t, fontIndex, depth, mode })) }))
      if (like.border) {
        const { style, depth: borderDepth, mode: borderMode } = like.border
        design.faces = changeBorders(design, { style, depth: borderDepth, mode: borderMode }, () => true)
      }
    }
    return {
      ...rememberDesign(state),
      ...design,
      dieSet: { ...state.dieSet, members: [...state.dieSet.members, { id, diceType, diceShape: null }] },
      activeMember: id,
      selectedFaceIndex: null,
      pinMode: false,
    }
  }),

  /** Take a die out of the set, unless it is the last one */
  removeFromSet: (id) => set(state => {
    const { members } = state.dieSet
    if (members.length < 2) return {}
    const at = members.findIndex(m => m.id === id)
    const left = members.filter(m => m.id !== id)
    const next = left[Math.min(at, left.length - 1)]
    const switched = id === state.activeMember ? switchDie(state, next.diceType, next.diceShape, next.id) : {}
    const designs = Object.fromEntries(Object.entries(switched.designs ?? state.designs).filter(([key]) => !key.startsWith(`${id}|`)))
    return { ...switched, designs, dieSet: { ...state.dieSet, members: left } }
  }),

  openSingleDie: () => set(state => state.activeMember
    ? { ...switchDie(state, state.lastSingle.diceType, state.lastSingle.diceShape, null), showStart: false }
    : { showStart: false }),

  /*
   * Faces changed one at a time are marked `custom`. Changes to all faces leave
   * those alone unless includeCustom is set. A face left alone keeps a note of
   * what it `missed`, so that it can still be brought into line afterwards.
   */

  /** Give a face, a die or a whole set a border */
  setBorder: (change, { faceIndex = null, wholeSet = false, includeCustom = false }) => set(state => {
    if (faceIndex !== null) {
      return { faces: changeBorders(state, change, (_, i) => i === faceIndex).map((f, i) => i === faceIndex ? { ...f, custom: true } : f) }
    }
    return changeDice(state, wholeSet, die =>
      changeBorders(die, change, f => includeCustom || !f.custom).map(f => {
        if (!f.custom || includeCustom) return f
        const { depth, mode, ...rest } = f.missed?.border ?? {}
        // A new style starts at its own size, as in changeBorders
        const kept = { ...(depth !== undefined && { depth }), ...(mode !== undefined && { mode }), ...(!('style' in change) && rest) }
        return { ...f, missed: { ...f.missed, border: { ...kept, ...change } } }
      }))
  }),

  /** Restyle all text. Other dice in the set only follow what suits any size of face. */
  styleAllFaces: (updates, { wholeSet = false, includeCustom = false }) => set(state =>
    changeDice(state, wholeSet, (die, isOther) => {
      const wanted = Object.fromEntries(Object.entries(updates)
        .filter(([key]) => !isOther || ['fontIndex', 'depth', 'mode'].includes(key)))
      return die.faces.map(f => f.custom && !includeCustom
        ? { ...f, missed: { ...f.missed, style: { ...f.missed?.style, ...wanted } } }
        : { ...f, texts: f.texts.map(t => ({ ...t, ...wanted })) })
    })),

  /** Give the faces that were left alone the changes they missed */
  catchUpCustomFaces: ({ wholeSet = false }) => set(state =>
    changeDice(state, wholeSet, die => die.faces.map((face, i) => {
      if (!face.missed) return face
      const { missed, ...f } = face
      const { border } = missed.border ? changeBorders(die, missed.border, (_, k) => k === i)[i] : f
      return { ...f, border, texts: f.texts.map(t => ({ ...t, ...missed.style })) }
    }))),

  /** Undo the individual styling of a face. Its text and artwork stay. */
  matchOtherFaces: (faceIndex) => set(state => {
    const face = state.faces[faceIndex]
    const other = state.faces.find((f, i) => i !== faceIndex && !f.custom && f.texts.length)
    const usual = makeDefaultFaces(state.diceType, state.sizeInMM, state.diceShape, state.secondSize)[faceIndex]
    const { size, depth, mode, fontIndex } = other?.texts[0] ?? usual.texts[0]
    const matched = {
      ...face,
      custom: face.svgs.length > 0, // artwork still sets it apart
      missed: undefined,
      border: other?.border ?? null,
      texts: face.texts.map((t, i) => {
        const { x, y, rot, decorator, decoratorSize, decoratorX, decoratorY } = usual.texts[i] ?? t
        return { ...t, x, y, rot, decorator, decoratorSize, decoratorX, decoratorY, size, depth, mode, fontIndex }
      }),
    }
    return { faces: state.faces.map((f, i) => i === faceIndex ? matched : f) }
  }),

  setSecondSize: (mm) => set({ secondSize: mm }),

  setD2Sides:   (s) => set({ d2Sides: s }),
  setD2Height:  (h) => set({ d2Height: h }),
  setD8Height:  (h) => set({ d8Height: h }),
  setD10Radius: (r) => set({ d10Radius: r }),

  /** Stand the die on a 'point', which is where every die starts, or an 'edge' or 'face' */
  setStand: (stand) => set(state => {
    if (stand === 'point') return { pose: null, pinLocations: [] }
    const value = faceValue(state.diceType)
    const values = state.faces.map(f => f.texts.map(t => parseFloat(t.text)).filter(n => !isNaN(n)).map(value))
    // Manually placed supports would end up somewhere else
    return { pose: { stand, on: standOn(sharpFaces(state), stand, values), tilt: [0, 0, 0] }, pinLocations: [] }
  }),

  /** Turn the die so that one of its parts is lowest: { stand: 'point' | 'edge' | 'face', on: the faces that meet there } */
  setLowest: ({ stand, on }) => set({ pose: { stand, on, tilt: [0, 0, 0] }, pinLocations: [], pickingLowest: false }),
  setPickingLowest: (pickingLowest) => set({ pickingLowest }),
  straighten: () => set(state => ({ pose: state.pose?.stand ? { ...state.pose, tilt: [0, 0, 0] } : null, pinLocations: [] })),

  /** Tip the die further: axis 0 forwards, 1 sideways, 2 round */
  setTilt: (axis, degrees) => set(state => {
    const tilt = [...(state.pose?.tilt ?? [0, 0, 0])]
    tilt[axis] = degrees
    if (!state.pose?.stand && tilt.every(d => !d)) return { pose: null, pinLocations: [] }
    return { pose: { stand: null, on: null, ...state.pose, tilt }, pinLocations: [] }
  }),

  /** Round the die by 'edges' or 'corners'; null makes it sharp. Starts at half of what the die allows. */
  setRounding: (style) => set(state => ({
    rounding: style && { style, amount: +(roundingLimit(state, style) / 2).toFixed(1) },
    pinLocations: [],
  })),
  setRoundingAmount: (amount) => set(state => ({ rounding: { ...state.rounding, amount }, pinLocations: [] })),

  // Save current state to the named library (persists to localStorage)
  saveDiceToLibrary: (name, thumbnail) => set(state => {
    const { dieColor, engraveColor } = state
    const entry = { id: `${Date.now()}`, name, ...savedDie(state, state.loadedFonts), dieColor, engraveColor, thumbnail, savedAt: new Date().toISOString() }
    const diceLibrary = [entry, ...state.diceLibrary]
    persistLibrary(diceLibrary)
    return { diceLibrary }
  }),

  /** Save the whole set as one entry. A set that is already saved is updated, unless asNew. */
  saveSetToLibrary: (name, { asNew = false } = {}) => set(state => {
    const { dieColor, engraveColor, dieSet } = state
    const before = !asNew && state.diceLibrary.some(e => e.id === dieSet.savedId)
    const entry = {
      id: before ? dieSet.savedId : `${Date.now()}`,
      kind: 'set',
      name,
      dice: getSetDice(state).map(d => savedDie(d, state.loadedFonts)),
      dieColor,
      engraveColor,
      savedAt: new Date().toISOString(),
    }
    const diceLibrary = before ? state.diceLibrary.map(e => (e.id === entry.id ? entry : e)) : [entry, ...state.diceLibrary]
    persistLibrary(diceLibrary)
    return { diceLibrary, dieSet: { ...dieSet, name, savedId: entry.id } }
  }),

  // Load a library entry into the active editor: a single die, or a whole set in place of the current one
  loadDiceFromLibrary: (id) => set(state => {
    const entry = state.diceLibrary.find(e => e.id === id)
    if (!entry) return {}
    const remembered = rememberDesign(state)
    const common = {
      ...remembered,
      showStart: false,
      dieColor: entry.dieColor ?? '#FF8826',
      engraveColor: entry.engraveColor ?? '#3a2a18',
      selectedFaceIndex: null,
      pinMode: false,
    }
    if (entry.kind !== 'set') {
      return {
        ...common, activeMember: null, diceType: entry.diceType, diceShape: entry.diceShape ?? null,
        ...openedDesign(entry, state.loadedFonts),
      }
    }
    const members = entry.dice.map(d => ({ id: uid(), diceType: d.diceType, diceShape: d.diceShape ?? null }))
    const designs = Object.fromEntries(Object.entries(remembered.designs).filter(([key]) => key.startsWith('|')))
    members.forEach((m, i) => { designs[designKey(m.id, m.diceType, m.diceShape)] = openedDesign(entry.dice[i], state.loadedFonts) })
    const [first] = members
    return {
      ...common,
      caseSettings: { ...state.caseSettings, ...ONE_CASE },
      dieSet: { name: entry.name, members, savedId: entry.id },
      activeMember: first.id,
      diceType: first.diceType,
      diceShape: first.diceShape,
      ...designs[designKey(first.id, first.diceType, first.diceShape)],
      designs,
    }
  }),

  renameDiceInLibrary: (id, name) => set(state => {
    const diceLibrary = state.diceLibrary.map(e => e.id === id ? { ...e, name } : e)
    persistLibrary(diceLibrary)
    return { diceLibrary, ...(state.dieSet?.savedId === id && { dieSet: { ...state.dieSet, name } }) }
  }),

  deleteDiceFromLibrary: (id) => set(state => {
    const diceLibrary = state.diceLibrary.filter(e => e.id !== id)
    persistLibrary(diceLibrary)
    return { diceLibrary }
  }),

  /** Add the dice in a backup file to My dice. Says what happened, or throws if it can't be read. */
  restoreBackup: (text) => {
    const state = useDiceStore.getState()
    const { entries, unreadable, printNotes, defaults } = readBackup(text, uid)
    const { library, added, same } = mergeLibrary(state.diceLibrary, entries, uid)
    const notes = [...state.printNotes, ...printNotes.filter(n => !state.printNotes.some(o => o.id === n.id))]
    const kept = { ...defaults, ...state.defaults } // the ones already here win
    const isKept = [persistLibrary(library), store('printNotes', notes), store('defaults', kept)].every(Boolean)
    set({ diceLibrary: library, printNotes: notes, defaults: kept })
    const names = entries.flatMap(e => e.dice ?? [e]).flatMap(d => d.faces).flatMap(f => f.texts).map(t => t.fontName).filter(Boolean)
    const missingFonts = [...new Set(names)].filter(n => !state.loadedFonts.some(f => f.name === n))
    return { added, same, unreadable, missingFonts, isKept }
  },

  // --- Defaults and print notes ---
  defaults: savedDefaults, // { supports, case }: settings to start with, where they differ from the usual ones
  /** kind is 'supports' or 'case' */
  saveDefaults: (kind) => set(state => {
    const defaults = { ...state.defaults, [kind]: settingsOf(state, kind) }
    store('defaults', defaults)
    return { defaults }
  }),
  /** Go back to the settings the app comes with */
  forgetDefaults: (kind) => set(state => {
    const defaults = { ...state.defaults }
    delete defaults[kind]
    store('defaults', defaults)
    return { defaults, ...withSettings(state, kind, {}) }
  }),

  printNotes: readStored('printNotes', []), // how prints came out: [{ id, kind, worked, note, date, settings }]
  addPrintNote: ({ kind, worked, note }) => set(state => {
    const printNotes = [{ id: uid(), kind, worked, note, date: new Date().toISOString(), settings: settingsOf(state, kind) }, ...state.printNotes]
    store('printNotes', printNotes)
    return { printNotes }
  }),
  removePrintNote: (id) => set(state => {
    const printNotes = state.printNotes.filter(n => n.id !== id)
    store('printNotes', printNotes)
    return { printNotes }
  }),
  /** Go back to the settings a print was made with */
  applyPrintNote: (id) => set(state => {
    const { kind, settings } = state.printNotes.find(n => n.id === id)
    return withSettings(state, kind, settings)
  }),

  printer: mergeSettings(USUAL_PRINTER, readStored('printer', {})), // the resin printer, and what its resin costs
  setPrinter: (changes) => set(state => {
    const printer = { ...state.printer, ...changes }
    store('printer', printer)
    return { printer }
  }),

  setDieColor:     (c) => set({ dieColor: c }),
  setEngraveColor: (c) => set({ engraveColor: c }),

  setSize: (mm) => set({ sizeInMM: mm }),

  setSelectedFace: (index) => set({ selectedFaceIndex: index }),

  setFaceContent: (faceIndex, content) => set(state => {
    const faces = [...state.faces]
    faces[faceIndex] = { ...faces[faceIndex], ...content }
    return { faces }
  }),

  addTextEntry: (faceIndex) => set(state => {
    const faces = [...state.faces]
    const face = { ...faces[faceIndex], custom: true }
    face.texts = [...face.texts, {
      id: uid(),
      text: '',
      fontIndex: state.activeFontIndex,
      size: 6,
      x: 0,
      y: 0,
      rot: 0,
      depth: 0.8,
      mode: 'cut',
      decorator: 'none',
      decoratorSize: 1.0,
      decoratorX: 0,
      decoratorY: 0,
    }]
    faces[faceIndex] = face
    return { faces }
  }),

  updateTextEntry: (faceIndex, entryId, updates) => set(state => {
    const faces = [...state.faces]
    const face = { ...faces[faceIndex], custom: true }
    face.texts = face.texts.map(e => e.id === entryId ? { ...e, ...updates } : e)
    faces[faceIndex] = face
    return { faces }
  }),

  removeTextEntry: (faceIndex, entryId) => set(state => {
    const faces = [...state.faces]
    const face = { ...faces[faceIndex], custom: true }
    face.texts = face.texts.filter(e => e.id !== entryId)
    faces[faceIndex] = face
    return { faces }
  }),

  addSVGEntry: (faceIndex, svgData, name) => set(state => {
    const faces = [...state.faces]
    const face = { ...faces[faceIndex], custom: true }
    face.svgs = [...face.svgs, {
      id: uid(),
      svgData,
      name: name || 'image.svg',
      scale: 0.8,
      x: 0,
      y: 0,
      rot: 0,
      depth: 0.8,
      mode: 'cut',
    }]
    faces[faceIndex] = face
    return { faces }
  }),

  updateSVGEntry: (faceIndex, entryId, updates) => set(state => {
    const faces = [...state.faces]
    const face = { ...faces[faceIndex], custom: true }
    face.svgs = face.svgs.map(e => e.id === entryId ? { ...e, ...updates } : e)
    faces[faceIndex] = face
    return { faces }
  }),

  removeSVGEntry: (faceIndex, entryId) => set(state => {
    const faces = [...state.faces]
    const face = { ...faces[faceIndex], custom: true }
    face.svgs = face.svgs.filter(e => e.id !== entryId)
    faces[faceIndex] = face
    return { faces }
  }),

  /** The fonts that come with the app. Replaces any loaded before, so loading twice adds nothing. */
  setBundledFonts: (fonts) => set(state => {
    const uploaded = state.loadedFonts.filter(f => f.userUploaded)
    return { loadedFonts: [...uploaded, ...fonts], activeFontIndex: 0 }
  }),

  addFont: (fontObj) => set(state => {
    if (fontObj.userUploaded) {
      // It goes first in the list, so move every face's choice along to match
      const shift = list => list.map(face => ({
        ...face,
        texts: face.texts.map(e => ({ ...e, fontIndex: e.fontIndex + 1 })),
        ...(face.missed?.style?.fontIndex !== undefined && {
          missed: { ...face.missed, style: { ...face.missed.style, fontIndex: face.missed.style.fontIndex + 1 } },
        }),
      }))
      const designs = Object.fromEntries(Object.entries(state.designs)
        .map(([key, d]) => [key, { ...d, faces: shift(d.faces) }]))
      return { loadedFonts: [fontObj, ...state.loadedFonts], faces: shift(state.faces), designs, activeFontIndex: 0 }
    }
    return {
      loadedFonts: [...state.loadedFonts, fontObj],
      activeFontIndex: state.loadedFonts.length,
    }
  }),

  setActiveFontIndex: (i) => set({ activeFontIndex: i }),

  /** Put a step of the die being edited back to how it started, see startOf */
  resetStep: (step) => set(state => startOf(state, step)),

  blankExtra: 0.5, // how much further in than the engraving a matching blank's faces are (mm)
  setBlankExtra: (blankExtra) => set({ blankExtra }),
  caseSettings: { ...mergeSettings(USUAL_CASE, savedDefaults.case), ...ONE_CASE },
  /** Make cases this [width, depth, height] when closed, whatever is in them, or null to fit the dice */
  setCaseSize: (size) => set(({ caseSettings: c }) => ({
    caseSettings: size ? { ...c, sized: true, caseWidth: size[0], caseDepth: size[1], caseHeight: size[2] } : { ...c, sized: false },
  })),
  setCaseSetting: (key, value) => set(state => ({ caseSettings: { ...state.caseSettings, [key]: value } })),
  /** Whether the lid has a name, and its logo or null. Either can be there without the other. */
  setCaseNamed: (named) => set(({ caseSettings: c }) => ({ caseSettings: arrangeLid(c, { named }) })),
  setCaseLogo: (logo) => set(({ caseSettings: c }) => ({ caseSettings: arrangeLid(c, { logo }) })),
  lidClosed: false, // in the view of the case
  setLidClosed: (lidClosed) => set({ lidClosed }),
  zStretch: loadZStretch(), // how much too tall the printer makes things (%)
  setZStretch: (zStretch) => {
    store('zStretch', zStretch)
    set({ zStretch })
  },

  // --- Support actions ---
  setSupportsEnabled: (enabled) => set({ supportsEnabled: enabled }),

  updateSupportSetting: (category, key, value) => set(state => ({
    supportSettings: {
      ...state.supportSettings,
      [category]: { ...state.supportSettings[category], [key]: value },
    },
  })),

  addPin: ({ faceIndex, u, v }) => set(state => ({
    pinLocations: [...state.pinLocations, { id: pinUid(), faceIndex, u, v }],
  })),

  removePin: (id) => set(state => ({
    pinLocations: state.pinLocations.filter(p => p.id !== id),
  })),

  clearPins: () => set(state => ({ pinLocations: state.pinLocations.filter(p => p.removed) })),

  /** Take away a column: a manually placed one has an id, an automatic one is noted as removed */
  removeColumn: ({ id, ...at }) => set(state => ({
    pinLocations: id ? state.pinLocations.filter(p => p.id !== id) : [...state.pinLocations, { id: pinUid(), ...at, removed: true }],
  })),
  restoreColumn: () => set(state => ({ pinLocations: state.pinLocations.filter(p => p !== state.pinLocations.findLast(q => q.removed)) })),
  restoreColumns: () => set(state => ({ pinLocations: state.pinLocations.filter(p => !p.removed) })),

  setPinMode: (active) => set({ pinMode: active }),
  toggleSupportsShown: (kind) => set(({ hiddenSupports: h }) => ({ hiddenSupports: h.includes(kind) ? h.filter(k => k !== kind) : [...h, kind] })),
  setFadeDie: (fadeDie) => set({ fadeDie }),

  applyNumberLayout: (numbers) => set(state => {
    const faces = state.faces.map((face, fi) => {
      const newText = state.diceType === 'd%' && numbers[fi] === 0 ? '00' : String(numbers[fi])
      // Leave words and symbols that have replaced a number
      if (!/^\d+$/.test(face.texts[0]?.text ?? '')) return face
      return {
        ...face,
        texts: face.texts.map((entry, ti) =>
          ti === 0 ? { ...entry, text: newText } : entry
        ),
      }
    })
    return { faces }
  }),
}))

// Opening a die or one of its faces, however that is done, shows that die instead of the whole set
useDiceStore.subscribe((state, before) => {
  if (state.viewSet && before.viewSet && (state.activeMember !== before.activeMember || state.selectedFaceIndex !== null || state.pickingLowest)) {
    useDiceStore.setState({ viewSet: false })
  }
})
