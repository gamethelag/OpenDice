import { useState } from 'react'
import { useDiceStore } from '../state/useDiceStore.js'
import { setTitle } from '../state/setDice.js'
import { RangeRow } from './RangeRow.jsx'
import { Segmented } from './Segmented.jsx'
import { DieTile } from './DieTile.jsx'
import { FineTune } from './FineTune.jsx'
import { COMMON_DICE, MORE_DICE, volumeMl } from '../geometry/dieInfo.js'
import { roundingLimit } from '../modeling/buildDie.js'
import { DIE_SHAPES, getShape } from '../geometry/dieShapes.js'
import { SIZE_EDGE_FACTOR, SIZE_HEIGHT_FACTOR } from '../geometry/D20Geometry.js'
import { D2_DEFAULT_SIDES, D2_DEFAULT_HEIGHT } from '../geometry/D2Geometry.js'
import { D4_HEIGHT_FACTOR } from '../geometry/D4Geometry.js'
import { A_FRAC, R_FRAC } from '../geometry/D10Geometry.js'

export function DieStep() {
  const die = useDiceStore()
  const { diceType, diceShape, sizeInMM, dieColor, engraveColor, setDiceType, setDiceShape, setDieColor, setEngraveColor, dieSet, activeMember, openStart, removeFromSet } = die
  const [moreOpen, setMoreOpen] = useState(false)
  const shapes = DIE_SHAPES[diceType]
  const isUnusual = MORE_DICE.includes(diceType)

  const pick = type => { setDiceType(type); setMoreOpen(false) }

  return (
    <>
      {activeMember ? (
        <div className="section-header">
          <h2 className="section-title">{setTitle(dieSet.name)}</h2>
          <button className="btn-link" onClick={openStart}>Make something else</button>
        </div>
      ) : (
      <section className="panel-section">
        <h2 className="section-title">Choose a die</h2>
        <div className="die-tiles">
          {COMMON_DICE.map(type => (
            <DieTile key={type} diceType={type} label={type.toUpperCase()} selected={type === diceType} onClick={() => pick(type)} />
          ))}
          <button className={`die-tile more-tile${isUnusual ? ' selected' : ''}`} aria-expanded={moreOpen}
            onClick={() => setMoreOpen(o => !o)}>
            <strong>{isUnusual ? diceType.toUpperCase() : `+${MORE_DICE.length}`}</strong>
            <span>{moreOpen ? 'Close' : isUnusual ? 'Change' : 'More dice'}</span>
          </button>
        </div>
        {moreOpen && (
          <div className="die-tiles more-dice">
            {MORE_DICE.map(type => (
              <DieTile key={type} diceType={type} label={type.toUpperCase()} selected={type === diceType} onClick={() => pick(type)} />
            ))}
          </div>
        )}
      </section>
      )}

      {shapes.length > 1 && (
        <section className="panel-section">
          <h2 className="section-title">{activeMember ? `${diceType.toUpperCase()} shape` : 'Shape'}</h2>
          <div className="die-tiles shape-tiles">
            {shapes.map((s, i) => (
              <DieTile key={s.id} diceType={diceType} diceShape={i ? s.id : null} label={s.name}
                selected={(diceShape ?? shapes[0].id) === s.id} onClick={() => setDiceShape(i ? s.id : null)} />
            ))}
          </div>
        </section>
      )}

      <section className="panel-section">
        <h2 className="section-title">Size</h2>
        <SizeControls />
        <p className="quiet">{volumeMl(die).toFixed(2)} ml of material for {sizeInMM} mm</p>
      </section>

      <RoundingControls />
      <PositionControls />

      {activeMember && dieSet.members.length > 1 && (
        <button className="btn-link" onClick={() => {
          if (window.confirm(`Remove this ${diceType.toUpperCase()} from your set? Its design will be lost.`)) removeFromSet(activeMember)
        }}>Remove this die from the set</button>
      )}

      <FineTune label="Preview colours">
        <label className="color-row">Die <input type="color" value={dieColor} onChange={e => setDieColor(e.target.value)} /></label>
        <label className="color-row">Engraving <input type="color" value={engraveColor} onChange={e => setEngraveColor(e.target.value)} /></label>
      </FineTune>
    </>
  )
}

function RoundingControls() {
  const die = useDiceStore()
  const { rounding, setRounding, setRoundingAmount } = die
  const most = rounding && roundingLimit(die, rounding.style)
  return (
    <section className="panel-section">
      <h2 className="section-title">Edges</h2>
      <Segmented label="Finish" value={rounding?.style ?? null} onChange={setRounding}
        options={[{ value: null, label: 'Sharp' }, { value: 'corners', label: 'Round corners' }, { value: 'edges', label: 'Round all' }]} />
      {rounding && (
        <RangeRow label={rounding.style === 'edges' ? 'Curve radius' : 'Trimmed off corners'} unit="mm" min={0.1} max={most} step={0.1}
          value={Math.min(rounding.amount, most)} onChange={v => setRoundingAmount(+v)} />
      )}
    </section>
  )
}

const NO_TILT = [0, 0, 0]
function PositionControls() {
  const { pose, setStand, setTilt, straighten, pickingLowest, setPickingLowest } = useDiceStore()
  const tilt = pose?.tilt ?? NO_TILT
  const stands = [{ value: 'point', label: 'Point' }, { value: 'edge', label: 'Edge' }, { value: 'face', label: 'Face' }]
  return (
    <section className="panel-section">
      <h2 className="section-title">Print position</h2>
      <Segmented label="Stand on" value={pose?.stand ?? 'point'} onChange={setStand} options={stands} />
      <div>
        <button className={`btn btn-small${pickingLowest ? ' active' : ''}`} aria-pressed={pickingLowest}
          onClick={() => setPickingLowest(!pickingLowest)}>
          {pickingLowest ? 'Cancel' : 'Pick on the die'}
        </button>
      </div>
      {pickingLowest && <p className="pin-hint">Click the face, edge or corner that should be lowest. Drag to turn the view.</p>}
      <FineTune label="Turn it yourself">
        {['Tip forwards', 'Tip sideways', 'Turn round'].map((label, axis) => (
          <RangeRow key={label} label={label} unit="°" min={-180} max={180} step={1}
            value={tilt[axis]} onChange={v => setTilt(axis, +v)} />
        ))}
        {pose && tilt.some(Boolean) && <button className="btn-link" onClick={straighten}>Straighten</button>}
      </FineTune>
    </section>
  )
}

function SizeControls() {
  const {
    diceType, diceShape, sizeInMM, secondSize, d2Sides, d2Height, d8Height, d10Radius,
    setSize, setSecondSize, setD2Sides, setD2Height, setD8Height, setD10Radius,
  } = useDiceStore()
  const shape = getShape(diceType, diceShape)
  const d8HeightDisplay = +(d8Height ?? sizeInMM * Math.SQRT2).toFixed(2)
  const _R10 = sizeInMM / 2
  const _r10 = d10Radius != null ? d10Radius : R_FRAC * _R10
  const d10RadiusDisplay = +_r10.toFixed(2)
  const cos36 = Math.cos(Math.PI / 5)
  const d10LongEdge  = +(Math.sqrt(_r10 * _r10 + _R10 * _R10 * (1 - A_FRAC) ** 2)).toFixed(2)
  const d10ShortEdge = +(Math.sqrt(_r10 * _r10 * 2 * (1 - cos36) + 4 * A_FRAC * A_FRAC * _R10 * _R10)).toFixed(2)
  const d2SidesDisplay  = d2Sides  ?? D2_DEFAULT_SIDES
  const d2HeightDisplay = +(d2Height ?? D2_DEFAULT_HEIGHT).toFixed(2)

  return (
    <>
      {shape ? (
        <>
          <RangeRow label={shape.size.label} unit="mm" min={shape.size.min} max={shape.size.max} step={0.5}
            value={sizeInMM} onChange={v => setSize(+v)} />
          {shape.second && (
            <RangeRow label={shape.second.label} unit={shape.second.unit ?? 'mm'}
              min={shape.second.min} max={shape.second.max} step={0.5}
              value={secondSize ?? shape.second.initial} onChange={v => setSecondSize(+v)} />
          )}
        </>
      ) : diceType === 'd2' ? (
        <>
          <RangeRow label="Diameter" unit="mm" min={10} max={60} step={0.5}
            value={sizeInMM} onChange={v => setSize(+v)} />
          <RangeRow label="Thickness" unit="mm" min={1} max={20} step={0.5}
            value={d2HeightDisplay}
            onChange={v => setD2Height(+v)} />
          <RangeRow label="Sides" unit="" min={3} max={32} step={1}
            value={d2SidesDisplay}
            onChange={v => setD2Sides(Math.round(+v))} />
        </>
      ) : diceType === 'd4' ? (
        <>
          <RangeRow label="Edge length" unit="mm" min={10} max={50} step={0.5}
            value={sizeInMM} onChange={v => setSize(+v)} />
          <RangeRow label="Height" unit="mm"
            min={+(10 * D4_HEIGHT_FACTOR).toFixed(2)} max={+(50 * D4_HEIGHT_FACTOR).toFixed(2)} step={0.1}
            value={+(sizeInMM * D4_HEIGHT_FACTOR).toFixed(3)}
            onChange={v => setSize(+(v / D4_HEIGHT_FACTOR).toFixed(2))} />
        </>
      ) : diceType === 'd20' ? (
        <>
          <RangeRow label="Point-to-point" unit="mm" min={10} max={50} step={0.5}
            value={sizeInMM} onChange={v => setSize(+v)} />
          <RangeRow label="Edge length" unit="mm"
            min={+(10 * SIZE_EDGE_FACTOR).toFixed(2)} max={+(50 * SIZE_EDGE_FACTOR).toFixed(2)} step={0.1}
            value={+(sizeInMM * SIZE_EDGE_FACTOR).toFixed(3)}
            onChange={v => setSize(+(v / SIZE_EDGE_FACTOR).toFixed(2))} />
          <RangeRow label="Face height" unit="mm"
            min={+(10 * SIZE_HEIGHT_FACTOR).toFixed(2)} max={+(50 * SIZE_HEIGHT_FACTOR).toFixed(2)} step={0.1}
            value={+(sizeInMM * SIZE_HEIGHT_FACTOR).toFixed(3)}
            onChange={v => setSize(+(v / SIZE_HEIGHT_FACTOR).toFixed(2))} />
        </>
      ) : (diceType === 'd10' || diceType === 'd%') ? (
        <>
          <RangeRow label="Height" unit="mm" min={10} max={50} step={0.5}
            value={sizeInMM} onChange={v => setSize(+v)} />
          <RangeRow label="Ring radius" unit="mm" min={2} max={25} step={0.1}
            value={d10RadiusDisplay}
            onChange={v => setD10Radius(+v)} />
          <RangeRow label="Long edge" unit="mm" min={2} max={35} step={0.1}
            value={d10LongEdge}
            onChange={v => {
              const minLE = _R10 * (1 - A_FRAC)
              const inner = v * v - minLE * minLE
              if (inner > 0) setD10Radius(+Math.sqrt(inner).toFixed(2))
            }} />
          <RangeRow label="Short edge" unit="mm" min={1} max={20} step={0.1}
            value={d10ShortEdge}
            onChange={v => {
              const minSE2 = 4 * A_FRAC * A_FRAC * _R10 * _R10
              const inner = (v * v - minSE2) / (2 * (1 - cos36))
              if (inner > 0) setD10Radius(+Math.sqrt(inner).toFixed(2))
            }} />
        </>
      ) : diceType === 'd12' ? (
        <RangeRow label="Point-to-point" unit="mm" min={10} max={50} step={0.5}
          value={sizeInMM} onChange={v => setSize(+v)} />
      ) : diceType === 'd8' ? (
        <>
          <RangeRow label="Base edge" unit="mm" min={10} max={50} step={0.5}
            value={sizeInMM} onChange={v => setSize(+v)} />
          <RangeRow label="Height" unit="mm" min={10} max={60} step={0.5}
            value={d8HeightDisplay}
            onChange={v => setD8Height(+v)} />
        </>
      ) : (
        <>
          <RangeRow label="Edge length" unit="mm" min={10} max={50} step={0.5}
            value={sizeInMM} onChange={v => setSize(+v)} />
          {[['Face diagonal', Math.SQRT2], ['Point-to-point', Math.sqrt(3)]].map(([label, factor]) => (
            <RangeRow key={label} label={label} unit="mm" min={+(10 * factor).toFixed(2)} max={+(50 * factor).toFixed(2)} step={0.1}
              value={+(sizeInMM * factor).toFixed(2)} onChange={v => setSize(+(v / factor).toFixed(3))} />
          ))}
        </>
      )}
    </>
  )
}
