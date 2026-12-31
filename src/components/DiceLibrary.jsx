import { useState } from 'react'
import { useDiceStore } from '../state/useDiceStore.js'
import { DieDrawing } from './DieTile.jsx'
import { setLabel } from '../state/setDice.js'
import { dieName } from '../geometry/dieInfo.js'
import { BackupButtons } from './BackupButtons.jsx'
import { exportLibraryEntries } from '../export/exportSTL.js'

export function DiceLibrary({ onLoaded }) {
  const diceLibrary = useDiceStore(s => s.diceLibrary)
  const loadDiceFromLibrary = useDiceStore(s => s.loadDiceFromLibrary)
  const deleteDiceFromLibrary = useDiceStore(s => s.deleteDiceFromLibrary)
  const renameDiceInLibrary = useDiceStore(s => s.renameDiceInLibrary)
  const loadedFonts = useDiceStore(s => s.loadedFonts)

  const [editingId, setEditingId] = useState(null)
  const [editName, setEditName] = useState('')
  const [selectedIds, setSelectedIds] = useState(new Set())
  const [isExporting, setIsExporting] = useState(false)

  const dieSet = useDiceStore(s => s.dieSet)
  const open = entry => {
    if (entry.kind === 'set' && dieSet && !window.confirm(`Open "${entry.name}" in place of your ${setLabel(dieSet)}? Changes you haven't saved${dieSet.owned ? '' : ' to My dice'} will be lost.`)) return
    loadDiceFromLibrary(entry.id)
    onLoaded()
  }

  const startRename = (entry) => {
    setEditingId(entry.id)
    setEditName(entry.name)
  }

  const commitRename = (id) => {
    if (editName.trim()) renameDiceInLibrary(id, editName.trim())
    setEditingId(null)
  }

  const toggleSelect = (id) => {
    setSelectedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleExportSelected = async () => {
    if (isExporting || selectedIds.size === 0) return
    const entries = diceLibrary.filter(e => selectedIds.has(e.id))
    setIsExporting(true)
    try {
      await exportLibraryEntries(entries, loadedFonts)
    } catch (e) {
      console.error('Library export failed:', e)
    } finally {
      setIsExporting(false)
    }
  }

  return (
    <div className="dice-library">
      {diceLibrary.length === 0 ? (
        <p className="library-empty">Nothing saved yet. Dice and sets you save in the Export step appear here.</p>
      ) : (
        <div className="library-list">
          {diceLibrary.map(entry => (
            <div
              key={entry.id}
              className={`library-card${selectedIds.has(entry.id) ? ' selected' : ''}`}
            >
              <label className="library-select" title="Select for export" onClick={e => e.stopPropagation()}>
                <input
                  type="checkbox"
                  checked={selectedIds.has(entry.id)}
                  onChange={() => toggleSelect(entry.id)}
                />
              </label>
              <div className="library-thumb">
                {entry.kind === 'set'
                  ? <span className="library-lineup">{entry.dice.slice(0, 4).map((d, i) => <DieDrawing key={i} diceType={d.diceType} diceShape={d.diceShape} />)}</span>
                  : entry.thumbnail
                  ? <img src={entry.thumbnail} alt={entry.name} />
                  : <DieDrawing diceType={entry.diceType} diceShape={entry.diceShape} />
                }
              </div>
              <div className="library-info">
                {editingId === entry.id ? (
                  <input
                    className="library-name-input"
                    value={editName}
                    autoFocus
                    onChange={e => setEditName(e.target.value)}
                    onBlur={() => commitRename(entry.id)}
                    onKeyDown={e => { if (e.key === 'Enter') commitRename(entry.id) }}
                    onClick={e => e.stopPropagation()}
                  />
                ) : (
                  <span className="library-name" onClick={e => { e.stopPropagation(); startRename(entry) }} title="Click to rename">
                    {entry.name}
                  </span>
                )}
                <span className="library-meta">{entry.kind === 'set'
                  ? `Set of ${entry.dice.length}: ${entry.dice.map(d => d.diceType.toUpperCase()).join(', ')}`
                  : `${dieName(entry)}, ${entry.sizeInMM} mm`}</span>
              </div>
              <div className="library-actions">
                <button className="btn btn-small" onClick={() => open(entry)}>Open</button>
                <button className="btn-library-delete" onClick={() => { if (window.confirm(`Delete "${entry.name}" from My dice?`)) deleteDiceFromLibrary(entry.id) }} aria-label={`Delete ${entry.name}`} title="Delete">×</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {diceLibrary.length > 0 && (
        <button className="btn btn-large" onClick={handleExportSelected} disabled={isExporting || selectedIds.size === 0}>
          {isExporting ? 'Exporting…' : selectedIds.size ? `Export ${selectedIds.size} without supports` : 'Tick dice or sets to export them together'}
        </button>
      )}
      <BackupButtons />
    </div>
  )
}
