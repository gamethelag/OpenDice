import { useRef, useState } from 'react'
import * as opentype from 'opentype.js'
import { useDiceStore } from '../state/useDiceStore.js'
import { FontPicker } from './FontPicker.jsx'
import { RangeRow } from './RangeRow.jsx'
import { Segmented } from './Segmented.jsx'

/** How numbers look. Used for one piece of text, or for all faces at once. */
export function StyleFields({ value, onUpdate }) {
  const loadedFonts = useDiceStore(s => s.loadedFonts)
  const addFont = useDiceStore(s => s.addFont)
  const fontInputRef = useRef(null)
  const [fontError, setFontError] = useState(null)

  const handleFontFile = async (file) => {
    if (!file) return
    setFontError(null)
    try {
      const buf = await file.arrayBuffer()
      // Detect WOFF/WOFF2 by their 4-byte signature before handing to opentype.js
      const sig = new DataView(buf).getUint32(0, false)
      if (sig === 0x774F4646) { setFontError(`"${file.name}" is WOFF format. Please upload a TTF or OTF file instead.`); return }
      if (sig === 0x774F4632) { setFontError(`"${file.name}" is WOFF2 format. Please upload a TTF or OTF file instead. Download the desktop (TTF) version from fonts.google.com.`); return }
      const font = opentype.parse(buf)
      addFont({ name: file.name.replace(/\.[^.]+$/, ''), data: buf, font, userUploaded: true })
      onUpdate({ fontIndex: 0 }) // uploaded fonts go to the top of the list
    } catch (e) {
      console.error('Font load failed:', e)
      setFontError(`Could not load "${file.name}": ${e.message ?? e}`)
    }
  }

  return (
    <>
      <div className="field-row">
        <span className="field-label">Font</span>
        <button className="btn btn-small" onClick={() => fontInputRef.current?.click()}>Upload your own</button>
        <input ref={fontInputRef} type="file" accept=".ttf,.otf" hidden
          onChange={e => { handleFontFile(e.target.files[0]); e.target.value = '' }} />
      </div>
      {loadedFonts.length > 0 && <FontPicker fonts={loadedFonts} value={value.fontIndex} onChange={fontIndex => onUpdate({ fontIndex })} />}
      {fontError && <div className="font-error">{fontError}</div>}

      <RangeRow label="Size" unit="mm" min={1} max={20} step={0.5} value={value.size} onChange={size => onUpdate({ size })} />
      <RangeRow label="Depth" unit="mm" min={0.1} max={3} step={0.05} value={value.depth} onChange={depth => onUpdate({ depth })} />
      <Segmented label="Finish" value={value.mode} onChange={mode => onUpdate({ mode })}
        options={[{ value: 'cut', label: 'Engraved' }, { value: 'emboss', label: 'Raised' }]} />
      <Segmented label="Mark" value={value.decorator} onChange={decorator => onUpdate({ decorator })}
        options={[{ value: 'none', label: 'None' }, { value: 'underline', label: 'Underline' }, { value: 'dot', label: 'Dot' }]} />
    </>
  )
}
