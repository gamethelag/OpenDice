import * as jscad from '@jscad/modeling'

const { geom3, poly3 } = jscad.geometries

/**
 * Height map of a model seen from directly below (Y is up).
 *
 * Every cell stores the lowest surface height above it, which is exactly the
 * point a vertical support column growing up from the build plate would touch.
 *
 * @param {Array}  geoms  JSCAD geom3 solids, treated as one combined model
 * @param {number} pitch  cell size in mm
 * @param {object} [like] another map whose cells these should line up with
 */
export function buildUndersideMap(geoms, pitch, like) {
  const polygons = geoms.flatMap(g => geom3.toPolygons(g).map(p => poly3.toPoints(p)))

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity
  for (const pts of polygons) {
    for (const p of pts) {
      if (p[0] < minX) minX = p[0]
      if (p[0] > maxX) maxX = p[0]
      if (p[2] < minZ) minZ = p[2]
      if (p[2] > maxZ) maxZ = p[2]
    }
  }

  if (like) [minX, maxX, minZ, maxZ] = like.bounds

  const nx = Math.max(1, Math.ceil((maxX - minX) / pitch))
  const nz = Math.max(1, Math.ceil((maxZ - minZ) / pitch))
  const height = new Float32Array(nx * nz).fill(Infinity)
  // Steepness of the surface in each cell: rise per mm of horizontal travel
  const slope = new Float32Array(nx * nz)
  const riseX = new Float32Array(nx * nz) // the same, along X and Z separately
  const riseZ = new Float32Array(nx * nz)

  const originX = minX + pitch / 2
  const originZ = minZ + pitch / 2

  for (const pts of polygons) {
    for (let i = 1; i < pts.length - 1; i++) {
      rasterise(pts[0], pts[i], pts[i + 1])
    }
  }

  function rasterise(a, b, c) {
    const det = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2])
    if (Math.abs(det) < 1e-9) return // vertical triangle: invisible from below

    // Plane y = gx·x + gz·z + k through the triangle
    const gx = ((a[1] - c[1]) * (b[2] - c[2]) - (b[1] - c[1]) * (a[2] - c[2])) / det
    const gz = ((b[1] - c[1]) * (a[0] - c[0]) - (a[1] - c[1]) * (b[0] - c[0])) / det
    const steep = Math.hypot(gx, gz)

    const x0 = Math.max(0, Math.ceil((Math.min(a[0], b[0], c[0]) - originX) / pitch - 1e-6))
    const x1 = Math.min(nx - 1, Math.floor((Math.max(a[0], b[0], c[0]) - originX) / pitch + 1e-6))
    const z0 = Math.max(0, Math.ceil((Math.min(a[2], b[2], c[2]) - originZ) / pitch - 1e-6))
    const z1 = Math.min(nz - 1, Math.floor((Math.max(a[2], b[2], c[2]) - originZ) / pitch + 1e-6))

    for (let iz = z0; iz <= z1; iz++) {
      const z = originZ + iz * pitch
      for (let ix = x0; ix <= x1; ix++) {
        const x = originX + ix * pitch
        const wa = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / det
        const wb = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / det
        if (wa < -1e-6 || wb < -1e-6 || wa + wb > 1 + 1e-6) continue
        const y = c[1] + gx * (x - c[0]) + gz * (z - c[2])
        const k = iz * nx + ix
        if (y < height[k]) {
          height[k] = y; slope[k] = steep; riseX[k] = gx; riseZ[k] = gz
        }
      }
    }
  }

  return {
    bounds: [minX, maxX, minZ, maxZ],
    nx, nz, pitch, height, slope, riseX, riseZ,
    x: k => originX + (k % nx) * pitch,
    z: k => originZ + Math.floor(k / nx) * pitch,
    /** Cell index at a position, or -1 when outside the map */
    cellAt(x, z) {
      const ix = Math.round((x - originX) / pitch)
      const iz = Math.round((z - originZ) / pitch)
      return ix < 0 || iz < 0 || ix >= nx || iz >= nz ? -1 : iz * nx + ix
    },
    /** Call fn(cell, distance) for every in-range cell within radius of a cell */
    forNear(k, radius, fn) {
      const cx = k % nx, cz = Math.floor(k / nx)
      const r = Math.floor(radius / pitch + 1e-6)
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          const d = Math.hypot(dx, dz) * pitch
          if (d > radius + 1e-6) continue
          const ix = cx + dx, iz = cz + dz
          const inside = ix >= 0 && iz >= 0 && ix < nx && iz < nz
          fn(inside ? iz * nx + ix : -1, d)
        }
      }
    },
  }
}

/**
 * Find islands: places where a printed layer would start with nothing under it.
 *
 * Cells are added lowest first, joining any neighbours already added. A group
 * that starts on its own and rises by more than minRise before meeting older
 * material would print in mid-air, e.g. the middle of an engraved "O".
 *
 * @returns {Array<{ cell: number, region: Set<number>|null }>} where each island starts, near the
 *   middle of its lowest area, and the cells printed before it joins the rest (null for the die itself)
 */
export function findIslands(map, minRise) {
  const { nx, nz, height } = map
  const order = []
  for (let k = 0; k < height.length; k++) if (height[k] < Infinity) order.push(k)
  order.sort((a, b) => height[a] - height[b])

  const parent = new Int32Array(height.length).fill(-1)
  const find = k => {
    while (parent[k] !== k) { parent[k] = parent[parent[k]]; k = parent[k] }
    return k
  }

  const starts = []
  const members = new Map() // the cells of each group, by its root
  const neighbours = k => {
    const x = k % nx, z = Math.floor(k / nx), out = []
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if ((dx || dz) && x + dx >= 0 && x + dx < nx && z + dz >= 0 && z + dz < nz) out.push(k + dz * nx + dx)
      }
    }
    return out
  }

  // The root of each group is always its lowest (first-added) cell
  for (const k of order) {
    parent[k] = k
    members.set(k, [k])
    for (const n of neighbours(k)) {
      if (parent[n] < 0) continue
      const a = find(k), b = find(n)
      if (a === b) continue
      const [older, younger] = height[a] <= height[b] ? [a, b] : [b, a]
      if (height[k] - height[younger] > minRise) {
        starts.push({ start: younger, region: new Set(members.get(younger)) })
      }
      parent[younger] = older
      // Add the shorter list to the longer one
      let [long, short] = [members.get(older), members.get(younger)]
      if (long.length < short.length) [long, short] = [short, long]
      for (const c of short) long.push(c)
      members.set(older, long)
      members.delete(younger)
    }
  }
  for (const k of order) if (find(k) === k) starts.push({ start: k, region: null })

  // Move each start to the middle of the flat patch it begins on
  return starts.map(({ start, region }) => {
    const patch = [start]
    const seen = new Set(patch)
    for (let i = 0; i < patch.length; i++) {
      for (const n of neighbours(patch[i])) {
        if (!seen.has(n) && height[n] <= height[start] + 0.05) { seen.add(n); patch.push(n) }
      }
    }
    const mx = patch.reduce((s, k) => s + map.x(k), 0) / patch.length
    const mz = patch.reduce((s, k) => s + map.z(k), 0) / patch.length
    const dist = k => Math.hypot(map.x(k) - mx, map.z(k) - mz)
    return { cell: patch.reduce((best, k) => (dist(k) < dist(best) ? k : best)), region }
  })
}
