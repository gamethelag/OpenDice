import { useEffect, useRef } from 'react'
import { useDiceStore } from '../state/useDiceStore.js'
import { getMoldDice } from '../state/setDice.js'
import { buildDieSolid, describeDie } from '../modeling/buildDie.js'
import { block } from '../modeling/blocks.js'
import { buildEngravings, applyEngravings } from '../modeling/engraving.js'
import { planStamp, stampFits, buildStamp } from './labelStamp.js'
import { useMoldStore } from './moldStore.js'
import { planMolds, blockOver, baseOver, explode, EDGE } from './moldPlan.js'
import { at, roundRectangle } from './stations.js'
import { buildHalf, otherHalf, ringPieces, buildKeyRing, buildBase, buildOutlines, clipShapes, MOLD_COLORS } from './moldParts.js'

const pause = ms => new Promise(r => setTimeout(r, ms))

const CLIP_COLOR = '#3d5a80' // so that they don't look printed

/** The printed parts of the last few molds, as most changes to what is shown leave them as they are */
const built = new Map()
function kept(key, build) {
  const parts = built.has(key) ? built.get(key) : build()
  built.delete(key)
  built.set(key, parts) // the last to go
  if (built.size > 16) built.delete(built.keys().next().value)
  return parts
}
function partsOf(plan, fonts, isPlain) {
  const { radius, flat, keys, inset, keyHigh, isRound, isSplit, isClipped, isClamped, clipWide, depth, top, gap, legs, marks } = plan
  const key = JSON.stringify([radius, flat, keys, inset, keyHigh, isRound, isSplit, isClipped, isClamped, clipWide, depth, top, gap, legs, marks, fonts.length])
  const base = JSON.stringify(['base', radius, flat, isRound, plan.dice.map(d => [d.label, d.silhouette]), fonts.length, isPlain]) // it shows where the dice go
  return {
    ...kept(key, () => ({ half: buildHalf(plan, fonts), ring: ringPieces(plan), clips: isClipped && !isClamped ? clipShapes(plan) : [], keyRing: buildKeyRing(plan) })),
    ...kept(base, () => ({ base: buildBase(plan, fonts, isPlain), outlines: isPlain ? null : buildOutlines(plan, fonts) })),
  }
}

/** While active, shows the mold in the view as it is for one of its two pours. Plain dice appear first, then their numbers. */
export function useMoldPreview({ active, showCase, loadedFonts }) {
  const settings = useMoldStore(s => s.settings)
  const pour = useMoldStore(s => s.pour)
  const shown = useMoldStore(s => s.shown)
  const exploded = useMoldStore(s => s.exploded)
  const ownSizes = useDiceStore(s => s.caseSettings.ownSizes)
  const dieSet = useDiceStore(s => s.dieSet)
  const activeMember = useDiceStore(s => s.activeMember)
  const engraved = useRef(new Map()) // so that changing the mold doesn't engrave every die again

  useEffect(() => { if (!active) showCase(null) }, [active, showCase])

  useEffect(() => {
    if (!active) return
    let stopped = false
    const run = async () => {
      await pause(150) // groups slider movements
      if (stopped) return
      const plans = planMolds(getMoldDice(useDiceStore.getState()), settings, ownSizes)
      const plan = plans[Math.min(shown, plans.length - 1)]
      const apart = exploded ? explode(plan, pour) : { halves: 0, base: 0, keys: 0, dice: 0, screw: 0 }
      const raise = by => ([x, y, z]) => [x, y + by, z]
      const turn = pour === 'cap' ? baseOver : p => p
      const over = pour === 'cap' ? blockOver(plan) : p => p
      const { half, ring, clips, base, outlines, keyRing } = partsOf(plan, loadedFonts, settings.format === 'stl')
      const label = pour === 'cap' && planStamp(settings, loadedFonts)
      const stamp = label && !label.problem && stampFits(label, plan) && kept(JSON.stringify(['stamp', label, loadedFonts.length]), () => buildStamp(label, loadedFonts))
      const { radius, depth } = plan
      const edge = (plan.isRound ? Array.from({ length: 120 }, (_, i) => ({ angle: i * Math.PI / 60 })) : roundRectangle(plan.flat))
        .map(station => { const [x, , z] = at([radius - 0.05, 0], station); return [x, z] })
      const parts = plan.of.map((die0, i) => {
        const die = { ...die0, pose: null }
        const { faceDescriptors, classificationDescriptors } = describeDie(die)
        const key = JSON.stringify({ ...die, id: null, pinLocations: null })
        return { key, die, faceDescriptors, classificationDescriptors, place: p => raise(apart.dice)(over(plan.dice[i].place(p))), solid: engraved.current.get(key) ?? buildDieSolid(die) }
      })
      const scene = {
        view: exploded ? [1.05, 0.55, 0.45] : undefined, // from the side, to see between the halves
        tray: half, placeTray: ([x, y, z]) => [x, y, z + apart.halves],
        lid: half, placeLid: p => { const [x, y, z] = otherHalf(p); return [x, y, z - apart.halves] },
        isTidy: true,
        pieces: [
          ...ring.map(solid => ({ solid, place: raise(apart.screw) })),
          ...clips.flatMap(solid => [p => p, otherHalf].map(way => ({ solid, color: CLIP_COLOR, place: ([x, y, z]) => way([x + (exploded ? 40 : 0), y, z]) }))),
          { solid: base, place: p => raise(apart.base)(turn(p)) },
          { solid: outlines, place: p => raise(apart.base)(turn(p)), color: MOLD_COLORS[1].hex },
          { solid: keyRing, place: p => raise(apart.keys)(turn(p)) },
          ...(stamp ? [{ solid: stamp, place: raise(apart.screw + plan.top) }] : []),
        ],
        ...(pour === 'cap' && { // just clear of the cap faces, so that they don't flicker
          silicone: block(edge, apart.dice + EDGE.thick, apart.dice + EDGE.thick + depth - 0.1),
        }),
      }
      const show = () => showCase({ ...scene, dice: parts })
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
    run().catch(e => console.error('[mold] preview failed:', e))
    return () => { stopped = true }
  }, [active, settings, ownSizes, pour, shown, exploded, dieSet, activeMember, loadedFonts, showCase])
}
