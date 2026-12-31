import { useMemo, useRef, useState } from 'react'
import { useDiceStore } from '../state/useDiceStore.js'
import { getSetDice, suggestSetName, mostUsedFont } from '../state/setDice.js'
import { planCase, planHingeTest, closedSize, BED } from '../modeling/diceCase.js'
import { dieName } from '../geometry/dieInfo.js'
import { RangeRow, CommitNumberInput } from './RangeRow.jsx'
import { ringSize } from '../modeling/caseRing.js'
import { FontPicker } from './FontPicker.jsx'
import { PrintNotes } from './PrintNotes.jsx'
import { Switch } from './Switch.jsx'
import { CaseSize } from './CaseSize.jsx'
import { GT_LOGO } from '../gtLogo.js'
import { AddDie } from './AddDie.jsx'

/** A case to keep the whole set in, shown in the view while this step is open */
export function CaseStep({ onExportCase, isBuilding, isExporting, exportResult }) {
  const state = useDiceStore()
  const dice = getSetDice(state)
  const name = suggestSetName(state.dieSet, dice, state.loadedFonts).replace(/[\\/:*?"<>|]/g, '-')
  const busy = isBuilding || isExporting
  const settings = useDiceStore(s => s.caseSettings)
  const setCaseSetting = useDiceStore(s => s.setCaseSetting)
  const setCaseNamed = useDiceStore(s => s.setCaseNamed)
  const closed = useDiceStore(s => s.lidClosed)
  const setLidClosed = useDiceStore(s => s.setLidClosed)
  const design = JSON.stringify(dice)
  const plan = useMemo(() => planCase(JSON.parse(design), settings), [design, settings])
  // To a tenth, so that another case can be made to match
  const closedText = closedSize(plan).map(v => +v.toFixed(1))
  const sizeName = ([w, h, d]) => `${[w, d, settings.lid ? 2 * h : h].map(Math.ceil).join('x')}mm` // closed
  const [ringWidth, , ringDepth] = ringSize(plan.size, settings.ridgeSqueeze).map(Math.ceil)
  const ring = `${ringWidth}x${ringDepth}mm`
  const [printWidth, , printDepth] = (plan.ring ?? plan).print.map(Math.ceil)

  const { owned } = state.dieSet

  return (
    <>
      {owned && <OwnSizes dice={dice} plan={plan} />}
      <section className={`panel-section${owned ? ' support-group' : ''}`}>
        <h2 className="section-title">{owned ? 'Their case' : 'Dice case'}</h2>
        <p className="quiet">
          A case to store {owned ? 'your dice' : 'the set'} in, for FDM printing without supports. Each die has its own pocket, highest number up, with room for your fingers.
        </p>
        <Switch checked={settings.lid} label="Hinged lid with a clip" onChange={v => setCaseSetting('lid', v)} />
        {settings.lid && <Switch checked={settings.stackable} label="Stackable" onChange={v => setCaseSetting('stackable', v)} />}
        {settings.lid && settings.stackable && (
          <>
            <p className="quiet">A raised ridge on the lid fits a groove under the next case of the same size, so that they can't slide. It prints as a separate ring{plan.ring ? ' beside the case' : ', which needs its own print as the bed has no room for both'}. Press it into the lid with its first layer down: small ribs along it hold it there. Squeeze it more if it is loose, or less if it won't go in.</p>
            <RangeRow label="Squeeze on the ridge" unit="mm" min={0} max={0.4} step={0.05}
              value={settings.ridgeSqueeze} onChange={v => setCaseSetting('ridgeSqueeze', +v)} />
          </>
        )}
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
      </section>

      <section className="panel-section support-group">
        <CaseSize plan={plan} />
      </section>

      <section className="panel-section support-group">
        <Switch checked={settings.labels} label="Label the pockets" onChange={v => setCaseSetting('labels', v)} />
        {settings.labels && <p className="quiet">Each pocket says which die goes in it, at the bottom or, if it has no flat bottom, beside it. Small ones have only the number.</p>}
        {settings.lid && (
          <>
            <Switch checked={settings.named} label="Name on the lid" onChange={v => { setCaseNamed(v); if (v) setLidClosed(true) }} />
            {settings.named && <LidName dice={dice} />}
            <LidLogo />
            {(settings.named || settings.logo) && <p className="quiet">Engraved in the top, which prints against the bed.</p>}
          </>
        )}
      </section>

      <section className="panel-section support-group">
        <dl className="summary">
          <dt>{settings.lid ? 'Size, closed' : 'Size'}</dt><dd>{closedText.join(' × ')} mm</dd>
          {settings.lid && <><dt>Room to print</dt><dd>{printWidth} × {printDepth} mm</dd></>}
        </dl>
        {Math.max(printWidth, printDepth) > BED && <p className="quiet">This is too big for a {BED} × {BED} mm printer bed.</p>}
        <button className="btn btn-primary btn-large" onClick={() => onExportCase(`${name}, case ${closedText.join('x')}mm.stl`)} disabled={busy}>
          {isExporting ? 'Exporting…' : 'Export case'}
        </button>
        {settings.lid && <button className="btn btn-large" onClick={() => onExportCase(`case test, hinge ${settings.hingeGap}${settings.stackable ? `, ridge ${settings.ridgeSqueeze}` : ''}, ${sizeName(planHingeTest(settings).size)}.stl`, 'test')} disabled={busy}>Export fit test piece</button>}
        {settings.lid && settings.stackable && (
          <button className="btn btn-large" onClick={() => onExportCase(`${name}, stacking ridge ${ring}.stl`, 'ring')} disabled={busy}>{plan.ring ? 'Export only the ridge' : 'Export stacking ridge'}</button>
        )}
        <p className={`status${exportResult?.error ? ' status-error' : ''}`} role="status">{exportResult?.message}</p>
      </section>

      <PrintNotes kind="case" />
    </>
  )
}

function LidName({ dice }) {
  const { caseSettings: { name, nameFont }, setCaseSetting, loadedFonts, dieSet } = useDiceStore()
  const chosen = loadedFonts.findIndex(f => f.name === nameFont)
  const text = name ?? dieSet.name
  return (
    <>
      <input className="text-input" aria-label="Name on the lid" value={text} maxLength={40} placeholder="Type a name"
        onChange={e => setCaseSetting('name', e.target.value)} />
      <FontPicker fonts={loadedFonts} value={chosen < 0 ? mostUsedFont(dice, loadedFonts) : chosen} onChange={i => setCaseSetting('nameFont', loadedFonts[i].name)} />
      {text.trim() && <MarkPlace part="name" label="Name" />}
    </>
  )
}

/** A logo for the lid, with or without a name */
function LidLogo() {
  const { caseSettings: { logo }, setCaseLogo, setLidClosed } = useDiceStore()
  const input = useRef(null)
  const putOn = chosen => { setCaseLogo(chosen); setLidClosed(true) }
  const addFile = async file => {
    if (file) putOn({ name: file.name, svgData: await file.text() })
  }
  return (
    <>
      <div className="field-row">
        <strong className="entry-name">{logo ? `Logo: ${logo.name}` : 'Logo on the lid'}</strong>
        <span className="button-pair">
          {!logo && <button className="btn btn-small" onClick={() => putOn(GT_LOGO)}>GT logo</button>}
          <button className="btn btn-small" onClick={() => input.current.click()}>{logo ? 'Change' : 'Add an SVG'}</button>
          {logo && <button className="btn btn-small" onClick={() => setCaseLogo(null)}>Remove</button>}
        </span>
        <input ref={input} type="file" accept=".svg" hidden aria-label="Logo file" onChange={e => { addFile(e.target.files[0]); e.target.value = '' }} />
      </div>
      {logo && <MarkPlace part="logo" label="Logo" />}
    </>
  )
}

/** Size and position of the name or logo on the lid. It always stays inside the ridge. */
function MarkPlace({ part, label }) {
  const settings = useDiceStore(s => s.caseSettings)
  const setCaseSetting = useDiceStore(s => s.setCaseSetting)
  const row = (key, what, min, max) => (
    <RangeRow label={`${label} ${what}`} unit="%" min={min} max={max} step={1} value={settings[part + key]} onChange={v => setCaseSetting(part + key, +v)} />
  )
  return <>{row('Size', 'size', 5, 100)}{row('X', 'left / right', -100, 100)}{row('Y', 'down / up', -100, 100)}</>
}

/** The real dice the case is for, and their measurements */
function OwnSizes({ dice, plan }) {
  const { caseSettings: { ownSizes }, setCaseSetting, addDieToSet, removeFromSet } = useDiceStore()
  const [adding, setAdding] = useState(false)
  const change = (id, now, key, value) => setCaseSetting('ownSizes', { ...ownSizes, [id]: { ...now, [key]: value } })
  return (
    <section className="panel-section">
      <h2 className="section-title">Your dice</h2>
      <p className="quiet">
        Measure each die in mm with its highest number on top: how tall it stands, and its widest point seen from above.
      </p>
      <div className="own-sizes">
        <span /><span className="field-label" aria-hidden="true">Tall</span><span className="field-label" aria-hidden="true">Widest</span><span />
        {dice.map((d, i) => {
          const { height, width } = plan.dice[i].natural
          const now = { height: +height.toFixed(1), width: +width.toFixed(1), ...ownSizes[d.id] }
          return [
            <span key={`${d.id}-name`}>{dieName(d)}</span>,
            <CommitNumberInput key={`${d.id}-tall`} label={`${dieName(d)}, how tall (mm)`} min={5} max={80} step={0.1} value={now.height} onChange={v => change(d.id, now, 'height', v)} />,
            <CommitNumberInput key={`${d.id}-wide`} label={`${dieName(d)}, widest point (mm)`} min={5} max={80} step={0.1} value={now.width} onChange={v => change(d.id, now, 'width', v)} />,
            <button key={`${d.id}-remove`} className="btn-library-delete" disabled={dice.length === 1} title={`Remove ${dieName(d)}`} aria-label={`Remove ${dieName(d)}`} onClick={() => removeFromSet(d.id)}>×</button>,
          ]
        })}
      </div>
      <button className="btn" aria-expanded={adding} onClick={() => setAdding(!adding)}>{adding ? 'Close' : 'Add a die'}</button>
      {adding && <AddDie about="Choose a die to add." onAdd={type => { addDieToSet(type); setAdding(false) }} />}
    </section>
  )
}
