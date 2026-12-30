import { outlineAround } from '../../geometry/outlineAround.js'
import { loft } from './loft.js'
import { buildUndersideMap, findIslands } from './undersideMap.js'


const PITCH = 0.1          // underside scan resolution (mm)
const ISLAND_RISE = 0.14 // unsupported height that counts as an island (mm)
const FINE_PITCH = 0.05    // a closer scan, for slivers that fall between cells of the first (mm)
const FINE_RISE = 0.16     // unsupported height that counts as an island in it (mm)
const FIRST_LAYERS = 0.12  // how far above its lowest point an island's tip may start (mm)
const ISLAND_SPACING = 1.8 // furthest apart that tips on one island are placed (mm)
const CORNER_SPACING = 0.7 // closest together that tips at the corners of numbers are placed (mm)
const FIN_HOLDS = 4        // points of a fin, 0.1 mm apart, that must touch an island to hold it
const FINEST_TIP = 0.2     // tip for islands too small for a normal one (mm)
const TIP_LENGTH = 2       // length of the cone between column and die (mm)
const FOOT_FLARE = 1.4     // column foot width relative to the column
const RAFT_MARGIN = 2.8    // raft beyond the outermost support centre (mm)
const SEGMENTS = 12
const MOST_LEAN = 60 * Math.PI / 180 // a tip leaning further than this would sag as it prints

/**
 * Work out where a die needs supporting when resin printed.
 *
 * Islands always get a support. Shallow undersides are then filled in, lowest
 * points first, so that nowhere is further than `spacing` from a support.
 * Those extra tips stay off engravings so they don't scar the numbers.
 *
 * No automatic column runs into a fin, unless a loose part has nowhere else to be held.
 *
 * @param {Array}  geoms            geom3 solids making up the finished model
 * @param {Array}  faceDescriptors  die faces, used to recognise engraved areas
 * @param {object} settings         supportSettings.columns from the store; if not enabled, only manualPoints get one
 * @param {number} overhangAngle    support undersides up to this angle from level
 * @param {Array}  manualPoints     [x, y, z, id] points the user asked to support
 * @param {Array}  fins             planned offset fins, which already support what they touch
 * @param {object} blank            the die before engraving; only needed if it is rounded
 * @param {Function} hitsFin        (tip) => whether its column would run into a fin
 * @param {Array}  contacts         points where the fins touch the die
 * @returns {{ tips: Array, skipped: number }}
 */
export function planColumns(geoms, faceDescriptors, settings, overhangAngle, manualPoints = [], fins = [], blank = null, { hitsFin = () => false, contacts = [] } = {}) {
  const { spacing, tipDiameter, columnDiameter } = settings
  const tipR = tipDiameter / 2
  const columnR = Math.max(columnDiameter / 2, tipR)
  const maxSlope = Math.tan(overhangAngle * Math.PI / 180)

  const map = buildUndersideMap(geoms, PITCH)
  const { height, slope } = map

  // The die is convex, so its bare underside is the highest of its lower face planes
  const lowerFaces = faceDescriptors.filter(f => f.normal[1] < -1e-3)
  // (rounded dice are not that simple, so theirs is measured)
  const blankMap = blank && buildUndersideMap([blank], PITCH, map)
  const bareHeight = (x, z) => blankMap ? blankMap.height[blankMap.cellAt(x, z)] : Math.max(...lowerFaces.map(({ center: c, normal: n }) =>
    c[1] - (n[0] * (x - c[0]) + n[2] * (z - c[2])) / n[1]))

  // Would a column to this cell hit the die anywhere other than at its tip?
  const columnFits = k => {
    let ok = true
    map.forNear(k, columnR, (n, d) => {
      if (n < 0 || d <= tipR + PITCH / 2) return // the rim of the tip is sunk into a sloping face
      const coneDrop = columnR > tipR ? tipLength(slope[k], columnR) * (d - tipR) / (columnR - tipR) : 0
      if (height[n] < height[k] - coneDrop) ok = false
    })
    return ok
  }

  // Smooth, un-engraved surface under the whole tip, so it attaches cleanly
  const tipSitsFlat = (k, radius = tipR + PITCH) => {
    if (height[k] > bareHeight(map.x(k), map.z(k)) + 0.05) return false
    let ok = true
    map.forNear(k, radius, (n, d) => {
      if (n < 0 || Math.abs(height[n] - height[k]) > slope[k] * d + 0.05) ok = false
    })
    return ok
  }

  const finCells = contacts.map(([x, , z]) => map.cellAt(x, z))
  const tips = []
  const makeTip = (k, kind, diameter = tipDiameter) => {
    const tip = {
      diameter,
      x: map.x(k), y: height[k], z: map.z(k), slope: slope[k], riseX: map.riseX[k], riseZ: map.riseZ[k], kind,
    }
    if (settings.square && !blankMap) {
      // The face itself is a truer guide than a scan with engraving in it
      const depth = ({ center: c, normal: n }) => n[0] * (tip.x - c[0]) + n[1] * (tip.y - c[1]) + n[2] * (tip.z - c[2])
      const [nx, ny, nz] = lowerFaces.reduce((a, b) => (depth(b) > depth(a) ? b : a)).normal
      Object.assign(tip, { slope: Math.hypot(nx, nz) / -ny, riseX: -nx / ny, riseZ: -nz / ny })
    }
    return tip
  }
  const addTip = (...args) => tips.push(makeTip(...args))
  const isClear = k => !fins.length || !hitsFin(makeTip(k))
  const isCovered = k => {
    const x = map.x(k), z = map.z(k)
    return tips.some(t => Math.hypot(t.x - x, t.z - z) < spacing) || fins.some(f => toFin(x, z, f) < spacing)
  }

  // An island can start on the wall of an engraving. Land the tip on the face
  // beside it instead, on the uphill side so that it stays on the same island.
  const settle = k => {
    // Raised decoration hangs below the face, and has to be held itself
    if (height[k] < bareHeight(map.x(k), map.z(k)) - 0.05) return k
    let best = k, bestD = Infinity
    map.forNear(k, 0.5, (n, d) => {
      if (n < 0 || d >= bestD || height[n] < height[k] - 0.05) return
      if (Math.abs(height[n] - bareHeight(map.x(n), map.z(n))) < 0.05) { best = n; bestD = d }
    })
    return best
  }

  /**
   * Support something that starts in mid-air, such as the middle of an engraved
   * 0, 4, 6, 8 or 9. Until it joins the rest of the die, only tips inside it
   * hold it: those on the face around it don't count.
   */
  const supportIsland = ({ cell, region }) => {
    if (!region) {
      const k = settle(cell)
      addTip(k, 'island')
      tips.at(-1).needed = !isClear(k)
      return
    }

    // Tips belong on its surface, not on the walls of the carving around it
    const onSurface = new Set([...region].filter(k => height[k] < bareHeight(map.x(k), map.z(k)) + 0.05))
    const inside = onSurface.size ? onSurface : region
    // Room for a tip around a cell, up to a full tip, without leaving the island
    const room = k => {
      let r = tipR
      map.forNear(k, tipR + PITCH, (n, d) => { if (!inside.has(n)) r = Math.min(r, d - PITCH / 2) })
      return r
    }
    const lowest = Array.from(inside).reduce((a, b) => (height[b] < height[a] ? b : a))
    const low = height[lowest]
    // Its first layers. Other parts of it may start as low, but only join up with these further up.
    const first = new Set([lowest])
    for (const k of first) map.forNear(k, PITCH * 1.5, n => { if (inside.has(n) && height[n] <= low + FIRST_LAYERS) first.add(n) })
    let widest = 0
    const spots = []
    for (const k of inside) {
      const r = room(k)
      widest = Math.max(widest, r)
      // Hold it from its first layers, and as far inside its edges as that allows
      if (!first.has(k)) continue
      spots.push({ k, r, score: r - 0.1 * Math.hypot(map.x(k) - map.x(cell), map.z(k) - map.z(cell)) })
    }
    spots.sort((a, b) => b.score - a.score)
    let best = spots[0], needed = false, straight = false
    if (!isClear(best.k)) {
      // Nothing to add if the fin itself holds it from its first layers
      if (finCells.filter(k => first.has(k)).length >= FIN_HOLDS) return
      // Move away from the fin if there is room to, or go straight down instead of leaning into it
      const roomy = spots.filter(s => s.r >= Math.min(best.r, FINEST_TIP / 2))
      const clear = roomy.find(s => isClear(s.k))
      const upright = !clear && roomy.find(s => !hitsFin({ ...makeTip(s.k), straight: true }))
      straight = Boolean(upright)
      needed = !clear && !upright
      best = clear || upright || best
      if (!needed) widest = best.r
    }
    const diameter = Math.min(tipDiameter, Math.max(FINEST_TIP, 2 * widest))
    addTip(best.k, 'island', diameter)
    Object.assign(tips.at(-1), { needed, straight })

    // Larger ones need more than one tip to stay put while they peel off the film
    const own = [best.k]
    const more = [...inside].filter(k => slope[k] <= maxSlope && room(k) >= tipR && tipSitsFlat(k) && columnFits(k) && isClear(k))
      .sort((a, b) => height[a] - height[b])
    for (const k of more) {
      if (own.some(o => Math.hypot(map.x(k) - map.x(o), map.z(k) - map.z(o)) < Math.min(spacing, ISLAND_SPACING))) continue
      own.push(k)
      addTip(k, 'island')
    }
  }
  if (settings.enabled) findIslands(map, ISLAND_RISE).forEach(supportIsland)

  const fine = settings.enabled && buildUndersideMap(geoms, FINE_PITCH)
  for (const { cell, region } of fine ? findIslands(fine, FINE_RISE) : []) {
    if (!region) continue
    const cells = new Set(Array.from(region, k => map.cellAt(fine.x(k), fine.z(k))).filter(k => k >= 0 && height[k] < Infinity))
    if (!cells.size || tips.some(t => t.kind === 'island' && cells.has(map.cellAt(t.x, t.z)))) continue
    supportIsland({ cell: map.cellAt(fine.x(cell), fine.z(cell)), region: cells })
  }

  // How far below a point on the plain face the die may start: raised numbers hang down further where it is steep
  const reach = k => 1.5 * Math.hypot(1, Math.min(slope[k], maxSlope))

  let skipped = 0
  for (const [x, y, z, id] of manualPoints) {
    const k = map.cellAt(x, z)
    // Only undersides can be reached: skip points with more die beneath them
    if (k < 0 || height[k] === Infinity || y - height[k] > reach(k)) { skipped++; continue }
    addTip(k, 'manual')
    tips.at(-1).id = id
  }

  if (!settings.enabled) return { tips, skipped }

  // The corners of numbers, if asked for, except where a fin is in the way.
  // Corners close together share one, as each leaves a small mark.
  if (settings.numberCorners) {
    for (const [x, y, z] of faceDescriptors.flatMap(f => f.numberCorners ?? [])) {
      const k = map.cellAt(x, z)
      if (k < 0 || height[k] === Infinity || Math.abs(y - height[k]) > reach(k)) continue
      let best = -1, bestD = Infinity, diameter = tipDiameter
      const look = radius => map.forNear(k, 0.6, (n, d) => {
        // On the same surface, not the face beside a raised number
        if (n >= 0 && d < bestD && Math.abs(height[n] - height[k]) < slope[n] * d + 0.05 && slope[n] <= maxSlope && tipSitsFlat(n, radius) && columnFits(n) && isClear(n)) { best = n; bestD = d }
      })
      look()
      if (best < 0) { // a thin stroke only has room for a fine tip
        look(PITCH)
        diameter = Math.min(tipDiameter, FINEST_TIP)
      }
      let at = best < 0 ? null : [map.x(best), map.z(best)]
      if (!at) { // or a very thin one, which falls between cells of the first scan
        const near = fine.cellAt(x, z)
        if (near >= 0) fine.forNear(near, 0.6, (n, d) => {
          if (n < 0 || d >= bestD || Math.abs(fine.height[n] - height[k]) >= fine.slope[n] * d + 0.05 || fine.slope[n] > maxSlope
            || fine.height[n] > bareHeight(fine.x(n), fine.z(n)) + 0.05) return // not inside an engraving
          const c = map.cellAt(fine.x(n), fine.z(n))
          let flat = c >= 0 && Math.abs(height[c] - fine.height[n]) < 0.1 && columnFits(c)
          if (flat) fine.forNear(n, FINEST_TIP / 2, (m, e) => { if (m < 0 || Math.abs(fine.height[m] - fine.height[n]) > fine.slope[n] * e + 0.05) flat = false })
          const [tx, tz, ty] = [fine.x(n), fine.z(n), fine.height[n]]
          if (flat && !(fins.length && hitsFin({ ...makeTip(c), x: tx, y: ty, z: tz }))) { best = c; bestD = d; at = [tx, tz, ty] }
        })
      }
      if (!at) continue
      if (tips.some(t => Math.hypot(t.x - at[0], t.z - at[1]) < CORNER_SPACING)) continue
      addTip(best, 'corner', diameter)
      if (at.length === 3) Object.assign(tips.at(-1), { x: at[0], z: at[1], y: at[2] })
    }
  }

  const candidates = []
  for (let k = 0; k < height.length; k++) {
    if (height[k] < Infinity && slope[k] <= maxSlope && tipSitsFlat(k) && columnFits(k)) candidates.push(k)
  }
  // Lowest first; on level areas work inwards from the outline
  const level = k => Math.round(height[k] / 0.1)
  const cx = faceDescriptors.reduce((s, f) => s + f.center[0], 0) / faceDescriptors.length
  const cz = faceDescriptors.reduce((s, f) => s + f.center[2], 0) / faceDescriptors.length
  const fromCentre = k => Math.hypot(map.x(k) - cx, map.z(k) - cz)
  candidates.sort((a, b) => level(a) - level(b) || fromCentre(b) - fromCentre(a))
  for (const k of candidates) if (!isCovered(k) && isClear(k)) addTip(k, 'overhang')

  return { tips, skipped }
}

/** Distance from a point to the line a fin stands on, seen from above */
function toFin(x, z, { a, b }) {
  const dx = b[0] - a[0], dz = b[2] - a[2]
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / (dx * dx + dz * dz)))
  return Math.hypot(x - a[0] - t * dx, z - a[2] - t * dz)
}

/** Would any of this column, from its foot to its tip, run into a fin? */
export function columnHitsFin(tip, settings, levels, fins, thickness) {
  const ball = settings.tipShape === 'ball'
  const tipR = settings.tipDiameter / 2
  const ballR = ball ? Math.max(settings.ballDiameter / 2, tipR * 1.4) : 0
  const columnR = Math.max(settings.columnDiameter / 2, tipR, ballR * 0.7)
  const near = (x, z, r) => fins.some(f => toFin(x, z, f) < r + thickness / 2 + 0.02)
  const widest = Math.max(columnR * FOOT_FLARE, ballR)
  const knee = bendOf({ ...tip, diameter: tip.diameter ?? settings.tipDiameter }, settings, levels)?.knee
  if (!knee) {
    // A ball sits a little out from the point it holds
    const out = ball ? Math.sqrt(ballR ** 2 - tipR ** 2) / Math.hypot(1, tip.slope) : 0
    return near(tip.x + tip.riseX * out, tip.z + tip.riseZ * out, widest)
  }
  if (near(knee[0], knee[2], widest)) return true
  return Array.from({ length: 9 }, (_, i) => i / 8).some(t => // from the knee up to the tip
    near(knee[0] + (tip.x - knee[0]) * t, knee[2] + (tip.z - knee[2]) * t, Math.max(columnR, ballR)))
}

/** How far below its tip a column reaches full width: further on steep faces, to stay clear of them */
const tipLength = (slope, columnR) => Math.max(TIP_LENGTH, Math.min(3, 1.3 * slope * columnR))

/** Solid of revolution about a vertical axis, from [radius, y] pairs, bottom to top */
function lathe(x, z, profile, segments = SEGMENTS) {
  const points = []
  for (const [r, y] of profile) {
    for (let i = 0; i < segments; i++) {
      const a = (2 * Math.PI * i) / segments
      points.push([x + r * Math.cos(a), y, z + r * Math.sin(a)])
    }
  }
  return loft(points, segments)
}

/**
 * For a column that meets the face square-on: which way its tip points, and
 * where it bends to go straight down. Null if it is straight all the way.
 */
export function bendOf({ x, y, z, slope, riseX, riseZ, diameter, straight }, settings, { raftTop }) {
  const steep = Math.hypot(riseX, riseZ)
  const lean = Math.min(MOST_LEAN, Math.atan(slope))
  if (!settings.square || straight || lean < 0.03 || steep < 1e-6) return null
  const out = [riseX / steep * Math.sin(lean), -Math.cos(lean), riseZ / steep * Math.sin(lean)] // away from the die
  const ballR = settings.tipShape === 'ball' ? Math.max(settings.ballDiameter / 2, diameter * 0.7) : 0
  const length = Math.min(TIP_LENGTH + ballR, 0.75 * (y - raftTop) / Math.cos(lean))
  return { out, lean, length, knee: [x + out[0] * length, y + out[1] * length, z + out[2] * length] }
}

/** A straight foot up to the bend, then rings of [radius, distance from the face] along the leaning part */
function bentColumn(tip, { out, lean, knee }, columnR, along, { raftTop, raftBottom }, segments) {
  const points = []
  const footR = columnR * FOOT_FLARE
  const angles = Array.from({ length: segments }, (_, i) => (2 * Math.PI * i) / segments)
  // Which way it leans, seen from above, and the direction level with that
  const lx = out[0] / Math.sin(lean), lz = out[2] / Math.sin(lean)
  const level = (r, y) => angles.forEach(a => points.push([knee[0] + r * Math.cos(a), y, knee[2] + r * Math.sin(a)]))
  if (raftBottom < raftTop) level(footR, (raftTop + raftBottom) / 2)
  // The bend is cut along the plane halfway between the two directions
  const mitre = Math.tan(lean / 2)
  const lowest = knee[1] - columnR * mitre
  level(footR, raftTop)
  level(columnR, raftTop + Math.min(0.6, (lowest - raftTop) / 2))
  angles.forEach(a => {
    const [dx, dz] = [columnR * Math.cos(a), columnR * Math.sin(a)]
    points.push([knee[0] + dx, knee[1] + (dx * lx + dz * lz) * mitre, knee[2] + dz])
  })
  for (const [r, s] of along) {
    angles.forEach(a => {
      const [dx, dz] = [r * Math.cos(a), r * Math.sin(a)]
      const outward = dx * lx + dz * lz
      // Tip the ring over by the lean
      const [across, up] = [outward * (Math.cos(lean) - 1), outward * Math.sin(lean)]
      points.push([tip.x + out[0] * s + dx + lx * across, tip.y + out[1] * s + up, tip.z + out[2] * s + dz + lz * across])
    })
  }
  return loft(points, segments)
}

/** Build one support column, from the raft (or build plate) up to just inside the die */
export function buildColumn(tip, columnSettings, levels) {
  const settings = { ...columnSettings, tipDiameter: tip.diameter }
  if (settings.tipShape === 'ball') return buildBallColumn(tip, settings, levels)
  const { x, y, z, slope } = tip
  const { tipDiameter, columnDiameter } = settings
  const { raftTop, raftBottom } = levels
  const tipR = tipDiameter / 2
  const columnR = Math.max(columnDiameter / 2, tipR)
  const footR = columnR * FOOT_FLARE
  const bend = bendOf(tip, settings, levels)
  if (bend) {
    const sink = 0.05 + Math.min(0.45, tipR * Math.tan(Math.atan(slope) - bend.lean))
    return bentColumn(tip, bend, columnR, [[tipR, 0], [tipR, -sink]], levels, SEGMENTS)
  }
  // Sink the tip in far enough that its whole rim meets a sloping face
  const top = y + Math.min(0.5, 0.05 + tipR * slope)
  const neck = y - tipLength(slope, columnR)
  return lathe(x, z, [
    // Root the foot inside the raft, if there is one
    ...(raftBottom < raftTop ? [[footR, (raftTop + raftBottom) / 2]] : []),
    [footR, raftTop],
    [columnR, raftTop + Math.min(0.6, (neck - raftTop) / 2)],
    [columnR, neck],
    [tipR, y],
    [tipR, top],
  ])
}

/**
 * Column ending in a ball that just dips into the die.
 *
 * The ball meets the face on a circle of tipDiameter. Everything below that is
 * wider, so the support snaps off at the surface instead of leaving a stub.
 */
function buildBallColumn(tip, settings, levels) {
  const { x, y, z, slope, riseX, riseZ } = tip
  const { raftTop, raftBottom } = levels
  const tipR = settings.tipDiameter / 2
  const ballR = Math.max(settings.ballDiameter / 2, tipR * 1.4)
  const neckR = Math.max(ballR * 0.7, tipR * 1.2)
  const columnR = Math.max(settings.columnDiameter / 2, neckR)
  const footR = columnR * FOOT_FLARE

  // Step the ball's centre straight out from the face, so that it meets a slope squarely
  const out = Math.sqrt(ballR ** 2 - tipR ** 2) / Math.hypot(1, slope)
  const cx = x + riseX * out
  const cy = y - out + Math.min(0.15, 0.03 * slope) // steep faces need to be met a little deeper
  const cz = z + riseZ * out

  const segments = 16
  const r = ballR / Math.cos(Math.PI / segments) // flat facets would otherwise fall short
  const start = -Math.acos(neckR / r)
  const end = 1.45 // radians: just short of the top
  const ball = Array.from({ length: 10 }, (_, i) => {
    const a = start + (end - start) * i / 9
    return [r * Math.cos(a), cy + r * Math.sin(a)]
  })

  const bend = bendOf(tip, settings, levels)
  if (bend) {
    const middle = Math.sqrt(ballR ** 2 - tipR ** 2) - 0.02
    return bentColumn(tip, bend, columnR, ball.map(([radius, h]) => [radius, middle - (h - cy)]), levels, segments)
  }

  const neckY = ball[0][1]
  const shoulder = neckY - Math.min(TIP_LENGTH, (neckY - raftTop) * 0.7)
  return lathe(cx, cz, [
    ...(raftBottom < raftTop ? [[footR, (raftTop + raftBottom) / 2]] : []),
    [footR, raftTop],
    [columnR, raftTop + Math.min(0.6, (shoulder - raftTop) / 2)],
    [columnR, shoulder],
    ...ball,
  ], segments)
}

/**
 * Build the raft: a slab around all the footprints, undercut so a scraper
 * gets beneath it.
 *
 * @param {Array} feet  [x, z] points that need raft under them
 */
export function buildRaft(feet, { raftTop, raftBottom }) {
  const top = outlineAround(feet.flatMap(([x, z]) => Array.from({ length: 24 }, (_, i) => {
    const a = (2 * Math.PI * i) / 24
    return [x + RAFT_MARGIN * Math.cos(a), z + RAFT_MARGIN * Math.sin(a)]
  })))
  const mx = top.reduce((s, p) => s + p[0], 0) / top.length
  const mz = top.reduce((s, p) => s + p[1], 0) / top.length
  const bottom = top.map(([x, z]) => {
    const d = Math.hypot(x - mx, z - mz)
    const f = (d - Math.min(0.8, d / 4)) / d
    return [mx + (x - mx) * f, mz + (z - mz) * f]
  })
  return loft([
    ...bottom.map(([x, z]) => [x, raftBottom, z]),
    ...top.map(([x, z]) => [x, raftTop, z]),
  ], top.length)
}
