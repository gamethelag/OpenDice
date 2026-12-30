import { useDiceStore } from '../state/useDiceStore.js'
import { RangeRow } from './RangeRow.jsx'
import { Segmented } from './Segmented.jsx'

// Rounded down from each printer's published build area (mm)
const PLATES = [
  { name: 'Elegoo Mars 5 Ultra', width: 153, depth: 77 },
  { name: 'Elegoo Saturn 4 Ultra', width: 218, depth: 122 },
  { name: 'Elegoo Jupiter 2', width: 302, depth: 161 },
]

/** Whether a set downloads as one plate, and how big the plate is */
export function PlateFields() {
  const { printer, setPrinter } = useDiceStore()
  const { onePlate, plateWidth, plateDepth, plateGap } = printer
  const known = PLATES.findIndex(p => p.width === plateWidth && p.depth === plateDepth)
  return (
    <>
      <Segmented label="Download as" value={onePlate} onChange={v => setPrinter({ onePlate: v })}
        options={[{ value: true, label: 'One plate' }, { value: false, label: 'Separate files' }]} />
      {onePlate ? (
        <>
          <div className="field-row">
            <label className="field-label" htmlFor="plate-size">Build plate</label>
            <select id="plate-size" value={known} onChange={e => {
              const p = PLATES[e.target.value]
              setPrinter(p ? { plateWidth: p.width, plateDepth: p.depth } : { plateWidth: 143, plateDepth: 89 })
            }}>
              {PLATES.map((p, i) => <option key={p.name} value={i}>{p.name}</option>)}
              <option value={-1}>Another size</option>
            </select>
          </div>
          {known < 0 && (
            <>
              <RangeRow label="Plate width" unit="mm" min={60} max={500} step={1} value={plateWidth} onChange={v => setPrinter({ plateWidth: +v })} />
              <RangeRow label="Plate depth" unit="mm" min={40} max={400} step={1} value={plateDepth} onChange={v => setPrinter({ plateDepth: +v })} />
            </>
          )}
          <RangeRow label="Gap between dice" unit="mm" min={1} max={15} step={0.5} value={plateGap} onChange={v => setPrinter({ plateGap: +v })} />
          <p className="quiet">Every die in one STL, spaced out on the plate. If they don't all fit, you get a file for each plate.</p>
        </>
      ) : <p className="quiet">Each die downloads as its own STL. Your browser may ask to allow several downloads.</p>}
    </>
  )
}
