import * as jscad from '@jscad/modeling'

const { geom3, poly3 } = jscad.geometries

const WELD = 1e-4 // corners closer than this are the same corner (mm)
const MAX_SLIT = 0.01 // widest slit closed on export (mm)
const CELL = 0.5  // size of the lookup grid's cells (mm)

function areaOf(a, b, c) {
  const u = b.map((x, i) => x - a[i]), v = c.map((x, i) => x - a[i])
  return Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2
}

/** How many edges have a triangle on one side only. A solid that is properly closed has none. */
export function openEdges(triangles) {
  const count = new Map()
  for (const ids of triangles) ids.forEach((a, i) => {
    const b = ids[(i + 1) % 3]
    const [k, way] = a < b ? [`${a},${b}`, 1] : [`${b},${a}`, -1]
    count.set(k, (count.get(k) ?? 0) + way)
  })
  return [...count.values()].filter(Boolean).length
}

/** Close the hair-thin slits that rounding can leave. Anything bigger is a real fault, so is left to be seen. */
function closeSlits(points, triangles) {
  const count = new Map()
  for (const ids of triangles) ids.forEach((a, i) => {
    const b = ids[(i + 1) % 3]
    const [k, way] = a < b ? [`${a},${b}`, 1] : [`${b},${a}`, -1]
    count.set(k, (count.get(k) ?? 0) + way)
  })
  // The edges still missing, which always form closed loops
  const next = new Map()
  for (const [k, n] of count) {
    if (!n) continue
    const [a, b] = k.split(',').map(Number)
    const [from, to] = n > 0 ? [b, a] : [a, b]
    if (!next.has(from)) next.set(from, [])
    for (let i = 0; i < Math.abs(n); i++) next.get(from).push(to)
  }
  for (const [start, ways] of next) {
    while (ways.length) {
      const loop = [start]
      for (let at = ways.pop(); at !== start; at = next.get(at).pop()) loop.push(at)
      // A bent slit is only thin if its triangles start from the right corner
      let fan = [], area = Infinity
      for (let s = 0; s < Math.min(loop.length, 60); s++) {
        const turned = [...loop.slice(s), ...loop.slice(0, s)]
        const triangles = turned.slice(1, -1).map((id, i) => [turned[0], id, turned[i + 2]])
        const size = triangles.reduce((sum, ids) => sum + areaOf(...ids.map(id => points[id])), 0)
        if (size < area) { area = size; fan = triangles }
      }
      const around = loop.reduce((sum, id, i) => sum + Math.hypot(...points[id].map((x, k) => x - points[loop[(i + 1) % loop.length]][k])), 0)
      if (4 * area < MAX_SLIT * around) triangles.push(...fan)
    }
  }
}

/**
 * Triangles that join up corner to corner, as slicers need.
 *
 * Cutting shapes leaves places where one polygon's corner lies partway along
 * its neighbour's edge. Those corners are added to the edge, so there are no gaps.
 *
 * @returns {{ points: number[][], triangles: number[][] }}
 */
export function toMesh(solid) {
  const points = []
  const welded = new Map()
  const key = (x, y, z) => `${x},${y},${z}`
  const idOf = p => {
    const g = p.map(x => Math.round(x / WELD))
    // The same corner can round either way, so look at the cells around it too
    for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) {
      const id = welded.get(key(g[0] + dx, g[1] + dy, g[2] + dz))
      if (id !== undefined) return id
    }
    welded.set(key(...g), points.length)
    return points.push([...p]) - 1
  }

  const polygons = geom3.toPolygons(solid)
    .map(p => poly3.toPoints(p).map(idOf))
    .map(ids => ids.filter((id, i) => id !== ids[(i + 1) % ids.length]))
    .filter(ids => ids.length >= 3)

  const cells = new Map()
  const cellOf = p => p.map(x => Math.floor(x / CELL))
  points.forEach((p, id) => {
    const k = key(...cellOf(p))
    if (cells.has(k)) cells.get(k).push(id)
    else cells.set(k, [id])
  })

  const between = new Map()
  /** Corners lying on the edge from a to b, in order */
  const onEdge = (a, b) => {
    if (a > b) return [...onEdge(b, a)].reverse()
    const k = `${a},${b}`
    if (between.has(k)) return between.get(k)
    const p = points[a], q = points[b]
    const d = q.map((x, i) => x - p[i])
    const length = Math.hypot(...d)
    const near = new Set()
    const steps = Math.ceil(length / (CELL / 2))
    for (let s = 0; s <= steps; s++) {
      const at = p.map((x, i) => x + d[i] * s / steps)
      const lo = cellOf(at.map(x => x - CELL / 4)), hi = cellOf(at.map(x => x + CELL / 4))
      for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
        for (const id of cells.get(key(x, y, z)) ?? []) near.add(id)
      }
    }
    const found = []
    for (const id of near) {
      if (id === a || id === b) continue
      const r = points[id].map((x, i) => x - p[i])
      const t = (r[0] * d[0] + r[1] * d[1] + r[2] * d[2]) / length ** 2
      if (t <= 0 || t >= 1) continue
      if (Math.hypot(...r.map((x, i) => x - t * d[i])) < 5 * WELD) found.push({ id, t })
    }
    const ids = found.sort((m, n) => m.t - n.t).map(f => f.id)
    between.set(k, ids)
    return ids
  }

  const triangles = []
  for (const ids of polygons) {
    const ring = ids.flatMap((a, i) => [a, ...onEdge(a, ids[(i + 1) % ids.length])])
    if (ring.length === 3) { triangles.push(ring); continue }
    // Every polygon is convex, so triangles round its middle never fold over
    const middle = points.push([0, 1, 2].map(i => ids.reduce((s, id) => s + points[id][i], 0) / ids.length)) - 1
    ring.forEach((a, i) => triangles.push([a, ring[(i + 1) % ring.length], middle]))
  }
  closeSlits(points, triangles)
  // A slit that passes through a corner twice leaves triangles with no area
  return { points, triangles: triangles.filter(([a, b, c]) => a !== b && b !== c && c !== a) }
}

/**
 * A solid as a binary STL file. Up is Y in the app but Z for slicers, so it is stood up to match.
 * @param {number} zStretch  how much too tall the printer makes things (%), taken back off the height
 */
export const writeSTL = (solid, zStretch = 0) => writeMeshes([toMesh(solid)], zStretch)

/** The same for several meshes that are apart from each other, as from toMesh */
export function writeMeshes(meshes, zStretch = 0) {
  const inApp = [], triangles = []
  for (const mesh of meshes) {
    const from = inApp.length
    for (const p of mesh.points) inApp.push(p)
    for (const ids of mesh.triangles) triangles.push(ids.map(id => id + from))
  }
  const height = 1 / (1 + zStretch / 100)
  const points = inApp.map(([x, y, z]) => [x, -z, y * height])
  const view = new DataView(new ArrayBuffer(84 + triangles.length * 50))
  view.setUint32(80, triangles.length, true)
  triangles.forEach((ids, n) => {
    const [a, b, c] = ids.map(id => points[id])
    const u = b.map((x, i) => x - a[i]), v = c.map((x, i) => x - a[i])
    const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const length = Math.hypot(...normal) || 1
    ;[...normal.map(x => x / length), ...a, ...b, ...c].forEach((x, i) => view.setFloat32(84 + n * 50 + i * 4, x, true))
  })
  return view.buffer
}
