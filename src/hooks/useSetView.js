import { useEffect, useRef } from 'react'
import { useDiceStore } from '../state/useDiceStore.js'
import { getSetDice } from '../state/setDice.js'
import { lineUp } from '../geometry/lineUp.js'
import { plainSolids, engraveSolids } from './setSolids.js'

/** While active, shows every die in the set side by side, as they stand to print. Clicking one opens it. */
export function useSetView({ active, showCase, loadedFonts }) {
  const dieSet = useDiceStore(s => s.dieSet)
  const designs = useDiceStore(s => s.designs)
  const design = useDiceStore(s => (active ? JSON.stringify(getSetDice(s)?.find(d => d.id === s.activeMember)) : null)) // the one being edited
  const engraved = useRef(new Map())

  useEffect(() => {
    if (!active) return
    return () => showCase(null)
  }, [active, showCase])

  useEffect(() => {
    if (!active) return
    let stopped = false
    // The wait groups slider movements
    const timer = setTimeout(async () => {
      try {
        const dice = getSetDice(useDiceStore.getState())
        if (!dice) return
        const parts = plainSolids(dice, engraved.current)
        lineUp(parts.map(p => p.allFaces.flatMap(f => f.vertices))).forEach((move, i) => {
          parts[i].place = p => p.map((v, k) => v + move[k])
        })
        const show = () => showCase({ dice: parts, onDie: i => useDiceStore.getState().openSetMember(parts[i].die.id) })
        show()
        if (await engraveSolids(parts, engraved.current, loadedFonts, () => stopped)) show()
      } catch (e) {
        console.error('[set] view failed:', e)
      }
    }, 150)
    return () => { stopped = true; clearTimeout(timer) }
  }, [active, dieSet, designs, design, loadedFonts, showCase])
}
