import { useState } from 'react'
import { useDiceStore } from '../state/useDiceStore.js'
import { resinFor } from '../modeling/resinUse.js'
import { CommitNumberInput } from './RangeRow.jsx'

/** How much resin the dice take, supports included, and what it costs. dice: as from getSetDice */
export function ResinUse({ dice, disabled }) {
  const { loadedFonts, supportsEnabled, supportSettings, printer, setPrinter } = useDiceStore()
  const design = JSON.stringify([dice, supportsEnabled, supportSettings])
  const [result, setResult] = useState(null) // { design, die, supports }, for the design it was worked out for
  const [progress, setProgress] = useState(null)
  const current = result?.design === design ? result : null

  const work = async () => {
    let die = 0, supports = 0
    try {
      for (const [i, d] of dice.entries()) {
        setProgress(dice.length > 1 ? `Measuring ${i + 1} of ${dice.length}…` : 'Measuring…')
        await new Promise(r => setTimeout(r, 30)) // building blocks the page, so show progress first
        const used = resinFor({ die: d, faces: d.faces, loadedFonts, supportsEnabled, supportSettings, pinLocations: d.pinLocations ?? [] })
        die += used.die
        supports += used.supports
      }
      setResult({ design, die, supports })
    } catch (e) {
      console.error('Measuring failed:', e)
      setResult({ design, failed: true })
    } finally {
      setProgress(null)
    }
  }

  const total = current && current.die + current.supports
  return (
    <section className="panel-section">
      <h2 className="section-title">Resin and cost</h2>
      <div className="field-row">
        <span className="field-label">Resin price, per litre</span>
        <span className="price">
          <select aria-label="Currency" value={printer.currency} onChange={e => setPrinter({ currency: e.target.value })}>
            {['£', '$', '€'].map(c => <option key={c}>{c}</option>)}
          </select>
          <CommitNumberInput label="Resin price, per litre" min={0} max={1000} step={1} value={printer.resinPrice} onChange={resinPrice => setPrinter({ resinPrice })} />
        </span>
      </div>
      {current && !current.failed ? (
        <dl className="summary">
          <dt>{dice.length > 1 ? 'Dice' : 'Die'}</dt><dd>{current.die.toFixed(1)} ml</dd>
          <dt>Supports</dt><dd>{current.supports.toFixed(1)} ml</dd>
          <dt>Total</dt><dd>about {total.toFixed(1)} ml, {printer.currency}{(total / 1000 * printer.resinPrice).toFixed(2)}</dd>
        </dl>
      ) : (
        <button className="btn btn-large" onClick={work} disabled={disabled || Boolean(progress)}>{progress ?? 'Work it out'}</button>
      )}
      <p className={`quiet${current?.failed ? ' status-error' : ''}`}>
        {current?.failed ? 'This could not be measured.' : 'Failed prints and resin lost in washing are extra.'}
      </p>
    </section>
  )
}
