import { useState } from 'react'
import { DieStep } from './DieStep.jsx'
import { FacesStep } from './FacesStep.jsx'
import { SupportsPanel } from './SupportsPanel.jsx'
import { ExportStep } from './ExportStep.jsx'
import { CaseStep } from './CaseStep.jsx'
import { MoldStep } from '../mold/MoldStep.jsx'
import { Segmented } from './Segmented.jsx'
import { SetBar } from './SetBar.jsx'
import { useDiceStore } from '../state/useDiceStore.js'

const STEPS = [
  { id: 'die', name: 'Die' },
  { id: 'faces', name: 'Faces' },
  { id: 'supports', name: 'Supports' },
  { id: 'export', name: 'Export' },
]

export function StepPanel({ step, onStep, onFocusFace, exportProps }) {
  const openStart = useDiceStore(s => s.openStart)
  const isOwned = useDiceStore(s => Boolean(s.dieSet?.owned && s.activeMember))
  const activeMember = useDiceStore(s => s.activeMember)
  const isSet = useDiceStore(s => Boolean(s.dieSet && s.activeMember))
  const index = STEPS.findIndex(s => s.id === step), isDice = index >= 0
  const next = isDice && STEPS[index + 1]
  const previous = isDice && STEPS[index - 1]
  // To go back to where they were in designing the dice after making something else
  const [diceStep, setDiceStep] = useState('die')
  if (isDice && step !== diceStep) setDiceStep(step)
  // What can be made. Each has its own screen, and only the dice have steps.
  const tools = [
    { id: diceStep, name: isSet ? 'Dice' : 'Die', isActive: isDice },
    ...(isSet ? [{ id: 'case', name: 'Case', isActive: step === 'case' }] : []),
    { id: 'mold', name: 'Cap mold', isActive: step === 'mold' },
  ]
  // Real dice have nothing to design
  if (isOwned) {
    return (
      <div className="step-panel">
        <div className="step-body">
          <Segmented label="Make a" value={step} onChange={onStep} options={[{ value: 'case', label: 'Case' }, { value: 'mold', label: 'Cap mold' }]} />
          {step === 'mold' ? <MoldStep {...exportProps} /> : <CaseStep {...exportProps} />}
        </div>
        <div className="step-foot"><button className="btn" onClick={openStart}>Back</button></div>
      </div>
    )
  }
  return (
    <div className="step-panel">
      <nav className="tools" aria-label="What to make">
        {tools.map(t => (
          <button key={t.name} className={t.isActive ? 'active' : ''} aria-current={t.isActive ? 'page' : undefined}
            onClick={() => { if (!t.isActive) onStep(t.id) }}>{t.name}</button>
        ))}
      </nav>
      {isDice && <nav className="steps" aria-label="Steps">
        {STEPS.map((s, i) => (
          <button key={s.id} className={s.id === step ? 'active' : ''} aria-current={s.id === step ? 'step' : undefined}
            onClick={() => onStep(s.id)}>
            <span className="step-number">{i + 1}</span>{s.name}
          </button>
        ))}
      </nav>}

      <SetBar onStep={onStep} />

      <div className="step-body" key={`${step}/${activeMember}`}>
        {step === 'die' && <DieStep />}
        {step === 'faces' && <FacesStep onFocusFace={onFocusFace} />}
        {step === 'supports' && <SupportsPanel />}
        {step === 'export' && <ExportStep {...exportProps} />}
        {step === 'case' && <CaseStep {...exportProps} />}
        {step === 'mold' && <MoldStep {...exportProps} />}
      </div>

      {isDice && <div className="step-foot">
        {previous && <button className="btn" onClick={() => onStep(previous.id)}>Back</button>}
        {next && <button className="btn btn-primary" onClick={() => onStep(next.id)}>Next: {next.name.toLowerCase()}</button>}
      </div>}
    </div>
  )
}
