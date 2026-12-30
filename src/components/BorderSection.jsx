import { useMemo } from 'react'
import { useDiceStore } from '../state/useDiceStore.js'
import { describeDie } from '../modeling/buildDie.js'
import { BORDER_STYLES, borderStrips, defaultBorder, faceOutline, isOrnate, stripLoops } from '../geometry/faceBorders.js'
import { Segmented } from './Segmented.jsx'
import { RangeRow } from './RangeRow.jsx'
import { FineTune } from './FineTune.jsx'

const path = loops => loops.map(loop => `M${loop.map(([u, v]) => `${u.toFixed(2)},${(-v).toFixed(2)}`).join('L')}Z`).join('')

/** The real face, with the border drawn on it */
function FacePreview({ face, border }) {
  const outline = faceOutline(face)
  const us = outline.map(p => p[0]), vs = outline.map(p => -p[1])
  const x = Math.min(...us), y = Math.min(...vs)
  return (
    <svg viewBox={`${x} ${y} ${Math.max(...us) - x} ${Math.max(...vs) - y}`} aria-hidden="true">
      <path className="face-shape" d={path([outline])} />
      {border && <path className="face-border" d={path(borderStrips(face, border).flatMap(stripLoops))} />}
    </svg>
  )
}

export function BorderSection({ faceIndex, onChange: change }) {
  const { diceType, diceShape, sizeInMM, secondSize, d2Sides, d2Height, d8Height, d10Radius, rounding, faces } = useDiceStore()
  const face = useMemo(
    () => describeDie({ diceType, diceShape, sizeInMM, secondSize, d2Sides, d2Height, d8Height, d10Radius, rounding }).faceDescriptors[faceIndex],
    [diceType, diceShape, sizeInMM, secondSize, d2Sides, d2Height, d8Height, d10Radius, rounding, faceIndex])
  const border = faces[faceIndex]?.border ?? null

  return (
    <section className="panel-section">
      <h2 className="section-title">Border</h2>
      <div className="die-tiles shape-tiles border-tiles">
        {[{ id: null, name: 'None' }, ...BORDER_STYLES].map(({ id, name }) => (
          <button key={name} className={`die-tile${(border?.style ?? null) === id ? ' selected' : ''}`}
            aria-pressed={(border?.style ?? null) === id} onClick={() => change({ style: id })}>
            <FacePreview face={face} border={id && (border?.style === id ? border : defaultBorder(face, id))} />
            <span>{name}</span>
          </button>
        ))}
      </div>
      {border && (
        <>
          <p className="quiet">
            {borderStrips(face, border).length
              ? 'Numbers shrink if they need to, so they stay clear of the border.'
              : 'This border is too big for the face. Make its width or the gap at the edge smaller.'}
          </p>
          <Segmented label="Finish" value={border.mode} onChange={mode => change({ mode })}
            options={[{ value: 'cut', label: 'Engraved' }, { value: 'emboss', label: 'Raised' }]} />
          <FineTune>
            <RangeRow label="Gap at the edge" unit="mm" min={0.5} max={3} step={0.05} value={border.inset} onChange={inset => change({ inset })} />
            <RangeRow label={isOrnate(border.style) ? 'Pattern width' : 'Line width'} unit="mm" min={isOrnate(border.style) ? 0.8 : 0.3} max={isOrnate(border.style) ? 4 : 1.5} step={0.05} value={border.width} onChange={width => change({ width })} />
            <RangeRow label="Depth" unit="mm" min={0.2} max={0.8} step={0.05} value={border.depth} onChange={depth => change({ depth })} />
          </FineTune>
        </>
      )}
    </section>
  )
}
