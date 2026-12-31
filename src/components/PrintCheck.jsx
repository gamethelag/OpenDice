import { useMemo } from 'react'
import { useDiceStore } from '../state/useDiceStore.js'
import { checkPrint, THINNEST } from '../modeling/printCheck.js'
import { dieName } from '../geometry/dieInfo.js'

const list = texts => (texts.length > 6 ? `${texts.slice(0, 5).join(', ')} and ${texts.length - 5} more` : texts.join(', ').replace(/, ([^,]*)$/, ' and $1'))

const SAY = {
  line: ({ texts, width }) => `Fine lines in ${list(texts)}, down to ${width.toFixed(2)} mm.`,
  gap: ({ texts, width }) => `Narrow gaps in ${list(texts)}, down to ${width.toFixed(2)} mm.`,
  edge: ({ texts, width }) => `Artwork less than ${width} mm from the edge of its face, on ${list(texts)}.`,
}

/** Warns of detail that is likely to be lost in printing. dice: as from getSetDice */
export function PrintCheck({ dice, quietWhenFine = false }) {
  const loadedFonts = useDiceStore(s => s.loadedFonts)
  const design = JSON.stringify(dice.map(({ pinLocations: _, ...d }) => d)) // eslint-disable-line no-unused-vars
  const found = useMemo(() => (loadedFonts.length ? JSON.parse(design).flatMap((d, i) =>
    checkPrint(d, loadedFonts).map(problem => ({ key: `${i}/${problem.kind}`, name: dieName(d), problem }))) : []), [design, loadedFonts])
  if (!found.length) {
    return quietWhenFine ? null : <p className="quiet">Detail check: no lines, gaps or artwork look too fine to print.</p>
  }
  const isFine = found.some(f => f.problem.kind !== 'edge')
  return (
    <div className="notice print-check" role="status">
      <p><strong>Some detail may not print well</strong></p>
      <ul>{found.map(({ key, name, problem }) => <li key={key}>{dice.length > 1 && `${name}: `}{SAY[problem.kind](problem)}</li>)}</ul>
      {isFine && <p>Under {THINNEST} mm, detail easily fills with resin or breaks. Larger numbers or a bolder font will help.</p>}
    </div>
  )
}
