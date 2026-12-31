import { memo, useEffect, useRef, useState } from 'react'

const SAMPLE = '0123456789'
const samples = new WeakMap() // drawing a sample takes a moment, so keep each one

function sampleOf(font) {
  if (!samples.has(font)) {
    const path = font.getPath(SAMPLE, 0, 0, 100)
    const { x1, y1, x2, y2 } = path.getBoundingBox()
    samples.set(font, { d: path.toPathData(1), box: [x1, y1, x2 - x1, y2 - y1].join(' '), empty: !(x2 > x1) })
  }
  return samples.get(font)
}

/** The numerals of a font, drawn in that font */
const FontSample = memo(function FontSample({ font }) {
  const { d, box, empty } = sampleOf(font)
  if (empty) return <span className="quiet">No numerals</span>
  return <svg className="font-sample" viewBox={box} aria-hidden="true"><path d={d} /></svg>
})

/** Choose a font from a list that shows what each one looks like */
export function FontPicker({ fonts, value, onChange }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef(null)
  const buttonRef = useRef(null)
  const current = fonts[value]

  useEffect(() => {
    if (!open) return
    const chosen = rootRef.current.querySelector('[aria-selected=true]')
    chosen?.focus({ preventScroll: true })
    chosen?.scrollIntoView({ block: 'nearest' })
    const closeOutside = e => { if (!rootRef.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [open])

  const close = () => { setOpen(false); buttonRef.current.focus() }

  const handleKeys = e => {
    if (!open) return
    const options = [...rootRef.current.querySelectorAll('[role=option]')]
    const at = options.indexOf(document.activeElement)
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: options.length - 1 }[e.key]
    if (to !== undefined) {
      e.preventDefault()
      options[Math.max(0, Math.min(options.length - 1, to))].focus()
    } else if (e.key === 'Escape') {
      e.stopPropagation()
      close()
    } else if (e.key === 'Tab') setOpen(false)
  }

  // Positions in the list of fonts are what faces refer to, so keep hold of them
  const groups = new Map()
  fonts.forEach((font, i) => {
    const name = font.userUploaded ? 'Your fonts' : font.group
    groups.set(name, [...(groups.get(name) ?? []), { font, i }])
  })

  return (
    <div className="font-picker" ref={rootRef} onKeyDown={handleKeys}>
      <button ref={buttonRef} className="font-current" aria-haspopup="listbox" aria-expanded={open}
        aria-label={`Font: ${current?.name ?? 'none'}`} onClick={() => setOpen(!open)}>
        <span className="font-name">{current?.name ?? 'Choose a font'}</span>
        {current && <FontSample font={current.font} />}
      </button>
      {open && (
        <div className="font-list" role="listbox" aria-label="Fonts">
          {[...groups].map(([name, list]) => (
            <div key={name} role="group" aria-label={name}>
              <div className="font-group" aria-hidden="true">{name}</div>
              {list.map(({ font, i }) => (
                <button key={i} role="option" aria-selected={i === value} tabIndex={-1} className="font-option"
                  onClick={() => { onChange(i); close() }}>
                  <span className="font-name">{font.name}</span>
                  <FontSample font={font.font} />
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
