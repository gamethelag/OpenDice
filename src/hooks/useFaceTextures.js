import { useEffect, useRef } from 'react'
import { fitTextToFaces } from '../geometry/faceBorders.js'
import { renderFaceCanvas, renderBumpCanvas } from '../viewport/FaceTextureRenderer.js'

export function useFaceTextures({ faceDescriptors, faces, loadedFonts, updateFaceTextures, dieColor }) {
  const timerRef = useRef(null)

  useEffect(() => {
    if (!faceDescriptors?.length || !faces?.length) return

    clearTimeout(timerRef.current)
    timerRef.current = setTimeout(async () => {
      const fitted = fitTextToFaces(faceDescriptors, faces, loadedFonts)
      for (let fi = 0; fi < faceDescriptors.length; fi++) {
        try {
          const face = faceDescriptors[fi]
          const content = fitted[fi]
          const colorCanvas = await renderFaceCanvas(face, content, loadedFonts, dieColor)
          const bumpCanvas = await renderBumpCanvas(face, content, loadedFonts)
          updateFaceTextures(fi, colorCanvas, bumpCanvas)
        } catch (e) {
          console.warn(`Texture render failed for face ${fi}:`, e)
        }
      }
    }, 80)

    return () => clearTimeout(timerRef.current)
  }, [faceDescriptors, faces, loadedFonts, updateFaceTextures, dieColor])
}
