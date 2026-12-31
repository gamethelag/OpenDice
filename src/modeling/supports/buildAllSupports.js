import * as jscad from '@jscad/modeling'
import { buildVertexBumpers } from './VertexBumperBuilder.js'
import { planColumns, buildColumn, bendOf, columnHitsFin, buildRaft } from './ResinSupportBuilder.js'
import { toMesh, openEdges } from '../../export/writeSTL.js'
import { planOffsetFins, buildOffsetFin, finContacts } from './OffsetFinBuilder.js'

const { union } = jscad.booleans
const { translate } = jscad.transforms
const { geom3 } = jscad.geometries
const { measureBoundingBox } = jscad.measurements

const as = kind => shape => ({ ...shape, kind })

const SAME_COLUMN = 0.8 // how far a removed column can have moved since, as settings change (mm)
const ENOUGH_FINS = 3
const STEEPEST = 82 // steepest face worth holding, in degrees from flat

/**
 * Build every support shape for a finished die (engraving already applied).
 *
 * @param {object} solid            the die, as a JSCAD geom3
 * @param {Array}  faceDescriptors  full face descriptor array
 * @param {object} settings         supportSettings from the Zustand store
 * @param {Array}  pinLocations     where the user placed a column, or removed one: [{ id, faceIndex, u, v, removed }]
 * @param {object} blank            the die before engraving, as a JSCAD geom3
 * @returns {Array} JSCAD geom3 shapes, each with a `kind`: 'fin', 'column', 'placed'
 *   (a column put there by the user), 'raft' or 'bumper'. Columns also have `column`, saying where they are. They overlap each other and the die.
 */
export function buildSupportShapes(solid, faceDescriptors, settings, pinLocations = [], blank = null) {
  if (!faceDescriptors?.length) return []

  // buildVertexBumpers removes the duplicates left by neighbouring faces
  // Rounded dice have no sharp corners to protect
  const rounded = faceDescriptors.some(f => f.rounded)
  const bumpers = settings.bumpers.enabled && !rounded
    ? buildVertexBumpers(faceDescriptors.flatMap(f => f.vertices), settings.bumpers).map(as('bumper'))
    : []
  const { base, columns, fins, placed } = settings
  const placedPins = placed.enabled ? pinLocations.filter(p => !p.removed) : []

  // A tall, narrow die can have no underside shallow enough to need support.
  // It would then hang from the tip of one column, so always hold its shallowest faces.
  const down = Math.max(...faceDescriptors.map(f => -f.normal[1]))
  const supportAngle = Math.max(base.overhangAngle, Math.acos(Math.min(1, down)) * 180 / Math.PI + 0.1)

  // Those faces may be too narrow for fins, so take in steeper ones until there
  // are enough to keep a tall die from swaying as it prints.
  const angles = [supportAngle, ...faceDescriptors
    .map(f => Math.acos(Math.max(-1, Math.min(1, -f.normal[1]))) * 180 / Math.PI + 0.1)
    .filter(a => a > supportAngle && a < STEEPEST).sort((a, b) => a - b)]
  let finPlan = [], finAngle = supportAngle
  for (const angle of angles) {
    finPlan = planOffsetFins(faceDescriptors, fins, angle)
    finAngle = angle
    if (finPlan.length >= ENOUGH_FINS) break
  }
  if (!fins.enabled) finPlan = []

  // The raft, or the build plate without one, sits `lift` below the die's lowest point
  let minY = Infinity
  for (const g of [solid, ...bumpers]) minY = Math.min(minY, measureBoundingBox(g)[0][1])
  const raftTop = minY - base.lift
  const levels = { raftTop, raftBottom: base.raft ? raftTop - base.raftThickness : raftTop }

  let tips = []
  if (columns.enabled || placedPins.length) {
    const pointsOf = pins => pins.flatMap(({ id, faceIndex, u, v }) => {
      const f = faceDescriptors[faceIndex]
      if (!f) return []
      return [[...[0, 1, 2].map(i => f.center[i] + (u * f.uBasis[i] + v * f.vBasis[i]) * f.faceRadius), id]]
    })
    const manualPoints = pointsOf(placedPins)
    const plan = planColumns([solid, ...bumpers], faceDescriptors, columns, fins.enabled ? supportAngle : finAngle + 1, manualPoints, finPlan, rounded ? blank : null,
      { hitsFin: tip => columnHitsFin(tip, columns, levels, finPlan, fins.thickness), contacts: finPlan.flatMap(f => finContacts(f, fins, 0.1)) })
    if (plan.skipped) {
      console.warn(`[supports] ${plan.skipped} placed support(s) skipped: not on an underside`)
    }
    tips = plan.tips
    for (const [x, , z] of pointsOf(pinLocations.filter(p => p.removed))) {
      const away = t => Math.hypot(t.x - x, t.z - z)
      const nearest = tips.filter(t => t.kind !== 'manual' && away(t) < SAME_COLUMN).sort((a, b) => away(a) - away(b))[0]
      if (nearest) tips = tips.filter(t => t !== nearest)
    }
  }
  if (!tips.length && !finPlan.length) return bumpers

  const kneeOf = t => bendOf(t, columns, levels)?.knee
  const feet = [
    ...tips.map(t => { const [x, , z] = kneeOf(t) ?? [t.x, 0, t.z]; return [x, z] }),
    ...finPlan.flatMap(({ a, b }) => [[a[0], a[2]], [b[0], b[2]]]),
  ]
  return [
    ...bumpers,
    ...(base.raft ? [as('raft')(buildRaft(feet, levels))] : []),
    ...tips.map(t => ({
      ...as(t.kind === 'manual' ? 'placed' : 'column')(buildColumn(t, columns, levels)),
      column: { id: t.id, needed: t.needed, top: [t.x, t.y, t.z], knee: kneeOf(t), bottom: raftTop, radius: columns.columnDiameter / 2 },
    })),
    ...finPlan.map(f => ({ ...as('fin')(buildOffsetFin(f, fins, levels)), across: f.across, line: [f.a, f.b] })),
  ]
}

/** The shapes of each kind in one geometry, without merging them: fast, for the preview only */
export function combineForPreview(shapes) {
  return [...new Set(shapes.map(s => s.kind))].map(kind => ({
    kind, columns: shapes.filter(s => s.kind === kind && s.column).map(s => s.column),
    geom: geom3.create(shapes.filter(s => s.kind === kind).flatMap(s => geom3.toPolygons(s))),
  }))
}

/** Properly merge supports into the die, for export */
export function unionSupports(solid, shapes) {
  if (!shapes.length) return solid
  // Very rarely, merging everything at once goes wrong where surfaces line up
  // exactly. Taking it in a different order, which is slower, gets round that.
  const ways = [
    () => union(solid, ...shapes),
    () => union(solid, union(...shapes)),
    // Or move the supports by less than a printer can show
    ...[0.0017, -0.0029, 0.0043].map(d => () => union(solid, ...shapes.map((s, i) => translate([d * (1 + i % 3), 0, d * (1 + i % 5) / 2], s)))),
    () => shapes.reduce((all, s) => union(all, s), solid),
  ]
  let merged
  for (const merge of ways) {
    merged = merge()
    if (!openEdges(toMesh(merged).triangles)) return merged
  }
  console.warn('[supports] the merged model is not completely closed')
  return merged
}
