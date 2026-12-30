/** Pick one of a few options. options: [{ value, label }] */
export function Segmented({ label, options, value, onChange }) {
  return (
    <div className="field-row">
      <span className="field-label">{label}</span>
      <div className="segmented" role="group" aria-label={label}>
        {options.map(o => (
          <button type="button" key={String(o.value)} className={o.value === value ? 'active' : ''} aria-pressed={o.value === value}
            onClick={() => onChange(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}
