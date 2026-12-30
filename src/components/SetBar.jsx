import { useState } from 'react'
import { useDiceStore } from '../state/useDiceStore.js'
import { setTitle } from '../state/setDice.js'
import { COMMON_DICE, MORE_DICE } from '../geometry/dieInfo.js'
import { DieTile } from './DieTile.jsx'

/** The dice in the set being made, or a way to start one from a single die */
export function SetBar({ onStep }) {
  const { dieSet, activeMember, openSetMember, addSingleToSet, addDieToSet, openStart } = useDiceStore()
  const [adding, setAdding] = useState(false)

  if (!activeMember) {
    return (
      <div className="set-offer">
        <span>Single die</span>
        {dieSet
          ? <button className="btn btn-small" onClick={() => openSetMember(dieSet.members[0].id)}>Go to your set</button>
          : <button className="btn btn-small" onClick={openStart}>Make a set</button>}
        <button className="btn btn-small" onClick={addSingleToSet}
          title={dieSet ? 'Put this die in your set, as it is now' : 'Start a set with this die, then add more'}>Add to set</button>
      </div>
    )
  }

  const add = type => {
    addDieToSet(type)
    setAdding(false)
    onStep('die') // where its shape and size are chosen
  }
  const tiles = dieSet.members.length + 1
  return (
    <>
      <div className="set-bar" role="group" aria-label={`Dice in your ${setTitle(dieSet.name)}`}
        style={{ gridTemplateColumns: `repeat(${Math.max(4, Math.min(8, tiles))}, minmax(0, 1fr))` }}>
        {dieSet.members.map(m => (
          <DieTile key={m.id} diceType={m.diceType} diceShape={m.diceShape} label={m.diceType.toUpperCase()}
            selected={m.id === activeMember} onClick={() => openSetMember(m.id)} />
        ))}
        <button className="die-tile add-tile" aria-expanded={adding} aria-label={adding ? 'Close' : 'Add a die to this set'}
          onClick={() => setAdding(!adding)}>
          <span className="add-sign" aria-hidden="true">{adding ? '×' : '+'}</span>
          <span>{adding ? 'Close' : 'Add'}</span>
        </button>
      </div>
      {adding && (
        <div className="set-add">
          <p className="quiet">Choose a die to add. It takes on the style of the die you're looking at.</p>
          <div className="die-tiles">
            {[...COMMON_DICE, ...MORE_DICE].map(type => (
              <DieTile key={type} diceType={type} label={type.toUpperCase()} selected={false} onClick={() => add(type)} />
            ))}
          </div>
        </div>
      )}
    </>
  )
}
