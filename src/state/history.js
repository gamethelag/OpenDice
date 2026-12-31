import { create } from 'zustand'
import { DESIGN_FIELDS, designKey } from './setDice.js'

/*
 * Undo and redo. Every change to a design or to its settings is a step. Looking
 * at another die is not, but undoing a change goes back to the die it was made on.
 */

const KEPT = ['dieSet', 'activeMember', 'designs', 'lastShapes', 'lastSingle', 'diceType', 'diceShape', ...DESIGN_FIELDS,
  'dieColor', 'engraveColor', 'supportsEnabled', 'supportSettings', 'caseSettings', 'blankExtra']
const MOST = 100      // steps kept
const TOGETHER = 800  // changes closer than this, as when typing or dragging, are one step (ms)

export const useHistory = create(() => ({ past: [], future: [] }))

const take = state => Object.fromEntries(KEPT.map(k => [k, state[k]]))
let store = null, current = null, last = 0, joining = false, restoring = false

/** Uploading a font moves the others along the list, which faces refer to by position */
function shiftFonts(snapshot) {
  const shift = faces => faces.map(f => ({
    ...f,
    texts: f.texts.map(t => ({ ...t, fontIndex: t.fontIndex + 1 })),
    ...(f.missed?.style?.fontIndex !== undefined && {
      missed: { ...f.missed, style: { ...f.missed.style, fontIndex: f.missed.style.fontIndex + 1 } },
    }),
  }))
  return {
    ...snapshot,
    faces: shift(snapshot.faces),
    designs: Object.fromEntries(Object.entries(snapshot.designs).map(([k, d]) => [k, { ...d, faces: shift(d.faces) }])),
  }
}

function onChange(state, before) {
  if (restoring) return
  if (state.loadedFonts !== before.loadedFonts && state.loadedFonts[1] === before.loadedFonts[0] && state.faces !== before.faces) {
    useHistory.setState(({ past, future }) => ({ past: past.map(shiftFonts), future: future.map(shiftFonts) }))
    current = take(state)
    return
  }
  const changed = KEPT.filter(k => state[k] !== current[k]
    && !(['supportSettings', 'caseSettings', 'pinLocations'].includes(k) && JSON.stringify(state[k]) === JSON.stringify(current[k])))
  if (!changed.length) return
  const previous = current
  current = take(state)

  const sameDice = state.dieSet?.members === previous.dieSet?.members
  // Naming or saving a set changes nothing about its dice
  if (sameDice && changed.length === 1 && changed[0] === 'dieSet') return
  if (sameDice && state.activeMember !== previous.activeMember) {
    const known = previous.designs[designKey(state.activeMember, state.diceType, state.diceShape)]
    if (known?.faces === state.faces) { joining = false; return } // only looking at another die
  }

  const now = Date.now()
  const same = joining && now - last < TOGETHER
  useHistory.setState(({ past }) => ({ past: same ? past : [...past.slice(1 - MOST), previous], future: [] }))
  last = now
  joining = true
}

function restore(snapshot) {
  const now = store.getState()
  const isSameSet = snapshot.dieSet?.members.some(m => now.dieSet?.members.some(n => n.id === m.id))
  const isSameDie = snapshot.activeMember === now.activeMember && snapshot.diceType === now.diceType && snapshot.diceShape === now.diceShape
  restoring = true
  store.setState({
    ...snapshot,
    dieSet: isSameSet ? { ...now.dieSet, members: snapshot.dieSet.members } : snapshot.dieSet, // keep its name, and where it is saved
    selectedFaceIndex: isSameDie ? now.selectedFaceIndex : null,
    pinMode: false,
    pickingLowest: false,
    showStart: false,
  })
  restoring = false
  current = take(store.getState())
  joining = false
}

export function undo() {
  const { past, future } = useHistory.getState()
  if (!past.length) return
  useHistory.setState({ past: past.slice(0, -1), future: [...future, current] })
  restore(past.at(-1))
}

export function redo() {
  const { past, future } = useHistory.getState()
  if (!future.length) return
  useHistory.setState({ past: [...past, current], future: future.slice(0, -1) })
  restore(future.at(-1))
}

/** The next change starts a new step, however soon it comes */
export const endStep = () => { joining = false }

/** Start noting changes to the store. Returns a function that stops it. */
export function startHistory(diceStore) {
  store = diceStore
  current = take(store.getState())
  joining = false
  useHistory.setState({ past: [], future: [] })
  return store.subscribe(onChange)
}

/** Ctrl+Z and Ctrl+Y, or Shift+Ctrl+Z. Text being typed has its own undo. */
export function listenForUndo() {
  const onKey = e => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return
    const key = e.key.toLowerCase()
    if (key !== 'z' && key !== 'y') return
    if (e.target.matches?.('textarea, input:not([type=range]):not([type=checkbox]):not([type=color])')) return
    e.preventDefault()
    if (key === 'y' || e.shiftKey) redo()
    else undo()
  }
  window.addEventListener('keydown', onKey)
  window.addEventListener('pointerdown', endStep, true)
  window.addEventListener('click', endStep, true)
  return () => {
    window.removeEventListener('keydown', onKey)
    window.removeEventListener('pointerdown', endStep, true)
    window.removeEventListener('click', endStep, true)
  }
}
