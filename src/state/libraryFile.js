import { DIE_SHAPES } from '../geometry/dieShapes.js'
import { describeDie } from '../modeling/buildDie.js'
import { DESIGN_FIELDS } from './setDice.js'

/*
 * My dice as a file, to keep safe or to move to another computer. What comes
 * back may be from anywhere, so everything in it is checked first.
 */

const CLASSIC = ['d2', 'd4', 'd6', 'd8', 'd10', 'd%', 'd12', 'd20']
const COLOR = /^#[0-9a-f]{6}$/i

export const makeBackup = ({ diceLibrary, printNotes, defaults }) =>
  JSON.stringify({ app: 'OpenDice', version: 1, savedAt: new Date().toISOString(), dice: diceLibrary, printNotes, defaults })

const isNumber = x => typeof x === 'number' && Number.isFinite(x)
const mode = x => (x === 'emboss' ? 'emboss' : 'cut')
const num = (x, usual, low = -1000, high = 1000) => (isNumber(x) ? Math.min(high, Math.max(low, x)) : usual)
const cleanName = (x, usual) => (typeof x === 'string' && x.trim() ? x.trim().slice(0, 200) : usual)
const cleanDate = x => (typeof x === 'string' && !isNaN(Date.parse(x)) ? x : new Date(0).toISOString())

function cleanFace(face, index, uid) {
  const { texts, svgs, border, custom } = face
  return {
    index,
    texts: (Array.isArray(texts) ? texts : []).slice(0, 20).map(t => ({
      id: uid(),
      text: String(t.text ?? '').slice(0, 40),
      fontIndex: num(t.fontIndex, 0, 0),
      ...(typeof t.fontName === 'string' && { fontName: t.fontName }),
      size: num(t.size, 6, 0.1, 100), x: num(t.x, 0), y: num(t.y, 0), rot: num(t.rot, 0),
      depth: num(t.depth, 0.8, 0.05, 5), mode: mode(t.mode),
      decorator: ['underline', 'dot'].includes(t.decorator) ? t.decorator : 'none',
      decoratorSize: num(t.decoratorSize, 1), decoratorX: num(t.decoratorX, 0), decoratorY: num(t.decoratorY, 0),
    })),
    svgs: (Array.isArray(svgs) ? svgs : []).filter(s => typeof s.svgData === 'string').slice(0, 20).map(s => ({
      id: uid(), svgData: s.svgData, name: cleanName(s.name, 'image.svg'),
      scale: num(s.scale, 0.8, 0.01, 10), x: num(s.x, 0), y: num(s.y, 0), rot: num(s.rot, 0), depth: num(s.depth, 0.8, 0.05, 5), mode: mode(s.mode),
    })),
    ...(border && typeof border.style === 'string' && {
      border: Object.fromEntries(Object.entries(border).filter(([, v]) => isNumber(v) || typeof v === 'string')),
    }),
    ...(custom === true && { custom }),
  }
}

/** A saved die with only what belongs in one, or an error if it can't be made */
function cleanDie(die, uid) {
  const { diceType } = die
  if (!CLASSIC.includes(diceType) && !Object.hasOwn(DIE_SHAPES, diceType)) throw new Error('unknown die')
  const diceShape = (DIE_SHAPES[diceType] ?? []).some(s => s.id === die.diceShape) ? die.diceShape : null
  const fields = Object.fromEntries(DESIGN_FIELDS.filter(k => k !== 'pinLocations' && k !== 'faces')
    .map(k => [k, isNumber(die[k]) || (['pose', 'rounding'].includes(k) && die[k] && typeof die[k] === 'object') ? die[k] : null]))
  if (!(fields.sizeInMM >= 1 && fields.sizeInMM <= 300) || !Array.isArray(die.faces)) throw new Error('no size or faces')
  const clean = { diceType, diceShape, ...fields, faces: die.faces.map((f, i) => cleanFace(f, i, uid)) }
  if (describeDie(clean).faceDescriptors.length !== clean.faces.length) throw new Error('wrong number of faces')
  return clean
}

function cleanEntry(entry, uid) {
  const common = {
    id: String(entry.id ?? uid()),
    name: cleanName(entry.name, 'Restored'),
    dieColor: COLOR.test(entry.dieColor) ? entry.dieColor : '#FF8826',
    engraveColor: COLOR.test(entry.engraveColor) ? entry.engraveColor : '#3a2a18',
    savedAt: cleanDate(entry.savedAt),
  }
  if (entry.kind === 'set') {
    if (!Array.isArray(entry.dice) || !entry.dice.length || entry.dice.length > 100) throw new Error('no dice')
    return { ...common, kind: 'set', dice: entry.dice.map(d => cleanDie(d, uid)) }
  }
  const picture = typeof entry.thumbnail === 'string' && /^data:image\/(png|jpeg|webp);/.test(entry.thumbnail) ? entry.thumbnail : null
  return { ...common, ...cleanDie(entry, uid), thumbnail: picture }
}

/**
 * Read a backup.
 * @returns {{ entries: Array, unreadable: number, printNotes: Array, defaults: object }}
 */
export function readBackup(text, uid) {
  let file
  try { file = JSON.parse(text) } catch { throw new Error('it is not an OpenDice backup') }
  if (file?.app !== 'OpenDice' || !Array.isArray(file.dice)) throw new Error('it is not an OpenDice backup')
  if (file.version > 1) throw new Error('it was made by a newer version of OpenDice')
  let unreadable = 0
  const entries = file.dice.flatMap(e => {
    try { return [cleanEntry(e, uid)] } catch { unreadable++; return [] }
  })
  const printNotes = (Array.isArray(file.printNotes) ? file.printNotes : [])
    .filter(n => n && ['supports', 'case'].includes(n.kind) && n.settings && typeof n.settings === 'object')
    .map(n => ({
      id: String(n.id ?? uid()), kind: n.kind, settings: n.settings, date: cleanDate(n.date),
      worked: n.worked === true, note: String(n.note ?? '').slice(0, 1000),
    }))
  return { entries, unreadable, printNotes, defaults: file.defaults && typeof file.defaults === 'object' ? file.defaults : {} }
}

const contentOf = entry => JSON.stringify(entry, (key, value) => (['id', 'thumbnail', 'fontIndex'].includes(key) ? undefined : value))

/** Put restored dice with the ones already there. Nothing is replaced: one that differs is kept as well. */
export function mergeLibrary(library, entries, uid) {
  const known = new Map(library.map(e => {
    let clean = e
    try { clean = cleanEntry(e, uid) } catch { /* compare it as it is */ }
    return [String(e.id), contentOf(clean)]
  }))
  const added = entries.filter(e => known.get(e.id) !== contentOf(e))
    .map(e => (known.has(e.id) ? { ...e, id: uid(), name: `${e.name} (restored)` } : e))
  return { library: [...library, ...added], added: added.length, same: entries.length - added.length }
}
