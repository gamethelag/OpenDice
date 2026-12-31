import { useState } from 'react'
import { COMMON_DICE, MORE_DICE, dieName } from '../geometry/dieInfo.js'
import { DICE_SETS } from '../geometry/diceSets.js'
import { DIE_SHAPES } from '../geometry/dieShapes.js'
import { DieDrawing, DieTile } from './DieTile.jsx'
import { FineTune } from './FineTune.jsx'

/** Build a set from any mix of dice and styles, or choose the real dice that need a case */
export function CustomSet({ owned = false, onCreate, onBack }) {
  const [dice, setDice] = useState([]) // [type, shape], as in DICE_SETS
  const add = more => setDice(list => [...list, ...more])
  const remove = index => setDice(list => list.filter((_, i) => i !== index))
  const count = (type, shape) => dice.filter(([t, s]) => t === type && s === shape).length

  const row = type => (
    <div key={type} className="custom-row">
      <strong>{type.toUpperCase()}</strong>
      <div className="custom-styles">
        {DIE_SHAPES[type].map((s, i) => {
          const shape = i ? s.id : null
          const n = count(type, shape)
          return (
            <DieTile key={s.id} diceType={type} diceShape={shape} selected={n > 0}
              label={n > 1 ? `${s.name} × ${n}` : s.name} onClick={() => add([[type, shape]])} />
          )
        })}
      </div>
    </div>
  )

  return (
    <main className="start">
      <div className="start-inner">
        <div>
          <h2 className="start-title">{owned ? 'Which dice do you have?' : 'Custom set'}</h2>
          <p className="start-about">
            {owned ? 'Click the shape closest to each die, or again for another the same. You enter their sizes next.' : 'Click a die to add it. Click it again to add another.'}
          </p>
        </div>
        <div className="button-pair custom-fill">
          <span className="field-label">Add a whole set</span>
          {DICE_SETS.filter(s => s.id !== 'advantage').map(s => (
            <button key={s.id} className="btn btn-small" onClick={() => add(s.dice)}>{s.name}</button>
          ))}
        </div>
        <div className="custom-rows">{COMMON_DICE.map(row)}</div>
        <FineTune label="More dice"><div className="custom-rows">{MORE_DICE.map(row)}</div></FineTune>
      </div>

      <div className="custom-tray">
        <div className="custom-tray-inner">
          <button className="btn" onClick={onBack}>Back</button>
          <div className="custom-chosen" role="group" aria-label={owned ? 'Dice for your case' : 'Dice in your set'}>
            {dice.length === 0 && <span className="quiet">Your dice will appear here</span>}
            {dice.map(([type, shape], i) => {
              const name = dieName({ diceType: type, diceShape: shape })
              return (
                <button key={i} className="custom-chip" title={`Remove ${name}`} aria-label={`Remove ${name}`} onClick={() => remove(i)}>
                  <DieDrawing diceType={type} diceShape={shape} />
                  <span>{type.toUpperCase()}</span>
                </button>
              )
            })}
          </div>
          {dice.length > 0 && <button className="btn-link" onClick={() => setDice([])}>Clear</button>}
          <button className="btn btn-primary" disabled={!dice.length} onClick={() => onCreate({ name: owned ? 'My dice' : 'Custom', dice, owned })}>
            {owned ? 'Next: their sizes' : dice.length === 0 ? 'Create set' : `Create set of ${dice.length}`}
          </button>
        </div>
      </div>
    </main>
  )
}
