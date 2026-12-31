import { useDiceStore } from '../state/useDiceStore.js'
import { closedSize } from '../modeling/diceCase.js'
import { CommitNumberInput } from './RangeRow.jsx'
import { Switch } from './Switch.jsx'

const FIELDS = [['caseWidth', 'Width'], ['caseDepth', 'Depth'], ['caseHeight', 'Height']]
/** Rounded up, so that the dice still fit */
const tenths = size => size.map(v => Math.ceil(v * 10 - 1e-6) / 10)

/** Choose the outside size of a case, to match one that is already printed */
export function CaseSize({ plan }) {
  const settings = useDiceStore(s => s.caseSettings)
  const setCaseSetting = useDiceStore(s => s.setCaseSetting)
  const setCaseSize = useDiceStore(s => s.setCaseSize)
  return (
    <>
      <Switch checked={settings.sized} label="Set the size myself" onChange={v => setCaseSize(v ? tenths(closedSize(plan)) : null)} />
      {settings.sized && (
        <>
          <p className="quiet">
            To match a case you have, measure it {settings.lid ? 'closed, without its hinge, clip and raised ridge' : 'from side to side, front to back and top to bottom'}. The size stays the same for other sets, and any spare room is shared around the dice.
            {settings.lid && settings.stackable && ' To stack, width and depth should be within about 0.3 mm of the other case.'}
          </p>
          <div className="case-size">
            {FIELDS.map(([key, name]) => (
              <label key={key}>
                <span className="field-label">{name} (mm)</span>
                <CommitNumberInput label={`Case ${name.toLowerCase()} (mm)`} min={10} max={400} step={0.1} value={settings[key]} onChange={v => setCaseSetting(key, v)} />
              </label>
            ))}
          </div>
          {plan.least && (
            <div className="case-short" role="alert">
              <strong>Your dice don't fit in that size</strong>
              <p>This way round they need at least {tenths(plan.least).join(' × ')} mm, so the case is larger than you asked. A smaller gap around each die or shallower pockets can help.</p>
              <button className="btn btn-small" onClick={() => setCaseSize(FIELDS.map(([key], i) => Math.max(settings[key], tenths(plan.least)[i])))}>Use the size they need</button>
            </div>
          )}
        </>
      )}
    </>
  )
}
