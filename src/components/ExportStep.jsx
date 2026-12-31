import { useState } from 'react'
import { useDiceStore } from '../state/useDiceStore.js'
import { getSetDice, suggestSetName } from '../state/setDice.js'
import { RangeRow } from './RangeRow.jsx'
import { PlateFields } from './PlateFields.jsx'
import { PrintCheck } from './PrintCheck.jsx'
import { ResinUse } from './ResinUse.jsx'
import { FineTune } from './FineTune.jsx'
import { deepestEngraving } from '../modeling/engraving.js'
import { dieName, fileNameFor, volumeMl } from '../geometry/dieInfo.js'

export function ExportStep({ die, onExport, onExportSet, onSave, onSaveSet, isBuilding, isExporting, exportResult }) {
  const state = useDiceStore()
  const { supportsEnabled, supportSettings: { fins, columns, placed, base } } = state
  const setDice = getSetDice(state)
  const placedCount = (setDice ?? [state]).flatMap(d => d.pinLocations ?? []).filter(p => !p.removed).length
  const suggested = fileNameFor(die)
  const [typedName, setTypedName] = useState(null)
  const [saved, setSaved] = useState(false)
  const [typedSetName, setTypedSetName] = useState(null)
  const suggestedSetName = setDice && suggestSetName(state.dieSet, setDice, state.loadedFonts)
  const setName = typedSetName?.trim() || suggestedSetName
  const alreadySaved = state.diceLibrary.some(e => e.id === state.dieSet?.savedId)
  const fileName = (typedName ?? suggested).trim().replace(/[\\/:*?"<>|]/g, '-') || suggested

  const setFile = setName?.replace(/[\\/:*?"<>|]/g, '-')
  const single = [{ ...die, faces: state.faces, pinLocations: state.pinLocations }]

  const parts = [fins.enabled && 'fins', columns.enabled && 'columns', placed.enabled && placedCount > 0 && 'manually placed columns'].filter(Boolean)
  const supports = !supportsEnabled || !parts.length ? 'None'
    : `${parts.join(', ').replace(/, ([^,]*)$/, ' and $1')}${base.raft ? ', on a raft' : ''}`
  const save = action => { action(); setSaved(true); setTimeout(() => setSaved(false), 2500) }
  const busy = isBuilding || isExporting

  return (
    <>
      {setDice && (
        <section className="panel-section">
          <h2 className="section-title">The whole set</h2>
          <dl className="summary">
            <dt>Dice</dt><dd>{setDice.length}</dd>
            <dt>Volume, without supports</dt><dd>{setDice.reduce((sum, d) => sum + volumeMl(d), 0).toFixed(1)} ml</dd>
            <dt>Supports</dt><dd className="sentence">{supports}</dd>
          </dl>
          <PrintCheck dice={setDice} />
          <button className="btn btn-primary btn-large" onClick={() => onExportSet(false, setFile)} disabled={busy}>
            {isExporting ? 'Exporting…' : `Export all ${setDice.length} dice`}
          </button>
          <PlateFields />
          <label className="field-label" htmlFor="set-name">Set name</label>
          <input id="set-name" className="text-input" value={typedSetName ?? suggestedSetName} onChange={e => setTypedSetName(e.target.value)} />
          <button className="btn btn-large" onClick={() => save(() => onSaveSet(setName))}>
            {saved ? 'Saved to My dice' : alreadySaved ? 'Save changes to My dice' : 'Save the set to My dice'}
          </button>
          {alreadySaved && !saved && (
            <button className="btn-link" onClick={() => save(() => onSaveSet(setName, { asNew: true }))}>Save as a separate set</button>
          )}
        </section>
      )}

      <section className="panel-section">
        <h2 className="section-title">{setDice ? 'Only this die' : 'Ready to print'}</h2>
        <dl className="summary">
          <dt>Die</dt><dd>{dieName(die)}</dd>
          <dt>Size</dt><dd>{die.sizeInMM} mm</dd>
          <dt>Volume, without supports</dt><dd>{volumeMl(die).toFixed(2)} ml</dd>
          {!setDice && <><dt>Supports</dt><dd className="sentence">{supports}</dd></>}
        </dl>
        {!setDice && <PrintCheck dice={single} />}
        <label className="field-label" htmlFor="file-name">File name</label>
        <div className="file-name">
          <input id="file-name" className="text-input" value={typedName ?? suggested} onChange={e => setTypedName(e.target.value)} />
          <span>.stl</span>
        </div>
        <button className={`btn btn-large${setDice ? '' : ' btn-primary'}`} onClick={() => onExport(`${fileName}.stl`)} disabled={busy}>
          {isExporting ? 'Exporting…' : 'Export STL'}
        </button>
        {!setDice && (
          <button className="btn btn-large" disabled={isBuilding} onClick={() => save(onSave)}>
            {saved ? 'Saved to My dice' : 'Save to My dice'}
          </button>
        )}
      </section>
      <ResinUse dice={setDice ?? single} disabled={busy} />

      <section className="panel-section">
        <h2 className="section-title">{setDice ? 'Matching blanks' : 'Matching blank'}</h2>
        <p className="quiet">
          A smaller, plain die to cast inside the finished one. Each face sits further in than the engraving by the extra below.
        </p>
        <RangeRow label="Extra beyond the engraving" unit="mm" min={0} max={2} step={0.1}
          value={state.blankExtra} onChange={v => state.setBlankExtra(+v)} />
        <dl className="summary">
          <dt>Faces moved in</dt><dd>{(deepestEngraving(state.faces) + state.blankExtra).toFixed(1)} mm</dd>
        </dl>
        <button className="btn btn-large" onClick={() => onExport(`${fileName}-blank.stl`, true)} disabled={busy}>
          {setDice ? "Export this die's blank" : 'Export blank'}
        </button>
        {setDice && (
          <button className="btn btn-large" onClick={() => onExportSet(true, setFile)} disabled={busy}>Export all {setDice.length} blanks</button>
        )}
      </section>

      <section className="panel-section">
        <FineTune label="Advanced">
          <RangeRow label="Z stretch compensation" unit="%" min={0} max={5} step={0.05}
            value={state.zStretch} onChange={v => state.setZStretch(+v)} />
          <p className="quiet">
            If prints come out slightly too tall, enter by how much. For 20.1 mm instead of 20 mm, that is 0.5%. Dice, blanks and their supports are made shorter to match.
          </p>
        </FineTune>
      </section>
      <p className={`status${exportResult?.error ? ' status-error' : ''}`} role="status">{exportResult?.message}</p>
    </>
  )
}
