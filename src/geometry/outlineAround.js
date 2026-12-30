/**
 * The convex outline around some [x, z] points, anticlockwise. JSCAD's own hull can
 * leave out corners when points nearly line up, which cut rafts short.
 */
export function outlineAround(points) {
  const sorted = points.map(p => p.map(x => Math.round(x * 1e4) / 1e4)).sort((p, q) => p[0] - q[0] || p[1] - q[1])
  const half = list => {
    const chain = []
    for (const p of list) {
      while (chain.length > 1) {
        const [a, b] = chain.slice(-2)
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 1e-6) break
        chain.pop()
      }
      chain.push(p)
    }
    return chain.slice(0, -1)
  }
  return [...half(sorted), ...half(sorted.reverse())]
}
