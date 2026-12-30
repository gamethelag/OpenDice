import { useMemo } from 'react'
import { useDiceStore } from '../state/useDiceStore.js'
import { getSetDice, suggestSetName } from '../state/setDice.js'
import { planCase, planHingeTest, BED } from '../modeling/diceCase.js'
import { RangeRow } from './RangeRow.jsx'
import { ringSize } from '../modeling/caseRing.js'
import { Switch } from './Switch.jsx'

/** A case to keep the whole set in, shown in the view while this step is open */
export function CaseStep({ onExportCase, isBuilding, isExporting, exportResult }) {
  const state = useDiceStore()
  const dice = getSetDice(state)
  const name = suggestSetName(state.dieSet, dice, state.loadedFonts).replace(/[\\/:*?"<>|]/g, '-')
  const busy = isBuilding || isExporting
  const settings = useDiceStore(s => s.caseSettings)
  const setCaseSetting = useDiceStore(s => s.setCaseSetting)
  const closed = useDiceStore(s => s.lidClosed)
  const setLidClosed = useDiceStore(s => s.setLidClosed)
  const design = JSON.stringify(dice)
  const plan = useMemo(() => planCase(JSON.parse(design), settings), [design, settings])
  const [width, height, depth] = plan.size.map(Math.ceil)
  const sizeName = ([w, h, d]) => `${[w, d, settings.lid ? 2 * h : h].map(Math.ceil).join('x')}mm` // closed
  const [ringWidth, , ringDepth] = ringSize(plan.size).map(Math.ceil)
  const ring = `${ringWidth}x${ringDepth}mm`
  const [printWidth, , printDepth] = (plan.ring ?? plan).print.map(Math.ceil)

  return (
    <section className="panel-section">
      <h2 className="section-title">Dice case</h2>
      <p className="quiet">
        A case to store the set in, for FDM printing without supports. Each die has its own pocket, highest number up, with room for your fingers.
      </p>
      <Switch checked={settings.lid} label="Hinged lid with a clip" onChange={v => setCaseSetting('lid', v)} />
      {settings.lid && <Switch checked={settings.stackable} label="Stackable" onChange={v => setCaseSetting('stackable', v)} />}
      {settings.lid && settings.stackable && <p className="quiet">A raised ridge on the lid fits a groove under the next case of the same size, so that they can't slide. It prints as a separate ring{plan.ring ? ' beside the case' : ', which needs its own print as the bed has no room for both'}. Press it into the lid with its first layer down, to stay. Add a drop of glue if it is loose.</p>}
      {settings.lid && <Switch checked={closed} label="See it closed" onChange={setLidClosed} />}
      <RangeRow label="Gap around each die" unit="mm" min={0.1} max={1.5} step={0.05}
        value={settings.clearance} onChange={v => setCaseSetting('clearance', +v)} />
      <RangeRow label="Pocket depth" unit="% of each die" min={20} max={70} step={5}
        value={settings.depth} onChange={v => setCaseSetting('depth', +v)} />
      {settings.lid && (
        <>
          <RangeRow label="Gap in the hinge" unit="mm" min={0.2} max={0.6} step={0.05}
            value={settings.hingeGap} onChange={v => setCaseSetting('hingeGap', +v)} />
          <p className="quiet">
            Lid and tray print together, open and already joined. The slot along the front lets the thin strip bend as the clip snaps shut. Print the test piece first: use a wider gap if its hinge is stuck, or a narrower one if it is loose.
          </p>
        </>
      )}
      <dl className="summary">
        <dt>{settings.lid ? 'Size, closed' : 'Size'}</dt><dd>{width} × {depth} × {settings.lid ? 2 * height : height} mm</dd>
        {settings.lid && <><dt>Room to print</dt><dd>{printWidth} × {printDepth} mm</dd></>}
      </dl>
      {Math.max(printWidth, printDepth) > BED && <p className="quiet">This is too big for a {BED} × {BED} mm printer bed.</p>}
      <button className="btn btn-primary btn-large" onClick={() => onExportCase(`${name}, case ${sizeName(plan.size)}.stl`)} disabled={busy}>
        {isExporting ? 'Exporting…' : 'Export case'}
      </button>
      {settings.lid && <button className="btn btn-large" onClick={() => onExportCase(`hinge and clip test ${sizeName(planHingeTest(settings).size)}.stl`, 'test')} disabled={busy}>Export hinge test piece</button>}
      {settings.lid && settings.stackable && (
        <button className="btn btn-large" onClick={() => onExportCase(`${name}, stacking ridge ${ring}.stl`, 'ring')} disabled={busy}>{plan.ring ? 'Export only the ridge' : 'Export stacking ridge'}</button>
      )}
      <p className={`status${exportResult?.error ? ' status-error' : ''}`} role="status">{exportResult?.message}</p>
    </section>
  )
}
