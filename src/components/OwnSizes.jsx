import { useState } from 'react'
import { useDiceStore } from '../state/useDiceStore.js'
import { dieName } from '../geometry/dieInfo.js'
import { CommitNumberInput } from './RangeRow.jsx'
import { AddDie } from './AddDie.jsx'

/** Real dice, for a case or a mold, and their measurements. naturals: the height and width each would have as designed (mm) */
export function OwnSizes({ dice, naturals }) {
  const { caseSettings: { ownSizes }, setCaseSetting, addDieToSet, removeFromSet } = useDiceStore()
  const [adding, setAdding] = useState(false)
  const change = (id, now, key, value) => setCaseSetting('ownSizes', { ...ownSizes, [id]: { ...now, [key]: value } })
  return (
    <section className="panel-section">
      <h2 className="section-title">Your dice</h2>
      <p className="quiet">
        Measure each die in mm with its highest number on top: how tall it stands, and its widest point seen from above.
      </p>
      <div className="own-sizes">
        <span /><span className="field-label" aria-hidden="true">Tall</span><span className="field-label" aria-hidden="true">Widest</span><span />
        {dice.map((d, i) => {
          const { height, width } = naturals[i]
          const now = { height: +height.toFixed(1), width: +width.toFixed(1), ...ownSizes[d.id] }
          return [
            <span key={`${d.id}-name`}>{dieName(d)}</span>,
            <CommitNumberInput key={`${d.id}-tall`} label={`${dieName(d)}, how tall (mm)`} min={5} max={80} step={0.1} value={now.height} onChange={v => change(d.id, now, 'height', v)} />,
            <CommitNumberInput key={`${d.id}-wide`} label={`${dieName(d)}, widest point (mm)`} min={5} max={80} step={0.1} value={now.width} onChange={v => change(d.id, now, 'width', v)} />,
            <button key={`${d.id}-remove`} className="btn-library-delete" disabled={dice.length === 1} title={`Remove ${dieName(d)}`} aria-label={`Remove ${dieName(d)}`} onClick={() => removeFromSet(d.id)}>×</button>,
          ]
        })}
      </div>
      <button className="btn" aria-expanded={adding} onClick={() => setAdding(!adding)}>{adding ? 'Close' : 'Add a die'}</button>
      {adding && <AddDie about="Choose a die to add." onAdd={type => { addDieToSet(type); setAdding(false) }} />}
    </section>
  )
}
