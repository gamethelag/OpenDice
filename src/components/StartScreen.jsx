import { useState } from 'react'
import { useDiceStore } from '../state/useDiceStore.js'
import { setLabel } from '../state/setDice.js'
import { DICE_SETS } from '../geometry/diceSets.js'
import { DieDrawing } from './DieTile.jsx'
import { CustomSet } from './CustomSet.jsx'

const OWN_EXAMPLE = [['d6', null], ['d10', null], ['d20', null]]
const CUSTOM_EXAMPLE = [['d6', 'crystal'], ['d12', 'rhombic'], ['d10', 'stretched'], ['d20', null]]

/** Make a whole set, ready-made or custom */
export function StartScreen({ onStep }) {
  const dieSet = useDiceStore(s => s.dieSet)
  const createSet = useDiceStore(s => s.createSet)
  const openSingleDie = useDiceStore(s => s.openSingleDie)
  const openSetMember = useDiceStore(s => s.openSetMember)

  const [choosing, setChoosing] = useState(null) // 'custom', or 'case' or 'mold' for dice they already have

  const pick = set => {
    if (dieSet && !window.confirm(`Replace your ${setLabel(dieSet)}? Changes you haven't saved${dieSet.owned ? '' : ' to My dice'} will be lost.`)) return
    createSet(set)
    if (set.owned) onStep(choosing)
  }

  if (choosing) return <CustomSet key={choosing} owned={choosing !== 'custom'} onCreate={pick} onBack={() => setChoosing(null)} />

  return (
    <main className="start">
      <div className="start-inner">
        <h2 className="start-title">Make a set</h2>
        {dieSet && (
          <button className="btn btn-primary btn-large" onClick={() => openSetMember(dieSet.members[0].id)}>
            Go back to your {setLabel(dieSet)}
          </button>
        )}
        <div className="start-sets">
          {DICE_SETS.map(set => (
            <button key={set.id} className="start-set" onClick={() => pick(set)}>
              <span className="start-set-text">
                <strong>{set.name}</strong>
                <span>{set.about}</span>
              </span>
              <span className="start-lineup">
                {set.dice.map(([type, shape], i) => <DieDrawing key={i} diceType={type} diceShape={shape} />)}
              </span>
            </button>
          ))}
          <button className="start-set" onClick={() => setChoosing('custom')}>
            <span className="start-set-text">
              <strong>Custom</strong>
              <span>Choose your own dice and mix their styles.</span>
            </span>
            <span className="start-lineup">
              {CUSTOM_EXAMPLE.map(([type, shape]) => <DieDrawing key={type} diceType={type} diceShape={shape} />)}
            </span>
          </button>
        </div>
        <h2 className="start-title start-title-small">Already have your dice?</h2>
        <div className="start-sets">
          <button className="start-set" onClick={() => setChoosing('case')}>
            <span className="start-set-text">
              <strong>Case for your own dice</strong>
              <span>Choose the dice you have, enter their sizes and print a case that fits them.</span>
            </span>
            <span className="start-lineup">
              {OWN_EXAMPLE.map(([type, shape]) => <DieDrawing key={type} diceType={type} diceShape={shape} />)}
            </span>
          </button>
          <button className="start-set" onClick={() => setChoosing('mold')}>
            <span className="start-set-text">
              <strong>Cap mold for your own masters</strong>
              <span>Print the parts for pouring a two-part silicone mold, and see how much silicone to mix.</span>
            </span>
            <span className="start-lineup">
              {OWN_EXAMPLE.map(([type, shape]) => <DieDrawing key={type} diceType={type} diceShape={shape} />)}
            </span>
          </button>
        </div>
        <button className="btn btn-large start-single" onClick={openSingleDie}>Make a single die instead</button>
      </div>
    </main>
  )
}
