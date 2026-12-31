import * as THREE from 'three'

/*
 * A life-size banana, for scale: about 180 mm long round the curve and 36 mm thick,
 * lying on its two ends with the middle arched up.
 */

const LENGTH = 180
const RINGS = 220
const SIDES = 60

/** [how far along, radius in mm], from the dark tip to the cut stem */
const OUTLINE = [
  [0, 2.6], [0.02, 3.6], [0.045, 5.5], [0.09, 10.5], [0.17, 15], [0.3, 17.4], [0.5, 18], [0.68, 16.8],
  [0.78, 13.6], [0.84, 9.5], [0.89, 6], [0.94, 4.7], [0.98, 4.8], [1, 5.6],
]

const COLORS = {
  skin: new THREE.Color(0xf2c62e), ridge: new THREE.Color(0xcf9a1c), green: new THREE.Color(0x9aa83a),
  brown: new THREE.Color(0x5a3a18), dark: new THREE.Color(0x2a1a0e), cut: new THREE.Color(0x8a6a3c),
}

const smooth = (from, to, x) => { const t = Math.min(1, Math.max(0, (x - from) / (to - from))); return t * t * (3 - 2 * t) }

function outline() {
  let radii = Array.from({ length: RINGS + 1 }, (_, i) => {
    const t = i / RINGS, k = Math.max(1, OUTLINE.findIndex(([at]) => at >= t))
    const [[t0, r0], [t1, r1]] = [OUTLINE[k - 1], OUTLINE[k]]
    return r0 + (r1 - r0) * (t - t0) / (t1 - t0)
  })
  for (let pass = 0; pass < 12; pass++) radii = radii.map((r, i) => (radii[Math.max(0, i - 1)] + 2 * r + radii[Math.min(RINGS, i + 1)]) / 4)
  return radii
}

/** Middle line of the fruit, and which way it is heading: gently curved, and more so towards the stem */
function spine() {
  const step = LENGTH / RINGS
  let x = 0, y = 0
  return Array.from({ length: RINGS + 1 }, (_, i) => {
    const t = i / RINGS
    const heading = 0.72 - 1.3 * t - 0.45 * smooth(0.72, 1, t)
    const point = { x, y, heading }
    x += Math.cos(heading) * step
    y += Math.sin(heading) * step
    return point
  })
}

/** Small brown freckles, the same every time: [along, round, size in mm] */
const FRECKLES = Array.from({ length: 46 }, (_, i) => {
  const random = n => { const v = Math.sin((i + 1) * n) * 43758.5453; return v - Math.floor(v) }
  return [0.12 + 0.66 * random(12.9898), random(78.233) * Math.PI * 2, 0.7 + 1.5 * random(37.719) ** 3]
})

function skinColor(t, round, ridge, radius) {
  const c = COLORS.skin.clone()
  c.lerp(COLORS.ridge, 0.5 * smooth(0.8, 1, ridge) * smooth(0.06, 0.2, t))
  c.lerp(COLORS.green, 0.55 * smooth(0.78, 0.92, t) + 0.35 * (1 - smooth(0.04, 0.14, t)))
  for (const [along, at, size] of FRECKLES) {
    const across = Math.atan2(Math.sin(round - at), Math.cos(round - at)) * radius
    const off = Math.hypot((t - along) * LENGTH * 0.7, across) / size
    if (off < 1.3) c.lerp(COLORS.brown, 0.75 * (1 - smooth(0.6, 1.3, off)))
  }
  c.lerp(COLORS.dark, 1 - smooth(0.018, 0.045, t))
  c.lerp(COLORS.brown, smooth(0.965, 0.99, t))
  return c
}

/** The banana with its lowest point at a height of 0, and its middle at x = z = 0 */
export function createBanana() {
  const radii = outline()
  const line = spine()
  const positions = [], colors = [], index = []
  const add = (x, y, z, color) => { positions.push(x, y, z); colors.push(color.r, color.g, color.b); return positions.length / 3 - 1 }

  line.forEach(({ x, y, heading }, i) => {
    const t = i / RINGS
    const ridged = 0.05 * smooth(0.05, 0.2, t) * (1 - 0.5 * smooth(0.85, 1, t))
    for (let j = 0; j < SIDES; j++) {
      const round = (j / SIDES) * Math.PI * 2
      // Five soft ridges run from end to end
      const ridge = Math.abs(Math.cos(round * 2.5))
      const r = radii[i] * (1 - ridged + ridged * 2 * ridge ** 3)
      const up = r * Math.cos(round)
      add(x - Math.sin(heading) * up, y + Math.cos(heading) * up, r * Math.sin(round), skinColor(t, round, ridge, radii[i]))
      if (i === RINGS) continue
      const a = i * SIDES + j, b = i * SIDES + (j + 1) % SIDES
      index.push(a, b, a + SIDES, b, b + SIDES, a + SIDES)
    }
  })
  // Close the ends, with corners of their own so that the edge stays crisp
  for (const [i, color, flip] of [[0, COLORS.dark, true], [RINGS, COLORS.cut, false]]) {
    const middle = add(line[i].x, line[i].y, 0, color)
    const rim = Array.from({ length: SIDES }, (_, j) => add(...positions.slice((i * SIDES + j) * 3, (i * SIDES + j) * 3 + 3), color))
    rim.forEach((a, j) => { const b = rim[(j + 1) % SIDES]; index.push(middle, ...(flip ? [b, a] : [a, b])) })
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.setIndex(index)
  geo.computeVertexNormals()
  geo.computeBoundingBox()
  const { min, max } = geo.boundingBox
  geo.translate(-(min.x + max.x) / 2, -min.y, 0)
  return new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.6, metalness: 0, color: new THREE.Color(1.5, 1.5, 1.5), // the scene's lighting is dim
  }))
}
