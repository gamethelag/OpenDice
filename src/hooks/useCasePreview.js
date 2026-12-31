import { useEffect, useRef } from 'react'
import { useDiceStore } from '../state/useDiceStore.js'
import { getSetDice, markFor } from '../state/setDice.js'
import { buildDieSolid, describeDie } from '../modeling/buildDie.js'
import { buildEngravings, applyEngravings } from '../modeling/engraving.js'
import { planCase, buildCase } from '../modeling/diceCase.js'
import { closeLid } from '../modeling/caseLid.js'
import { buildRing, ringOnLid } from '../modeling/caseRing.js'

const pause = ms => new Promise(r => setTimeout(r, ms))

/** While active, shows the set's case in the view with its dice in it. Plain dice appear first, then their numbers. */
export function useCasePreview({ active, showCase, loadedFonts }) {
  const settings = useDiceStore(s => s.caseSettings)
  const dieSet = useDiceStore(s => s.dieSet)
  const activeMember = useDiceStore(s => s.activeMember)
  const closed = useDiceStore(s => s.lidClosed)
  const built = useRef({}) // so that opening and closing it doesn't build it again
  const engraved = useRef(new Map()) // so that changing the case doesn't engrave every die again

  useEffect(() => { if (!active) showCase(null) }, [active, showCase])

  useEffect(() => {
    if (!active) return
    let stopped = false
    const run = async () => {
      await pause(150) // groups slider movements
      if (stopped) return
      const dice = getSetDice(useDiceStore.getState())
      if (!dice) return
      const mark = markFor(useDiceStore.getState(), dice)
      const design = JSON.stringify([dice, settings, mark?.name && [mark.name.text, mark.name.font?.name]])
      if (built.current.design !== design) {
        const plan = planCase(dice, settings)
        built.current = { design, plan, parts: buildCase(plan, loadedFonts, mark) }
      }
      const { plan, parts: caseParts } = built.current
      const placeLid = plan.lid && closed ? closeLid(plan.lid, Math.PI) : null
      // The ridge is in place on the closed case, and beside the open one if that is how it prints
      const ridge = placeLid && plan.lid.stackable ? { ring: buildRing(plan.size, plan.ridgeSqueeze), placeRing: ringOnLid(plan.size) } : {}
      const parts = dice.map((d, i) => {
        const die = { ...d, pose: null } // how it stands to print makes no difference here
        const { faceDescriptors, classificationDescriptors } = describeDie(die)
        const key = JSON.stringify({ ...die, id: null, pinLocations: null })
        return { key, die, faceDescriptors, classificationDescriptors, place: plan.dice[i].place, solid: engraved.current.get(key) ?? buildDieSolid(die) }
      })
      const show = () => showCase({ ...caseParts, ...ridge, placeLid, dice: parts })
      show()
      let waiting = false
      for (const part of parts) {
        if (engraved.current.has(part.key)) { part.solid = engraved.current.get(part.key); continue }
        await pause(20)
        if (stopped) return
        part.solid = applyEngravings(part.solid, buildEngravings(part.faceDescriptors, part.die.faces, loadedFonts))
        engraved.current.set(part.key, part.solid)
        waiting = true
      }
      if (waiting) show()
    }
    run().catch(e => console.error('[case] preview failed:', e))
    return () => { stopped = true }
  }, [active, settings, closed, dieSet, activeMember, loadedFonts, showCase])
}
