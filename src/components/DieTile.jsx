import { dieDrawing } from '../geometry/dieInfo.js'

/** Line drawing of a die's real shape */
export function DieDrawing({ diceType, diceShape = null }) {
  return (
    <svg className="die-drawing" viewBox="-1 -1 2 2" aria-hidden="true">
      {dieDrawing(diceType, diceShape).map((points, i) => <polygon key={i} points={points} />)}
    </svg>
  )
}

/** A choice of die */
export function DieTile({ diceType, diceShape = null, label, selected, onClick }) {
  return (
    <button className={`die-tile${selected ? ' selected' : ''}`} aria-pressed={selected} onClick={onClick}>
      <DieDrawing diceType={diceType} diceShape={diceShape} />
      <span>{label}</span>
    </button>
  )
}
