import { useState, useRef, useEffect } from 'react'
import { useDiceStore } from '../state/useDiceStore.js'
import { useHistory, undo, redo } from '../state/history.js'
import { GT_LOGO_PATH } from '../gtLogo.js'
import { DiceLibrary } from './DiceLibrary.jsx'

function GTLogo({ size = 32, color = '#FF8826' }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 500 500"
      xmlns="http://www.w3.org/2000/svg"
      style={{ display: 'block', flexShrink: 0 }}
    >
      <path
        fill={color}
        d={GT_LOGO_PATH}
      />
    </svg>
  )
}

function UndoButtons() {
  const canUndo = useHistory(s => s.past.length > 0)
  const canRedo = useHistory(s => s.future.length > 0)
  const arrow = (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" />
    </svg>
  )
  return (
    <>
      <button className="btn btn-undo" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo">{arrow}</button>
      <button className="btn btn-undo btn-redo" onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Y)" aria-label="Redo">{arrow}</button>
    </>
  )
}

export function Header() {
  const count = useDiceStore(s => s.diceLibrary.length)
  const [open, setOpen] = useState(false)
  const menuRef = useRef(null)

  useEffect(() => {
    if (!open) return
    const outside = e => { if (!menuRef.current?.contains(e.target)) setOpen(false) }
    const escape = e => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  return (
    <>
      <div className="app-brand">
        <GTLogo size={36} />
        <h1 className="app-title">GT's OpenDice</h1>
      </div>
      <div className="header-actions">
      <UndoButtons />
      <div className="my-dice" ref={menuRef}>
        <button className="btn" aria-expanded={open} onClick={() => setOpen(o => !o)}>
          My dice{count > 0 ? ` (${count})` : ''}
        </button>
        {open && <div className="my-dice-panel"><DiceLibrary onLoaded={() => setOpen(false)} /></div>}
      </div>
      </div>
    </>
  )
}
