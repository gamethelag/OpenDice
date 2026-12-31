import { useDiceStore, canReset } from '../state/useDiceStore.js'
import { useHistory, undo, redo } from '../state/history.js'

const ARROW = (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" />
  </svg>
)

/** Undo and redo, and a way to start the Die, Faces or Supports step again */
export function ViewActions({ step }) {
  const canUndo = useHistory(s => s.past.length > 0)
  const canRedo = useHistory(s => s.future.length > 0)
  return (
    <div className="view-actions" role="group" aria-label="Undo and reset">
      <button className="btn" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo">{ARROW}<span>Undo</span></button>
      <button className="btn btn-redo" onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Y)" aria-label="Redo">{ARROW}<span>Redo</span></button>
      {['die', 'faces', 'supports'].includes(step) && <ResetButton step={step} />}
    </div>
  )
}

function ResetButton({ step }) {
  const changed = useDiceStore(s => canReset(s, step))
  const resetStep = useDiceStore(s => s.resetStep)
  const oneFace = useDiceStore(s => s.selectedFaceIndex !== null)
  const inSet = useDiceStore(s => s.activeMember !== null)
  const [label, about] = {
    die: ['Reset die', "Put this die's size, edges and print position back to how they started. Its shape and faces stay."],
    faces: oneFace
      ? ['Reset face', 'Put this face back to how it started']
      : ['Reset faces', 'Put every face of this die back to how it started, including those you edited yourself'],
    supports: ['Reset supports', `Put the support settings back to your defaults${inSet ? ' for the whole set' : ''}, and clear the columns you placed or removed on this die`],
  }[step]
  return <button className="btn" onClick={() => resetStep(step)} disabled={!changed} title={about}>{label}</button>
}
