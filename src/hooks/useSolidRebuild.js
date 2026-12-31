import { useEffect, useRef, useState } from 'react'
import { buildDieSolid } from '../modeling/buildDie.js'
import { buildEngravings, applyEngravings, withDecoration } from '../modeling/engraving.js'
import { buildSupportShapes, combineForPreview } from '../modeling/supports/buildAllSupports.js'

export function useSolidRebuild({ die, faceDescriptors, allFaces, faces, loadedFonts, updateSolidMesh, supportsEnabled, supportSettings, pinLocations, ready }) {
  const [isBuilding, setIsBuilding] = useState(true)
  const [hasDie, setHasDie] = useState(false)
  const timerRef = useRef(null)
  const genRef = useRef(0)
  const builtTypeRef = useRef(null)

  useEffect(() => {
    // Wait for the fonts, or the first die would be built with blank faces
    if (!ready || !faceDescriptors?.length) return

    clearTimeout(timerRef.current)
    // The delay groups slider movements; a new die type can start straight away
    const kind = `${die.diceType}/${die.diceShape}`
    const delay = builtTypeRef.current === kind ? 500 : 0
    timerRef.current = setTimeout(async () => {
      const gen = ++genRef.current
      setIsBuilding(true)
      // Building blocks the page, so give the "Building" message time to appear
      await new Promise(r => setTimeout(r, 30))
      if (gen !== genRef.current) return
      try {
        const blank = buildDieSolid(die)
        const solid = applyEngravings(blank, buildEngravings(faceDescriptors, faces, loadedFonts))

        // Build support solid separately — no CSG union here, just a separate geom3.
        // This avoids an expensive boolean op in the preview loop.
        let supports = []
        if (supportsEnabled && supportSettings) {
          try {
            supports = combineForPreview(
              buildSupportShapes(solid, withDecoration(allFaces, faces, loadedFonts), supportSettings, pinLocations, blank)
            )
          } catch (e) {
            console.warn('[rebuild] support solid failed:', e)
          }
        }

        if (gen === genRef.current) {
          updateSolidMesh(solid, supports)
          builtTypeRef.current = kind
          setHasDie(true)
        }
      } catch (e) {
        console.error('[rebuild] failed:', e)
      } finally {
        if (gen === genRef.current) setIsBuilding(false)
      }
    }, delay)

    return () => {
      clearTimeout(timerRef.current)
      genRef.current++ // drop a build that is about to start with old settings
    }
  }, [die, faceDescriptors, allFaces, faces, loadedFonts, supportsEnabled, supportSettings, pinLocations, ready]) // eslint-disable-line react-hooks/exhaustive-deps

  return { isBuilding, hasDie }
}
