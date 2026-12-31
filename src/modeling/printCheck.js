import { textLoops } from './TextEmbosser.js'
import { buildSVGShape } from './SVGEmbosser.js'
import { describeDie } from './buildDie.js'
import { fitTextToFaces } from '../geometry/faceBorders.js'
import { geometries } from '@jscad/modeling'

/*
 * Looks for detail that is likely to be lost in printing. Numbers always stay
 * on their faces (see fitTextToFaces), but can end up with very fine lines.
 */

export const THINNEST = 0.25 // lines and gaps finer than this easily fill in, break or lose their paint (mm)
const SHARE = 0.25          // how much of a number's outline may be finer, as serifs and points always are
const EDGE = 0.5            // nearest that artwork should come to the edge of its face (mm)
const STEP = 0.2            // how often to measure along an outline (mm)

/**
 * How thick lines are, and the gaps between them, measured straight across from
 * points all along the outline: { lines, gaps }, each a sorted list in mm.
 */
export function widthsOf(loops) {
  const edges = loops.flatMap(loop => loop.map((a, i) => [a, loop[(i + 1) % loop.length]]))
  const isInside = ([x, y]) => edges.reduce((is, [[ax, ay], [bx, by]]) =>
    ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax ? !is : is), false)
  const lines = [], gaps = []
  for (const [a, b] of edges) {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
    const length = Math.hypot(dx, dy)
    if (length < 1e-6) continue
    const steps = Math.max(1, Math.round(length / STEP))
    for (let i = 0; i < steps; i++) {
      // Short edges count for as much of the outline as they are
      const weight = length / steps
      const t = (i + 0.5) / steps
      const p = [a[0] + dx * t, a[1] + dy * t]
      for (const way of [1, -1]) {
        const n = [-dy / length * way, dx / length * way]
        const list = isInside([p[0] + n[0] * 1e-3, p[1] + n[1] * 1e-3]) ? lines : gaps
        let nearest = Infinity
        for (const [c, d] of edges) {
          const e = [d[0] - c[0], d[1] - c[1]]
          const across = n[0] * e[1] - n[1] * e[0]
          if (Math.abs(across) < 1e-9) continue
          const q = [c[0] - p[0], c[1] - p[1]]
          const far = (q[0] * e[1] - q[1] * e[0]) / across
          const along = (q[0] * n[1] - q[1] * n[0]) / across
          if (far > 1e-4 && far < nearest && along >= 0 && along <= 1) nearest = far
        }
        list.push({ width: nearest, weight })
      }
    }
  }
  return { lines, gaps }
}

/** The width that this share of the outline is finer than */
function widthAt(list, share) {
  const sorted = [...list].sort((a, b) => a.width - b.width)
  let left = share * list.reduce((sum, w) => sum + w.weight, 0)
  for (const { width, weight } of sorted) if ((left -= weight) <= 0) return width
  return Infinity
}

const measured = new Map() // sizes only scale the result, so measure each text in each font once
function textWidths(text, fontObj) {
  const key = `${fontObj.name}|${text}`
  const known = measured.get(key)
  if (known?.font === fontObj.font) return known.widths
  const { loops } = textLoops({ text, size: 10 }, fontObj.font)
  const { lines, gaps } = widthsOf(loops)
  const widths = { line: widthAt(lines, SHARE) / 10, gap: widthAt(gaps, SHARE) / 10 }
  measured.set(key, { font: fontObj.font, widths })
  return widths
}

/** Whether artwork comes too near the edge of its face */
function isNearEdge(face, art) {
  const shape = buildSVGShape(face, art)
  if (!shape) return false
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const limits = face.vertices.map((a, i) => {
    const b = face.vertices[(i + 1) % face.vertices.length]
    const e = b.map((x, k) => x - a[k])
    const out = [e[1] * face.normal[2] - e[2] * face.normal[1], e[2] * face.normal[0] - e[0] * face.normal[2], e[0] * face.normal[1] - e[1] * face.normal[0]]
    const length = Math.hypot(...out) * Math.sign(dot(out, a.map((x, k) => x - face.center[k])) || 1)
    const n = out.map(x => x / length)
    return { n, at: dot(n, a) - EDGE }
  })
  return geometries.geom3.toPolygons(shape).some(p => p.vertices.some(v => limits.some(l => dot(l.n, v) > l.at)))
}

/**
 * What may not print well on a die.
 * @returns {Array} [{ kind: 'line' | 'gap' | 'edge', texts: string[], width: number }]
 */
export function checkPrint(die, fonts) {
  const { faceDescriptors } = describeDie(die)
  const found = { line: new Map(), gap: new Map() }
  const nearEdge = []
  fitTextToFaces(faceDescriptors, die.faces, fonts).forEach((content, i) => {
    const face = faceDescriptors[i]
    if (!content || !face) return
    for (const t of content.texts) {
      if (!t.text.trim() || !fonts[t.fontIndex]?.font) continue
      const widths = textWidths(t.text, fonts[t.fontIndex])
      for (const kind of ['line', 'gap']) {
        const width = widths[kind] * t.size
        if (width < THINNEST) found[kind].set(t.text, Math.min(width, found[kind].get(t.text) ?? Infinity))
      }
    }
    if (content.svgs?.some(s => s.svgData && isNearEdge(face, s))) nearEdge.push(content.texts.map(t => t.text).filter(Boolean).join(', ') || String(i + 1))
  })
  return [
    ...Object.entries(found).filter(([, texts]) => texts.size)
      .map(([kind, texts]) => ({ kind, texts: [...texts.keys()], width: Math.min(...texts.values()) })),
    ...(nearEdge.length ? [{ kind: 'edge', texts: nearEdge, width: EDGE }] : []),
  ]
}
