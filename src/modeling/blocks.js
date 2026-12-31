import * as jscad from '@jscad/modeling'
import { buildPrisms } from './prism.js'
import { toMesh, openEdges } from '../export/writeSTL.js'

const { geom3, poly3 } = jscad.geometries

/** An upright block with the given [x, z] outline, which runs as outlineAround does */
export function block(outline, from, to) {
  const low = outline.map(([x, z]) => [x, from, z]), high = outline.map(([x, z]) => [x, to, z])
  return geom3.create([
    poly3.create(low), poly3.create([...high].reverse()),
    ...outline.map((_, i) => { const j = (i + 1) % outline.length; return poly3.create([low[i], high[i], high[j], low[j]]) }),
  ])
}

export const circle = (x, z, r, sides) => Array.from({ length: sides }, (_, i) => {
  const a = (2 * Math.PI * i) / sides
  return [x + r * Math.cos(a), z + r * Math.sin(a)]
})

/**
 * A bar along x with the same section all the way.
 * @param {Array}  section  [out, up] points
 * @param {number} z        where `out` starts from
 * @param {number} way      1 if `out` is towards +z, -1 if towards -z
 */
export function bar(section, [from, to], z, way) {
  const [solid] = buildPrisms([section], to - from)
  return geom3.create(geom3.toPolygons(solid).map(p => {
    const points = poly3.toPoints(p).map(([out, up, along]) => [from + along, up, z + way * out])
    return poly3.create(way > 0 ? points.reverse() : points)
  }))
}

/**
 * Surfaces that line up exactly can leave gaps. Moving parts by less than a printer can show gets round that.
 * @param {Function} make  builds the shape, given a function that takes a part and its number and moves it slightly
 */
export function sealed(make, name) {
  let solid
  for (const d of [0, 0.0017, -0.0029, 0.0043]) {
    solid = make((part, i) => (d ? jscad.transforms.translate([d * (1 + i % 3), 0, d * (1 + i % 5) / 2], part) : part))
    if (!openEdges(toMesh(solid).triangles)) return solid
  }
  console.warn(`[case] the ${name} is not completely closed`)
  return solid
}
