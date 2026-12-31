import * as jscad from '@jscad/modeling'
import { buildDieSolid, describeDie } from './buildDie.js'
import { applyEngravings, buildEngravings, withDecoration } from './engraving.js'
import { buildSupportShapes } from './supports/buildAllSupports.js'

const { measureVolume } = jscad.measurements

/**
 * How much resin a die takes, engraving included, as { die, supports } in ml.
 * Supports are added up one by one, without merging them where they meet, so
 * theirs comes out very slightly high.
 */
export function resinFor({ die, faces, loadedFonts, supportsEnabled, supportSettings, pinLocations }) {
  const { faceDescriptors, allFaces } = describeDie(die)
  const blank = buildDieSolid(die)
  const solid = applyEngravings(blank, buildEngravings(faceDescriptors, faces, loadedFonts))
  const shapes = supportsEnabled
    ? buildSupportShapes(solid, withDecoration(allFaces, faces, loadedFonts), supportSettings, pinLocations, blank) : []
  return { die: measureVolume(solid) / 1000, supports: shapes.reduce((sum, s) => sum + measureVolume(s), 0) / 1000 }
}
