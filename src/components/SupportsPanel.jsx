import { useDiceStore } from '../state/useDiceStore.js'
import { RangeRow } from './RangeRow.jsx'
import { Segmented } from './Segmented.jsx'
import { FineTune } from './FineTune.jsx'
import { PrintNotes } from './PrintNotes.jsx'
import { Switch } from './Switch.jsx'
import { SUPPORT_COLORS } from '../viewport/supportColors.js'

export function SupportsPanel() {
  const supportsEnabled      = useDiceStore(s => s.supportsEnabled)
  const supportSettings      = useDiceStore(s => s.supportSettings)
  const pins                 = useDiceStore(s => s.pinLocations)
  const pinLocations         = pins.filter(p => !p.removed)
  const removedCount         = pins.length - pinLocations.length
  const restoreColumn        = useDiceStore(s => s.restoreColumn)
  const restoreColumns       = useDiceStore(s => s.restoreColumns)
  const pinMode              = useDiceStore(s => s.pinMode)
  const setSupportsEnabled   = useDiceStore(s => s.setSupportsEnabled)
  const updateSupportSetting = useDiceStore(s => s.updateSupportSetting)
  const removePin            = useDiceStore(s => s.removePin)
  const clearPins            = useDiceStore(s => s.clearPins)
  const setPinMode           = useDiceStore(s => s.setPinMode)
  const fadeDie              = useDiceStore(s => s.fadeDie)
  const setFadeDie           = useDiceStore(s => s.setFadeDie)
  const hidden               = useDiceStore(s => s.hiddenSupports)
  const toggleShown          = useDiceStore(s => s.toggleSupportsShown)

  const { base, fins, columns, placed, bumpers } = supportSettings
  const inSet = useDiceStore(s => s.activeMember !== null)
  const setter = (category, key) => (v) => updateSupportSetting(category, key, +v)

  return (
    <>
      <section className="panel-section">
        <h2 className="section-title">Resin supports</h2>
        <Switch checked={supportsEnabled} label={inSet ? 'Add supports to every die' : 'Add supports to this die'}
          onChange={on => { setSupportsEnabled(on); if (!on) setPinMode(false) }} />
        <p className="quiet">
          {supportsEnabled
            ? 'These are part of the exported file, so turn off supports in your slicer.'
            : 'Holds the die off the build plate for resin printing. Leave off for filament.'}
        </p>
        {supportsEnabled && <Switch checked={fadeDie} label="See through the die" onChange={setFadeDie} />}
        {supportsEnabled && hidden.length > 0 && <p className="quiet">Hidden supports are still in the exported file.</p>}
      </section>

      {supportsEnabled && (
        <>
          <section className="panel-section support-group">
            <PartSwitch kind="fin" checked={fins.enabled} label="Offset fins" onChange={on => updateSupportSetting('fins', 'enabled', on)} />
            {fins.enabled && (
              <>
                <RangeRow
                  label="Offset from edge" unit="mm" min={0.3} max={5} step={0.1}
                  value={fins.offset}
                  onChange={setter('fins', 'offset')}
                />
                <Switch checked={fins.perforated} label="Perforated edge" onChange={on => updateSupportSetting('fins', 'perforated', on)} />
                <p className="quiet">
                  {fins.perforated ? 'Fins hold the die by a row of small teeth.' : 'Fins hold the die along their whole edge. Perforate them to snap off more easily.'}
                </p>
                {fins.perforated && (
                  <>
                    <RangeRow label="Tooth width" unit="mm" min={0.4} max={3} step={0.1}
                      value={fins.toothWidth} onChange={setter('fins', 'toothWidth')} />
                    <RangeRow label="Gap width" unit="mm" min={0.3} max={2} step={0.1}
                      value={fins.gapWidth} onChange={setter('fins', 'gapWidth')} />
                  </>
                )}
                <FineTune>
                  <RangeRow
                    label="Fin thickness" unit="mm" min={0.4} max={2} step={0.1}
                    value={fins.thickness}
                    onChange={setter('fins', 'thickness')}
                  />
                  <RangeRow
                    label="Contact thickness" unit="mm" min={0.1} max={1} step={0.05}
                    value={fins.contactThickness}
                    onChange={setter('fins', 'contactThickness')}
                  />
                  <RangeRow
                    label="Gap at corners" unit="mm" min={0.5} max={5} step={0.1}
                    value={fins.cornerGap}
                    onChange={setter('fins', 'cornerGap')}
                  />
                </FineTune>
              </>
            )}
          </section>

          <section className="panel-section support-group">
            <PartSwitch kind="column" checked={columns.enabled} label="Automatic columns"
              onChange={on => { updateSupportSetting('columns', 'enabled', on); if (!on && pinMode === 'remove') setPinMode(false) }} />
            {columns.enabled && (
              <>
                <Switch checked={columns.numberCorners} label="Hold number corners" onChange={on => updateSupportSetting('columns', 'numberCorners', on)} />
                <p className="quiet">
                  {columns.numberCorners
                    ? 'Numbers underneath get a column at each main corner. Each leaves a small mark.'
                    : 'Loose centres, as in a 0 or 8, are always held.'}
                </p>
                <div className="pin-controls">
                  <ModeButton mode="remove" done="Done removing">Remove some</ModeButton>
                </div>
                {pinMode === 'remove' && (
                  <p className="pin-hint">Click a column to remove it. To reach one behind the fins, hide them with the eye button.</p>
                )}
                {removedCount > 0 && (
                  <div className="pin-list-item">
                    <span>{removedCount} removed</span>
                    <span className="pin-controls">
                      <button className="btn btn-small" onClick={restoreColumn}>Undo last</button>
                      {removedCount > 1 && <button className="btn btn-small" onClick={restoreColumns}>Bring all back</button>}
                    </span>
                  </div>
                )}
                <FineTune>
                  <RangeRow
                    label="Spacing" unit="mm" min={1.5} max={8} step={0.1}
                    value={columns.spacing}
                    onChange={setter('columns', 'spacing')}
                  />
                </FineTune>
              </>
            )}
          </section>

          <section className="panel-section support-group">
            <PartSwitch kind="placed" checked={placed.enabled} label="Manually placed"
              onChange={on => { updateSupportSetting('placed', 'enabled', on); if (!on && pinMode === 'place') setPinMode(false) }} />
            {placed.enabled && (
              <>
                <div className="pin-controls">
                  <ModeButton mode="place" done="Done placing" onStart={() => { if (hidden.includes('placed')) toggleShown('placed') }}>Place columns</ModeButton>
                  {pinLocations.length > 1 && <button className="btn btn-small" onClick={clearPins}>Remove all</button>}
                </div>
                {pinMode === 'place' && (
                  <p className="pin-hint">Click the underside of the die where you want a column</p>
                )}
                {pinLocations.length > 0 && (
                  <ul className="pin-list">
                    {pinLocations.map((p, i) => (
                      <li key={p.id} className="pin-list-item">
                        <span className="pin-label">Column {i + 1}</span>
                        <button className="btn-pin-delete" aria-label={`Remove manually placed column ${i + 1}`} onClick={() => removePin(p.id)}>×</button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </section>

          {(columns.enabled || placed.enabled) && (
            <section className="panel-section support-group">
              <h3 className="group-title">Column style</h3>
              <Segmented label="Breakaway tip" value={columns.tipShape}
                onChange={shape => updateSupportSetting('columns', 'tipShape', shape)}
                options={[{ value: 'cone', label: 'Cone' }, { value: 'ball', label: 'Ball' }]} />
              <Switch checked={columns.square} label="Meet the face square-on" onChange={on => updateSupportSetting('columns', 'square', on)} />
              <FineTune>
                <RangeRow
                  label="Contact diameter" unit="mm" min={0.15} max={1} step={0.05}
                  value={columns.tipDiameter}
                  onChange={setter('columns', 'tipDiameter')}
                />
                {columns.tipShape === 'ball' && (
                  <RangeRow
                    label="Ball diameter" unit="mm" min={0.4} max={1.2} step={0.05}
                    value={columns.ballDiameter}
                    onChange={setter('columns', 'ballDiameter')}
                  />
                )}
                <RangeRow
                  label="Column diameter" unit="mm" min={0.4} max={2} step={0.1}
                  value={columns.columnDiameter}
                  onChange={setter('columns', 'columnDiameter')}
                />
              </FineTune>
            </section>
          )}

          <section className="panel-section support-group">
            <PartSwitch kind="raft" checked={base.raft} label="Raft" onChange={on => updateSupportSetting('base', 'raft', on)} />
            <FineTune>
              {base.raft && (
                <RangeRow
                  label="Raft thickness" unit="mm" min={0.5} max={3} step={0.1}
                  value={base.raftThickness}
                  onChange={setter('base', 'raftThickness')}
                />
              )}
              <RangeRow
                label={base.raft ? 'Lift above raft' : 'Lift above build plate'} unit="mm" min={2.5} max={10} step={0.5}
                value={base.lift}
                onChange={setter('base', 'lift')}
              />
              <RangeRow
                label="Support slopes up to" unit="°" min={10} max={70} step={1}
                value={base.overhangAngle}
                onChange={setter('base', 'overhangAngle')}
              />
            </FineTune>
          </section>

          <section className="panel-section support-group">
            <PartSwitch kind="bumper" checked={bumpers.enabled} label="Corner bumpers" onChange={on => updateSupportSetting('bumpers', 'enabled', on)} />
            {bumpers.enabled && (
              <RangeRow
                label="Radius" unit="mm" min={0.1} max={3} step={0.05}
                value={bumpers.radius}
                onChange={v => updateSupportSetting('bumpers', 'radius', +v)}
              />
            )}
          </section>

          <PrintNotes kind="supports" />
        </>
      )}
    </>
  )
}

/** Starts or ends clicking on the die to do something */
function ModeButton({ mode, done, onStart, children }) {
  const active = useDiceStore(s => s.pinMode) === mode
  const setPinMode = useDiceStore(s => s.setPinMode)
  return (
    <button className={`btn btn-small${active ? ' active' : ''}`} aria-pressed={active}
      onClick={() => { if (!active) onStart?.(); setPinMode(!active && mode) }}>
      {active ? done : children}
    </button>
  )
}

/** The colour of a kind of support in the preview */
const Swatch = ({ kind }) => <i className="swatch" style={{ background: SUPPORT_COLORS[kind] }} />

/** Turns a kind of support on or off, with a button to hide it from the preview only */
function PartSwitch({ kind, label, checked, onChange }) {
  const shown = !useDiceStore(s => s.hiddenSupports).includes(kind)
  const toggle = useDiceStore(s => s.toggleSupportsShown)
  const action = `${shown ? 'Hide' : 'Show'} ${label.toLowerCase()} in the preview`
  return (
    <div className="part-switch">
      <Switch label={<><Swatch kind={kind} />{label}</>} checked={checked} onChange={onChange} />
      <button className={`btn-eye${shown ? '' : ' off'}`} disabled={!checked} title={action} aria-label={action} onClick={() => toggle(kind)}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />
          {!shown && <line x1="4" y1="4" x2="20" y2="20" />}
        </svg>
      </button>
    </div>
  )
}
