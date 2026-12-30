import { useDiceStore } from '../state/useDiceStore.js'
import { RangeRow } from './RangeRow.jsx'
import { FineTune } from './FineTune.jsx'
import { StyleFields } from './StyleFields.jsx'

/** The text on one face */
export function TextTab({ faceIndex }) {
  const face = useDiceStore(s => s.faces[faceIndex])
  const updateTextEntry = useDiceStore(s => s.updateTextEntry)
  const removeTextEntry = useDiceStore(s => s.removeTextEntry)
  const addTextEntry = useDiceStore(s => s.addTextEntry)

  return (
    <div className="text-tab">
      {face.texts.map((entry) => (
        <TextEntry
          key={entry.id}
          entry={entry}
          onUpdate={(updates) => updateTextEntry(faceIndex, entry.id, updates)}
          onRemove={() => removeTextEntry(faceIndex, entry.id)}
          canRemove={face.texts.length > 1}
        />
      ))}
      <button className="btn-add" onClick={() => addTextEntry(faceIndex)}>
        Add more text to this face
      </button>
    </div>
  )
}

function TextEntry({ entry, onUpdate, onRemove, canRemove }) {
  return (
    <div className="entry-card">
      <div className="entry-row">
        <input
          className="text-input"
          type="text"
          aria-label="Text on this face"
          value={entry.text}
          placeholder="Text…"
          onChange={e => onUpdate({ text: e.target.value })}
        />
        {canRemove && (
          <button className="btn-remove" onClick={onRemove} title="Remove" aria-label="Remove this text">×</button>
        )}
      </div>

      <StyleFields value={{ ...entry, mode: entry.mode || 'cut', decorator: entry.decorator || 'none' }} onUpdate={onUpdate} />

      <FineTune label="Position and rotation">
        <RangeRow label="Left / right" min={-1} max={1} step={0.05} value={entry.x}
          onChange={v => onUpdate({ x: v })} />
        <RangeRow label="Down / up" min={-1} max={1} step={0.05} value={entry.y}
          onChange={v => onUpdate({ y: v })} />
        <RangeRow label="Rotation" unit="°" min={-180} max={180} step={1} value={entry.rot}
          onChange={v => onUpdate({ rot: v })} />
        {(entry.decorator === 'underline' || entry.decorator === 'dot') && (
          <>
            <RangeRow label="Mark size" min={0.2} max={3} step={0.1} value={entry.decoratorSize ?? 1.0}
              onChange={v => onUpdate({ decoratorSize: v })} />
            <RangeRow label="Mark left / right" unit="mm" min={-10} max={10} step={0.1} value={entry.decoratorX ?? 0}
              onChange={v => onUpdate({ decoratorX: v })} />
            <RangeRow label="Mark down / up" unit="mm" min={-10} max={10} step={0.1} value={entry.decoratorY ?? 0}
              onChange={v => onUpdate({ decoratorY: v })} />
          </>
        )}
      </FineTune>
    </div>
  )
}
