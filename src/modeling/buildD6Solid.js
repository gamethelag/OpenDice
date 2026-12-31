import * as jscad from '@jscad/modeling'
import { getD6Vertices, D6_FACE_INDICES } from '../geometry/D6Geometry.js'

export function buildD6Solid(sizeInMM) {
  return jscad.primitives.polyhedron({
    points: getD6Vertices(sizeInMM),
    faces: D6_FACE_INDICES,
    orientation: 'outward',
  })
}
