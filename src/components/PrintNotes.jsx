import { useState } from 'react'
import { useDiceStore } from '../state/useDiceStore.js'
import { Segmented } from './Segmented.jsx'

/**
 * Keep the settings that work: as defaults for next time, or with a note of how a print came out.
 * @param {'supports' | 'case'} kind
 */
export function PrintNotes({ kind }) {
  const { defaults, printNotes, saveDefaults, forgetDefaults, addPrintNote, removePrintNote, applyPrintNote } = useDiceStore()
  const [writing, setWriting] = useState(false)
  const [worked, setWorked] = useState(true)
  const [note, setNote] = useState('')
  const [message, setMessage] = useState(null)
  const notes = printNotes.filter(n => n.kind === kind)
  const what = kind === 'supports' ? 'support settings' : 'case settings'

  const add = e => {
    e.preventDefault()
    addPrintNote({ kind, worked, note: note.trim() })
    setNote('')
    setWriting(false)
    setMessage('Noted, with these settings.')
  }

  return (
    <section className="panel-section support-group">
      <h3 className="group-title">Settings that work</h3>
      <div className="button-pair wrap">
        <button className="btn btn-small" onClick={() => { saveDefaults(kind); setMessage(`New visits now start with these ${what}.`) }}>Use as my defaults</button>
        <button className="btn btn-small" aria-expanded={writing} onClick={() => setWriting(!writing)}>Note how a print went</button>
        {defaults[kind] && (
          <button className="btn-link" onClick={() => { forgetDefaults(kind); setMessage(`Back to the ${what} OpenDice comes with.`) }}>Go back to the standard ones</button>
        )}
      </div>
      {writing && (
        <form className="print-note-form" onSubmit={add}>
          <Segmented label="It" value={worked} onChange={setWorked}
            options={[{ value: true, label: 'Worked' }, { value: false, label: 'Had problems' }]} />
          <input className="text-input" aria-label="What happened" value={note} autoFocus maxLength={1000}
            placeholder={kind === 'supports' ? 'Resin, printer, what to change…' : 'Filament, printer, what to change…'} onChange={e => setNote(e.target.value)} />
          <button className="btn btn-small" type="submit">Save note</button>
        </form>
      )}
      {message && <p className="quiet" role="status">{message}</p>}
      {notes.length > 0 && (
        <ul className="print-notes">
          {notes.map(n => (
            <li key={n.id}>
              <p><strong>{n.worked ? 'Worked' : 'Had problems'}</strong>, {new Date(n.date).toLocaleDateString()}{n.note && `: ${n.note}`}</p>
              <span className="library-actions">
                <button className="btn btn-small" onClick={() => { applyPrintNote(n.id); setMessage('Now using the settings of that print.') }}>Use these settings</button>
                <button className="btn-library-delete" aria-label="Delete this note" title="Delete this note" onClick={() => removePrintNote(n.id)}>×</button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
