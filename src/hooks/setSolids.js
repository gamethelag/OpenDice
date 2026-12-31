import { buildDieSolid, describeDie } from '../modeling/buildDie.js'
import { buildEngravings, applyEngravings } from '../modeling/engraving.js'

const pause = ms => new Promise(r => setTimeout(r, ms))

/*
 * Solids of all the dice in a set, for showing them together. Engraving them
 * takes a while, so plain ones are ready first, and finished ones are kept in a
 * Map for as long as their design is in use.
 */

export function plainSolids(dice, kept) {
  const parts = dice.map(die => {
    const key = JSON.stringify({ ...die, id: null, pinLocations: null })
    return { key, die, ...describeDie(die), solid: kept.get(key) ?? buildDieSolid(die) }
  })
  const used = new Set(parts.map(p => p.key))
  for (const key of kept.keys()) if (!used.has(key)) kept.delete(key)
  return parts
}

/** Engrave those that aren't yet, one at a time so that the page keeps responding. Resolves to whether any changed. */
export async function engraveSolids(parts, kept, fonts, isStopped) {
  let changed = false
  for (const part of parts) {
    if (!kept.has(part.key)) {
      await pause(20)
      if (isStopped()) return false
      kept.set(part.key, applyEngravings(part.solid, buildEngravings(part.faceDescriptors, part.die.faces, fonts)))
      changed = true
    }
    part.solid = kept.get(part.key)
  }
  return changed
}
