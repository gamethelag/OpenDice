import * as jscad from '@jscad/modeling'

const { polyhedron } = jscad.primitives

/**
 * Closed solid through stacked rings of n points, bottom ring first.
 * Every ring must run in the +X towards +Z direction (Y is up).
 */
export function loft(points, n) {
  const rings = points.length / n
  const top = (rings - 1) * n
  const triangles = []
  for (let i = 1; i < n - 1; i++) {
    triangles.push([0, i, i + 1], [top, top + i + 1, top + i])
  }
  for (let r = 0; r < rings - 1; r++) {
    for (let i = 0; i < n; i++) {
      const a = r * n + i, b = r * n + (i + 1) % n
      // Triangles, because lofted quads are not always exactly flat
      triangles.push([a, a + n, b + n], [a, b + n, b])
    }
  }
  return polyhedron({ points, faces: triangles, orientation: 'outward' })
}
