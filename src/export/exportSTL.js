import { writeSTL, writeMeshes, toMesh } from './writeSTL.js'
import { zipSync } from 'three/examples/jsm/libs/fflate.module.js'
import { write3MF } from './write3MF.js'
import { arrangeOnPlates } from './plate.js'
import { downloadFile } from './downloadFile.js'
import { useDiceStore } from '../state/useDiceStore.js'
import { findFonts } from '../state/setDice.js'
import { dieName } from '../geometry/dieInfo.js'
import { buildDieSolid, buildInnerBlank, describeDie } from '../modeling/buildDie.js'
import { buildEngravings, applyEngravingsSealed, withDecoration, deepestEngraving } from '../modeling/engraving.js'
import { planCase, planHingeTest, buildCase } from '../modeling/diceCase.js'
import { together } from '../modeling/caseLid.js'
import { buildRing } from '../modeling/caseRing.js'
import { buildSupportShapes, unionSupports } from '../modeling/supports/buildAllSupports.js'

/** The blank to cast inside a die: smaller by its engraving's depth and a little extra, on every face */
export function buildBlankToPrint({ die, faces, extra, supportsEnabled, supportSettings }) {
  const inset = deepestEngraving(faces) + extra
  const blank = buildInnerBlank(die, inset)
  if (!blank) throw new Error(`nothing is left of this die ${inset.toFixed(1)} mm in from its faces`)
  let { solid } = blank
  if (supportsEnabled && supportSettings) solid = unionSupports(solid, buildSupportShapes(solid, blank.allFaces, supportSettings, [], solid))
  return solid
}

export const exportBlankSTL = ({ filename, ...what }) => download(buildBlankToPrint(what), filename)

/** Download solids laid out on as few build plates as possible, one file for each. Returns the file names. */
export async function exportPlates(solids, { plateWidth: width, plateDepth: depth, plateGap: gap }, name, zStretch = useDiceStore.getState().zStretch) {
  const plates = arrangeOnPlates(solids, { width, depth, gap })
  const names = []
  for (const [i, meshes] of plates.entries()) {
    names.push(plates.length > 1 ? `${name}, plate ${i + 1} of ${plates.length}.stl` : `${name}, plate.stl`)
    downloadFile(writeMeshes(meshes, zStretch), names[i])
    await new Promise(r => setTimeout(r, 250)) // so that the browser doesn't swallow the next
  }
  return names
}

/**
 * Each different part as an STL file of its own, resting on the bed: { name: contents }. Parts that are alike share one, whose name says how many to print.
 * @param {Array} things  [{ kind, solid }], with the same solid for those that are alike
 */
export function partFiles(things, { plateWidth: width, plateDepth: depth, plateGap: gap }) {
  const parts = new Map()
  for (const { kind, solid } of things) parts.set(solid, { kind, solid, count: (parts.get(solid)?.count ?? 0) + 1 })
  const all = [...parts.values()]
  return Object.fromEntries(all.map(part => {
    const same = all.filter(p => p.kind === part.kind), size = same.length > 1 ? ` size ${same.indexOf(part) + 1}` : ''
    const [plate] = arrangeOnPlates([part.solid], { width, depth, gap })
    return [`${part.kind}${size}${part.count > 1 ? `, print ${part.count}` : ''}.stl`.replace(/[\\/:*?"<>|]/g, '-'), new Uint8Array(writeMeshes(plate))]
  }))
}

/** Download those in one ZIP file, as browsers ask about many downloads at once. Returns its name, in a list. */
export async function exportParts(things, bed, name) {
  downloadFile(zipSync(partFiles(things, bed)), `${name}, STL parts.zip`, 'application/zip')
  return [`${name}, STL parts.zip`]
}

/** Things laid out on as few plates as possible, as the contents of a 3MF file for each. See exportThings. */
export function thingsTo3MF(things, colors, { bed, plateWidth: width, plateDepth: depth, plateGap: gap }) {
  return arrangeOnPlates(things.map(t => t.solid), { width, depth, gap }).map(plate => write3MF(plate.map(({ index, place, ...mesh }) => {
    const { name, inlay } = things[index], parts = [{ name, mesh, color: 0 }]
    if (inlay) {
      const { points, triangles } = toMesh(inlay.solid)
      parts.push({ name: inlay.name, mesh: { points: points.map(place), triangles }, color: 1 })
    }
    return { name, parts }
  }), colors, [bed / 2, bed / 2]))
}

/**
 * Download things laid out on as few build plates as possible, one 3MF file for each. Returns the file names.
 * @param {Array} things   [{ name, solid, inlay }], where inlay is { name, solid } for what fills the dips in it with the second color, if any
 * @param {Array} colors   the two, see write3MF
 */
export async function exportThings(things, colors, plate, name) {
  const files = thingsTo3MF(things, colors, plate), names = []
  for (const [i, file] of files.entries()) {
    names.push(files.length > 1 ? `${name}, plate ${i + 1} of ${files.length}.3mf` : `${name}, plate.3mf`)
    downloadFile(file, names[i], 'model/3mf')
    await new Promise(r => setTimeout(r, 250)) // so that the browser doesn't swallow the next
  }
  return names
}

/** Download the tray for a set. It is for another printer than the dice, so their stretch setting is left out. */
export function exportCaseSTL({ dice, settings, fonts, mark, filename }) {
  download(together(buildCase(planCase(dice, settings), fonts, mark)), filename, 0)
}

export function exportHingeTestSTL({ settings, filename }) {
  download(together(buildCase(planHingeTest(settings))), filename, 0)
}

export function exportRingSTL({ dice, settings, filename }) {
  download(buildRing(planCase(dice, settings).size, settings.ridgeSqueeze), filename, 0)
}

/** The finished die, with its supports */
export function buildDieToPrint({ die, faces, loadedFonts, supportsEnabled, supportSettings, pinLocations }) {
  const { faceDescriptors, allFaces } = describeDie(die)
  const blank = buildDieSolid(die)
  let solid = applyEngravingsSealed(blank, buildEngravings(faceDescriptors, faces, loadedFonts))

  // Union support structures into solid before export
  if (supportsEnabled && supportSettings) {
    try {
      solid = unionSupports(solid, buildSupportShapes(solid, withDecoration(allFaces, faces, loadedFonts), supportSettings, pinLocations, blank))
    } catch (e) {
      console.warn('[STL] support union failed:', e)
    }
  }

  return solid
}

export const exportDiceSTL = async ({ filename, ...what }) => download(buildDieToPrint(what), filename)

function download(solid, filename, zStretch = useDiceStore.getState().zStretch) {
  downloadFile(writeSTL(solid, zStretch), filename)
}

export async function exportLibraryEntries(entries, loadedFonts) {
  const files = entries.flatMap(entry => entry.kind === 'set'
    ? entry.dice.map(die => ({ die, name: `${entry.name}, ${dieName(die)}` }))
    : [{ die: entry, name: entry.name }])
  const used = new Map()
  for (const { die, name } of files) {
    // Dice of the same kind in a set would otherwise share a name
    const n = (used.get(name) ?? 0) + 1
    used.set(name, n)
    const filename = `${name}${n > 1 ? `-${n}` : ''}`.replace(/[\\/:*?"<>|]/g, '-')
    // A saved die holds the same shape fields as the live one
    await exportDiceSTL({ die, faces: findFonts(die.faces, loadedFonts), loadedFonts, filename: `${filename}.stl` })
    // small pause so browser doesn't swallow multiple simultaneous downloads
    await new Promise(r => setTimeout(r, 200))
  }
}
