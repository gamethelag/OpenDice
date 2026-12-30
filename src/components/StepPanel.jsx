import { DieStep } from './DieStep.jsx'
import { FacesStep } from './FacesStep.jsx'
import { SupportsPanel } from './SupportsPanel.jsx'
import { ExportStep } from './ExportStep.jsx'
import { CaseStep } from './CaseStep.jsx'
import { SetBar } from './SetBar.jsx'
import { useDiceStore } from '../state/useDiceStore.js'

const STEPS = [
  { id: 'die', name: 'Die' },
  { id: 'faces', name: 'Faces' },
  { id: 'supports', name: 'Supports' },
  { id: 'export', name: 'Export' },
]
const CASE = { id: 'case', name: 'Case' } // only for sets

export function StepPanel({ step, onStep, onFocusFace, exportProps }) {
  const openStart = useDiceStore(s => s.openStart)
  const onlyCase = useDiceStore(s => Boolean(s.dieSet?.owned && s.activeMember))
  const activeMember = useDiceStore(s => s.activeMember)
  const isSet = useDiceStore(s => Boolean(s.dieSet && s.activeMember))
  const steps = isSet ? [...STEPS, CASE] : STEPS
  const index = steps.findIndex(s => s.id === step)
  const next = steps[index + 1]
  const previous = steps[index - 1]
  // Real dice have nothing to design
  if (onlyCase) {
    return (
      <div className="step-panel">
        <div className="step-body"><CaseStep {...exportProps} /></div>
        <div className="step-foot"><button className="btn" onClick={openStart}>Back</button></div>
      </div>
    )
  }
  return (
    <div className="step-panel">
      <nav className={`steps${isSet ? ' with-case' : ''}`} aria-label="Steps">
        {steps.map((s, i) => (
          <button key={s.id} className={s.id === step ? 'active' : ''} aria-current={s.id === step ? 'step' : undefined}
            onClick={() => onStep(s.id)}>
            <span className="step-number">{i + 1}</span>{s.name}
          </button>
        ))}
      </nav>

      <SetBar onStep={onStep} />

      <div className="step-body" key={`${step}/${activeMember}`}>
        {step === 'die' && <DieStep />}
        {step === 'faces' && <FacesStep onFocusFace={onFocusFace} />}
        {step === 'supports' && <SupportsPanel />}
        {step === 'export' && <ExportStep {...exportProps} />}
        {step === 'case' && <CaseStep {...exportProps} />}
      </div>

      <div className="step-foot">
        {previous && <button className="btn" onClick={() => onStep(previous.id)}>Back</button>}
        {next && <button className="btn btn-primary" onClick={() => onStep(next.id)}>Next: {next.name.toLowerCase()}</button>}
      </div>
    </div>
  )
}
