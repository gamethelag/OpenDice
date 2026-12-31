const GAP = 7      // between neighbours (mm)
const ROW_GAP = 14 // between rows (mm)
const MOST = 8     // in a row

/**
 * Stand dice side by side on one floor, in more rows if there are many.
 *
 * @param {number[][][]} dice  the corners of each die
 * @returns {number[][]} how far to move each one
 */
export function lineUp(dice) {
  const boxes = dice.map(points => [0, 1, 2].map(k => [Math.min(...points.map(p => p[k])), Math.max(...points.map(p => p[k]))]))
  const inRow = Math.ceil(dice.length / Math.ceil(dice.length / MOST))
  const moves = []
  let z = 0
  for (let i = 0; i < boxes.length; i += inRow) {
    const row = boxes.slice(i, i + inRow)
    const width = row.reduce((sum, [x]) => sum + x[1] - x[0], 0) + GAP * (row.length - 1)
    const depth = Math.max(...row.map(([, , d]) => d[1] - d[0]))
    let left = -width / 2
    for (const [x, y, d] of row) {
      moves.push([left - x[0], -y[0], z + depth / 2 - (d[0] + d[1]) / 2])
      left += x[1] - x[0] + GAP
    }
    z += depth + ROW_GAP
  }
  return moves
}
