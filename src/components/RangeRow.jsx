import { useState, useEffect } from 'react'

/** A number that is only taken once you finish typing it */
export function CommitNumberInput({ label, min, max, step, value, onChange }) {
  const [draft, setDraft] = useState(String(value))

  // Keep draft in sync when external value changes (e.g. linked sliders)
  useEffect(() => { setDraft(String(value)) }, [value])

  const commit = (raw) => {
    const v = parseFloat(raw)
    const next = Math.min(max, Math.max(min, v))
    if (!isNaN(v) && next !== value) onChange(next)
    else setDraft(String(value)) // revert if unparseable
  }

  return (
    <input
      type="number"
      aria-label={label}
      min={min}
      max={max}
      step={step}
      value={draft}
      onChange={e => setDraft(e.target.value)}
      onBlur={e => commit(e.target.value)}
      onKeyDown={e => { if (e.key === 'Enter') { commit(e.target.value); e.target.blur() } }}
    />
  )
}

export function RangeRow({ label, min, max, step, value, onChange, unit = '' }) {
  const name = `${label}${unit ? ` (${unit})` : ''}`
  return (
    <div className="range-row">
      <span className="field-label" aria-hidden="true">{name}</span>
      <CommitNumberInput label={name} min={min} max={max} step={step} value={value} onChange={onChange} />
      <input
        type="range"
        aria-label={name}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={e => onChange(parseFloat(e.target.value))}
      />
    </div>
  )
}
