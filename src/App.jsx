import { useState, useCallback, useEffect, useMemo } from 'react'
import { useDiceStore } from './state/useDiceStore.js'
import { startHistory, listenForUndo } from './state/history.js'
import { useDiceFaces } from './hooks/useDiceFaces.js'
import { useViewport } from './hooks/useViewport.js'
import { useFaceTextures } from './hooks/useFaceTextures.js'
import { useCasePreview } from './hooks/useCasePreview.js'
import { useSetView } from './hooks/useSetView.js'
import { useMoldPreview } from './mold/useMoldPreview.js'
import { useSolidRebuild } from './hooks/useSolidRebuild.js'
import { exportDiceSTL, exportBlankSTL, buildDieToPrint, buildBlankToPrint, exportPlates, exportThings, exportParts, exportCaseSTL, exportHingeTestSTL, exportRingSTL } from './export/exportSTL.js'
import { moldParts, fitTestParts, clampParts, MOLD_COLORS } from './mold/moldParts.js'
import { printedStamp } from './mold/labelStamp.js'
import { BED, planFitTest } from './mold/moldPlan.js'
import { Layout } from './components/Layout.jsx'
import { Header } from './components/Header.jsx'
import { ViewportPanel } from './components/ViewportPanel.jsx'
import { StepPanel } from './components/StepPanel.jsx'
import { StartScreen } from './components/StartScreen.jsx'
import { getSetDice, markFor } from './state/setDice.js'
import { BUNDLED_FONTS } from './fonts/bundledFonts.js'
import { turnedFaces } from './modeling/buildDie.js'
import { dieName, fileNameFor } from './geometry/dieInfo.js'
import * as opentype from 'opentype.js'

export default function App() {
  const sizeInMM = useDiceStore(s => s.sizeInMM)
  const diceType = useDiceStore(s => s.diceType)
  const diceShape = useDiceStore(s => s.diceShape)
  const secondSize = useDiceStore(s => s.secondSize)
  const d2Sides  = useDiceStore(s => s.d2Sides)
  const d2Height = useDiceStore(s => s.d2Height)
  const d8Height = useDiceStore(s => s.d8Height)
  const d10Radius = useDiceStore(s => s.d10Radius)
  const pose = useDiceStore(s => s.pose)
  const rounding = useDiceStore(s => s.rounding)
  const faces = useDiceStore(s => s.faces)
  const loadedFonts = useDiceStore(s => s.loadedFonts)
  const selectedFaceIndex = useDiceStore(s => s.selectedFaceIndex)
  const setSelectedFace = useDiceStore(s => s.setSelectedFace)
  const setBundledFonts = useDiceStore(s => s.setBundledFonts)
  const dieColor     = useDiceStore(s => s.dieColor)
  const engraveColor = useDiceStore(s => s.engraveColor)
  const supportsEnabled  = useDiceStore(s => s.supportsEnabled)
  const supportSettings  = useDiceStore(s => s.supportSettings)
  const pinLocations     = useDiceStore(s => s.pinLocations)
  const pinMode          = useDiceStore(s => s.pinMode)
  const addPin           = useDiceStore(s => s.addPin)
  const setPinMode       = useDiceStore(s => s.setPinMode)
  const showStart        = useDiceStore(s => s.showStart)
  const saveSetToLibrary = useDiceStore(s => s.saveSetToLibrary)
  const [chosenStep, setStep] = useState('die')
  const isSet = useDiceStore(s => Boolean(s.dieSet && s.activeMember))
  const isOwned = useDiceStore(s => Boolean(s.dieSet?.owned && s.activeMember)) // for real dice
  const step = isOwned ? (chosenStep === 'mold' ? 'mold' : 'case') : chosenStep === 'case' && !isSet ? 'export' : chosenStep
  const [exportResult, setExportResult] = useState(null)
  const [isExporting, setIsExporting] = useState(false)
  const [fontsReady, setFontsReady] = useState(false)

  const die = useMemo(
    () => ({ diceType, diceShape, sizeInMM, secondSize, d2Sides, d2Height, d8Height, d10Radius, pose, rounding }),
    [diceType, diceShape, sizeInMM, secondSize, d2Sides, d2Height, d8Height, d10Radius, pose, rounding])
  const { faceDescriptors, allFaces, classificationDescriptors } = useDiceFaces(die)

  const viewSet = useDiceStore(s => s.viewSet)
  const setViewSet = useDiceStore(s => s.setViewSet)
  const canViewSet = isSet && !isOwned && step !== 'supports' && step !== 'case' && step !== 'mold'

  const goToStep = useCallback((next) => {
    setStep(next)
    setExportResult(null)
    if (next !== 'supports') setPinMode(false)
    if (next !== 'faces') setSelectedFace(null)
    if (next === 'supports' || next === 'case') setViewSet(false) // they have a view of their own
  }, [setPinMode, setSelectedFace, setViewSet])

  // Clicking a face opens it for editing; clicking it again deselects it.
  // While arranging supports it does nothing, so that the view stays put. Real dice can't be edited.
  const handleFaceClick = useCallback((fi) => {
    if (step === 'supports' || isOwned) return false
    if (step !== 'faces') goToStep('faces')
    setSelectedFace(fi === selectedFaceIndex ? null : fi)
  }, [setSelectedFace, selectedFaceIndex, step, goToStep, isOwned])

  const saveDiceToLibrary = useDiceStore(s => s.saveDiceToLibrary)

  const handlePinPlace = useCallback((faceIndex, u, v) => {
    addPin({ faceIndex, u, v })
  }, [addPin])

  const { canvasRef, updateSolidMesh, updateFaceTextures, highlightFace, focusFace, releaseFace, resetView, setGridVisible, setAxesVisible, toggleBanana, getThumbnail, setColors, setFaded, hideSupports, setPartPicker, setColumnPicker, showCase } = useViewport({
    faceDescriptors,
    allFaces,
    classificationDescriptors,
    onFaceClick: handleFaceClick,
    onPinPlace: handlePinPlace,
    pinMode: pinMode === 'place',
  })

  useEffect(() => { setColors(dieColor, engraveColor) }, [dieColor, engraveColor, setColors])

  const faded = useDiceStore(s => s.fadeDie) && supportsEnabled && step === 'supports'
  useEffect(() => { setFaded(faded) }, [faded, setFaded])

  const hiddenSupports = useDiceStore(s => s.hiddenSupports)
  useEffect(() => { hideSupports(step === 'supports' ? hiddenSupports : []) }, [step, hiddenSupports, hideSupports])

  const pickingLowest = useDiceStore(s => s.pickingLowest)
  const setLowest = useDiceStore(s => s.setLowest)
  const setPickingLowest = useDiceStore(s => s.setPickingLowest)
  useEffect(() => { if (step !== 'die') setPickingLowest(false) }, [step, setPickingLowest])
  useEffect(() => {
    if (!pickingLowest) return
    setPartPicker(turnedFaces(die), setLowest)
    const cancel = e => { if (e.key === 'Escape') setPickingLowest(false) }
    window.addEventListener('keydown', cancel)
    return () => { setPartPicker(null); window.removeEventListener('keydown', cancel) }
  }, [pickingLowest, die, setPartPicker, setLowest, setPickingLowest])

  const removeColumn = useDiceStore(s => s.removeColumn)
  useEffect(() => {
    if (!pinMode) return
    if (pinMode === 'remove') setColumnPicker(removeColumn)
    const done = e => { if (e.key === 'Escape') setPinMode(false) }
    window.addEventListener('keydown', done)
    return () => { setColumnPicker(null); window.removeEventListener('keydown', done) }
  }, [pinMode, setColumnPicker, removeColumn, setPinMode])

  // Deselecting a face, however it is done, goes back to the whole die
  useEffect(() => { if (selectedFaceIndex === null) releaseFace() }, [selectedFaceIndex, releaseFace])

  // Show each die the right way up, not from wherever the last one was left
  const activeMember = useDiceStore(s => s.activeMember)
  useEffect(() => { resetView() }, [diceType, diceShape, activeMember, resetView])

  useEffect(() => {
    highlightFace(selectedFaceIndex ?? -1)
  }, [selectedFaceIndex, highlightFace])

  useFaceTextures({ faceDescriptors, faces, loadedFonts, updateFaceTextures, dieColor })

  const { isBuilding, hasDie } = useSolidRebuild({
    die,
    faceDescriptors,
    allFaces,
    faces,
    loadedFonts,
    updateSolidMesh,
    supportsEnabled,
    supportSettings,
    pinLocations,
    ready: fontsReady,
  })

  useSetView({ active: viewSet && canViewSet && fontsReady, showCase, loadedFonts })
  useCasePreview({ active: step === 'case' && fontsReady, showCase, loadedFonts })
  useMoldPreview({ active: step === 'mold' && fontsReady, showCase, loadedFonts })

  useEffect(() => {
    const stops = [startHistory(useDiceStore), listenForUndo()]
    return () => stops.forEach(stop => stop())
  }, [])

  // Auto-load all bundled fonts on startup
  useEffect(() => {
    // Add them in list order, not in the order they arrive: faces refer to fonts
    // by position, so the default font would otherwise vary between visits.
    Promise.all(BUNDLED_FONTS.map(({ name, file, group }) =>
      fetch(`${import.meta.env.BASE_URL}fonts/${file}`)
        .then(r => r.arrayBuffer())
        .then(buf => ({ name, group, data: buf, font: opentype.parse(buf) }))
        .catch(e => { console.warn(`Font load failed (${name}):`, e); return null })
    )).then(fonts => {
      setBundledFonts(fonts.filter(Boolean))
      setFontsReady(true)
    })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const handleExport = async (filename, asBlank) => {
    if (isBuilding || isExporting) return
    setIsExporting(true)
    setExportResult(null)
    // Exporting blocks the page, so let the button update first
    await new Promise(r => setTimeout(r, 30))
    try {
      const what = { die, filename, faces, loadedFonts, supportsEnabled, supportSettings, pinLocations }
      await (asBlank ? exportBlankSTL({ ...what, extra: useDiceStore.getState().blankExtra }) : exportDiceSTL(what))
      setExportResult({ message: `Downloaded ${filename}` })
    } catch (e) {
      console.error('Export failed:', e)
      setExportResult({ error: true, message: `The ${asBlank ? 'blank' : 'die'} could not be exported: ${e.message ?? e}` })
    } finally {
      setIsExporting(false)
    }
  }

  /** Tell apart two dice in a set that would otherwise share a name */
  const distinct = names => names.map((name, i) =>
    names.indexOf(name) === i ? name : `${name}-${names.slice(0, i + 1).filter(n => n === name).length}`)

  const handleExportSet = async (asBlanks, name) => {
    if (isExporting) return
    const dice = getSetDice(useDiceStore.getState())
    const names = distinct(dice.map(fileNameFor))
    const { printer, blankExtra } = useDiceStore.getState()
    const solids = []
    setIsExporting(true)
    try {
      for (const [i, d] of dice.entries()) {
        setExportResult({ message: `${printer.onePlate ? 'Building' : 'Exporting'} ${i + 1} of ${dice.length}: ${dieName(d)}` })
        // Let the page show progress, and the browser start each download
        await new Promise(r => setTimeout(r, 250))
        const what = {
          die: d, filename: `${names[i]}${asBlanks ? '-blank' : ''}.stl`, faces: d.faces, loadedFonts, supportsEnabled, supportSettings, pinLocations: d.pinLocations,
        }
        if (printer.onePlate) solids.push(asBlanks ? buildBlankToPrint({ ...what, extra: blankExtra }) : buildDieToPrint(what))
        else await (asBlanks ? exportBlankSTL({ ...what, extra: blankExtra }) : exportDiceSTL(what))
      }
      if (printer.onePlate) {
        const files = await exportPlates(solids, printer, asBlanks ? `${name}, blanks` : name)
        setExportResult({ message: `Downloaded ${files.join(' and ')}` })
        return
      }
      setExportResult({ message: `Downloaded ${dice.length} ${asBlanks ? 'blanks' : 'dice'}` })
    } catch (e) {
      console.error('Set export failed:', e)
      setExportResult({ error: true, message: `The set could not be exported: ${e.message ?? e}` })
    } finally {
      setIsExporting(false)
    }
  }

  const handleExportCase = async (filename, part = 'case') => {
    if (isExporting) return
    setIsExporting(true)
    setExportResult(null)
    await new Promise(r => setTimeout(r, 30))
    try {
      const state = useDiceStore.getState()
      const exporter = { case: exportCaseSTL, test: exportHingeTestSTL, ring: exportRingSTL }[part]
      const dice = getSetDice(state)
      exporter({ dice, settings: state.caseSettings, fonts: state.loadedFonts, mark: markFor(state, dice), filename })
      setExportResult({ message: `Downloaded ${filename}` })
    } catch (e) {
      console.error('Case export failed:', e)
      setExportResult({ error: true, message: `The case could not be exported: ${e.message ?? e}` })
    } finally {
      setIsExporting(false)
    }
  }

  const exportMoldParts = async (save, isStamp) => {
    if (isExporting) return
    setIsExporting(true)
    setExportResult(null)
    await new Promise(r => setTimeout(r, 30))
    try {
      const bed = { bed: BED, plateWidth: BED - 6, plateDepth: BED - 6, plateGap: 4 }
      const files = await save(bed)
      setExportResult({ isStamp, message: `Downloaded ${files.join(' and ')}` })
    } catch (e) {
      console.error('Mold export failed:', e)
      setExportResult({ isStamp, error: true, message: `The ${isStamp ? 'stamp' : 'mold'} could not be exported: ${e.message ?? e}` })
    } finally {
      setIsExporting(false)
    }
  }
  const handleExportMold = (plans, name, format) => exportMoldParts(bed => {
    const things = plans.flatMap((p, i) => moldParts(p, loadedFonts, format === 'stl').map(t => {
      const named = text => (plans.length > 1 ? `${dieName(p.of[0])} ${i + 1}, ${text.toLowerCase()}` : text)
      return { ...t, name: named(t.name), kind: named(t.kind) }
    }))
    return format === 'stl' ? exportParts(things, bed, name) : exportThings(things, MOLD_COLORS, bed, name)
  }, false)
  const handleExportClamps = (plan, name, format) => exportMoldParts(bed =>
    (format === 'stl' ? exportParts(clampParts(plan), bed, name) : exportThings(clampParts(plan), MOLD_COLORS, bed, name)), false)
  const handleExportFitTest = (plan, format) => exportMoldParts(bed => {
    const things = fitTestParts(planFitTest(plan)), name = `Cap mold fit test, ${plan.isClamped ? 'clamps' : plan.isClipped ? 'clips' : `${plan.gap} mm thread gap`}`
    return format === 'stl' ? exportParts(things, bed, name) : exportThings(things, MOLD_COLORS, bed, name)
  }, false)
  const handleExportStamp = stamp => exportMoldParts(bed => exportPlates([printedStamp(stamp, loadedFonts)], bed, `${stamp.text.replace(/[\\/:*?"<>|]/g, '-')}, label stamp`, 0), true)

  return (
    <Layout
      start={showStart && <StartScreen onStep={goToStep} />}
      header={<Header />}
      panel={
        <StepPanel
          step={step}
          onStep={goToStep}
          onFocusFace={fi => focusFace(faceDescriptors[fi])}
          exportProps={{
            die, isBuilding, isExporting, exportResult,
            onExport: handleExport,
            onExportSet: handleExportSet,
            onExportCase: handleExportCase,
            onExportMold: handleExportMold,
            onExportClamps: handleExportClamps,
            onExportFitTest: handleExportFitTest,
            onExportStamp: handleExportStamp,
            onSaveSet: saveSetToLibrary,
            onSave: () => saveDiceToLibrary(`${dieName(die)}, ${sizeInMM} mm`, getThumbnail()),
          }}
        />
      }
      viewport={<ViewportPanel step={step} viewSet={canViewSet ? viewSet : null} onViewSet={setViewSet} canvasRef={canvasRef} isBuilding={isBuilding} hasDie={hasDie} onResetView={resetView} onSetGrid={setGridVisible} onSetAxes={setAxesVisible} onToggleBanana={toggleBanana} />}
    />
  )
}
