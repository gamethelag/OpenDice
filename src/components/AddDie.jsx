import { COMMON_DICE, MORE_DICE } from '../geometry/dieInfo.js'
import { DieTile } from './DieTile.jsx'

/** Every type of die, to add one to a set */
export function AddDie({ about, onAdd }) {
  return (
    <div className="set-add">
      <p className="quiet">{about}</p>
      <div className="die-tiles">
        {[...COMMON_DICE, ...MORE_DICE].map(type => (
          <DieTile key={type} diceType={type} label={type.toUpperCase()} selected={false} onClick={() => onAdd(type)} />
        ))}
      </div>
    </div>
  )
}
