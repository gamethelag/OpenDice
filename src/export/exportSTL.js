import * as jscad from '@jscad/modeling'
import { writeSTL } from './writeSTL.js'
import { useDiceStore } from '../state/useDiceStore.js'
import { findFonts } from '../state/setDice.js'
import { dieName } from '../geometry/dieInfo.js'
import { buildDieSolid, buildInnerBlank, describeDie } from '../modeling/buildDie.js'
import { buildEngravings, applyEngravingsSealed, withDecoration, deepestEngraving } from '../modeling/engraving.js'
import { planCase, planHingeTest, buildCase } from '../modeling/diceCase.js'
import { together } from '../modeling/caseLid.js'
import { buildRing } from '../modeling/caseRing.js'
import { buildSupportShapes, unionSupports } from '../modeling/supports/buildAllSupports.js'

/** Download the blank to cast inside a die: smaller by its engraving's depth and a little extra, on every face */
export async function exportBlankSTL({ die, faces, extra, filename, supportsEnabled, supportSettings }) {
  const inset = deepestEngraving(faces) + extra
  const blank = buildInnerBlank(die, inset)
  if (!blank) throw new Error(`nothing is left of this die ${inset.toFixed(1)} mm in from its faces`)
  let { solid } = blank
  if (supportsEnabled && supportSettings) solid = unionSupports(solid, buildSupportShapes(solid, blank.allFaces, supportSettings, [], solid))
  download(solid, filename)
}

/** Download the tray for a set. It is for another printer than the dice, so their stretch setting is left out. */
export function exportCaseSTL({ dice, settings, filename }) {
  download(together(buildCase(planCase(dice, settings))), filename, 0)
}

export function exportHingeTestSTL({ settings, filename }) {
  download(together(buildCase(planHingeTest(settings))), filename, 0)
}

export function exportRingSTL({ dice, settings, filename }) {
  download(buildRing(planCase(dice, settings).size), filename, 0)
}

export async function exportDiceSTL({ die, faces, loadedFonts, filename, supportsEnabled, supportSettings, pinLocations }) {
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

  console.log('[STL] final polygons:', jscad.geometries.geom3.toPolygons(solid).length)

  download(solid, filename ?? `${die.diceType}_${die.sizeInMM}mm.stl`)
}

function download(solid, filename, zStretch = useDiceStore.getState().zStretch) {
  const blob = new Blob([writeSTL(solid, zStretch)], { type: 'application/octet-stream' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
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
