import { useState, useRef, useEffect } from 'react'
import { useDiceStore } from '../state/useDiceStore.js'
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
