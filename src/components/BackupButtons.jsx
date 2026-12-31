import { useRef, useState } from 'react'
import { useDiceStore } from '../state/useDiceStore.js'
import { makeBackup } from '../state/libraryFile.js'
import { downloadFile } from '../export/downloadFile.js'

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** What a restore did, in a sentence or two */
function describe({ added, same, unreadable, missingFonts, isKept }) {
  return [
    added ? `Added ${count(added, 'item')}.` : 'Nothing new to add.',
    same > 0 && `${count(same, 'item')} ${same === 1 ? 'was' : 'were'} already here.`,
    unreadable > 0 && `${count(unreadable, 'item')} could not be read.`,
    missingFonts.length > 0 && `Upload ${missingFonts.join(', ')} before opening the dice that use ${missingFonts.length === 1 ? 'it' : 'them'}, or they will use the default font.`,
    !isKept && 'Your browser has no room to keep them, so they will be gone when you close this page.',
  ].filter(Boolean).join(' ')
}

/** Saves My dice as a file, and brings them back */
export function BackupButtons() {
  const { diceLibrary, printNotes, defaults, restoreBackup } = useDiceStore()
  const [result, setResult] = useState(null)
  const input = useRef(null)
  const isEmpty = !diceLibrary.length && !printNotes.length && !Object.keys(defaults).length

  const backUp = () => {
    const name = `OpenDice backup ${new Date().toISOString().slice(0, 10)}.json`
    downloadFile(makeBackup({ diceLibrary, printNotes, defaults }), name, 'application/json')
    setResult({ message: `Downloaded ${name}` })
  }
  const restore = async file => {
    if (!file) return
    try {
      setResult({ message: describe(restoreBackup(await file.text())) })
    } catch (e) {
      setResult({ error: true, message: `"${file.name}" could not be restored: ${e.message ?? e}` })
    }
  }

  return (
    <div className="backup">
      <p className="quiet">Your dice are only kept in this browser. Save a backup to keep them safe or to move them.</p>
      <div className="button-pair">
        <button className="btn btn-small" onClick={backUp} disabled={isEmpty}>Back up to a file</button>
        <button className="btn btn-small" onClick={() => input.current.click()}>Restore from a file</button>
        <input ref={input} type="file" accept=".json,application/json" hidden aria-label="Backup file"
          onChange={e => { restore(e.target.files[0]); e.target.value = '' }} />
      </div>
      <p className={`status${result?.error ? ' status-error' : ''}`} role="status">{result?.message}</p>
    </div>
  )
}
