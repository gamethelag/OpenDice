import * as jscad from '@jscad/modeling'
import * as opentype from 'opentype.js'
import { BUNDLED_FONTS } from '../src/fonts/bundledFonts.js'
import { useDiceStore, canReset } from '../src/state/useDiceStore.js'
import { getSetDice, markFor, suggestSetName, DESIGN_FIELDS } from '../src/state/setDice.js'
import { DIE_SHAPES, getShape, getShapeNumbers } from '../src/geometry/dieShapes.js'
import { oppositeFaces, facingAway, volumeOf } from '../src/geometry/convexDie.js'
import { partsOf, poseTurn } from '../src/geometry/diePose.js'
import { describeDie, buildDieSolid, buildInnerBlank, sharpFaces } from '../src/modeling/buildDie.js'
import { buildTextShape } from '../src/modeling/TextEmbosser.js'
import { buildEngravings, applyEngravings, applyEngravingsSealed, withDecoration } from '../src/modeling/engraving.js'
import { BORDER_STYLES, borderStrips, defaultBorder, isOrnate, insideRadius } from '../src/geometry/faceBorders.js'
import { writeSTL, toMesh, openEdges } from '../src/export/writeSTL.js'
import { BED, planCase, closedSize, planHingeTest, buildCase } from '../src/modeling/diceCase.js'
import { startHistory, undo, redo, endStep, useHistory } from '../src/state/history.js'
import { makeBackup } from '../src/state/libraryFile.js'
import { arrangeOnPlates, layoutPlates } from '../src/export/plate.js'
import { thingsTo3MF, partFiles } from '../src/export/exportSTL.js'
import { unzipSync, strFromU8 } from 'three/examples/jsm/libs/fflate.module.js'
import { checkPrint, widthsOf } from '../src/modeling/printCheck.js'
import { buildPathsShape } from '../src/modeling/SVGEmbosser.js'
import { resinFor } from '../src/modeling/resinUse.js'
import { outlineOf } from '../src/viewport/DiceMeshBuilder.js'
import { GT_LOGO } from '../src/gtLogo.js'
import { lidMark } from '../src/modeling/caseMarks.js'
import { closeLid } from '../src/modeling/caseLid.js'
import { buildRing, ringSize, ringOnLid, clearOfRing } from '../src/modeling/caseRing.js'
import { planFitTest, planMold, planMolds, blockOver, baseOver, explode, keyInset, keyInside, THINNEST, LEAST_SIDE, EDGE, KEYS, WALL, FIN, finPair, CLIP_SIZES, CLAMP, finThick, clipsEach } from '../src/mold/moldPlan.js'
import { block } from '../src/modeling/blocks.js'
import { STAMP, planStamp, stampFits, buildStamp, printedStamp } from '../src/mold/labelStamp.js'
import { at, outAt, roundRectangle } from '../src/mold/stations.js'
import { moved, fitTestParts, moldParts, buildHalf, buildScrewRing, buildRingHalf, buildRingKey, otherHalf, buildKeyRing, buildBase, buildOutlines, clipShapes, buildClamp, ringPieces, OUTLINE, KIND, MOLD_COLORS, ringInside, bodyOutside } from '../src/mold/moldParts.js'
import { outlineAround } from '../src/geometry/outlineAround.js'
import { DICE_SETS } from '../src/geometry/diceSets.js'
import { lineUp } from '../src/geometry/lineUp.js'
import { buildSupportShapes, unionSupports } from '../src/modeling/supports/buildAllSupports.js'
import { buildUndersideMap, findIslands } from '../src/modeling/supports/undersideMap.js'

export { opentype, BUNDLED_FONTS }

const { geom3, poly3 } = jscad.geometries
const { measureVolume, measureBoundingBox } = jscad.measurements

export { DIE_SHAPES }

/** How far a point is beyond the nearest edge of a face, seen square on (negative = inside) */
function overhang({ vertices, normal, center }, p) {
  return Math.max(...vertices.map((a, i) => {
    const b = vertices[(i + 1) % vertices.length]
    const e = b.map((x, k) => x - a[k])
    const out = [e[1] * normal[2] - e[2] * normal[1], e[2] * normal[0] - e[0] * normal[2], e[0] * normal[1] - e[1] * normal[0]]
    const len = Math.hypot(...out)
    const at = q => out.reduce((s, x, k) => s + x * (q[k] - a[k]), 0) / len
    return at(center) > 0 ? -at(p) : at(p)
  }))
}

/** Fairness and numbering of the generated shapes */
function checkShape(die, shape, faces, allFaces, bare, need) {
  if (shape.leans) {
    // Its bevels must slope too much for the die to come to rest on one
    for (const f of allFaces.filter(f => f.cap)) {
      const d = f.normal.reduce((s, x, i) => s + x * f.center[i], 0)
      need(overhang(f, f.normal.map(x => x * d)) > 0.3, 'it could come to rest on a bevel')
    }
    for (const f of faces) {
      const d = f.normal.reduce((s, x, i) => s + x * f.center[i], 0)
      need(overhang(f, f.normal.map(x => x * d)) < -0.5, 'it does not rest steadily on its faces')
    }
  }
  const count = +die.diceType.slice(1) || 10
  need(faces.length === count * (shape.doubled ? 2 : 1), `has ${faces.length} numbered faces`)
  const spread = list => Math.max(...list) - Math.min(...list)
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  need(spread(faces.map(f => dot(f.normal, f.center))) < 1e-4, 'faces are at different distances from the middle')
  need(spread(faces.map(f => f.inradius)) < 0.01, 'faces have different shapes')
  need(spread(faces.map(f => f.vertices.length)) === 0, 'faces have different numbers of corners')
  need(Math.abs(measureVolume(bare) - volumeOf(allFaces)) < 0.01, 'solid is not closed')
  const edges = new Map()
  for (const f of allFaces) f.vertices.forEach((v, i) => {
    const key = [v, f.vertices[(i + 1) % f.vertices.length]].map(p => p.map(x => (Math.round(x * 1e3) || 0)).join()).sort().join('|')
    edges.set(key, (edges.get(key) ?? 0) + 1)
  })
  need([...edges.values()].every(n => n === 2), 'faces do not all join up')
  if (shape.labels) {
    // Every result must be marked once on each face that meets at its corner or edge
    const marks = new Map()
    die.faces.forEach((f, i) => f.texts.forEach(t => marks.set(t.text, [...(marks.get(t.text) ?? []), i])))
    need([...marks.keys()].map(Number).sort((a, b) => a - b).join() === Array.from({ length: count }, (_, i) => i + 1).join(), 'numbers are missing')
    const onEdges = shape.labels === 'edges'
    need([...marks.values()].every(on => new Set(on).size === (onEdges ? 2 : 3)), 'a number is not on every face it belongs to')
    if (onEdges) {
      need([...marks.values()].every(([a, b]) => Math.abs(a - b) === 1 || Math.abs(a - b) === count - 1), 'an edge number is on faces that do not touch')
      need(oppositeFaces(faces).every(i => i < 0), 'a face, not an edge, would land on top')
    }
    return
  }

  if (shape.id === 'rhombic') {
    const sides = faces.flatMap(f => f.vertices.map((v, i) => Math.hypot(...v.map((x, k) => x - f.vertices[(i + 1) % 4][k]))))
    need(faces.every(f => f.vertices.length === 4) && spread(sides) < 1e-3, 'faces are not true rhombuses')
  }

  const opposite = shape.leans ? facingAway(faces) : oppositeFaces(faces)
  need(opposite.every(i => i >= 0), 'some faces have no face opposite')
  if (shape.leans) {
    // Resting on any face, one other must clearly be the top one
    faces.forEach(f => {
      const off = faces.map(g => Math.acos(Math.min(1, Math.max(-1, -dot(f.normal, g.normal)))) * 180 / Math.PI).sort((a, b) => a - b)
      need(off[1] - off[0] > 5, `the top face is only ${(off[1] - off[0]).toFixed(1)} degrees clearer than the next`)
    })
  }
  const { standard, spindown } = getShapeNumbers(die.diceType, shape)
  const evenEnds = shape.leans && faces.length % 4 === 0 // see endedNumbers
  const step = die.diceType === 'd%' ? 10 : 1
  const value = n => (count === 10 && n === 0 ? 10 * step : n) / step
  const tally = list => list.map(value).sort((a, b) => a - b).join()
  const expected = Array.from({ length: faces.length }, (_, i) => shape.doubled ? Math.floor(i / 2) + 1 : i + 1).join()
  need(tally(standard) === expected, 'numbers are missing or repeated')
  need(standard.every((n, i) => shape.doubled ? n === standard[opposite[i]] : value(n) + value(standard[opposite[i]]) === (evenEnds ? count + (n % 2 ? 0 : 2) : count + 1)), 'opposite faces do not add up')
  if (!shape.doubled && faces.length >= 6) need(spindown && tally(spindown) === expected, 'no spindown layout')
}

/** The highest number belongs at the top of the die and the lowest at the bottom */
function checkWayUp(die, shape, faces, need) {
  if (die.diceType === 'd4' && !shape || shape?.labels === 'corners') {
    const reach = new Map() // how high each corner's number reaches
    die.faces.forEach((f, i) => f.texts.forEach(t => {
      const y = faces[i].center[1] + (t.x * faces[i].uBasis[1] + t.y * faces[i].vBasis[1]) * faces[i].faceRadius
      reach.set(t.text, Math.max(reach.get(t.text) ?? -Infinity, y))
    }))
    need([...reach.entries()].sort((a, b) => a[1] - b[1])[0][0] === '1', '1 is not at the bottom')
    return
  }
  const worth = text => die.diceType === 'd%' && text === '00' ? 100 : die.diceType === 'd10' && text === '0' ? 10 : +text
  const all = die.faces.flatMap((f, i) => f.texts.map(t => ({ n: worth(t.text), y: faces[i].normal[1] })))
  const height = n => { const on = all.filter(a => a.n === n); return on.reduce((s, a) => s + a.y, 0) / on.length }
  const numbers = [...new Set(all.map(a => a.n))]
  const high = Math.max(...numbers), low = Math.min(...numbers)
  if (shape?.doubled) {
    need(all.some(a => a.n === high && a.y > Math.max(...all.map(b => b.y)) - 1e-6), 'highest number is not on top')
    return
  }
  need(numbers.every(n => height(n) <= height(high) + 1e-6), `${high} is not on top`)
  // On a twisted crystal the face opposite the highest leans, so is not always quite the lowest
  if (shape?.leans) need(height(low) < 0, `${low} is not underneath`)
  else need(numbers.every(n => height(n) >= height(low) - 1e-6), `${low} is not at the bottom`)
}

/** Every border style must fit, stay on its face, clear the numbers and close up properly */
export function checkBorders(type, shapeId, font) {
  const problems = []
  const store = useDiceStore.getState
  useDiceStore.setState({ diceType: null, designs: {}, lastShapes: {}, activeMember: null, dieSet: null })
  store().setDiceType(type)
  if (shapeId) store().setDiceShape(shapeId)
  const { faceDescriptors } = describeDie(store())
  const blank = buildDieSolid(store())
  const shrunk = []
  const before = buildEngravings(faceDescriptors, store().faces, [font]).find(e => e.kind === 'text')
  for (const { id } of BORDER_STYLES) for (const mode of ['cut', 'emboss']) {
    store().setBorder({ style: id, mode }, {})
    const { faces } = store()
    const need = (ok, message) => { if (!ok) problems.push(`${id}, ${mode}: ${message}`) }
    // Numbers are the same for both finishes, so only build them once
    const all = buildEngravings(faceDescriptors, faces, mode === 'cut' ? [font] : [])
    const borders = all.filter(e => e.kind === 'border')
    need(borders.length === faceDescriptors.length, `only ${borders.length} of ${faceDescriptors.length} faces have a border`)
    const points = e => geom3.toPolygons(e.shape).flatMap(p => poly3.toPoints(p))
    const furthest = e => Math.max(...points(e).map(p => overhang(faceDescriptors[e.faceIndex], p)))
    for (const e of borders) {
      const { inset } = faces[e.faceIndex].border
      need(isOrnate(id) ? -furthest(e) > inset - 0.02 && -furthest(e) < inset + 1 : Math.abs(furthest(e) + inset) < 0.02, `sits ${(-furthest(e)).toFixed(2)} mm from the edge, not ${inset}`)
      need(measureVolume(e.shape) > 0, 'border is inside out')
    }
    if (mode === 'cut') for (const e of all.filter(x => x.kind === 'text')) {
      const face = faceDescriptors[e.faceIndex]
      const flat = p => ['uBasis', 'vBasis'].map(k => p.reduce((t, x, i) => t + (x - face.center[i]) * face[k][i], 0))
      const own = points(e).map(flat)
      const strips = borderStrips(face, faces[e.faceIndex].border).flatMap(({ outer, inner }) => [...outer, ...inner])
      let gap = Infinity
      for (const q of strips) for (const p of own) gap = Math.min(gap, (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2)
      need(gap > 0.25 ** 2, `a number comes within ${Math.sqrt(gap).toFixed(2)} mm of the border`)
    }
    const height = e => { const b = points(e).map(p => p.reduce((t, x, k) => t + x * faceDescriptors[e.faceIndex].vBasis[k], 0)); return Math.max(...b) - Math.min(...b) }
    if (mode === 'cut') shrunk.push(`${id} ${Math.round(100 * height(all.find(e => e.kind === 'text')) / height(before))}%`)
    // Cutting the borders must change the volume by exactly what they take out or add
    const expected = borders.reduce((sum, e) => {
      const { depth } = faces[e.faceIndex].border
      return sum + measureVolume(e.shape) * (mode === 'cut' ? -depth / (depth + 0.1) : depth / (depth + 0.05))
    }, 0)
    const got = measureVolume(applyEngravings(blank, borders)) - measureVolume(blank)
    need(Math.abs(got - expected) < Math.abs(expected) * 0.01, `volume changed by ${got.toFixed(2)}, not ${expected.toFixed(2)}`)
  }
  return { problems, summary: `numbers at ${shrunk.join(', ')}; face radius ${insideRadius(faceDescriptors[0]).toFixed(1)} mm` }
}

/** Changing all faces must leave alone any that were edited by hand */
export function checkAllFaces(font) {
  const problems = []
  const need = (ok, message) => { if (!ok) problems.push(message) }
  const get = useDiceStore.getState
  const depths = faces => faces.map(f => f.texts[0].depth)
  get().createSet({ name: 'Test', dice: [['d6', null], ['d8', 'crystal']] })
  const [first, second] = get().dieSet.members
  get().updateTextEntry(2, get().faces[2].texts[0].id, { depth: 0.3 })
  get().styleAllFaces({ depth: 0.5 }, { wholeSet: true })
  get().setBorder({ style: 'line' }, { wholeSet: true })
  need(depths(get().faces).join() === '0.5,0.5,0.3,0.5,0.5,0.5', 'the edited face did not keep its depth')
  need(get().faces.every((f, i) => !!f.border === (i !== 2)), 'the edited face was given a border')
  need(get().faces.find(f => f.texts[0].text === '6').texts[0].size === 6, 'a size changed')
  get().openSetMember(second.id)
  need(depths(get().faces).every(d => d === 0.5) && get().faces.every(f => f.border), 'the other die was missed')
  get().openSetMember(first.id)
  get().catchUpCustomFaces({ wholeSet: true })
  need(depths(get().faces).every(d => d === 0.5) && get().faces.every(f => f.border?.style === 'line'), 'an edited face did not catch up')
  need(get().faces[2].custom && !get().faces[2].missed, 'an edited face lost its mark')
  get().openSetMember(second.id)
  get().setBorder({ style: 'gems' }, { faceIndex: 0 })
  get().setBorder({ style: null }, {})
  need(get().faces.every((f, i) => !!f.border === (i === 0)), 'an individual border was lost')
  get().openSetMember(first.id)
  get().styleAllFaces({ depth: 0.6 }, { includeCustom: true })
  need(depths(get().faces).every(d => d === 0.6), 'including edited faces missed one')
  get().addFont({ ...font, name: 'Uploaded', userUploaded: true })
  need(get().faces.every(f => f.texts[0].fontIndex === 1), 'an uploaded font changed which font faces use')
  get().setBundledFonts([{ ...font, name: 'A' }, { ...font, name: 'B' }])
  get().setBundledFonts([{ ...font, name: 'A' }, { ...font, name: 'B' }])
  need(get().loadedFonts.map(f => f.name).join() === 'Uploaded,A,B', 'loading fonts twice duplicated them')
  get().matchOtherFaces(2)
  need(!get().faces[2].custom && get().faces[2].border, 'matching the other faces did not work')
  return problems
}

/**
 * Parts of the surface with carving all the way round, like the middle of a 0,
 * that start printing before anything beside them. Found from the outline of
 * the carving, so that this does not rely on how the supports are planned.
 */
function looseCentres(solid, faces) {
  const map = buildUndersideMap([solid], 0.1)
  const { height, nx } = map
  const lower = faces.filter(f => f.normal[1] < -1e-3)
  const bare = k => Math.max(...lower.map(({ center: c, normal: n }) => c[1] - (n[0] * (map.x(k) - c[0]) + n[2] * (map.z(k) - c[2])) / n[1]))
  const plain = Array.from(height, (h, k) => h < Infinity && h < bare(k) + 0.05)
  const seen = new Set()
  const found = []
  for (let k = 0; k < height.length; k++) {
    if (!plain[k] || seen.has(k)) continue
    const part = [k]
    seen.add(k)
    let open = false
    for (let i = 0; i < part.length; i++) {
      for (const n of [part[i] - 1, part[i] + 1, part[i] - nx, part[i] + nx]) {
        if (!(height[n] < Infinity)) open = true
        else if (plain[n] && !seen.has(n)) { seen.add(n); part.push(n) }
      }
    }
    const low = Math.min(...part.slice(0, 5000).map(c => height[c]))
    if (open || part.length < 4 || part.length > 5000) continue
    const cells = new Set(part)
    // Follow whatever has been printed 0.2 mm above its lowest point. If that
    // leads to the surface outside the carving, it is held from there.
    const printed = [...part]
    const visited = new Set(part)
    let joined = false
    for (let i = 0; i < printed.length && !joined; i++) {
      for (const n of [-1, 0, 1].flatMap(d => [d - nx, d, d + nx]).map(d => printed[i] + d)) {
        if (visited.has(n) || !(height[n] <= low + 0.2)) continue
        if (plain[n]) joined = true
        visited.add(n)
        printed.push(n)
      }
    }
    if (joined) continue
    const first = part.find(c => height[c] === low)
    found.push({ low, at: [map.x(first), low, map.z(first)].map(v => v.toFixed(1)).join(', '), has: (x, z, slack) => {
      let on = false
      map.forNear(map.cellAt(x, z), slack, n => { on ||= cells.has(n) })
      return on
    } })
  }
  return found
}

/** Building up a set from single dice must keep every design */
export function checkSetBuilding() {
  const problems = []
  const need = (ok, message) => { if (!ok) problems.push(message) }
  const get = useDiceStore.getState
  const depth = () => get().faces[0].texts[0].depth
  const inSet = () => get().dieSet.members.map(m => m.diceType).join()
  useDiceStore.setState({ diceType: null, designs: {}, lastShapes: {}, activeMember: null, dieSet: null })
  get().setDiceType('d8')
  get().setDiceShape('crystal')
  get().styleAllFaces({ depth: 0.5 }, {})
  get().setBorder({ style: 'vine' }, {})
  get().setSize(31)
  get().addSingleToSet()
  const first = get().activeMember
  need(inSet() === 'd8' && get().diceShape === 'crystal' && depth() === 0.5 && get().sizeInMM === 31, 'the first die lost its design')
  get().addDieToSet('d20')
  need(inSet() === 'd8,d20' && get().faces.length === 20 && depth() === 0.5 && get().faces.every(f => f.border?.style === 'vine'), 'an added die does not match the set')
  need(getSetDice(get()).every(d => d.faces?.length), 'a die in the set has no design')
  get().openSingleDie()
  need(!get().activeMember && get().diceType === 'd8' && depth() === 0.5, 'the single die changed')
  get().styleAllFaces({ depth: 0.9 }, {})
  get().addSingleToSet()
  need(inSet() === 'd8,d20,d8' && depth() === 0.9, 'a second die was not added as it is')
  get().openSetMember(first)
  need(depth() === 0.5 && get().sizeInMM === 31, 'dice in the set share a design')
  get().removeFromSet(first)
  need(inSet() === 'd20,d8' && get().diceType === 'd20' && depth() === 0.5, 'removing a die went wrong')
  need(!Object.keys(get().designs).some(k => k.startsWith(`${first}|`)), 'a removed die left its design behind')
  get().removeFromSet(get().dieSet.members[1].id)
  get().removeFromSet(get().activeMember)
  need(inSet() === 'd20', 'the last die could be removed')
  return problems
}

/** Engraving a numeral must remove exactly its own area times its depth: no slivers, no gaps */
/** Standard dice start at the size of the master set, measured from its files */
export function checkMasterSizes() {
  const problems = []
  const get = useDiceStore.getState
  // distance between opposite faces (or, for a D4, height), and volume before engraving
  const masters = { d4: [21, 2005], d6: [18, 5832], d8: [16.8, 4116], d10: [17.44, 4305], 'd%': [17.44, 4305], d12: [20, 5550], d20: [22.26, 6959], 'd20/chonk': [35.77, 28887] }
  for (const [name, [across, volume]] of Object.entries(masters)) {
    const [type, shape] = name.split('/')
    useDiceStore.setState({ diceType: null, designs: {}, lastShapes: {}, activeMember: null, dieSet: null })
    get().setDiceType(type)
    if (shape) get().setDiceShape(shape)
    const { allFaces } = describeDie(get())
    const f = allFaces[0]
    const depths = allFaces.flatMap(g => g.vertices).map(v => f.normal.reduce((s, n, k) => s + n * v[k], 0))
    const got = Math.max(...depths) - Math.min(...depths)
    if (Math.abs(got - across) > 0.02) problems.push(`${name} is ${got.toFixed(2)} mm across, not ${across}`)
    const v = volumeOf(allFaces)
    if (Math.abs(v / volume - 1) > 0.005) problems.push(`${name} has a volume of ${v.toFixed(0)} mm³, not ${volume}`)
  }
  return problems
}

/** Exported files stand the way slicers expect, with any stretch taken off their height only */
export function checkExportedFile() {
  const problems = []
  const get = useDiceStore.getState
  useDiceStore.setState({ diceType: null, designs: {}, lastShapes: {}, activeMember: null, dieSet: null })
  get().setDiceType('d8')
  const solid = buildDieSolid(get())
  const [low, high] = measureBoundingBox(solid)
  const tall = high[1] - low[1]
  const spans = file => {
    const view = new DataView(file), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]
    let volume = 0
    for (let n = 0; n < view.getUint32(80, true); n++) {
      const [a, b, c] = [1, 2, 3].map(k => [0, 1, 2].map(i => view.getFloat32(84 + n * 50 + (k * 3 + i) * 4, true)))
      for (const p of [a, b, c]) p.forEach((x, i) => { lo[i] = Math.min(lo[i], x); hi[i] = Math.max(hi[i], x) })
      volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6
    }
    return { size: hi.map((x, i) => x - lo[i]), volume }
  }
  const plain = spans(writeSTL(solid)), made = spans(writeSTL(solid, 0.5))
  if (Math.abs(plain.size[2] - tall) > 0.01) problems.push(`a D8 ${tall.toFixed(2)} mm tall is ${plain.size[2].toFixed(2)} mm tall in its file`)
  if (Math.abs(plain.volume / measureVolume(solid) - 1) > 1e-3) problems.push('the file is inside out or mirrored')
  if (Math.abs(made.size[2] * 1.005 - tall) > 0.01) problems.push(`with 0.5% stretch it would print ${(made.size[2] * 1.005).toFixed(2)} mm tall`)
  if (Math.abs(made.size[0] - plain.size[0]) > 1e-4 || Math.abs(made.size[1] - plain.size[1]) > 1e-4) problems.push('stretch changed the width')
  return problems
}

/** What to make trays for: every set, one die, and every shape there is */
export function caseGroups() {
  const everyShape = Object.entries(DIE_SHAPES).flatMap(([type, shapes]) => shapes.map((s, i) => [type, i ? s.id : null]))
  const groups = [...DICE_SETS, { name: 'One die', dice: [['d20', null]] }]
  for (let i = 0; i < everyShape.length; i += 6) groups.push({ name: `Shapes ${i + 1} on`, dice: everyShape.slice(i, i + 6) })
  return groups.flatMap(g => [g, { ...g, lid: true }])
}

/** The ring that keeps stacked cases from sliding: a press fit in the lid, and loose in the case above, but not enough to let it shift */
function checkStacking(plan, { tray, shut }, need) {
  const { intersect } = jscad.booleans
  const { translate, rotateY } = jscad.transforms
  const top = 2 * plan.size[1]
  const ring = buildRing(plan.size, plan.ridgeSqueeze)
  need(!openEdges(toMesh(ring).triangles) && measureVolume(ring) > 0, 'the stacking ring is not a closed solid')
  const [lo, hi] = measureBoundingBox(ring)
  need(Math.abs(lo[1]) < 1e-6 && ringSize(plan.size, plan.ridgeSqueeze).every((v, k) => Math.abs(hi[k] - lo[k] - v) < 0.02), 'the stacking ring is not the size it says')
  const placed = translate(ringOnLid(plan.size)([0, 0, 0]), ring)
  need(Math.abs(measureBoundingBox(placed)[1][1] - top - 1.2) < 0.01, 'the ridge does not stand out of the lid')
  if (plan.ring) {
    const beside = buildCase(plan)
    const boxes = [beside.tray, beside.lid, beside.ring].map(s => measureBoundingBox(s))
    const room = [0, 1, 2].map(k => Math.max(...boxes.map(b => b[1][k])) - Math.min(...boxes.map(b => b[0][k])))
    need(room.every((v, k) => Math.abs(v - plan.ring.print[k]) < 0.02 && v <= 256), `with its ridge it takes ${room.map(v => v.toFixed(1))}, not the ${plan.ring.print.map(v => v.toFixed(1))} it says`)
    need(Math.abs(boxes[2][0][1]) < 1e-6, 'the ridge is not on the bed')
    need([0, 1].every(i => [0, 2].some(k => boxes[2][0][k] - boxes[i][1][k] > 4.9)), 'the ridge is printed too close to the case')
  }
  const touch = (a, b) => measureVolume(intersect(a, b))
  // Only its ribs touch the lid, on every side that has room for them
  need(touch(translate(ringOnLid(plan.size)([0, 0, 0]), buildRing(plan.size, 0)), shut) < 0.01, 'more than the ribs of the ring touches the lid')
  const squeezed = intersect(placed, shut)
  need(measureVolume(squeezed) > 0.5 && measureVolume(squeezed) < 0.02 * (plan.size[0] + plan.size[2]) * 2, `the lid squeezes ${measureVolume(squeezed).toFixed(2)} mm³ of the ring`)
  const [tight, wide] = measureBoundingBox(squeezed)
  need([0, 2].every(k => plan.size[2 - k] < 25 || wide[k] - tight[k] > plan.size[k] - 9), 'the ring is only held on some sides')
  for (const [name, upper] of [['another', tray], ['one turned round', rotateY(Math.PI, tray)]]) {
    const at = (...by) => translate([by[0], top + by[1], by[2]], upper)
    need(touch(at(0, 0.005, 0), placed) < 0.01, `the ring does not fit under ${name}`)
    need(touch(at(0, 0.005, 0), shut) < 0.01 && touch(at(0, -0.05, 0), shut) > 1, `${name} does not sit flat on top`)
    for (const [x, z] of [[0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]]) {
      need(touch(translate([x / 3.5, 0, z / 3.5], placed), shut) > 0.1, 'the ridge is loose in the lid')
      need(touch(at(x, 0.005, z), placed) > 0.1, `${name} on top can slide over the ring`)
      need(touch(translate([x, 0, z], placed), shut) > 0.1, 'the ring can slide on the lid')
    }
  }
  // Something has to be left of the floor under the pockets
  need(plan.dice.every(d => d.at[1] > 1.5 + 1.5), 'the groove leaves the floor too thin')
}

/** A lid that prints without supports, swings freely, shuts over the dice and stays shut until pulled */
function checkLid(plan, { tray, lid, plain = lid }, solids, need) {
  const { intersect } = jscad.booleans
  const { lid: { gap, axis }, size: [width, height, depth] } = plan
  need(!openEdges(toMesh(lid).triangles), 'the lid has open edges')
  need(measureVolume(lid) > 0, 'the lid is inside out')
  // Tested without its name, 0.6 mm deep on the outside: overlaps with that many tiny edges can come out wrong
  const placed = place => geom3.create(geom3.toPolygons(plain).map(p => poly3.create(poly3.toPoints(p).map(place))))
  const at = (degrees, by = [0, 0, 0]) => placed(p => closeLid(plan.lid, degrees * Math.PI / 180)(p).map((v, k) => v + by[k]))
  const touch = (a, b) => measureVolume(intersect(a, b))

  const [[lowT, highT], [lowL, highL]] = [tray, lid].map(s => measureBoundingBox(s))
  need(Math.abs(lowT[1]) < 0.01 && Math.abs(lowL[1]) < 0.01, 'tray and lid are not both on the bed')
  const print = [0, 1, 2].map(k => Math.max(highT[k], highL[k]) - Math.min(lowT[k], lowL[k]))
  need(print.every((v, k) => Math.abs(v - plan.print[k]) < 0.02), `takes ${print.map(v => v.toFixed(1))}, not the ${plan.print.map(v => v.toFixed(1))} it says`)
  for (const [name, solid] of [['tray', tray], ['lid', lid]]) {
    const steep = geom3.toPolygons(solid).filter(p => poly3.plane(p)[1] < -0.73 && poly3.toPoints(p).some(v => v[1] > 0.05)
      && !(plan.lid.stackable && poly3.toPoints(p).every(v => Math.abs(v[1] - 1.5) < 0.01)) // the groove, 2.6 mm across
      && !poly3.toPoints(p).every(v => Math.abs(v[1] - 0.6) < 0.01)) // the name on the lid
    const area = steep.reduce((sum, p) => sum + poly3.measureArea(p), 0)
    need(area < 0.5, `${area.toFixed(1)} mm² of the ${name} would need supports`)
  }

  // As printed: free all round by nearly the gap, but held once it has moved a little further
  const ways = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].flatMap(v => [v, v.map(x => -x)])
  for (const way of ways) {
    need(touch(at(0, way.map(x => x * gap * 0.9)), tray) < 0.01, `the hinge is fused towards ${way}`)
    need(touch(at(0, way.map(x => x * gap * 2.5)), tray) > 0.01, `the lid comes off towards ${way}`)
  }
  const behindFront = intersect(tray, jscad.primitives.cuboid({ size: [width + 20, 4 * height, 2 * depth], center: [0, 0, -depth / 2 - 0.01] }))
  // Its whole swing. Only the hook may catch, on the ridge, just before it shuts.
  for (const degrees of [15, 45, 75, 90, 105, 135, 160, 170, 174, 176, 177, 178, 179, 180]) {
    const turned = at(degrees)
    // (measured apart: where the hook does catch, its overlap can come with stray slivers from elsewhere)
    const catching = degrees > 170 && degrees < 180
    const clash = touch(turned, catching ? behindFront : tray)
    need(clash < 0.01, `the lid hits the tray at ${degrees}° (${clash.toFixed(3)} mm³)`)
    solids.forEach((s, i) => need(touch(turned, s) < 0.01, `the lid hits die ${i + 1} at ${degrees}°`))
  }
  // How far it can lift at the front before the hook catches
  // Twisted as far as its hinge lets it, the clip still meets its ridge squarely
  const twisted = way => {
    const [c, s] = [Math.cos(way * 2.5 * Math.PI / 180), Math.sin(way * 2.5 * Math.PI / 180)]
    return placed(p => { const [x, y, z] = closeLid(plan.lid, Math.PI)(p); return [x * c + (z - axis.z) * s, y, axis.z + (z - axis.z) * c - x * s] })
  }
  need([-1, 1].every(way => touch(twisted(way), behindFront) > 0.01), 'the hinge lets the lid twist')
  const slack = [0.1, 0.2, 0.4, 0.6, 0.8, 1, 1.5].find(mm => touch(at(180 - mm / depth * 180 / Math.PI), tray) > 0.01)
  need(slack, 'the clip does not catch')
  const shut = at(180)
  if (plan.lid.stackable) checkStacking(plan, { tray, shut }, need)
  need(slack <= 0.8, `the lid can lift ${slack} mm before the clip catches`)
  need(touch(at(180, [0, 0, gap]), tray) < 0.01, 'the lid is jammed when shut')
  for (const way of [[gap, 0, 0], [-gap, 0, 0], [0, 0, gap], [0, 0, -gap]]) {
    solids.forEach((s, i) => need(touch(at(180, way), s) < 0.01, `the lid rubs die ${i + 1} when the hinge gives by ${way}`))
  }
  if (solids.length) {
    // It is filled in, but for the dice: most of the way across, the rim's level is solid
    const slice = jscad.primitives.cuboid({ size: [2 * width, 0.1, 4 * depth], center: [0, height - 0.3, axis.z] })
    const inside = intersect(jscad.transforms.translate([0, 0, 0], lid), slice)
    const cut = plan.dice.reduce((sum, d) => sum + (d.x[1] - d.x[0] + 2) * (d.z[1] - d.z[0] + 6), 0)
    need(measureVolume(inside) / 0.1 > width * depth - cut - 20, 'the lid is not filled in')
  }
  // Dice stay in their pockets, whichever way up it is
  solids.forEach((s, i) => {
    const up = Math.max(1, plan.dice[i].pocketDepth / 3)
    need(touch(jscad.transforms.translate([0, up, 0], s), shut) > 0, `die ${i + 1} is loose under the lid`)
  })
  need(Math.abs(measureBoundingBox(shut)[1][1] - 2 * height) < 0.01 && Math.abs(axis.y - height) < 0.01 && width >= 50, 'the lid does not lie level when shut')
}

/** The small piece for trying the hinge and clip, at every gap */
export function checkHingeTests() {
  const problems = []
  for (const hingeGap of [0.2, 0.4, 0.6]) {
    const plan = planHingeTest({ hingeGap, stackable: hingeGap !== 0.2 })
    const need = (ok, message) => { if (!ok) problems.push(`test piece, ${hingeGap} mm: ${message}`) }
    const parts = buildCase(plan)
    need(!openEdges(toMesh(parts.tray).triangles), 'has open edges')
    checkLid(plan, parts, [], need)
  }
  return problems
}

/** Trays for sets: sealed, with dice that lie flat, highest number up, and lift out without touching */
export function checkCase({ name, dice: list, lid: withLid = false }, font) {
  const problems = [], sizes = []
  const get = useDiceStore.getState
  {
    useDiceStore.setState({ diceType: null, designs: {}, lastShapes: {}, activeMember: null, dieSet: null })
    get().createSet({ name, dice: list })
    const dice = getSetDice(get())
    for (const settings of [{ clearance: 0.4, depth: 50, labels: true }, { clearance: 0.1, depth: 70 },
      { clearance: 0.4, depth: 50, lid: true, hingeGap: 0.3, stackable: true, ridgeSqueeze: 0.15, labels: true }, { clearance: 0.4, depth: 25, lid: true, hingeGap: 0.4 }].filter(s => Boolean(s.lid) === withLid)) {
      const plan = planCase(dice, settings)
      if (Math.max(plan.print[0], plan.print[2]) > BED) problems.push(`${name}: needs ${plan.print.map(v => v.toFixed(0)).join(' x ')} mm to print, more than the bed`)
      const parts = buildCase(plan, [font], settings.stackable ? { name: { text: name, font, size: 70 }, logo: null } : null), tray = parts.tray
      sizes.push(plan.size.map(x => x.toFixed(0)).join(' x '))
      const label = `${name} case at ${settings.depth}%${settings.lid ? ' with a lid' : ''}`
      const need = (ok, message) => { if (!ok) problems.push(`${label}: ${message}`) }
      need(!openEdges(toMesh(tray).triangles), 'has open edges')
      need(measureVolume(tray) > 0, 'is inside out')
      need(!parts.unlabelled.length, `no room to label ${parts.unlabelled}`)
      if (settings.labels) {
        const removed = measureVolume(buildCase({ ...plan, labels: false }).tray) - measureVolume(tray)
        need(removed > 1.2 * dice.length && removed < 14 * dice.length, `its labels take out ${removed.toFixed(1)} mm³`)
      }
      if (settings.stackable) {
        const removed = measureVolume(buildCase(plan).lid) - measureVolume(parts.lid)
        need(removed > 5, 'the name is not on the lid')
      }
      const [lo, hi] = measureBoundingBox(tray)
      if (!settings.lid) need(lo.every((x, k) => Math.abs(x - [-plan.size[0] / 2, 0, -plan.size[2] / 2][k]) < 0.01) && Math.abs(hi[1] - plan.size[1]) < 0.01, 'is not the size it says')
      const boxes = [], solids = []
      plan.dice.forEach((d, i) => {
        const what = `${dice[i].diceType}/${dice[i].diceShape ?? 'standard'}`
        const solid = geom3.create(geom3.toPolygons(buildDieSolid({ ...dice[i], pose: null })).map(p => poly3.create(poly3.toPoints(p).map(d.place))))
        need(measureVolume(solid) > 0, `${what} is mirrored`)
        solids.push(solid)
        const moved = (...by) => measureVolume(jscad.booleans.intersect(jscad.transforms.translate(by, solid), tray))
        need(moved(0, -0.05, 0) > 0, `${what} is not resting on anything`)
        // A flat side on top, with the highest number on it
        const roof = Math.max(...geom3.toPolygons(solid).filter(p => poly3.measureArea(p) > 1).map(p => poly3.plane(p)[1]))
        need(roof > 0.9, `${what} has no flat side up`)
        for (const up of [0.05, 1, 4, 10]) { // from just clear of where it rests: cuts can be up to 0.013 mm out, see sealed
          const clash = moved(0, up, 0)
          need(clash < 0.01, `${what} catches the tray by ${clash.toFixed(3)} mm³ when lifted ${up} mm`)
        }
        // Moving it sideways further than the clearance must meet a wall, so it doesn't rattle about
        const push = settings.clearance * 3 + 0.5
        need([[push, 0], [-push, 0], [0, push], [0, -push]].every(([x, z]) => moved(x, 0.005, z) > 0), `${what} can slide sideways`)
        // and it mustn't touch its neighbours
        const [a, b] = measureBoundingBox(solid)
        boxes.forEach(([c, e]) => need(a[0] > e[0] || b[0] < c[0] || a[2] > e[2] || b[2] < c[2], `${what} touches another die`))
        boxes.push([a, b])
      })
      if (settings.lid) checkLid(plan, { ...parts, plain: buildCase(plan).lid }, solids, need)
    }
  }
  return { problems, summary: sizes.join(' and ') + ' mm' }
}

/** Distance from a point to a triangle */
function distanceTo(p, [a, b, c]) {
  const sub = (x, y) => [x[0] - y[0], x[1] - y[1], x[2] - y[2]]
  const dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2]
  const toSide = (s, e) => {
    const along = sub(e, s), to = sub(p, s)
    const t = Math.max(0, Math.min(1, dot(to, along) / (dot(along, along) || 1)))
    return Math.hypot(to[0] - along[0] * t, to[1] - along[1] * t, to[2] - along[2] * t)
  }
  const u = sub(b, a), v = sub(c, a), w = sub(p, a)
  const uu = dot(u, u), uv = dot(u, v), vv = dot(v, v), wu = dot(w, u), wv = dot(w, v)
  const det = uu * vv - uv * uv
  if (det > 1e-14) {
    const s = (vv * wu - uv * wv) / det, t = (uu * wv - uv * wu) / det
    if (s >= 0 && t >= 0 && s + t <= 1) return Math.hypot(w[0] - s * u[0] - t * v[0], w[1] - s * u[1] - t * v[1], w[2] - s * u[2] - t * v[2])
  }
  return Math.min(toSide(a, b), toSide(b, c), toSide(c, a))
}

/** Blanks to cast inside each die: the master set's own come out the same, and all are sealed and well inside */
export function checkInnerBlanks() {
  const problems = []
  const get = useDiceStore.getState
  const masters = { d4: 730.7, d6: 3375, d8: 2281.3, d10: 2443.5, 'd%': 2443.5, d12: 3408.6, d20: 4506.8, 'd20/chonk': 22210.6 }
  for (const [type, shapes] of Object.entries(DIE_SHAPES)) shapes.forEach((s, i) => {
    useDiceStore.setState({ diceType: null, designs: {}, lastShapes: {}, activeMember: null, dieSet: null })
    get().setDiceType(type)
    if (i) get().setDiceShape(s.id)
    const name = i ? `${type}/${s.id}` : type
    for (const rounding of [null, 'edges', 'corners']) {
      get().setRounding(rounding)
      const blank = buildInnerBlank(get(), 1.5)
      if (!blank) { problems.push(`${name} has no blank`); continue }
      const label = `${name}${rounding ? `, round ${rounding}` : ''}`
      const gaps = openEdges(toMesh(blank.solid).triangles)
      if (gaps) problems.push(`${label} has ${gaps} open edges`)
      // Both hold the middle of the die, so with no contact between them the blank is inside
      const outside = geom3.toPolygons(buildDieSolid(get())).map(p => poly3.toPoints(p))
        .flatMap(p => p.slice(2).map((v, k) => [p[0], p[k + 1], v]))
      const all = [...new Map(geom3.toPolygons(blank.solid).flatMap(p => poly3.toPoints(p)).map(v => [v.map(x => x.toFixed(3)).join(), v])).values()]
      const corners = all.filter((_, k) => k % Math.ceil(all.length / 150) === 0)
      const wall = Math.min(...corners.map(v => outside.reduce((least, t) => Math.min(least, distanceTo(v, t)), Infinity)))
      if (wall < 1.4) problems.push(`${label}: only ${wall.toFixed(2)} mm between the blank and the outside`)
      const volume = measureVolume(blank.solid)
      if (!i && rounding !== 'corners') {
        const { supportSettings } = get()
        const held = unionSupports(blank.solid, buildSupportShapes(blank.solid, blank.allFaces, supportSettings, [], blank.solid))
        const open = openEdges(toMesh(held).triangles)
        if (open) problems.push(`${label}, with supports, has ${open} open edges`)
        if (measureVolume(held) < volume + 5) problems.push(`${label} got no supports`)
      }
      if (!rounding && masters[name] && Math.abs(volume / masters[name] - 1) > 0.005) problems.push(`${name} is ${volume.toFixed(0)} mm³, not ${masters[name]}`)
    }
  })
  return problems
}

/** Taking away automatic columns, and bringing them back */
export function checkRemovingColumns(font) {
  const problems = []
  const need = (ok, message) => { if (!ok) problems.push(message) }
  const get = useDiceStore.getState
  useDiceStore.setState({ diceType: null, designs: {}, lastShapes: {}, activeMember: null, dieSet: null })
  get().setDiceType('d6')
  const { faceDescriptors, allFaces } = describeDie(get())
  const blank = buildDieSolid(get())
  const solid = applyEngravings(blank, buildEngravings(faceDescriptors, get().faces, [font]))
  const columns = () => buildSupportShapes(solid, withDecoration(allFaces, get().faces, [font]), get().supportSettings, get().pinLocations, blank)
    .filter(s => s.column).map(s => s.column.top.map(x => x.toFixed(3)).join())
  /** As clicking one in the preview does */
  const remove = key => {
    const p = key.split(',').map(Number)
    const depth = f => f.normal.reduce((s, n, k) => s + n * (p[k] - f.center[k]), 0)
    const faceIndex = allFaces.indexOf(allFaces.reduce((a, b) => (depth(b) > depth(a) ? b : a)))
    const f = allFaces[faceIndex]
    const along = basis => basis.reduce((s, b, k) => s + b * (p[k] - f.center[k]), 0) / f.faceRadius
    get().removeColumn({ faceIndex, u: along(f.uBasis), v: along(f.vBasis) })
  }
  const all = columns()
  const gone = [all[1], all.at(-1)]
  gone.forEach(remove)
  need(columns().join(' ') === all.filter(c => !gone.includes(c)).join(' '), 'removing two columns did not leave exactly the others')
  get().clearPins()
  need(columns().length === all.length - 2, 'clearing placed columns brought back removed ones')
  get().restoreColumn()
  need(columns().join(' ') === all.filter(c => c !== gone[0]).join(' '), 'undo did not bring back the last one')
  all.forEach(remove)
  need(columns().length === 0, 'some columns could not be removed')
  get().restoreColumns()
  need(columns().join(' ') === all.join(' '), 'not all came back')
  get().addPin({ faceIndex: 0, u: 0, v: 0 })
  get().removeColumn({ id: get().pinLocations[0].id })
  need(!get().pinLocations.length, 'a placed column could not be removed')
  // Placed columns don't depend on the automatic ones
  get().updateSupportSetting('columns', 'enabled', false)
  const lowest = allFaces.indexOf(allFaces.reduce((a, b) => (b.normal[1] < a.normal[1] ? b : a)))
  get().addPin({ faceIndex: lowest, u: 0.1, v: 0.1 })
  need(columns().length === 1, `with automatic columns off, ${columns().length} remain beside the placed one`)
  get().updateSupportSetting('placed', 'enabled', false)
  need(columns().length === 0, 'switching placed columns off left some')
  get().updateSupportSetting('placed', 'enabled', true)
  get().updateSupportSetting('columns', 'enabled', true)
  return problems
}

export function checkNumerals(font) {
  const problems = []
  useDiceStore.setState({ diceType: null, designs: {}, lastShapes: {}, activeMember: null, dieSet: null })
  useDiceStore.getState().setDiceType('d6')
  const die = useDiceStore.getState()
  const face = describeDie(die).faceDescriptors[0]
  const blank = buildDieSolid(die)
  const full = measureVolume(blank)
  for (const text of ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '20']) for (const size of [4, 6, 10, 15.5]) {
    if (text.length > 1 && size > 6) continue
    const path = font.font.getPath(text, 0, 0, size)
    const loops = []
    let from
    for (const c of path.commands) {
      if (c.type === 'M') loops.push([[c.x, c.y]])
      else if (c.type !== 'Z') for (let i = 1; i <= 24; i++) {
        const t = i / 24, u = 1 - t, l = loops.at(-1)
        const at = k => c.type === 'L' ? u * from[k] + t * c['xy'[k]]
          : c.type === 'Q' ? u * u * from[k] + 2 * u * t * c['xy'[k] + 1] + t * t * c['xy'[k]]
            : u ** 3 * from[k] + 3 * u * u * t * c['xy'[k] + 1] + 3 * u * t * t * c['xy'[k] + 2] + t ** 3 * c['xy'[k]]
        l.push([at(0), at(1)])
      }
      if (c.x !== undefined) from = [c.x, c.y]
    }
    const area = Math.abs(loops.reduce((sum, l) => sum + l.reduce((s, [x, y], i) => { const [v, w] = l[(i + 1) % l.length]; return s + (x * w - v * y) / 2 }, 0), 0))
    const shape = buildTextShape(face, { text, size, x: 0, y: 0, rot: 0, depth: 0.8, mode: 'cut' }, font)
    const cut = applyEngravings(blank, [{ faceIndex: 0, kind: 'text', raised: false, shape }])
    const got = (full - measureVolume(cut)) / 0.8
    if (Math.abs(got - area) > Math.max(0.05, area * 0.015)) problems.push(`"${text}" at ${size} mm removes ${got.toFixed(2)} mm² instead of ${area.toFixed(2)}`)
  }
  return problems
}

/** A saved set must come back exactly as it was, even after a page reload and a font upload */
export function checkSavedSets(font) {
  const problems = []
  const need = (ok, message) => { if (!ok) problems.push(message) }
  const get = useDiceStore.getState
  const shown = () => JSON.stringify(getSetDice(get()).map(({ id: _, pinLocations: _p, ...d }) => ({ // eslint-disable-line no-unused-vars
    ...d, faces: d.faces.map(f => ({ ...f, texts: f.texts.map(t => ({ ...t, fontIndex: get().loadedFonts[t.fontIndex].name })) })),
  })))
  const fonts = [{ ...font, name: 'A' }, { ...font, name: 'B' }]
  useDiceStore.setState({ designs: {}, activeMember: null, dieSet: null, diceLibrary: [], loadedFonts: fonts })
  get().createSet({ name: 'Test', dice: [['d6', null], ['d8', 'crystal'], ['d20', null]] })
  get().styleAllFaces({ fontIndex: 1, depth: 0.6 }, { wholeSet: true })
  get().setBorder({ style: 'knot' }, { wholeSet: true })
  get().setSize(21)
  get().updateTextEntry(1, get().faces[1].texts[0].id, { text: 'X' })
  const suggested = () => suggestSetName(get().dieSet, getSetDice(get()), get().loadedFonts)
  need(suggested() === 'Test set, B', `the suggested name was "${suggested()}"`)
  const before = shown()
  get().saveSetToLibrary('Dragon')
  need(get().diceLibrary.length === 1 && get().diceLibrary[0].name === 'Dragon', 'the set was not saved as one entry')
  need(suggested() === 'Dragon', 'a saved set was offered a different name')
  // As after closing the page: only what was stored remains
  const stored = JSON.parse(JSON.stringify(get().diceLibrary))
  useDiceStore.setState({ designs: {}, activeMember: null, dieSet: null, diceLibrary: stored, loadedFonts: [{ ...font, name: 'Mine', userUploaded: true }, ...fonts] })
  get().loadDiceFromLibrary(stored[0].id)
  need(shown() === before, 'the set came back different')
  get().renameDiceInLibrary(stored[0].id, 'Wyvern')
  need(get().dieSet.name === 'Wyvern', 'the open set kept its old name')
  get().setSize(30)
  get().saveSetToLibrary('Wyvern')
  need(get().diceLibrary.length === 1 && get().diceLibrary[0].dice[0].sizeInMM === 30, 'saving again did not update the set')
  get().saveSetToLibrary('Copy', { asNew: true })
  need(get().diceLibrary.length === 2 && get().diceLibrary[1].name === 'Wyvern', 'a separate copy was not kept')
  get().openSingleDie()
  get().saveDiceToLibrary('One', null)
  get().loadDiceFromLibrary(get().diceLibrary[0].id)
  need(!get().activeMember && get().dieSet.name === 'Copy', 'opening a single die disturbed the set')
  return problems
}

export function checkDie(type, shapeId, font, { raft: withRaft, tipShape, border, mode, fins: finSettings, stand, rounding, numberCorners = false, square = false }) {
  useDiceStore.setState({ diceType: null, designs: {}, lastShapes: {}, activeMember: null, dieSet: null })
  useDiceStore.getState().setDiceType(type)
  if (shapeId) useDiceStore.getState().setDiceShape(shapeId)
  if (border) useDiceStore.getState().setBorder(border, {})
  if (mode) useDiceStore.getState().styleAllFaces({ mode }, {})
  if (rounding) useDiceStore.getState().setRounding(rounding)
  if (stand) useDiceStore.getState().setStand(stand)
  const die = useDiceStore.getState()
  const { faces, supportSettings } = die
  const settings = {
    ...supportSettings,
    base: { ...supportSettings.base, raft: withRaft },
    columns: { ...supportSettings.columns, tipShape, numberCorners, square },
    fins: { ...supportSettings.fins, ...finSettings },
  }
  const problems = []
  const need = (ok, message) => { if (!ok) problems.push(message) }
  const { faceDescriptors: descriptors, allFaces } = describeDie(die)
  const bare = buildDieSolid(die)
  const shape = getShape(type, shapeId)
  if (rounding) {
    const sharp = measureVolume(buildDieSolid({ ...die, rounding: null }))
    const kept = measureVolume(bare) / sharp
    need(kept > 0.5 && kept < 0.9999, `rounding leaves ${(kept * 100).toFixed(1)}% of the die`)
    need(!openEdges(toMesh(bare).triangles), 'the rounded die is not closed')
    need(descriptors.every(f => f.vertices.length >= 3), 'a face has nothing flat left')
  } else need(Math.abs(measureVolume(bare) - volumeOf(allFaces)) < 0.01 || type === 'd2', 'solid does not match its outline')
  if (!rounding || stand) {
    // It must balance squarely on the part asked for, which is a point unless told otherwise
    const points = geom3.toPolygons(bare).flatMap(p => poly3.toPoints(p))
    const low = Math.min(...points.map(p => p[1]))
    const touching = [...new Set(points.filter(p => p[1] < low + 1e-3).map(p => p.map(x => Math.round(x * 100)).join()))]
    if (!stand) {
      const reach = Math.max(...points.map(p => p[1])) - low
      const tallest = Math.max(...points.map(v => {
        const along = points.map(p => p.reduce((t, x, k) => t + x * v[k], 0) / Math.hypot(...v))
        return Math.max(...along) - Math.min(...along)
      }))
      // A D8 stands on its tip, like any other, though the master set's is a little taller on its waist
      const should = type === 'd8' && !shape ? die.d8Height : tallest
      need(reach > should * 0.99 - 1e-6, `stands ${reach.toFixed(2)} mm high, but could reach ${tallest.toFixed(2)}`)
    }
    need(!stand ? touching.length === 1 : stand === 'edge' ? touching.length === 2 || type === 'd2' : touching.length >= 3,
      `standing on its ${stand ?? 'point'}, it touches the ground at ${touching.length} points`)
  }
  if (type === 'd6' && !shape && !stand && !rounding) {
    const lowest = [...new Set(allFaces.flatMap(f => f.vertices.map(v => v[1].toFixed(3))))].map(Number).sort((a, b) => a - b)
    need(lowest.length === 4 && Math.abs(lowest[0] + die.sizeInMM * Math.sqrt(3) / 2) < 0.01, 'D6 is not standing on a corner')
  }
  if (!font) {
    // Whichever part is picked to be lowest has to end up lowest
    const all = sharpFaces(die)
    for (const kind of ['point', 'edge', 'face']) {
      const wrong = partsOf(all, kind).filter(({ on }) => {
        const turned = all.map(f => f.vertices.map(poseTurn({ stand: kind, on, tilt: [0, 0, 0] }, all)))
        const low = Math.min(...turned.flat().map(p => p[1]))
        return on.some(i => Math.min(...turned[i].map(p => p[1])) > low + 1e-3)
          || (kind === 'face' && Math.max(...turned[on[0]].map(p => p[1])) > low + 1e-3)
      })
      need(!wrong.length, `${wrong.length} ${kind}(s) are not lowest when picked`)
    }
  }
  if (!stand && !rounding) {
    // The point it stands on belongs to the lowest number, or is as near it as any
    const corners = allFaces.flatMap(f => f.vertices)
    const point = corners.reduce((a, b) => (b[1] < a[1] ? b : a))
    const away = descriptors.map(f => Math.min(...f.vertices.map(v => Math.hypot(...v.map((x, k) => x - point[k])))))
    const worth = t => type === 'd%' && t === '00' ? 100 : type === 'd10' && t === '0' ? 10 : +t
    const values = faces.map(f => f.texts.map(t => worth(t.text)))
    const low = Math.min(...values.flat())
    need(Math.min(...away.filter((_, i) => values[i].includes(low))) < Math.min(...away) + 0.01, `${low} is not beside the point it stands on`)
  }
  if (!stand) checkWayUp(die, shape, descriptors, need)
  if (shape && !stand && !rounding) checkShape(die, shape, descriptors, allFaces, bare, need)
  let solid = bare
  let worst = -Infinity
  if (font) {
    const engravings = buildEngravings(descriptors, faces, [font])
    // Everything must stay on its own face
    for (const { shape, faceIndex } of engravings) {
      for (const p of geom3.toPolygons(shape)) for (const v of poly3.toPoints(p)) {
        const over = overhang(descriptors[faceIndex], v)
        if (over > worst) worst = over
      }
    }
    solid = applyEngravingsSealed(solid, engravings)
  }

  if (font && !border) {
    // Numbers must be as deep, or as tall, as their setting says
    for (const { shape: s, faceIndex, kind } of buildEngravings(descriptors, faces, [font])) {
      if (kind !== 'text') continue
      const { normal, center } = descriptors[faceIndex]
      const out = geom3.toPolygons(s).flatMap(p => poly3.toPoints(p)).map(p => p.reduce((t, x, i) => t + (x - center[i]) * normal[i], 0))
      const got = mode === 'emboss' ? Math.max(...out) : -Math.min(...out)
      need(Math.abs(got - faces[faceIndex].texts[0].depth) < 0.01, `a number is ${got.toFixed(2)} mm deep, not ${faces[faceIndex].texts[0].depth}`)
    }
  }
  need(worst < 0, `engraving runs ${worst.toFixed(2)} mm over the edge of a face`)

  const t0 = performance.now()
  const shapes = buildSupportShapes(solid, withDecoration(allFaces, faces, font ? [font] : []), settings, [], bare)
  const t1 = performance.now()
  const merged = unionSupports(solid, shapes)
  const t2 = performance.now()

  // The exported file must be completely closed
  const gaps = openEdges(toMesh(merged).triangles)
  need(gaps === 0, `the exported mesh has ${gaps} open edges`)

  const dieBottom = measureBoundingBox(solid)[0][1]
  const raftTop = dieBottom - settings.base.lift
  const plate = withRaft ? raftTop - settings.base.raftThickness : raftTop
  const supports = withRaft ? shapes.slice(1) : shapes
  need(supports.length > 2, `only ${supports.length} support(s) hold the die`)
  need(shapes.every(s => measureVolume(s) > 0), 'a support is inside out')
  need(shapes.every(s => measureBoundingBox(s)[0][1] > plate - 1e-3), 'a support goes below the build plate')
  need(Math.abs(measureBoundingBox(merged)[0][1] - plate) < 1e-3, 'merged model does not sit on the plate')
  need(supports.every(s => measureBoundingBox(s)[0][1] < raftTop + 1e-3), 'a support does not reach the raft or plate')

  // Supports must touch the die, but not dig further in than their tips are meant to
  const planes = allFaces.map(f => [f.normal, f.normal.reduce((s, n, i) => s + n * f.center[i], 0)])
  const depth = p => Math.min(...planes.map(([n, d]) => d - (n[0] * p[0] + n[1] * p[1] + n[2] * p[2])))
  let deepest = 0
  for (const s of supports) {
    const d = Math.max(...geom3.toPolygons(s).flatMap(p => poly3.toPoints(p).map(depth)))
    deepest = Math.max(deepest, d)
    // Depth is measured to the plain face, which raised borders stand out from
    need(d > (mode === 'emboss' ? -0.81 : border?.mode === 'emboss' ? -0.41 : 0), `a support misses the die by ${(-d).toFixed(2)} mm`)
  }
  // Tips on islands inside engravings may stand proud of nothing, so allow the engraving depth
  need(rounding || deepest < 0.75, `a support goes ${deepest.toFixed(2)} mm into the die`)

  // Leaving the raft out (it would hide everything above it), each support starts
  // at raft level. Anything that starts higher up would print in mid-air.
  const map = buildUndersideMap([solid, ...supports], 0.1)
  const floating = findIslands(map, 0.2).map(i => i.cell).filter(k => map.height[k] > raftTop + 0.1)
  const where = floating.map(k => [map.x(k), map.height[k], map.z(k)].map(v => v.toFixed(2)).join(', '))
  need(floating.length === 0, `${floating.length} unsupported island(s) at ${where.join(' / ')}`)

  const walls = shapes.filter(s => s.kind === 'fin')
  const centres = looseCentres(solid, allFaces)
  const tops = supports.map(s => geom3.toPolygons(s).flatMap(p => poly3.toPoints(p)))
    .map(points => { const y = Math.max(...points.map(p => p[1])); const top = points.filter(p => p[1] > y - 1e-3); return [0, 1, 2].map(i => top.reduce((t, p) => t + p[i], 0) / top.length) })
  for (const c of centres) {
    const held = tops.some(([x, y, z]) => c.has(x, z, tipShape === 'ball' ? 0.45 : 0) && y > c.low - 0.05 && y < c.low + 1)
    // or a fin that runs right through it
    const wall = walls.some(({ line: [a, b] }) => Array.from({ length: 200 }, (_, i) => i / 199)
      .some(t => c.has(a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t, 0)))
    need(held || wall, `the loose centre of a number or pattern at ${c.at} has no support of its own`)
  }

  // Automatic columns keep out of the fins, unless a loose part can't be held anywhere else
  const autos = shapes.filter(s => s.kind === 'column')
  const beside = autos.filter(s => s.column.needed).length
  for (const c of autos.filter(s => !s.column.needed)) {
    const [lo, hi] = measureBoundingBox(c)
    for (const w of walls) {
      const [lo2, hi2] = measureBoundingBox(w)
      if (lo.some((x, i) => x > hi2[i]) || hi.some((x, i) => x < lo2[i])) continue
      const shared = measureVolume(jscad.booleans.intersect(c, w))
      need(shared < 1e-4, `a column at ${c.column.top.map(x => x.toFixed(1)).join(', ')} runs into a fin (${shared.toFixed(3)} mm³)`)
    }
  }
  const toWall = (x, z) => Math.min(...walls.map(({ line: [a, b] }) => {
    const dx = b[0] - a[0], dz = b[2] - a[2]
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / (dx * dx + dz * dz)))
    return Math.hypot(x - a[0] - t * dx, z - a[2] - t * dz)
  }))

  if (numberCorners) {
    const columns = shapes.filter(s => s.column).map(s => s.column.top)
    const under = allFaces.map((f, i) => i).filter(i => -allFaces[i].normal[1] > Math.cos(settings.base.overhangAngle * Math.PI / 180))
    const decorated = withDecoration(allFaces, faces, font ? [font] : [])
    for (const [x, , z] of under.flatMap(i => decorated[i].numberCorners ?? [])) {
      const away = Math.min(...columns.map(c => Math.hypot(c[0] - x, c[2] - z)))
      // Beside a fin there may be no room for one. Square-on columns reach further out, so need more.
      need(away < 1 || toWall(x, z) < (square ? 2.8 : 1.1), `a number's corner is ${away.toFixed(2)} mm from the nearest column`)
    }
  }

  const sum = measureVolume(solid)
  const total = measureVolume(merged)
  need(total > sum + (withRaft ? measureVolume(shapes[0]) : 0), 'merging lost material')

  const fins = supports.filter(s => s.kind === 'fin').length
  let teeth = ''
  const perforated = settings.fins.perforated
  {
    // Look at each fin's upper surfaces: teeth end inside the die, gaps stay clear of it
    let touching = 0, clear = 0, nearest = Infinity
    let held = 0, open = 0 // lengths along the fins
    for (const s of supports.filter(x => x.kind === 'fin')) {
      let count = 0
      for (const polygon of geom3.toPolygons(s)) {
        const [a, b, c] = poly3.toPoints(polygon)
        const u = b.map((x, i) => x - a[i]), v = c.map((x, i) => x - a[i])
        const up = u[2] * v[0] - u[0] * v[2]
        const area = Math.hypot(u[1] * v[2] - u[2] * v[1], up, u[0] * v[1] - u[1] * v[0])
        // Its sides face across the fin, or level
        const sideways = ((u[1] * v[2] - u[2] * v[1]) * s.across[0] + (u[0] * v[1] - u[1] * v[0]) * s.across[2]) / area
        if (area < 1e-9 || up / area < 0.05 || Math.abs(sideways) > 0.05) continue
        const inside = [a, b, c].map(depth)
        // Each stretch is two triangles
        const along = [a, b, c].map(p => p[2] * s.across[0] - p[0] * s.across[2])
        const length = (Math.max(...along) - Math.min(...along)) / 2
        if (Math.max(...inside) > 0) { touching += up / 2; held += length; count++ }
        else { clear += up / 2; open += length; nearest = Math.min(nearest, -Math.max(...inside)) }
      }
      need(count >= 1, 'a perforated fin does not touch the die')
    }
    teeth = `, fins touching ${touching.toFixed(1)} mm²`
    const share = held / (held + open)
    // Fins too short for two teeth are left whole
    if (perforated && touching > 1) need(clear > 0 && share > 0.35 && share < 0.8 || !clear && touching / fins < 0.25, `perforated fins touch along ${Math.round(share * 100)}% of their length`)
    if (perforated) need(nearest > 0.1, `a gap in a fin is only ${nearest.toFixed(2)} mm from the die`)
    if (perforated) teeth += ` (${Math.round(share * 100)}% of their length), gaps clear by ${nearest.toFixed(2)} mm`
  }
  return {
    problems,
    summary: `${fins} fins${teeth}, ${supports.length - fins} columns (${beside} against a fin), ${centres.length} loose centres held, ${gaps} open edges, deepest ${deepest.toFixed(2)} mm, plan ${Math.round(t1 - t0)} ms, merge ${Math.round(t2 - t1)} ms`,
  }
}

/** Undo goes back one change at a time, to the die it was made on, and redo brings each one back */
export function checkUndo(font) {
  const problems = []
  const need = (ok, message) => { if (!ok) problems.push(message) }
  const get = useDiceStore.getState
  const design = () => JSON.stringify(getSetDice(get()) ?? get().faces)
  useDiceStore.setState({ designs: {}, activeMember: null, dieSet: null, diceLibrary: [], loadedFonts: [{ ...font, name: 'A' }, { ...font, name: 'B' }] })
  get().createSet({ name: 'Test', dice: [['d6', null], ['d8', null]] })
  const stop = startHistory(useDiceStore)
  const steps = [
    () => get().setSize(21),
    () => get().styleAllFaces({ depth: 0.6 }, { wholeSet: true }),
    () => get().openSetMember(get().dieSet.members[1].id),
    () => get().updateTextEntry(1, get().faces[1].texts[0].id, { text: 'X' }),
    () => get().openSetMember(get().dieSet.members[0].id),
    () => get().setDiceShape('crystal'),
    () => get().removeFromSet(get().dieSet.members[1].id),
    () => get().addDieToSet('d20'),
    () => get().updateSupportSetting('fins', 'offset', 2),
  ]
  const looks = [2, 4] // only looking at another die
  const seen = [design()]
  steps.forEach((step, i) => { endStep(); step(); if (!looks.includes(i)) seen.push(design()) })
  need(useHistory.getState().past.length === 7, `${useHistory.getState().past.length} steps were noted, not 7`)
  for (let i = seen.length - 1; i > 0; i--) { need(design() === seen[i], `step ${i} came back different`); undo() }
  need(design() === seen[0] && get().supportSettings.fins.offset !== 2, 'undoing everything did not go back to the start')
  undo()
  need(design() === seen[0], 'undoing too often changed something')
  for (let i = 1; i < seen.length; i++) { redo(); need(design() === seen[i], `redo ${i} came back different`) }
  need(get().supportSettings.fins.offset === 2, 'redo left out a support setting')
  // Dragging a slider is one step
  const before = useHistory.getState().past.length
  endStep()
  for (const mm of [22, 23, 24]) get().setSize(mm)
  need(useHistory.getState().past.length === before + 1, 'dragging a slider is more than one step')
  // Saving is not a step, and is not forgotten
  endStep()
  get().saveSetToLibrary('Dragon')
  need(useHistory.getState().past.length === before + 1, 'saving counts as a change')
  undo()
  need(get().dieSet.name === 'Dragon' && get().dieSet.savedId === get().diceLibrary[0].id, 'undo forgot where the set is saved')
  // Fonts are kept by their place in the list, which an upload changes
  endStep()
  get().styleAllFaces({ fontIndex: 1 }, {})
  get().addFont({ ...font, name: 'Mine', userUploaded: true })
  endStep()
  get().styleAllFaces({ fontIndex: 0 }, {})
  undo()
  need(get().loadedFonts[get().faces[0].texts[0].fontIndex].name === 'B', 'undo after an upload brings back another font')
  undo()
  need(get().loadedFonts[get().faces[0].texts[0].fontIndex].name === 'A', 'undo past an upload brings back another font')
  stop()
  return problems
}

/** My dice survive being saved to a file and restored, and nothing in a file can do harm */
export function checkBackup(font) {
  const problems = []
  const need = (ok, message) => { if (!ok) problems.push(message) }
  const get = useDiceStore.getState
  const fonts = [{ ...font, name: 'A' }]
  useDiceStore.setState({ designs: {}, activeMember: null, dieSet: null, diceLibrary: [], printNotes: [], defaults: {}, loadedFonts: fonts })
  get().createSet({ name: 'Test', dice: [['d6', null], ['d8', 'crystal'], ['d%', null], ['d4', null]] })
  get().setBorder({ style: 'knot' }, { wholeSet: true })
  get().setRounding('edges')
  get().setStand('edge')
  get().addSVGEntry(0, '<svg viewBox="0 0 10 10"><path d="M1 1L9 1L5 9Z"/></svg>', 'a.svg')
  get().saveSetToLibrary('Dragon')
  get().openSingleDie()
  get().setDiceType('d2')
  get().saveDiceToLibrary('Coin', 'data:image/png;base64,AAAA')
  get().addPrintNote({ kind: 'supports', worked: true, note: 'fine' })
  get().saveDefaults('case')
  const { diceLibrary, printNotes, defaults } = get()
  const file = makeBackup({ diceLibrary, printNotes, defaults })
  const again = get().restoreBackup(file)
  need(again.added === 0 && again.same === 2 && get().diceLibrary.length === 2, 'restoring what is already there added it again')
  useDiceStore.setState({ diceLibrary: [], printNotes: [], defaults: {} })
  const back = get().restoreBackup(file)
  need(back.added === 2 && !back.unreadable && !back.missingFonts.length, `restoring gave ${JSON.stringify(back)}`)
  need(get().printNotes.length === 1 && get().defaults.case, 'notes or defaults were lost')
  const plain = list => JSON.stringify(list.map(e => (e.dice ?? [e]).map(d => [d.diceType, d.diceShape, d.sizeInMM, d.pose, d.rounding, d.faces.map(f => [f.border, f.svgs?.map(s => s.svgData), f.texts.map(t => [t.text, t.size, t.x, t.y, t.rot, t.depth, t.fontName])])])))
  need(plain(get().diceLibrary) === plain(diceLibrary), 'dice came back different')
  get().diceLibrary.forEach(e => get().loadDiceFromLibrary(e.id))
  // One that was changed since is kept beside the other
  get().setSize(33)
  useDiceStore.setState({ diceLibrary: get().diceLibrary.map(e => (e.kind === 'set' ? e : { ...e, sizeInMM: 33 })) })
  need(get().restoreBackup(file).added === 1 && get().diceLibrary.length === 3, 'a changed die was replaced or ignored')
  for (const bad of ['', '{}', '[]', '{"app":"OpenDice","version":9,"dice":[]}']) {
    try { get().restoreBackup(bad); problems.push(`accepted ${bad || 'an empty file'}`) } catch { /* as it should */ }
  }
  const odd = JSON.stringify({ app: 'OpenDice', version: 1, dice: [null, 5, { diceType: 'd6' }, { diceType: 'constructor', sizeInMM: 5, faces: [] }, { diceType: 'd6', sizeInMM: 18, faces: [{}] }, { kind: 'set', dice: [] }] })
  const result = get().restoreBackup(odd)
  need(result.added === 0 && result.unreadable === 6, `odd entries gave ${JSON.stringify(result)}`)
  return problems
}

/** Dice on a plate stand on it, inside it and apart, and are the same dice */
export function checkPlates() {
  const problems = []
  const need = (ok, message) => { if (!ok) problems.push(message) }
  const solids = ['d4', 'd6', 'd8', 'd10', 'd%', 'd12', 'd20'].map(type => buildDieSolid({ diceType: type, sizeInMM: type === 'd20' ? 30 : 22 }))
  for (const plate of [{ width: 218, depth: 122, gap: 3 }, { width: 100, depth: 50, gap: 5 }, { width: 34, depth: 60, gap: 1 }]) {
    const plates = arrangeOnPlates(solids, plate)
    need(plates.flat().length === 7, 'a die is missing')
    if (plate.width === 218) need(plates.length === 1, 'a set needs more than one large plate')
    for (const meshes of plates) {
      const boxes = meshes.map(({ points }) => [0, 1, 2].map(k => [Math.min(...points.map(p => p[k])), Math.max(...points.map(p => p[k]))]))
      need(boxes.every(b => Math.abs(b[1][0]) < 1e-6), 'a die does not stand on the plate')
      need(boxes.every(b => [[0, plate.width], [2, plate.depth]].every(([k, size]) => b[k][0] >= -size / 2 - 1e-3 && b[k][1] <= size / 2 + 1e-3)), 'a die hangs over the edge')
      boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => need([0, 2].some(k => Math.max(a[k][0], b[k][0]) - Math.min(a[k][1], b[k][1]) > plate.gap - 1e-3), 'dice are too close')))
    }
    const volume = plates.flat().reduce((sum, { points, triangles }) => sum + triangles.reduce((s, ids) => {
      const [a, b, c] = ids.map(id => points[id])
      return s + (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6
    }, 0), 0)
    need(Math.abs(volume / solids.reduce((sum, s) => sum + measureVolume(s), 0) - 1) < 1e-3, 'dice are mirrored or changed')
    need(plates.flat().every(m => !openEdges(m.triangles)), 'a die has open edges')
  }
  try { layoutPlates([[50, 50]], { width: 40, depth: 60, gap: 1 }); problems.push('accepted a die bigger than the plate') } catch { /* as it should */ }
  need(layoutPlates([[30, 50]], { width: 60, depth: 40, gap: 1 })[0][0].turned, 'a long die is not turned to fit')
  return problems
}

/** Fine detail is noticed, and the usual dice are not complained about */
export function checkPrintWarnings(font) {
  const problems = []
  const need = (ok, message) => { if (!ok) problems.push(message) }
  const ring = (half, way = 1) => [[-half, -half], [half, -half], [half, half], [-half, half]].slice()[way > 0 ? 'slice' : 'reverse']()
  const { lines, gaps } = widthsOf([ring(2), ring(1.8, -1)])
  need(Math.abs(Math.min(...lines.map(l => l.width)) - 0.2) < 1e-6 && Math.abs(Math.min(...gaps.map(g => g.width)) - 3.6) < 1e-6, 'widths are measured wrong')
  const get = useDiceStore.getState
  useDiceStore.setState({ designs: {}, activeMember: null, dieSet: null, loadedFonts: [font] })
  for (const [type, shapes] of Object.entries(DIE_SHAPES)) shapes.forEach((s, i) => {
    useDiceStore.setState({ diceType: null, designs: {}, lastShapes: {} })
    get().setDiceType(type)
    get().setDiceShape(i ? s.id : null)
    const found = checkPrint(get(), [font])
    need(!found.length, `${type} ${s.id} is said to have ${found.map(f => `${f.kind} ${f.width.toFixed(2)}`)}`)
  })
  get().setDiceType('d6')
  get().styleAllFaces({ size: 1.5 }, {})
  need(checkPrint(get(), [font]).some(f => f.kind === 'line'), 'tiny numbers are not noticed')
  return problems
}

/** The resin worked out matches the finished die */
export function checkResinUse(font) {
  const problems = []
  const get = useDiceStore.getState
  for (const type of ['d6', 'd20']) {
    useDiceStore.setState({ diceType: null, designs: {}, lastShapes: {}, activeMember: null, dieSet: null, loadedFonts: [font] })
    get().setDiceType(type)
    const die = get()
    const { faceDescriptors, allFaces } = describeDie(die)
    const blank = buildDieSolid(die)
    const solid = applyEngravingsSealed(blank, buildEngravings(faceDescriptors, die.faces, [font]))
    const whole = unionSupports(solid, buildSupportShapes(solid, withDecoration(allFaces, die.faces, [font]), die.supportSettings, [], blank))
    const used = resinFor({ die, faces: die.faces, loadedFonts: [font], supportsEnabled: true, supportSettings: die.supportSettings, pinLocations: [] })
    const off = (used.die + used.supports) / (measureVolume(whole) / 1000) - 1
    if (Math.abs(off) > 0.05) problems.push(`${type}: ${(off * 100).toFixed(1)}% out`)
  }
  return problems
}

/** Runes spell their words in full on every die, and can be drawn at any width that fits */
export function checkRunes() {
  const problems = []
  for (const [type, shapes] of Object.entries(DIE_SHAPES)) shapes.forEach((shape, i) => {
    useDiceStore.setState({ diceType: null, designs: {}, lastShapes: {}, activeMember: null, dieSet: null })
    useDiceStore.getState().setDiceType(type)
    if (i) useDiceStore.getState().setDiceShape(shape.id)
    const [face] = describeDie(useDiceStore.getState()).faceDescriptors
    const border = defaultBorder(face, 'runic')
    const runes = borderStrips(face, border).filter(s => s.corner === undefined).length
    // Seven runes and a dot, with another dot before they start again
    if (!runes || ![0, 8].includes(runes % 9)) problems.push(`${type} ${shape.id}: ${runes} marks don't spell it in full`)
    for (let width = 0.8; width <= 4; width += 0.4) for (const inset of [0.5, 1.5]) borderStrips(face, { ...border, width, inset })
  })
  return problems
}

/** Each step resets by itself, only when there is something to reset, and can be undone */
export function checkResets(font) {
  const problems = []
  const need = (ok, message) => { if (!ok) problems.push(message) }
  const get = useDiceStore.getState
  const pin = { faceIndex: 0, u: 0, v: 0 }
  const looks = () => JSON.stringify([getSetDice(get()) ?? DESIGN_FIELDS.map(k => get()[k]), get().supportSettings])
  for (const [type, shapes] of Object.entries(DIE_SHAPES)) for (const [i, shape] of shapes.entries()) {
    useDiceStore.setState({ diceType: null, designs: {}, lastShapes: {}, activeMember: null, dieSet: null, selectedFaceIndex: null, loadedFonts: [{ ...font, name: 'A' }, { ...font, name: 'B' }] })
    get().setDiceType(type)
    if (i) get().setDiceShape(shape.id)
    for (const step of ['die', 'faces', 'supports']) need(!canReset(get(), step), `${type} ${shape.id}: a new one can be reset (${step})`)
  }
  get().createSet({ name: 'Test', dice: [['d6', null], ['d8', 'crystal']] })
  const stop = startHistory(useDiceStore)
  const start = looks(), startFaces = get().faces.length
  const cases = [
    ['die', () => { get().setSize(23); get().setRounding('edges'); get().setStand('face'); get().addPin(pin) }],
    ['faces', () => { get().styleAllFaces({ fontIndex: 1 }, {}); get().setBorder({ style: 'line' }, {}); get().updateTextEntry(2, get().faces[2].texts[0].id, { text: 'X' }) }],
    ['supports', () => { get().updateSupportSetting('fins', 'offset', 2); get().addPin(pin) }],
  ]
  const plain = s => s.replace(/"id":"[^"]*",?/g, '').replace(/"custom":false,?/g, '')
  for (const [step, change] of cases) {
    endStep(); change()
    need(canReset(get(), step), `${step}: nothing to reset after a change`)
    for (const [other] of cases) if (other !== step) need(!canReset(get(), other) || (step === 'die' && other === 'supports'), `changing ${step} counts as changing ${other}`)
    const changed = looks()
    endStep(); get().resetStep(step); endStep()
    need(plain(looks()) === plain(start), `${step}: is not back to how it started`)
    need(!canReset(get(), step), `${step}: can be reset twice`)
    undo()
    need(looks() === changed, `${step}: undo does not bring it back`)
    redo()
    need(plain(looks()) === plain(start), `${step}: redo does not reset it again`)
  }
  // Only the face that is selected
  get().styleAllFaces({ fontIndex: 1 }, {})
  get().updateTextEntry(1, get().faces[1].texts[0].id, { text: 'X' })
  get().setSelectedFace(1)
  get().resetStep('faces')
  need(get().faces.length === startFaces && get().faces[1].texts[0].text !== 'X' && !get().faces[1].custom, 'the selected face is not reset')
  need(get().faces.every((f, i) => i === 1 || f.texts[0].fontIndex === 1), 'resetting one face changes others')
  get().setSelectedFace(null)
  stop()
  return problems
}

/** The whole set side by side: on one floor, in order, apart, and left when a die is opened */
export function checkSetView() {
  const problems = []
  const get = useDiceStore.getState
  const many = { name: 'Many', dice: [...DICE_SETS[0].dice, ...DICE_SETS[2].dice, ...DICE_SETS[3].dice] }
  for (const set of [...DICE_SETS, many, { name: 'One', dice: [['d20', null]] }]) {
    get().createSet(set)
    const corners = getSetDice(get()).map(d => describeDie(d).allFaces.flatMap(f => f.vertices))
    const boxes = lineUp(corners).map((move, i) => [0, 1, 2].map(k => [Math.min, Math.max].map(m => m(...corners[i].map(p => p[k])) + move[k])))
    if (boxes.length !== set.dice.length) problems.push(`${set.name}: shows ${boxes.length} dice`)
    if (boxes.some(([, y]) => Math.abs(y[0]) > 1e-6)) problems.push(`${set.name}: a die is not on the floor`)
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b, j) => {
      const apart = Math.max(...[0, 2].map(k => Math.max(b[k][0] - a[k][1], a[k][0] - b[k][1])))
      if (apart < 6.9) problems.push(`${set.name}: dice ${i + 1} and ${i + j + 2} are ${apart.toFixed(1)} mm apart`)
    }))
    if (set.dice.length <= 8 && boxes.slice(1).some((b, i) => b[0][0] < boxes[i][0][1])) problems.push(`${set.name}: not in one row, in order`)
  }
  get().createSet(DICE_SETS[0])
  const [first, second] = get().dieSet.members
  const leaves = (how, action) => {
    get().setViewSet(true)
    if (!get().viewSet) problems.push('does not open')
    action()
    if (get().viewSet) problems.push(`stays when ${how}`)
  }
  leaves('another die is opened', () => get().openSetMember(second.id))
  leaves('the same die is opened', () => get().openSetMember(second.id))
  leaves('a face is chosen', () => get().setSelectedFace(0))
  leaves('choosing the lowest part', () => get().setPickingLowest(true))
  leaves('its die is removed', () => get().removeFromSet(second.id))
  get().openSetMember(first.id)
  get().setViewSet(true)
  get().styleAllFaces({ depth: 0.5 }, { wholeSet: true })
  if (!get().viewSet) problems.push('closes when the set is styled')
  get().setViewSet(false)
  get().setPickingLowest(false)
  return problems
}

/** Cases made to a chosen size, to match one that is already printed */
export function checkCaseSize(font) {
  const problems = []
  const get = useDiceStore.getState
  const make = (dice, size) => {
    useDiceStore.setState({ diceType: null, designs: {}, lastShapes: {}, activeMember: null, dieSet: null })
    get().createSet({ name: 'Sized', dice })
    if (size) get().styleAllFaces({ depth: 0.6 }, { wholeSet: true })
    get().setCaseSize(size)
    return getSetDice(get())
  }
  const settings = () => ({ ...get().caseSettings, labels: true })
  const three = [['d6', null], ['d12', null], ['d20', null]]
  const first = planCase(make(three), settings())
  const [w, d, h] = closedSize(first)
  if (first.least) problems.push('says dice don\'t fit without a size')
  // The size stays, whatever is in it: a little larger or smaller, for other dice, and with much room to spare
  const asked = [w + 0.7, d + 0.4, h + 0.6]
  for (const [name, dice, size] of [['the same dice', three, asked], ['smaller dice', [['d4', null], ['d6', null]], asked], ['one die', [['d6', null]], asked], ['plenty of room', three, [w + 25, d + 18, h + 9]]]) {
    const need = (ok, message) => { if (!ok) problems.push(`${name}: ${message}`) }
    const set = make(dice, size)
    const plan = planCase(set, settings())
    need(!plan.least && closedSize(plan).every((v, k) => Math.abs(v - size[k]) < 1e-6), `the case is ${closedSize(plan).map(v => v.toFixed(2))}, not ${size.map(v => v.toFixed(2))}`)
    const parts = buildCase(plan, [font])
    need(!openEdges(toMesh(parts.tray).triangles), 'has open edges')
    const solids = plan.dice.map((x, i) => geom3.create(geom3.toPolygons(buildDieSolid({ ...set[i], pose: null })).map(p => poly3.create(poly3.toPoints(p).map(x.place)))))
    solids.forEach((s, i) => {
      const clash = up => measureVolume(jscad.booleans.intersect(jscad.transforms.translate([0, up, 0], s), parts.tray))
      need(clash(0.05) < 0.01 && clash(4) < 0.01 && clash(-0.05) > 0, `${set[i].diceType} does not sit in its pocket`)
    })
    // Swings, shuts, holds the dice and stacks as any other does
    checkLid(plan, parts, solids, need)
  }
  // Too small: it says so, gives what they need, and that is then enough
  const tight = planCase(make(three, [w - 3, d, h]), settings())
  if (!tight.least || closedSize(tight).some((v, k) => v < tight.least[k] - 1e-6)) problems.push('does not say that dice don\'t fit')
  const enough = planCase(make(three, tight.least), settings())
  if (enough.least) problems.push('the size it says they need is not enough')
  if (!planCase(make(three, [w, d, h - 1]), settings()).least) problems.push('misses that a case is too low')
  // Without a lid too
  const open = planCase(make(three, [90, 80, 20]), { ...settings(), lid: false })
  if (open.least || closedSize(open).join() !== '90,80,20') problems.push('without a lid it is another size')
  // It is kept for the next set, and in print notes and defaults
  get().createSet({ name: 'Next', dice: [['d8', null]] })
  if (!get().caseSettings.sized) problems.push('the next set forgets the size')
  get().setCaseSize(null)
  return problems
}

/** Pockets for dice of other sizes than the ones designed */
export function checkOwnDice() {
  const problems = []
  const get = useDiceStore.getState
  useDiceStore.setState({ diceType: null, designs: {}, lastShapes: {}, activeMember: null, dieSet: null })
  get().setCaseSetting('ownSizes', { old: { height: 9, width: 9 } })
  get().createSet({ name: 'Mine', dice: [['d4', null], ['d10', null], ['d20', null]], owned: true })
  if (!get().dieSet.owned || Object.keys(get().caseSettings.ownSizes).length) problems.push('does not start afresh')
  const dice = getSetDice(get())
  const settings = { clearance: 0.4, depth: 50 }
  const before = planCase(dice, settings)
  const ownSizes = Object.fromEntries(before.dice.map((d, i) => [dice[i].id, { height: d.natural.height * [0.8, 1.2, 1][i], width: d.natural.width * [0.8, 0.9, 1.3][i] }]))
  const plan = planCase(dice, { ...settings, ownSizes })
  const { tray } = buildCase(plan)
  if (openEdges(toMesh(tray).triangles)) problems.push('has open edges')
  plan.dice.forEach((d, i) => {
    const points = geom3.toPolygons(buildDieSolid({ ...dice[i], pose: null })).flatMap(p => poly3.toPoints(p)).map(d.place)
    const { height, width } = ownSizes[dice[i].id]
    const tall = Math.max(...points.map(p => p[1])) - Math.min(...points.map(p => p[1]))
    const wide = Math.max(...points.map(a => Math.max(...points.map(b => Math.hypot(a[0] - b[0], a[2] - b[2])))))
    if (Math.abs(tall - height) > 0.05 || Math.abs(wide - width) > 0.05) problems.push(`${dice[i].diceType} is ${tall.toFixed(1)} x ${wide.toFixed(1)}, not ${height.toFixed(1)} x ${width.toFixed(1)}`)
    const solid = geom3.create(geom3.toPolygons(buildDieSolid({ ...dice[i], pose: null })).map(p => poly3.create(poly3.toPoints(p).map(d.place))))
    const clash = up => measureVolume(jscad.booleans.intersect(jscad.transforms.translate([0, up, 0], solid), tray))
    if (clash(0.05) > 0.01 || clash(4) > 0.01) problems.push(`${dice[i].diceType} does not fit its pocket`)
    if (!(clash(-0.05) > 0)) problems.push(`${dice[i].diceType} is not resting on anything`)
  })
  return problems
}

/** Artwork is the right way out whichever way it was drawn, and keeps its holes */
export function checkArtwork() {
  const problems = []
  const die = { diceType: 'd6', sizeInMM: 20 }
  const [face] = describeDie(die).faceDescriptors
  const side = 2 * face.faceRadius * 0.5 / 10 // mm for each unit of the drawing
  const outer = ['M1 1L9 1L9 9L1 9Z', 'M1 1L1 9L9 9L9 1Z'], inner = ['M3 3L7 3L7 7L3 7Z', 'M3 3L3 7L7 7L7 3Z']
  // Wide drawings keep their proportions, wherever their view box starts
  const wide = measureBoundingBox(buildPathsShape({ center: [0, 0, 0], normal: [0, 0, 1], uBasis: [1, 0, 0], vBasis: [0, 1, 0], faceRadius: 10 }, { scale: 1 }, ['M10 20L50 20L50 30L10 30Z'], [10, 20, 40, 10]))
  if ([-10, -2.5, 10, 2.5].some((v, i) => Math.abs([wide[0][0], wide[0][1], wide[1][0], wide[1][1]][i] - v) > 0.01)) problems.push('a wide drawing is squashed or off centre')
  for (const [paths, area] of [[[outer[0]], 64], [[outer[1]], 64], [[outer[0] + inner[1]], 48], [[outer[1] + inner[0]], 48], [['M0 0L2 0L2 2L0 2Z', 'M4 4L4 6L6 6L6 4Z'], 8]]) {
    for (const mode of ['cut', 'emboss']) {
      const solid = buildDieSolid(die)
      const shape = buildPathsShape(face, { scale: 0.5, depth: 0.8, mode }, paths, [0, 0, 10, 10])
      const made = applyEngravings(solid, [{ raised: mode === 'emboss', shape }])
      const change = Math.abs(measureVolume(made) - measureVolume(solid)), deep = change / (area * side * side)
      if (openEdges(toMesh(made).triangles)) problems.push(`${paths} leaves open edges`)
      if (deep < 0.6 || deep > 1.1) problems.push(`${paths}, ${mode}: ${deep.toFixed(2)} mm deep`)
    }
  }
  return problems
}

/** The name and logo on a lid follow their own size and position, and stay in the room there is */
export function checkLidMarks(font) {
  const problems = []
  const need = (ok, message) => { if (!ok) problems.push(message) }
  // There is no browser here to read an SVG, so stand in for the little that is used of it
  globalThis.DOMParser ??= class { parseFromString(text) { return { querySelectorAll: tag => (tag === 'path' ? [{ getAttribute: () => text.match(/ d="([^"]+)"/)[1] }] : []) } } }
  const logo = { svgData: '<svg viewBox="0 0 40 20"><path d="M5 5L35 5L35 15L5 15Z"/></svg>', size: 50, x: 0, y: 80 }
  const name = { text: 'Dragon', font, size: 70, x: 0, y: -80 }
  const room = [88, 68], middle = -100
  const boxOf = shape => { const [lo, hi] = measureBoundingBox(shape); return { w: hi[0] - lo[0], d: hi[2] - lo[2], x: (lo[0] + hi[0]) / 2, y: (lo[2] + hi[2]) / 2 - middle, low: lo[1], high: hi[1] } }
  const marks = mark => lidMark(room, middle, mark).map(boxOf)
  const [l, n] = marks({ logo, name })
  need(Math.abs(n.w - 0.7 * 88) < 0.1 && Math.abs(l.w - 0.5 * 88) < 0.1 && Math.abs(l.w / l.d - 3) < 0.01, 'sizes are not as asked')
  need(l.y > n.y && Math.abs(l.x) < 0.01 && Math.abs(n.x) < 0.01, 'the logo is not above the name')
  need(Math.abs(n.high - 0.6) < 0.01 && Math.abs(l.high - 0.6) < 0.01, 'they are not 0.6 mm deep')
  const [l2, n2] = marks({ logo: { ...logo, size: 20, x: 100 }, name })
  need(l2.w < l.w / 2 && l2.x > 30 && JSON.stringify(n2) === JSON.stringify(n), 'changing the logo changes the name')
  for (const size of [5, 60, 100]) for (const x of [-100, 0, 100]) for (const y of [-100, 100]) {
    for (const m of marks({ logo: { ...logo, size, x, y }, name: { ...name, size, x, y } })) {
      need(Math.abs(m.x) + m.w / 2 < room[0] / 2 + 0.01 && Math.abs(m.y) + m.d / 2 < room[1] / 2 + 0.01, `at ${size}%, ${x}, ${y} it runs off the lid`)
    }
  }
  const [gt] = lidMark(room, middle, { logo: { ...GT_LOGO, size: 60, x: 0, y: 0 } })
  need(gt && !openEdges(toMesh(gt).triangles) && measureVolume(gt) > 0, 'the GT logo is not a solid shape')
  // A logo needs no name. Alone it is in the middle, and moves up to make room for one, unless you placed it.
  const get = useDiceStore.getState
  const laid = () => { const c = get().caseSettings; return [c.nameY, c.logoY, c.logoSize].join() }
  get().createSet({ name: 'Logo', dice: [['d6', null]] })
  need(markFor(get(), getSetDice(get())) === null, 'a new lid is not plain')
  get().setCaseLogo(GT_LOGO)
  const alone = markFor(get(), getSetDice(get()))
  need(alone?.logo && !alone.name && lidMark(room, middle, alone).length === 1 && laid() === '0,0,80', 'a logo does not work alone')
  get().setCaseNamed(true)
  need(markFor(get(), getSetDice(get())).name && laid() === '-80,80,50', 'the name and logo are not arranged')
  get().setCaseNamed(false)
  need(laid() === '0,0,80', 'the logo does not go back to the middle')
  get().setCaseSetting('logoY', 30)
  get().setCaseNamed(true)
  need(laid() === '-80,30,50', 'a logo you placed moves')
  get().setCaseLogo(null)
  need(!markFor(get(), getSetDice(get())).logo && laid().startsWith('0,'), 'a name alone is not in the middle')
  // Even one on top of the other leaves the lid sealed
  useDiceStore.setState({ diceType: null, designs: {}, lastShapes: {}, activeMember: null, dieSet: null })
  useDiceStore.getState().createSet({ name: 'Marks', dice: [['d6', null], ['d20', null]] })
  const plan = planCase(getSetDice(useDiceStore.getState()), { clearance: 0.4, depth: 50, lid: true, hingeGap: 0.3, stackable: true, ridgeSqueeze: 0.15 })
  for (const y of [0, 80]) {
    const { lid } = buildCase(plan, [font], { logo: { ...logo, y }, name: { ...name, y: -y } })
    need(!openEdges(toMesh(lid).triangles), `the lid has open edges with them at ${y}`)
    // The preview draws no lines across the flat top, only round the marks
    const z = -plan.size[2] - 2 * plan.lid.out // the middle of the lid
    const clear = clearOfRing(plan.size, true)
    const boxes = lidMark(clear, z, { logo: { ...logo, y }, name: { ...name, y: -y } }).map(m => measureBoundingBox(m))
    const lines = outlineOf(lid, 35).getAttribute('position')
    let stray = 0
    for (let i = 0; i < lines.count; i += 2) {
      const [a, b] = [i, i + 1].map(k => [lines.getX(k), lines.getY(k), lines.getZ(k)]), m = a.map((v, k) => (v + b[k]) / 2)
      if (Math.abs(a[1]) > 0.01 || Math.abs(b[1]) > 0.01 || Math.abs(m[0]) > clear[0] / 2 || Math.abs(m[2] - z) > clear[1] / 2) continue
      if (!boxes.some(([lo, hi]) => [0, 2].every(k => m[k] > lo[k] - 0.1 && m[k] < hi[k] + 0.1))) stray++
    }
    need(!stray, `the preview has ${stray} stray lines on the lid`)
  }
  return problems
}

/** The screw ring clears the halves all the way down, and squeezes them by its cone alone */
function checkThread(problems) {
  for (const gap of [0.1, 0.3, 0.6]) {
    for (const [turn, least, most] of [[0, -1e-9, 1e-6], [0.05, 0.05, 0.12], [0.5, Math.min(gap, 0.4) - 0.02, 2], [1.2, Math.min(gap, 0.4) - 0.02, 3]]) {
      let closest = Infinity
      for (let y = 5; y <= 28; y += 0.1) for (let a = 0; a < 360; a += 3) {
        const angle = a * Math.PI / 180, up = 8 * turn // it climbs 8 mm a turn, anticlockwise from above
        if (y - up < 5 || y - up > 28) continue
        closest = Math.min(closest, ringInside(angle + 2 * Math.PI * turn, y - up, gap) - bodyOutside(angle, y))
      }
      if (closest < least || closest > most) problems.push(`with a gap of ${gap} mm and ${turn} turns up, the ring is ${closest.toFixed(3)} mm from the halves`)
    }
    // Pushed straight up, it is held by the thread
    let held = Infinity
    for (let y = 16; y <= 26; y += 0.1) for (let a = 0; a < 360; a += 3) held = Math.min(held, ringInside(a * Math.PI / 180, y - 2, gap) - bodyOutside(a * Math.PI / 180, y))
    if (held > gap - 1) problems.push('the thread does not hold the ring')
  }
}

/** The lines round the dice: they fill the dips in the base exactly, go round each die clear of it and of the rest, and are in the file as another color */
function checkOutlines(need, plan, base, font) {
  const lines = buildOutlines(plan, [font]), mesh = toMesh(lines), inBase = geom3.toPolygons(base).flatMap(p => poly3.toPoints(p))
  need(!openEdges(mesh.triangles) && measureVolume(lines) > 0, 'the dice outlines are not closed')
  // Together they are a plain plate, as thick as the edge all over
  const { radius: r } = plan, { thick, out } = EDGE
  const loop = by => { const list = (plan.isRound ? Array.from({ length: 120 }, (_, i) => ({ angle: i * Math.PI / 60 })) : roundRectangle(plan.flat)).map(s => at([by, 0], s)); return Math.abs(list.reduce((sum, [x, , z], i) => { const [u, , v] = list[(i + 1) % list.length]; return sum + x * v - u * z }, 0)) / 2 }
  const [low, high, middle] = [loop(r), loop(r + out), loop(r + out / 2)]
  const plate = high * (thick - out) + out * (low + high + 4 * middle) / 6
  need(Math.abs(measureVolume(base) + measureVolume(lines) - plate) < 1e-3 * plate, `the base and outlines do not make a plain plate: ${(measureVolume(base) + measureVolume(lines)).toFixed(0)} of ${plate.toFixed(0)} mm³`)
  const heights = mesh.points.map(p => p[1])
  need(Math.max(...heights) < 1e-9 && Math.abs(Math.min(...heights) + OUTLINE.deep) < 1e-9 && inBase.every(p => p[1] < 1e-9), 'the dice outlines are not level with the base')
  // Every corner of them is the right distance from its own die, and well clear of the others and of the key ring
  const off = ([x, z], shape) => {
    const near = Math.min(...shape.map(([a, b], i) => { const [c, d] = shape[(i + 1) % shape.length], [u, v] = [c - a, d - b], t = Math.max(0, Math.min(1, ((x - a) * u + (z - b) * v) / (u * u + v * v || 1))); return Math.hypot(x - a - t * u, z - b - t * v) }))
    return shape.every(([a, b], i) => { const [c, d] = shape[(i + 1) % shape.length]; return (c - a) * (z - b) - (d - b) * (x - a) >= 0 }) ? -near : near
  }
  const corners = geom3.toPolygons(lines).flatMap(p => poly3.toPoints(p)).map(([x, , z]) => [x, z]), seen = plan.dice.map(() => 0), named = plan.dice.map(() => 0)
  for (const p of corners) {
    const from = plan.dice.map(d => off(p, d.silhouette)), least = Math.min(...from)
    if (least < 0) { // the kind of die, within its outline
      named[from.indexOf(least)]++
      need(least < 0.01 - KIND.clear, 'the kind of a die is too near its outline')
      continue
    }
    seen[from.indexOf(least)]++
    need([OUTLINE.room, OUTLINE.room + OUTLINE.wide].some(v => Math.abs(least - v) < 0.01), `an outline is ${least.toFixed(2)} mm from its die`)
    need(from.filter(v => v < OUTLINE.room + OUTLINE.wide + 0.3).length === 1, 'the outlines of two dice run together')
    need(outAt(plan.flat, ...p) < keyInside(r, thick + plan.keyHigh) - 1, 'an outline is under the key ring')
  }
  need(seen.every(Boolean), 'a die has no outline')
  need(named.every(Boolean), `no room for the kind of ${plan.dice.filter((_, i) => !named[i]).map(d => d.label).join(', ')}`)

  // Without a second color there is nothing cut into it
  const plain = buildBase(plan, [font], true)
  need(!openEdges(toMesh(plain).triangles) && Math.abs(measureVolume(plain) - plate) < 1e-3 * plate && geom3.toPolygons(plain).every(p => poly3.toPoints(p).every(q => outAt(plan.flat, q[0], q[2]) > r - 0.01)), 'the base for an STL file is not plain')
  if (plan.tooBig) return
  const alone = moldParts(plan, [font], true), stls = Object.entries(partFiles(alone, { plateWidth: 250, plateDepth: 250, plateGap: 4 }))
  need(alone.every(t => !t.inlay), 'an STL file would lose the outlines')
  need(stls.length === new Set(alone.map(t => t.solid)).size && stls.reduce((sum, [name]) => sum + +(name.match(/print (\d+)/)?.[1] ?? 1), 0) === alone.length, `the STL files are ${stls.map(f => f[0]).join('; ')} for ${alone.length} parts`)
  for (const [name, { buffer }] of stls) {
    const view = new DataView(buffer), count = view.getUint32(80, true)
    let low = Infinity, volume = 0
    for (let t = 0; t < count; t++) {
      const [a, b, c] = [0, 1, 2].map(k => [0, 1, 2].map(i => view.getFloat32(96 + t * 50 + k * 12 + i * 4, true)))
      low = Math.min(low, a[2], b[2], c[2])
      volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6
    }
    need(Math.abs(low) < 1e-4 && alone.some(t => name.startsWith(t.kind) && Math.abs(measureVolume(t.solid) - volume) < 0.01 * volume), `${name} is not on the bed, or not the part it says`)
  }
  const things = moldParts(plan, [font]), files = thingsTo3MF(things, MOLD_COLORS, { bed: 256, plateWidth: 250, plateDepth: 250, plateGap: 4 })
  let items = 0, colored = 0
  for (const file of files) {
    const inside = unzipSync(file), model = strFromU8(inside['3D/3dmodel.model']), settings = strFromU8(inside['Metadata/model_settings.config'])
    items += model.match(/<item /g).length
    for (const [, id, index, body] of model.matchAll(/<object id="(\d+)"[^>]*pindex="(\d)"[^>]*>(.*?)<\/object>/g)) {
      const points = [...body.matchAll(/<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"/g)].map(m => m.slice(1).map(Number)), triangles = [...body.matchAll(/v1="(\d+)" v2="(\d+)" v3="(\d+)"/g)].map(m => m.slice(1).map(Number))
      need(points.every(([x, y, z]) => x > 2.9 && x < 253.1 && y > 2.9 && y < 253.1 && z > -1e-4), 'the file has something off the bed')
      need(!openEdges(triangles) && triangles.flat().every(i => i < points.length), 'the file has an open mesh')
      const volume = triangles.reduce((sum, ids) => { const [a, b, c] = ids.map(i => points[i]); return sum + (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6 }, 0)
      need(volume > 0, 'the file has something inside out')
      if (index === '1') {
        colored++
        need(Math.abs(volume - measureVolume(lines)) < 0.01 * volume && points.every(p => p[2] < OUTLINE.deep + 1e-4), 'the outlines in the file are not against the bed')
      }
      need(new RegExp(`<part id="${id}"[^>]*>(?:(?!</part>).)*key="extruder" value="${+index + 1}"`).test(settings), 'the file has the wrong filament for something')
    }
  }
  need(items === things.length && colored === 1, `the files have ${items} of ${things.length} parts, and ${colored} with outlines`)
}

/** A mold held by clips, or by clamps if `clipWide` is 0: the same inside as any other, with fins that meet at the joins, are flat, and are as thick as the clips can take */
function checkClips(problems, dice, usual, font, shape) {
  for (const clipWide of [...CLIP_SIZES, 0]) for (const side of [LEAST_SIDE, 20]) {
    const settings = { ...usual, shape, side }, plain = planMold(dice, settings), plan = planMold(dice, { ...settings, hold: clipWide ? 'clips' : 'clamps', clipWide })
    const need = (ok, message) => { if (!ok) problems.push(`${shape} mold for ${dice.length} with ${clipWide || 'no'} mm clips, ${side} mm: ${message}`) }
    const { radius, flat, legs, top } = plan, half = buildHalf(plan, [font]), other = buildHalf(plain, [font]), mesh = toMesh(half)
    need(!openEdges(mesh.triangles) && measureVolume(half) > 0, 'the half is not closed')
    // Areas at some heights, which are only right if no part of it overlaps itself, and whether each point is in it once or not at all
    const cut = y => mesh.triangles.flatMap(ids => {
      const points = ids.map(i => mesh.points[i]), on = points.flatMap((a, i) => { const b = points[(i + 1) % 3]; if ((a[1] < y) === (b[1] < y)) return []; const t = (y - a[1]) / (b[1] - a[1]); return [{ x: a[0] + t * (b[0] - a[0]), z: a[2] + t * (b[2] - a[2]), isUp: b[1] > a[1] }] })
      return on.length === 2 ? [on[0].isUp ? on : [on[1], on[0]]] : []
    })
    const ways = new Set()
    for (const y of [-legs + 0.3, -legs + 2, 1.37, 8.13, top / 2 + 0.21, top - FIN.under - 0.4, top - 1.1]) {
      const lines = cut(y), reach = radius + WALL + FIN.reach + flat[0], ends = new Map()
      for (const [a, b] of lines) for (const [p, n] of [[a, 1], [b, -1]]) { const k = `${p.x.toFixed(3)},${p.z.toFixed(3)}`; ends.set(k, (ends.get(k) ?? 0) + n) }
      for (let x = -reach - 1.013; x < reach + 2; x += 3.77) for (let z = -3.019; z < flat[1] + radius + 20; z += 1.31) {
        const wound = lines.reduce((sum, [a, b]) => ((a.z > z) === (b.z > z) || x > a.x + (b.x - a.x) * (z - a.z) / (b.z - a.z) ? sum : sum + (b.z > a.z ? 1 : -1)), 0)
        ways.add(wound)
        const isFin = Math.abs(x) > radius + flat[0] + WALL + FIN.rib + 0.2 && Math.abs(x) < reach - 0.2 && z > 0.05 && z < finThick(plan, y) - 0.05 && y < top - FIN.under - FIN.lead
        if (isFin && !wound) need(false, `there is a hole in a fin at ${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)}`)
      }
    }
    need(ways.size === 2 && ways.has(0) && [...ways].every(w => Math.abs(w) < 2), `it overlaps itself: ${[...ways]}`)
    // Nothing sticks out of the fins, so that clips slide on, and only the tongue goes past the join
    const corners = mesh.points, out = p => outAt(flat, p[0], p[2])
    need(corners.every(p => p[2] > -1e-6 || (p[2] > -1.61 && out(p) > radius && out(p) < radius + WALL + 3)), 'something is in the way of the other half')
    const fin = corners.filter(p => Math.abs(p[0]) > flat[0] + radius + WALL + FIN.rib + 0.5)
    need(fin.length && fin.every(p => p[2] < finThick(plan, p[1]) + FIN.lip + 1e-6 && p[1] <= top - FIN.under + 1e-6), 'the fins are not flat')
    need(Math.abs(Math.max(...fin.map(p => Math.hypot(p[0], p[2]))) - Math.max(...fin.map(p => Math.abs(p[0])))) < 1.5 && Math.abs(2 * Math.max(...fin.map(p => p[0])) + (clipWide ? 0 : 2 * (CLAMP.room + CLAMP.arm)) - plan.outer[0]) < 0.05, 'it is not as wide as it says')
    // Inside, it is the same as one that isn't
    const inside = solid => new Set(geom3.toPolygons(solid).flatMap(p => poly3.toPoints(p)).filter(p => out(p) < radius + 1e-4 && p[2] > finThick(plan, -legs) + 1).map(p => p[1].toFixed(2)))
    const [a, b] = [inside(half), inside(other)]
    need(a.size && [...b].every(y => a.has(y)), 'the inside is different')
    const parts = moldParts(plan, [font])
    need(ringPieces(plan).length === (clipWide ? 0 : 2) && parts.length === (clipWide ? 4 : 6), 'it has parts that it does not need')
    const isTooWide = parts.some(t => { const [lo, hi] = measureBoundingBox(t.solid); return Math.max(hi[0] - lo[0], hi[2] - lo[2]) > 250 })
    need(isTooWide === plan.tooBig, 'it is wrong about what fits the bed')
    need(finPair(plan) < 11, `the fins are ${finPair(plan).toFixed(1)} mm thick together, too much for small clips`)
    // It is the same mold whichever holds it
    const swapped = buildHalf(planMold(dice, { ...settings, hold: clipWide ? 'clamps' : 'clips', clipWide: 25 }), [font])
    need(JSON.stringify(geom3.toPolygons(swapped).map(p => poly3.toPoints(p))) === JSON.stringify(geom3.toPolygons(half).map(p => poly3.toPoints(p))), 'the clips and clamps need different halves')
    if (!clipWide) {
      // The clamp goes on from above, touches both fins, and is tight before it reaches the table
      const clamp = buildClamp(plan), [lo, hi] = measureBoundingBox(clamp), bare = buildHalf(plan), halves = [bare, moved(bare, otherHalf)]
      const into = (by, out = 0) => halves.map(s => measureVolume(jscad.booleans.intersect(moved(clamp, ([x, y, z]) => [x + out, y + by, z]), s)))
      need(!openEdges(toMesh(clamp).triangles) && measureVolume(clamp) > 0, 'the clamp is not closed')
      need(into(0.5).every(v => v < 0.01), 'the clamp does not go on')
      need(into(0.5, 0.2).every(v => v < 0.01) && into(0.5, 1.5).every(v => v > 20), 'the clamp pulls off sideways')
      // Put on a little to one side, its chamfer and those of the fins still guide it on
      const start = top - FIN.under - lo[1] - 0.3, aside = halves.map(s => measureVolume(jscad.booleans.intersect(moved(clamp, ([x, y, z]) => [x, y + start, z + 1.2]), s)))
      need(aside.every(v => v < 0.01), 'the chamfers do not guide the clamp on')
      need(into(-3).every(v => v > 20), `the clamp does not get tight: ${into(-3).map(v => v.toFixed(1))}`)
      need(lo[1] + legs > 9.9 && hi[1] < top - FIN.under && hi[1] - lo[1] > 0.7 * (legs + top), 'the clamp is the wrong height')
      need(Math.abs(2 * hi[0] - plan.outer[0]) < 0.01 && 2 * Math.hypot(hi[0], hi[2]) < plan.across + 0.3 + 2 * CLAMP.arm, 'the clamp is wider than it says')
      continue
    }
    const clips = clipShapes(plan)
    need(clips.length === clipsEach(plan) && clips.every(c => { const [lo, hi] = measureBoundingBox(c); return Math.abs(hi[1] - lo[1] - clipWide) < 0.01 && lo[1] > -legs - 1e-6 && hi[1] < top }), 'the clips do not fit down the join')
  }
}
/** Those for a set and for one die, of one shape */
export function checkClipMolds(font, shape) {
  const problems = []
  useDiceStore.setState({ diceType: null, designs: {}, lastShapes: {}, activeMember: null, dieSet: null })
  useDiceStore.getState().createSet({ name: 'Clipped', dice: DICE_SETS[0].dice })
  const dice = getSetDice(useDiceStore.getState()), usual = { side: 13, between: 8, beyond: 5, capPercent: 100, layout: 'all', gap: 0.3 }
  for (const list of [dice, dice.slice(0, 1)]) checkClips(problems, list, usual, font, shape)
  // The fit test piece: closed parts that go together as those of a whole mold do
  for (const [hold, clipWide] of [['clips', 41], ['clips', 25], ['clamps', 41], ...(shape === 'round' ? [['printed', 41]] : [])]) {
    const need = (ok, message) => { if (!ok) problems.push(`${shape} fit test for ${hold} ${clipWide}: ${message}`) }
    const real = planMold(dice, { ...usual, shape, hold, clipWide }), plan = planFitTest(real), parts = fitTestParts(plan), { intersect } = jscad.booleans
    for (const { name, solid } of parts) need(!openEdges(toMesh(solid).triangles) && measureVolume(solid) > 0, `the ${name} is not closed`)
    need(parts.map(p => p.kind).join() === { clips: 'Mold half,Mold half,Base', clamps: 'Mold half,Mold half,Clamp,Clamp,Base', printed: 'Mold half,Mold half,Screw ring,Base' }[hold], 'it has the wrong parts')
    const half = buildHalf(plan), halves = [half, moved(half, otherHalf)], into = solid => halves.reduce((sum, s) => sum + measureVolume(intersect(solid, s)), 0)
    need(into(buildBase(plan, [], true)) < 0.01 && into(moved(half, otherHalf)) - measureVolume(half) < 0.01, 'the base or halves overlap')
    for (const piece of ringPieces(plan)) {
      const at = by => moved(piece, ([x, y, z]) => [x, y + by, z])
      if (hold === 'clamps') need(into(at(0.5)) < 0.01 && into(at(-3)) > 10, 'the clamps do not go on and get tight')
      else need(into(piece) < 1, `the ring is ${into(piece).toFixed(1)} mm³ into the halves`)
    }
    if (hold === 'clips') need(plan.legs + plan.top - FIN.under >= clipWide, 'a clip is wider than the fins')
    if (hold === 'printed') need(measureBoundingBox(ringPieces(plan)[0])[1][1] < plan.top, 'the ring is higher than the halves')
    need(plan.gap === real.gap, 'it does not fit as the real one does')
    need(arrangeOnPlates(parts.map(p => p.solid), { width: 250, depth: 250, gap: 4 }).length === 1, 'it takes more than one plate')
  }
  return problems
}

/** A rectangular mold: the same things as for a round one. See checkClips for its fins. */
function checkRectangle(name, dice, settings, font, brief) {
  const problems = [], need = (ok, message) => { if (!ok) problems.push(`${name}, rectangle, ${settings.side} mm: ${message}`) }
  const { intersect } = jscad.booleans
  const plan = planMold(dice, { ...settings, shape: 'rectangle' })
  const { radius, flat, depth, top, keys: keyList, keyHigh, inset, legs } = plan
  const points = solid => geom3.toPolygons(solid).flatMap(p => poly3.toPoints(p))
  const out = ([x, , z]) => outAt(flat, x, z)
  const least = (list, of) => list.reduce((a, p) => Math.min(a, of(p)), Infinity), most = (list, of) => -least(list, p => -of(p))

  // The dice: away from the walls and each other
  const solids = plan.dice.map((p, i) => moved(buildDieSolid({ ...dice[i], pose: null }), p.place))
  const outlines = solids.map(s => outlineAround(points(s).map(([x, , z]) => [x, z])))
  solids.forEach((solid, i) => {
    const what = `${dice[i].diceType}/${dice[i].diceShape ?? 'standard'}`, inside = points(solid)
    need(measureVolume(solid) > 0 && Math.abs(least(inside, p => p[1])) < 0.01 && most(inside, p => p[1]) <= depth - settings.beyond + 0.01, `${what} does not stand where it should`)
    for (const [k, half] of flat.entries()) need(most(inside, p => Math.abs(p[2 * k])) <= half + radius - settings.side + 0.02, `${what} is too near the wall`)
    outlines.slice(0, i).forEach(other => {
      let gap = -Infinity
      for (let a = 0; a < 360; a += 0.1) {
        const [u, v] = [Math.cos(a * Math.PI / 180), Math.sin(a * Math.PI / 180)], along = list => list.map(([x, z]) => x * u + z * v)
        gap = Math.max(gap, Math.min(...along(outlines[i])) - Math.max(...along(other)))
      }
      need(gap > settings.between - 0.05, `${what} is ${gap.toFixed(2)} mm from another die`)
    })
  })
  need(Math.max(...flat) + radius < 2.2 * (Math.min(...flat) + radius) || dice.length < 4, 'it is very long')
  if (dice.length > 4) {
    const away = d => Math.hypot((d.x[0] + d.x[1]) / 2 / (flat[0] + radius), (d.z[0] + d.z[1]) / 2 / (flat[1] + radius))
    const [middle] = [...plan.dice].sort((a, b) => away(a) - away(b)), usualHard = plan.dice.map(d => d.hard).sort((a, b) => a - b)[Math.floor(plan.dice.length / 2)]
    need(away(middle) > 0.3 || middle.hard <= usualHard, `the ${middle.label} in the middle is hard to pull out`)
  }
  if (brief) return problems

  const half = buildHalf(plan, [font]), plain = buildHalf(plan), keys = buildKeyRing(plan), base = buildBase(plan, [font])
  checkOutlines(need, plan, base, font)
  for (const [what, s] of Object.entries({ half, plain, keys, base })) {
    const open = openEdges(toMesh(s).triangles)
    need(!open, `the ${what} has ${open} open edges`)
    need(measureVolume(s) > 0, `the ${what} is inside out`)
  }

  // Volumes and marks, against the solids
  const edge = roundRectangle(flat).map(station => { const [x, , z] = at([radius, 0], station); return [x, z] })
  const under = (list, y) => list.reduce((sum, s) => sum + measureVolume(intersect(s, block(edge, 0, y))), 0) / 1000
  const area = Math.abs(edge.reduce((sum, [x, z], i) => { const [u, v] = edge[(i + 1) % edge.length]; return sum + x * v - u * z }, 0)) / 2
  const body = area * depth / 1000 - under([...solids, keys], depth)
  need(Math.abs(body - plan.volumes.body) < 0.01 * body, `the bottom half takes ${body.toFixed(1)} ml, not ${plan.volumes.body.toFixed(1)}`)
  const cap = area * (top - EDGE.thick - depth) / 1000 + under([keys], depth)
  need(Math.abs(cap - plan.volumes.cap) < 0.01 * cap, `the top half takes ${cap.toFixed(1)} ml, not ${plan.volumes.cap.toFixed(1)}`)
  need(plan.marks.some(m => m.pour === 'body') && plan.marks[0].y > EDGE.thick + keyHigh + 0.5, 'the fill marks are missing or behind the keys')
  for (const m of plan.marks) {
    const real = m.pour === 'body' ? area * m.y / 1000 - under([...solids, keys], m.y) : area * (m.y - EDGE.thick - depth) / 1000 + under([keys], depth)
    need(Math.abs(real - m.ml) < 0.03 * m.ml + 0.3, `the mark for ${m.ml} ml is at ${real.toFixed(1)} ml`)
    need(points(plain).some(p => Math.abs(p[1] - m.y) < 1e-6 && Math.abs(out(p) - radius - 0.4) < 1e-6 && Math.abs(p[0]) < 8), `the mark for ${m.ml} ml is not in the middle of the long side`)
  }
  const lost = measureVolume(plain) - measureVolume(half)
  need(lost > 0.8 * plan.marks.length && lost < 12 * plan.marks.length, `the numbers take ${lost.toFixed(1)} mm³ out of the half`)

  // The halves meet flat, with a tongue on one side. Its groove is the same shape, so checking that the round one fits is enough.
  const tongue = points(half).filter(p => p[2] < -0.01), groove = points(half).filter(p => p[0] < 0 && Math.abs(p[2] - 1.72) < 1e-6)
  const spread = list => [least(list, p => Math.abs(p[0])), most(list, p => Math.abs(p[0])), least(list, p => p[1]), most(list, p => p[1])]
  const [t, g] = [spread(tongue), spread(groove)]
  need(tongue.length && groove.length && tongue.every(p => p[0] > 0) && t[0] > g[0] + 0.08 && t[1] < g[1] - 0.08 && t[2] > g[2] && t[3] < g[3], 'the tongue does not fit its groove')
  need(t[2] < -2 && t[3] > top - 2, 'the tongue does not cover the join')
  need(t[1] + 0.12 + 0.4 < flat[0] + radius + 10.5 - 0.7 && t[0] - 0.12 - 0.4 > flat[0] + radius + 0.7, 'the wall is too thin beside the groove')

  // The base and key ring, both ways up
  const wedgeAt = y => (Math.abs(y) < EDGE.thick + settings.gap / 2 ? radius + Math.min(EDGE.out + 0.2, EDGE.thick + settings.gap / 2 - Math.abs(y)) : radius)
  for (const turn of [p => p, baseOver]) for (const part of [base, keys].map(s => points(moved(s, turn)))) {
    need(part.every(p => out(p) < wedgeAt(p[1]) + 1e-6) && most(part, out) > radius + EDGE.out - 0.01, 'the base or key ring does not fit its groove')
  }
  need(Math.abs(least(points(moved(keys, baseOver)), p => p[1]) + legs) < 1e-6 && Math.abs(least(points(half), p => p[1]) + legs) < 1e-6, 'the keys do not reach the bottom of the halves')
  const reach = [0, 2].map(k => Math.max(...solids.map(s => most(points(s), p => Math.abs(p[k])))))
  const thin = least(points(keys), p => Math.max(Math.abs(p[0]) - reach[0], Math.abs(p[2]) - reach[1]))
  need(thin > THINNEST - 0.01, `the silicone is ${thin.toFixed(2)} mm thick behind the keys`)
  need(depth - EDGE.thick - keyHigh > THINNEST - 0.01, 'there is little silicone behind the notches')
  // One key is unlike the rest, and they all get narrower towards the ring
  const long = keyList.map(k => k.long)
  need(long[1] > 1.5 * Math.max(long[0], long[2], long[3]), 'no one key is clearly the widest')
  need(inset > 1.2 && inset / keyHigh < 0.3, `the ends of the keys lean by ${inset.toFixed(1)} mm`)
  for (const [side, { long: tip }] of keyList.entries()) {
    const across = side % 2 ? p => p[0] : p => p[2], isThere = side % 2 ? p => (side === 1 ? p[2] : -p[2]) > flat[1] : p => (side === 0 ? p[0] : -p[0]) > flat[0]
    const reach = y => most(points(keys).filter(p => isThere(p) && Math.abs(p[1] - y) < 1e-6 && out(p) < radius - 0.05), p => (Math.abs(across(p)) < tip / 2 + 1e-3 ? Math.abs(across(p)) : 0))
    need(Math.abs(reach(EDGE.thick + keyHigh) - tip / 2) < 1e-3, `a key is ${(2 * reach(EDGE.thick + keyHigh)).toFixed(1)} mm wide at its tip, not ${tip.toFixed(1)}`)
    need(tip / 2 < flat[side % 2 ? 0 : 1], 'a key goes round a corner')
  }

  // Sizes, the bed and the exploded view
  const all = [plain, moved(plain, otherHalf)].flatMap(points)
  plan.outer.forEach((size, k) => need(Math.abs(2 * most(all, p => Math.abs(p[2 * k])) - size) < 0.05, `is not ${size.toFixed(1)} mm across`))
  need(most(all, p => Math.hypot(p[0], p[2])) * 2 < plan.across + 0.05, 'would not fit a pot that it says it does')
  need(Math.abs(most(all, p => p[1]) + legs - plan.tall) < 0.01, 'is not as tall as it says')
  need(Math.max(...plan.outer) > 250 === plan.tooBig, 'is wrong about whether it fits the bed')
  if (!plan.tooBig) need(arrangeOnPlates(moldParts(plan, [font]).map(t => t.solid), { width: 250, depth: 250, gap: 4 }).length <= 4, 'takes a lot of plates')
  need(explode(plan, 'body').halves > flat[1] + radius + EDGE.out + 5, 'the halves are in the way in the exploded view')
  return problems
}

export const MOLD_PARTS = 8 // to share between processes, as many as in check-supports.mjs
/** The label stamp: closed, rests on molds of different sizes, and its letters go into the silicone the right way round for reading */
function checkStamp(problems, dice, usual, font) {
  const points = s => geom3.toPolygons(s).flatMap(p => poly3.toPoints(p))
  for (const [label, labelHigh, labelSpan] of [['ABO 8', 9, 150], ['Lava & gold, 2026', 9, 150], ['L', 5, 60], ['Ogre Bone', 14, 240], ['Q', 20, 60]]) {
    const need = (ok, message) => { if (!ok) problems.push(`label ${label}: ${message}`) }
    const plan = planStamp({ label, labelHigh, labelSpan }, [font])
    need(!plan.problem, plan.problem)
    if (plan.problem) continue
    const stamp = buildStamp(plan, [font]), mesh = toMesh(stamp)
    need(!openEdges(mesh.triangles) && measureVolume(stamp) > 0, 'is not closed')
    const all = points(stamp), low = all.filter(p => p[1] < -1e-6), box = measureBoundingBox(stamp)
    need(Math.abs(box[0][1] + STAMP.sink) < 1e-3 && Math.abs(box[1][1] - STAMP.rise - STAMP.thick) < 1e-3, 'is the wrong height')
    need(Math.abs(box[1][0] * 2 - plan.length) < 1e-3 && plan.length >= labelSpan && plan.length <= 246, 'is the wrong length')
    need(low.every(p => Math.abs(p[0]) < plan.least / 2 - 2.9), 'the letters are too near the wall')
    // Between the letters and the bar only the rails are lower than it, and those are beyond the text
    need(all.filter(p => Math.abs(p[1]) < 1e-6).every(p => Math.abs(p[0]) > plan.least / 2 - 1e-3), 'the rails are under the text')
    need([-1, 1].every(x => [-1, 1].every(z => all.some(p => Math.abs(p[1]) < 1e-6 && p[0] * x > plan.length / 2 - 0.51 && p[2] * z > box[1][2] - 0.51))), 'a rail is missing')
    // The L has its foot at the bottom and to the right, for someone in front looking down
    if (label === 'L') {
      const right = Math.max(...low.map(p => p[0])), left = Math.min(...low.map(p => p[0])), far = Math.min(...low.map(p => p[2]))
      need(low.some(p => p[0] < left + 0.01 && p[2] < far + 0.01) && !low.some(p => p[0] > right - 0.5 && p[2] < 0), 'the letters are back to front')
    }
    // The back has the same label, in the same place
    const spots = (y) => new Set(all.filter(p => Math.abs(p[1] - y) < 1e-4).map(p => `${p[0].toFixed(3)},${p[2].toFixed(3)}`)), [front, back] = [spots(-STAMP.sink), spots(box[1][1] - STAMP.back)]
    need(front.size > 5 && front.size === back.size && [...front].every(p => back.has(p)), 'the label in the back is not the same')
    // Every closed-in part has a hole above it: lay a grid over the top of the bar, and count the openings in it
    const holes = [...label].reduce((n, c) => n + ({ A: 1, B: 2, O: 1, Q: 1, 8: 2, a: 1, d: 1, o: 1, g: 1, 0: 1, 6: 1, e: 1, '&': 2 }[c] ?? 0), 0)
    const STEP = 0.1, wide = Math.floor(plan.length / STEP), deep = Math.floor(2 * box[1][2] / STEP), covered = new Uint8Array(wide * deep)
    for (const t of mesh.triangles) {
      const corners = t.map(id => mesh.points[id])
      if (corners.some(p => p[1] < box[1][1] - STAMP.back - 1e-4)) continue // the label in the back is not an opening
      const p = corners.map(([x, , z]) => [(x - box[0][0]) / STEP - 0.5, (z - box[0][2]) / STEP - 0.5])
      const [lo, hi] = [0, 1].map(k => [Math.min(...p.map(q => q[k])), Math.max(...p.map(q => q[k]))]).reduce(([a, b], [c, d]) => [[...a, Math.max(0, Math.ceil(c))], [...b, d]], [[], []])
      for (let v = lo[1]; v <= Math.min(hi[1], deep - 1); v++) for (let u = lo[0]; u <= Math.min(hi[0], wide - 1); u++) {
        const w = p.map(([a, b], k) => { const [c, d] = p[(k + 1) % 3]; return (c - a) * (v - b) - (d - b) * (u - a) })
        if (w.every(n => n >= -1e-9) || w.every(n => n <= 1e-9)) covered[v * wide + u] = 1
      }
    }
    const openings = []
    for (let from = 0; from < covered.length; from++) {
      if (covered[from]) continue
      let size = 0
      covered[from] = 1
      for (const todo = [from]; todo.length;) {
        const c = todo.pop(), u = c % wide
        size++
        for (const n of [u > 0 && c - 1, u < wide - 1 && c + 1, c - wide, c + wide]) if (n !== false && n >= 0 && n < covered.length && !covered[n]) { covered[n] = 1; todo.push(n) }
      }
      if (size > 2) openings.push(size * STEP * STEP) // less is only the edge between two triangles
    }
    need(openings.length === holes, `has ${openings.length} air holes, not ${holes}: ${openings.map(a => a.toFixed(2))} mm²`)
    need(openings.every(a => a > 0.4), `an air hole is only ${Math.min(...openings).toFixed(2)} mm²`)
    need(Math.abs(measureVolume(printedStamp(plan, [font])) - measureVolume(stamp)) < 1e-6 && arrangeOnPlates([printedStamp(plan, [font])], { width: 250, depth: 250, gap: 4 }).length === 1, 'does not print')
  }
  // One stamp goes on round and rectangular molds of different sizes, and is refused where it doesn't
  const stamp = planStamp({ label: 'Lava', labelHigh: 9, labelSpan: 150 }, [font])
  for (const shape of ['round', 'rectangle']) for (const [list, side, fits] of [[dice.slice(0, 1), 11, true], [dice, 13, true], [dice, 25, true], [dice.slice(1, 2), 13, true], [dice, 60, false]]) {
    if (stampFits(stamp, planMold(list, { ...usual, shape, side })) !== fits) problems.push(`the label stamp ${fits ? 'does not go' : 'goes'} on a ${shape} mold for ${list.length} with ${side} mm`)
  }
  if (stampFits(planStamp({ label: 'A long label for one die', labelHigh: 9, labelSpan: 150 }, [font]), planMold(dice.slice(0, 1), usual))) problems.push('a long label fits a narrow mold')
  if (!planStamp({ label: 'A label that is far too long for any bed', labelHigh: 20, labelSpan: 150 }, [font]).problem || planStamp({ label: '  ', labelHigh: 9, labelSpan: 150 }, [font])) problems.push('labels that are too long or empty are not refused')
}

/** Cap molds: the parts are closed, fit together both ways up, and hold what they say */
export function checkMolds(font, part) {
  const problems = []
  const { intersect } = jscad.booleans
  const get = useDiceStore.getState
  const usual = { side: 13, between: 8, beyond: 5, capPercent: 100, layout: 'all', gap: 0.3 }
  const everyShape = Object.entries(DIE_SHAPES).flatMap(([type, shapes]) => shapes.map((s, i) => [type, i ? s.id : null]))
  const groups = [...DICE_SETS, { name: 'One D6', dice: [['d6', null]] }, { name: 'One D4', dice: [['d4', null]] }]
  for (let i = 0; i < everyShape.length; i += 8) groups.push({ name: `Shapes ${i + 1} on`, dice: everyShape.slice(i, i + 8), brief: true })
  const most = (list, k) => list.reduce((a, c) => Math.max(a, c[k]), -Infinity)
  /** Radius and height of every corner of a solid, by its angle */
  const corners = solid => geom3.toPolygons(solid).flatMap(p => poly3.toPoints(p)).map(([x, y, z]) => [Math.hypot(x, z), y, Math.atan2(z, x)])
  for (const { name, dice: list, brief } of groups.filter((_, i) => i % MOLD_PARTS === part)) {
    useDiceStore.setState({ diceType: null, designs: {}, lastShapes: {}, activeMember: null, dieSet: null })
    get().createSet({ name, dice: list })
    const dice = getSetDice(get())
    for (const settings of brief ? [usual] : [usual, { ...usual, side: LEAST_SIDE, between: THINNEST, beyond: THINNEST, capPercent: 50, gap: 0.1 }, { ...usual, side: 20, capPercent: 75, gap: 0.6 }]) {
      const need = (ok, message) => { if (!ok) problems.push(`${name}, ${settings.side} mm: ${message}`) }
      const plan = planMold(dice, settings)
      const { radius, depth, top } = plan
      const solids = plan.dice.map((p, i) => moved(buildDieSolid({ ...dice[i], pose: null }), p.place))
      const flat = solids.map(s => outlineAround(corners(s).map(([r, , a]) => [r * Math.cos(a), r * Math.sin(a)])))
      solids.forEach((solid, i) => {
        const what = `${dice[i].diceType}/${dice[i].diceShape ?? 'standard'}`
        const [lo, hi] = measureBoundingBox(solid)
        need(measureVolume(solid) > 0, `${what} is mirrored`)
        need(Math.abs(measureVolume(solid) - plan.dice[i].volume) < 0.01 * plan.dice[i].volume, `${what} has the wrong volume`)
        need(Math.abs(lo[1]) < 0.01 && hi[1] <= depth - settings.beyond + 0.01, `${what} is at the wrong height`)
        need(Math.max(...corners(solid).map(c => c[0])) <= radius - settings.side + 0.01, `${what} is too near the wall`)
        need(geom3.toPolygons(solid).some(p => poly3.plane(p)[1] < -0.9999 && poly3.measureArea(p) > 1), `${what} is not flat on the tape`)
        // Some straight line between two dice leaves the gap asked for
        flat.slice(0, i).forEach(other => {
          let gap = -Infinity
          for (let a = 0; a < 360; a += 0.1) {
            const [u, v] = [Math.cos(a * Math.PI / 180), Math.sin(a * Math.PI / 180)], along = list => list.map(([x, z]) => x * u + z * v)
            gap = Math.max(gap, Math.min(...along(flat[i])) - Math.max(...along(other)))
          }
          need(gap > settings.between - 0.05, `${what} is ${gap.toFixed(2)} mm from another die`)
        })
      })
      const filled = plan.dice.reduce((sum, d) => sum + Math.PI * Math.max(...d.silhouette.flatMap(p => d.silhouette.map(q => Math.hypot(p[0] - q[0], p[1] - q[1])))) ** 2 / 4, 0)
      need(plan.dice.length < 3 || filled / (Math.PI * (radius - settings.side + settings.between / 2) ** 2) > 0.3, `the dice only fill ${(100 * filled / (Math.PI * (radius - settings.side) ** 2)).toFixed(0)}% of the mold`)
      // Whatever is in the middle is about as easy to pull out as any
      if (dice.length > 4) {
        const out = d => Math.hypot((d.x[0] + d.x[1]) / 2, (d.z[0] + d.z[1]) / 2)
        const [middle] = [...plan.dice].sort((a, b) => out(a) - out(b)), least = Math.min(...plan.dice.map(d => d.hard))
        need(out(middle) > 0.4 * (radius - settings.side) || middle.hard < least + 0.6, `the ${middle.label} in the middle is hard to pull out, ${middle.hard.toFixed(1)} mm against ${least.toFixed(1)}`)
      }
      problems.push(...checkRectangle(name, dice, settings, font, brief))
      if (brief) continue

      const half = buildHalf(plan, [font]), ring = buildScrewRing(plan), keys = buildKeyRing(plan), base = buildBase(plan, [font])
      for (const [what, s] of Object.entries({ half, ring, keys, base })) {
        need(!openEdges(toMesh(s).triangles), `the ${what} has open edges`)
        need(measureVolume(s) > 0, `the ${what} is inside out`)
      }
      // Volumes, against the shape each should be
      const pours = plan.volumes.body + plan.volumes.cap + plan.dice.reduce((sum, d) => sum + d.volume, 0) / 1000
      need(Math.abs(pours - Math.PI * radius ** 2 * (top - EDGE.thick) / 1000) < 1e-6, 'the two pours do not fill the mold')
      const cylinder = moved(jscad.primitives.cylinder({ radius, height: 60, segments: 240 }), ([x, y, z]) => [x, z, -y])
      const inPour = measureVolume(intersect(keys, cylinder))
      const said = (Math.PI * radius ** 2 * depth - plan.dice.reduce((sum, d) => sum + d.volume, 0)) - plan.volumes.body * 1000
      need(Math.abs(inPour - said) < 0.04 * said, `the key ring takes up ${inPour.toFixed(0)} mm³, not ${said.toFixed(0)}`)

      // The fill marks: in order, clear of everything, cut where they say, and at the volume of the real shapes below them
      const lines = [...plan.marks.map(m => m.y), depth, top].sort((a, b) => a - b)
      need(plan.marks.every((m, i) => !i || m.y > plan.marks[i - 1].y) && lines.every((y, i) => !i || y - lines[i - 1] > 1.9), 'the fill marks are too close together')
      need(plan.marks.some(m => m.pour === 'body') && plan.marks[0].y > EDGE.thick + plan.keyHigh + 0.5, 'the fill marks are missing or behind the keys')
      const plain = buildHalf(plan), cutIn = corners(half), marked = corners(plain) // without the numbers
      for (const m of plan.marks) {
        const there = marked.filter(c => Math.abs(c[1] - m.y) < 1e-6 && c[0] > radius + 0.05 && c[0] < radius + 1)
        need(there.length > 0 && there.every(c => Math.abs(c[2] - Math.PI / 2) * radius < 10), `the mark for ${m.ml} ml is not in the middle of the half`)
        need((m.pour === 'body') === (m.y < depth), `the mark for ${m.ml} ml is on the wrong side of the line`)
      }
      // Beside each is its number, as deep as the mark, and nothing else is changed
      const digits = plan.marks.map(m => cutIn.filter(c => Math.abs(c[1] - m.y) < 2.2 && Math.abs(c[2] - Math.PI / 2) * radius > 7.5 && Math.abs(c[2] - Math.PI / 2) * radius < 20 && c[0] > radius + 0.25 && c[0] < radius + 0.7))
      digits.forEach((d, i) => need(d.length > 8 && Math.max(...d.map(c => c[1])) - Math.min(...d.map(c => c[1])) > 3.5, `there is no number for ${plan.marks[i].ml} ml`))
      const lost = measureVolume(plain) - measureVolume(half), count = plan.marks.map(m => String(m.ml).length).reduce((a, b) => a + b, 0)
      need(lost > 0.8 * count && lost < 3.5 * count, `the numbers take ${lost.toFixed(1)} mm³ out of the half, for ${count} digits`)
      for (const m of [plan.marks[0], plan.marks.findLast(k => k.pour === 'body')]) {
        const slab = jscad.primitives.cuboid({ size: [400, m.y, 400], center: [0, m.y / 2, 0] })
        const taken = [...solids, intersect(keys, cylinder)].reduce((sum, s) => sum + measureVolume(intersect(s, slab)), 0)
        const real = (Math.PI * radius ** 2 * m.y - taken) / 1000
        need(Math.abs(real - m.ml) < 0.03 * m.ml + 0.3, `the mark for ${m.ml} ml is at ${real.toFixed(1)} ml`)
      }
      for (const m of plan.marks.filter(k => k.pour === 'cap')) {
        const real = (Math.PI * radius ** 2 * (m.y - EDGE.thick - depth) + inPour) / 1000
        need(Math.abs(real - m.ml) < 0.03 * m.ml + 0.3, `the top half's mark for ${m.ml} ml is at ${real.toFixed(1)} ml`)
      }

      // The halves meet flat, one's tongue inside the other's groove
      const points = geom3.toPolygons(half).flatMap(p => poly3.toPoints(p))
      const beyond = points.filter(p => p[2] < -0.01), into = points.filter(p => p[0] < 0 && Math.abs(p[2] - 1.72) < 1e-6)
      need(beyond.length > 0 && beyond.every(p => p[0] > 0 && p[2] > -1.61), 'the tongue is not on one side only')
      // Its tip, at its inner and outer edge, is inside the groove all the way down
      const edges = list => {
        const unique = [...new Map(list.map(p => [`${p[0].toFixed(3)},${p[1].toFixed(3)}`, [Math.abs(p[0]) - radius, p[1]]])).values()].sort((a, b) => a[1] - b[1])
        const [low, high] = [unique[0][1], unique.at(-1)[1]]
        const inner = [], outer = []
        for (let k = 0; k < unique.length; k += 2) { const pair = [unique[k], unique[k + 1]].sort((a, b) => a[0] - b[0]); inner.push(pair[0]); outer.push(pair[1]) }
        const at = (line, y) => { const k = Math.max(1, line.findIndex(p => p[1] >= y)), [a, b] = [line[k - 1], line[k]]; return b[1] === a[1] ? a[0] : a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) }
        return { count: unique.length, low, high, inner: y => at(inner, y), outer: y => at(outer, y) }
      }
      const tongue = edges(beyond), groove0 = edges(into)
      need(tongue.count === 8 && groove0.count === 8, `the tongue has ${tongue.count} corners and its groove ${groove0.count}`)
      need(tongue.low > groove0.low && tongue.high < groove0.high, 'the tongue is longer than its groove')
      for (let y = tongue.low; y <= tongue.high; y += 0.25) {
        const [a, b, c, d] = [groove0.inner(y), tongue.inner(y), tongue.outer(y), groove0.outer(y)]
        need(b - a > 0.08 && b - a < 0.25 && d - c > 0.08 && d - c < 0.25, `the tongue does not fit its groove at ${y.toFixed(1)} mm`)
        // and leaves the groove for the base, the inside and the outside some wall, counting its wider mouth
        const inside = Math.abs(y) < EDGE.thick + settings.gap / 2 ? Math.min(EDGE.out + 0.2, EDGE.thick + settings.gap / 2 - Math.abs(y)) : 0
        const outside = 4 + (y < 3 ? 5 : y <= 13 ? bodyOutside(0, y) : 0)
        need(a - 0.4 - inside > 0.7 && outside - d - 0.4 > 0.7, `the wall is too thin beside the groove at ${y.toFixed(1)} mm`)
      }
      need(tongue.low < -2 && tongue.high > top - 2, `the tongue only covers ${tongue.low.toFixed(1)} to ${tongue.high.toFixed(1)} mm of the join`)

      const least = (list, k) => list.reduce((a, c) => Math.min(a, c[k]), Infinity)
      // The wedge of the base and key ring is in its groove both ways up, with only the gap round it
      const groove = y => (Math.abs(y) < EDGE.thick + settings.gap / 2 ? radius + Math.min(EDGE.out + 0.2, EDGE.thick + settings.gap / 2 - Math.abs(y)) : radius)
      for (const [way, turn] of [['the right way up', p => p], ['turned over', baseOver]]) {
        const all = [...corners(moved(base, turn)), ...corners(moved(keys, turn))]
        need(all.every(([r, y]) => r < groove(y) + 1e-6), `the base and key ring do not fit ${way}`)
        need([base, keys].every(part => corners(moved(part, turn)).some(([r]) => r > radius + EDGE.out - 0.01)), `the base and key ring are not held ${way}`)
      }
      const floor = least(corners(half), 1)
      need(Math.abs(least(corners(moved(keys, baseOver)), 1) - floor) < 1e-6, 'the keys do not reach the bottom of the halves when they are turned over')
      need(Math.abs(least(corners(base), 1) + EDGE.thick) < 1e-6 && floor < -EDGE.thick - 1, 'the base is too thick')
      // The base is plain and flat on both sides, so that the cap faces are level with the silicone
      const area = (list, y) => list.filter(p => poly3.toPoints(p).every(q => Math.abs(q[1] - y) < 1e-6)).reduce((sum, p) => sum + poly3.measureArea(p), 0)
      const disc = r => 120 * r * r * Math.sin(Math.PI / 60) / 2, faces = [base, buildOutlines(plan, [font])].flatMap(s => geom3.toPolygons(s))
      need(Math.abs(area(faces, 0) - disc(radius + EDGE.out)) < 0.5 && Math.abs(area(faces, -EDGE.thick) - disc(radius)) < 0.5, 'the base is not flat')
      checkOutlines(need, plan, base, font)
      need(Math.abs(Math.max(...corners(base).map(c => c[1]))) < 1e-6 && Math.abs(Math.min(...corners(keys).map(c => c[1]))) < 1e-6, 'the tape is not flat between the base and key ring')
      const inner = y => corners(keys).filter(c => Math.abs(c[1] - y) < 1e-6 && c[0] < radius - 1).reduce((a, c) => Math.min(a, c[0]), Infinity)
      const hook = inner(0) - inner(EDGE.thick + plan.keyHigh) // enough to hold the cap down, but not so much that the ring can't be pulled out
      need(hook > 0.8 && hook < 2 && inner(0) > inner(EDGE.thick) + 0.1, `the keys lean by ${hook.toFixed(2)} mm`)
      // Each key is as long as it should be at its tip, and narrower by the same at each end where it meets the ring
      const ends = y => corners(keys).filter(c => Math.abs(c[1] - y) < 1e-6 && c[0] < radius - 0.05).map(c => c[2] * 180 / Math.PI)
      const tips = ends(EDGE.thick + plan.keyHigh), inset = keyInset(radius, plan.keyHigh)
      for (const [a, arc] of KEYS.each) {
        const reach = list => Math.max(...list.map(t => Math.abs(((t - a + 900) % 360) - 180)).filter(t => t < arc / 2 + 10))
        need(Math.abs(reach(tips) - arc / 2) < 0.01, `the key at ${a} degrees is ${(2 * reach(tips)).toFixed(1)} degrees long at its tip`)
        const root = arc / 2 - inset / radius * 180 / Math.PI
        need(ends(EDGE.thick).some(t => Math.abs(Math.abs(((t - a + 900) % 360) - 180) - root) < 0.01), `the key at ${a} degrees does not get narrower`)
      }
      need(inset > 1.2 && inset / plan.keyHigh < 0.3, `the ends of the keys lean by ${inset.toFixed(1)} mm`)
      need(depth - EDGE.thick - plan.keyHigh > THINNEST - 0.01, 'there is little silicone behind the notches')
      const thin = corners(keys).reduce((a, c) => Math.min(a, c[0]), Infinity) - Math.max(...solids.flatMap(s => corners(s).map(c => c[0])))
      need(thin > THINNEST - 0.01, `the silicone is ${thin.toFixed(2)} mm thick behind the keys`)
      need(Math.abs(Math.max(...corners(keys).map(c => c[1])) - EDGE.thick - plan.keyHigh) < 1e-6, 'the keys are not as high as they say')

      // The block stands on the turned base with the cap faces on top, and room above for the cap
      solids.forEach(s => {
        const over = moved(s, blockOver(plan)), hi = measureBoundingBox(over)[1][1]
        need(measureVolume(over) > 0 && Math.abs(hi - EDGE.thick - depth) < 0.01, 'a cap face is not on top of the turned block')
      })
      need(depth >= 25 && plan.cap >= 25 && plan.cap <= depth + 1e-9, `the halves are ${depth.toFixed(1)} and ${plan.cap.toFixed(1)} mm thick`)
      need(Math.abs(top - EDGE.thick - depth - plan.cap) < 1e-9 && plan.cap >= Math.max(25, depth * settings.capPercent / 100) - 1e-9, 'the top half is too thin')
      // Pulled apart for the exploded view, nothing touches, and it stacks up in order
      for (const pour of ['body', 'cap']) {
        const apart = explode(plan, pour), turn = pour === 'cap' ? baseOver : p => p, over = pour === 'cap' ? blockOver(plan) : p => p
        const span = (list, by) => list.reduce(([lo, hi], s) => { const [a, b] = measureBoundingBox(s); return [Math.min(lo, a[1] + by), Math.max(hi, b[1] + by)] }, [Infinity, -Infinity])
        const stack = [span([moved(base, turn)], apart.base), span([moved(keys, turn)], apart.keys)]
        if (pour === 'cap') stack.reverse()
        stack.push(span(solids.map(s => moved(s, over)), apart.dice), span([ring], apart.screw))
        need(stack.every(([lo], i) => !i || lo > stack[i - 1][1] + 5), `the ${pour} parts overlap in the exploded view`)
        need(apart.halves > radius + EDGE.out + 5, 'the halves are in the way in the exploded view')
      }
      const outer = [half, ring].flatMap(s => corners(s))
      const reach = 2 * most(outer, 0)
      need(Math.abs(reach - plan.across) < 0.2, `is ${reach.toFixed(1)} mm across, not ${plan.across.toFixed(1)}`)
      need(Math.abs(most(outer, 1) - least(outer, 1) - plan.tall) < 0.01, 'is not as tall as it says')
      const plates = arrangeOnPlates(moldParts(plan, [font]).map(t => t.solid), { width: 250, depth: 250, gap: 4 })
      need(plates.length <= 4, `takes ${plates.length} plates`)
    }
  }
  if (part) return problems
  checkThread(problems)
  // A ring too wide for the bed is in two halves, with keys that hold them together
  {
    useDiceStore.setState({ diceType: null, designs: {}, lastShapes: {}, activeMember: null, dieSet: null })
    get().createSet({ name: 'Wide', dice: DICE_SETS[0].dice })
    const dice = getSetDice(get()), at = side => planMold(dice, { ...usual, side })
    let side = 20
    while (!at(side).isSplit && side < 200) side += 1
    if (at(side - 1).isSplit || at(side).tooBig || !at(side + 30).tooBig) problems.push('is wrong about what fits the bed')
    if (arrangeOnPlates(moldParts(at(side - 1), [font]).map(t => t.solid), { width: 250, depth: 250, gap: 4 }).length > 6) problems.push('the widest mold in one piece takes too many plates')
    let widest = side
    while (!at(widest + 1).tooBig) widest += 1
    for (const plan of [at(side), at(widest)]) {
      const what = `the split ring for ${plan.radius.toFixed(0)} mm`
      const half = buildRingHalf(plan), key = buildRingKey(plan), other = moved(half, otherHalf)
      for (const [name, s] of Object.entries({ half, key })) {
        if (openEdges(toMesh(s).triangles)) problems.push(`${what}: the ${name} has open edges`)
        if (!(measureVolume(s) > 0)) problems.push(`${what}: the ${name} is inside out`)
      }
      // The halves only meet at the join, and the key is in both without touching either, but can't be pulled through them
      if (corners(half).some(([r, , a]) => r * Math.sin(a) < -1e-6)) problems.push(`${what}: the halves overlap`)
      const clash = measureVolume(intersect(key, half)) + measureVolume(intersect(key, other))
      if (clash > 0.01) problems.push(`${what}: the key is ${clash.toFixed(2)} mm³ into the halves`)
      const pulled = measureVolume(intersect(key, moved(half, ([x, y, z]) => [x, y, z + 0.6])))
      if (pulled < 5) problems.push(`${what}: the key does not hold the halves together`)
      const lost = (measureVolume(buildScrewRing(plan)) - 2 * measureVolume(half)) / 1000
      if (lost > 0) problems.push(`${what}: is missing ${lost.toFixed(1)} ml of the ring`)
      const reach = 2 * most(corners(half), 0)
      if (Math.abs(reach - plan.across) > 0.2) problems.push(`${what}: is ${reach.toFixed(1)} mm across, not ${plan.across.toFixed(1)}`)
      arrangeOnPlates(moldParts(plan, [font]).map(t => t.solid), { width: 250, depth: 250, gap: 4 }) // throws if any part is too big
    }
  }
  // One key is unlike the rest, and turned any other way the keys land outside their notches
  {
    const keyed = (d, turn) => KEYS.each.some(([a, arc]) => Math.abs((((d - a - turn) % 360) + 540) % 360 - 180) < arc / 2)
    for (let turn = 5; turn <= 355; turn++) {
      let out = 0
      for (let d = 0; d < 360; d++) if (keyed(d + 0.5, turn) && !keyed(d + 0.5, 0)) out++
      if (out < 5) problems.push(`the cap also fits turned by ${turn} degrees`)
    }
    const arcs = KEYS.each.map(k => k[1]), widest = Math.max(...arcs)
    if (arcs.filter(a => a > widest / 1.5).length !== 1) problems.push('no one key is clearly the widest')
  }
  // Dice that taper or have straight sides are easier than any that bulge
  {
    useDiceStore.setState({ diceType: null, designs: {}, lastShapes: {}, activeMember: null, dieSet: null })
    get().createSet({ name: 'Order', dice: ['d4', 'd6', 'd8', 'd10', 'd12', 'd20'].map(t => [t, null]) })
    const [d4, d6, ...rest] = planMold(getSetDice(get()), usual).dice.map(d => d.hard)
    if (!(d4 < d6 && rest.every(h => h > d6))) problems.push(`thinks dice are this hard to pull out: ${[d4, d6, ...rest].map(h => h.toFixed(1))}`)
  }

  // The cap face, sizes and layout
  useDiceStore.setState({ diceType: null, designs: {}, lastShapes: {}, activeMember: null, dieSet: null })
  get().createSet({ name: 'Mine', dice: [['d6', null], ['d20', null], ['d4', null]] })
  const dice = getSetDice(get())
  dice.forEach(d => {
    const [p] = planMold([d], usual).dice, i = p.cap
    const { faceDescriptors } = describeDie({ ...d, pose: null })
    if (faceDescriptors[i].vertices.some(v => Math.abs(p.place(v)[1]) > 0.01)) problems.push(`${d.diceType} face ${i} is not the one on the tape`)
  })
  // The lowest number is on the cap
  const lowest = planMold(dice, usual).dice.map((p, i) => Math.max(...dice[i].faces[p.cap].texts.map(t => parseFloat(t.text))))
  if (String(lowest) !== '1,1,3') problems.push(`the cap forms the faces ${lowest}`)
  checkStamp(problems, dice, usual, font)
  const own = planMold([dice[0]], usual, { [dice[0].id]: { height: 20, width: 20 * Math.SQRT2 } })
  if (Math.abs(own.dice[0].height - 20) > 0.01 || Math.abs(own.dice[0].volume - 8000) > 1) problems.push(`a 20 mm die comes out ${own.dice[0].height} mm tall, ${own.dice[0].volume} mm³`)
  if (planMolds(dice, { ...usual, layout: 'each' }).length !== 3 || planMolds(dice, usual).length !== 1) problems.push('makes the wrong number of molds')
  if (!planMold(dice, { ...usual, potDiameter: 60 }).tooWide || planMold(dice, { ...usual, potDiameter: 400 }).tooWide || !planMold(dice, { ...usual, potHeight: 20 }).tooTall) problems.push('is wrong about what fits a pressure pot')
  return problems
}
