import { useState } from 'react'
import { useDiceStore } from '../state/useDiceStore.js'
import { getSetDice, DESIGN_FIELDS } from '../state/setDice.js'
import { layoutsFor } from '../geometry/dieInfo.js'
import { FaceGrid } from './FaceGrid.jsx'
import { TextTab } from './TextTab.jsx'
import { SVGTab } from './SVGTab.jsx'
import { StyleFields } from './StyleFields.jsx'
import { describeDie } from '../modeling/buildDie.js'
import { textScales } from '../geometry/faceBorders.js'
import { BorderSection } from './BorderSection.jsx'
import { PrintCheck } from './PrintCheck.jsx'
import { Segmented } from './Segmented.jsx'

/** With no face selected, everything here changes all faces */
export function FacesStep({ onFocusFace }) {
  const { diceType, diceShape, selectedFaceIndex, faces, applyNumberLayout, resetFaces } = useDiceStore()
  const layouts = layoutsFor(diceType, diceShape)

  const reset = () => {
    if (faces.some(f => f.custom) && !window.confirm('Reset every face? This also undoes the faces you edited yourself.')) return
    resetFaces()
  }

  return (
    <>
      <section className="panel-section">
        <div className="section-header">
          <h2 className="section-title">Choose what to edit</h2>
          <button className="btn-link" onClick={reset}>Reset all faces</button>
        </div>
        <FaceGrid onFocusFace={onFocusFace} />
        {layouts.spindown && (
          <div className="field-row">
            <span className="field-label">Number order</span>
            <div className="button-pair">
              <button className="btn btn-small" onClick={() => applyNumberLayout(layouts.standard)}>Balanced</button>
              <button className="btn btn-small" title="Each number touches the next, for counting down life totals"
                onClick={() => applyNumberLayout(layouts.spindown)}>Countdown</button>
            </div>
          </div>
        )}
      </section>

      <CurrentCheck />
      {selectedFaceIndex === null ? <AllFaces /> : <OneFace key={selectedFaceIndex} faceIndex={selectedFaceIndex} />}
    </>
  )
}

/** Warns while you style the die, not only once you export it */
function CurrentCheck() {
  const die = useDiceStore()
  const fields = ['diceType', 'diceShape', ...DESIGN_FIELDS].map(k => [k, die[k]])
  return <PrintCheck dice={[Object.fromEntries(fields)]} quietWhenFine />
}

/** Says when numbers are smaller than their size setting, and why */
function ShrinkNote({ faceIndex }) {
  const state = useDiceStore()
  const { faceDescriptors } = describeDie(state)
  const scale = textScales(faceDescriptors, state.faces, state.loadedFonts)[faceIndex]
  if (!(scale < 0.995)) return null
  return <p className="quiet">Shown at {Math.round(scale * 100)}% of this size, to stay on the face{state.faces[faceIndex].border ? ' and clear of the border' : ''}.</p>
}

function OneFace({ faceIndex }) {
  const face = useDiceStore(s => s.faces[faceIndex])
  const setBorder = useDiceStore(s => s.setBorder)
  const matchOtherFaces = useDiceStore(s => s.matchOtherFaces)
  const [tab, setTab] = useState('text')
  return (
    <>
      <section className="panel-section">
        <div className="section-header">
          <h2 className="section-title">{face.texts[0]?.text ? `Face ${face.texts.map(t => t.text).join(', ')}` : 'This face'}</h2>
          {face.custom && <button className="btn-link" onClick={() => matchOtherFaces(faceIndex)}>Match other faces</button>}
        </div>
        <Segmented label="Add" value={tab} onChange={setTab}
          options={[{ value: 'text', label: 'Text' }, { value: 'svg', label: 'Artwork' }]} />
        {tab === 'text' ? <><TextTab faceIndex={faceIndex} /><ShrinkNote faceIndex={faceIndex} /></> : <SVGTab faceIndex={faceIndex} />}
      </section>
      <BorderSection faceIndex={faceIndex} onChange={change => setBorder(change, { faceIndex })} />
    </>
  )
}

function AllFaces() {
  const state = useDiceStore()
  const { faces, activeMember, styleAllFaces, setBorder, catchUpCustomFaces } = state
  const [scope, setScope] = useState(activeMember ? 'set' : 'die')
  const [includeCustom, setIncludeCustom] = useState(false)
  const wholeSet = scope === 'set'

  const include = () => {
    setIncludeCustom(true)
    catchUpCustomFaces({ wholeSet })
  }
  const changeScope = value => {
    setScope(value)
    setIncludeCustom(false) // ask again, as this may cover other faces
  }

  const custom = (wholeSet ? getSetDice(state) : [state]).flatMap(d => d.faces.filter(f => f.custom))
  const others = custom.length === 1 ? 'face' : 'faces'

  // Show the settings of a face that follows these controls
  const shown = Math.max(0, faces.findIndex(f => !f.custom && f.texts.length))
  const example = faces[shown].texts[0]
  const marks = new Set(faces.filter(f => !f.custom).flatMap(f => f.texts.map(t => t.decorator || 'none')))

  return (
    <>
      <section className="panel-section">
        <h2 className="section-title">All faces</h2>
        {activeMember && (
          <Segmented label="Change" value={scope} onChange={changeScope}
            options={[{ value: 'die', label: 'This die' }, { value: 'set', label: 'Whole set' }]} />
        )}
        {wholeSet && <p className="quiet">Size and mark change only this die. Everything else changes the whole set.</p>}
        {custom.length > 0 && (
          <div className="notice" role="status">
            <p>
              {includeCustom
                ? `Changes here also affect the ${custom.length} ${others} you edited yourself.`
                : `You edited ${custom.length} ${others} yourself, so changes here leave ${custom.length === 1 ? 'it' : 'them'} alone.`}
            </p>
            <button className="btn btn-small" onClick={includeCustom ? () => setIncludeCustom(false) : include}>
              {includeCustom ? `Leave ${custom.length === 1 ? 'it' : 'them'} alone` : `Change ${custom.length === 1 ? 'it' : 'them'} too`}
            </button>
          </div>
        )}
        {example && (
          <StyleFields onUpdate={updates => styleAllFaces(updates, { wholeSet, includeCustom })}
            value={{ ...example, mode: example.mode || 'cut', decorator: marks.size === 1 ? [...marks][0] : null }} />
        )}
        <ShrinkNote faceIndex={shown} />
      </section>
      <BorderSection faceIndex={shown} onChange={updates => setBorder(updates, { wholeSet, includeCustom })} />
    </>
  )
}
