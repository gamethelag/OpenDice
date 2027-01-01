import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { createDiceMesh, createEdgesMesh, jscadToThreeGeometry, buildSimpleThreeGeometry, outlineOf } from './DiceMeshBuilder.js'
import { partAt } from '../geometry/diePose.js'
import { SUPPORT_COLORS } from './supportColors.js'
import { FacePicker } from './FacePicker.js'
import { createBanana } from './banana.js'

// Disposing of what is in here only frees the graphics card's copy, which is made again when it is next shown
const drawings = new WeakMap()
const drawingOf = (solid, draw) => {
  if (!drawings.has(solid)) drawings.set(solid, draw())
  return drawings.get(solid)
}

export class ThreeScene {
  constructor(canvas) {
    this.canvas = canvas
    this._animId = null
    this._onFaceClick = null
    this._diceMeshObj = null
    this._solidMesh = null
    this._edgesMesh = null
    this._faces = []
    this._classificationFaces = []
    this._allFaces = []
    this._highlightedFace = -1
    this._setFaceHighlight = null
    this._setFaceTexture = null
    this._setBumpTexture = null
    this._camTargetPos = null
    this._camTargetUp = null
    this._onFace = false // the camera is tilted to suit a face
    this._faceOverlay = null
    this._banana = null
    this._supports = null
    this._case = null // the set's tray with its dice, shown instead of the die
    this._hiddenSupports = [] // kinds left out of the preview
    this._partFaces = null // set while picking a face, edge or corner
    this._onColumn = null // set while picking columns
    this._partMarker = null
    this._faded = false // the die is see-through, to show its supports
    this._dieSize = 0
    this._dieRadius = 0
    this._dieIsNew = false
    this._dieColor = 0xFF8826
    this._engraveColor = 0x3a2a18

    this._initScene()
    this._initLights()
    this._initControls()
    this._initGizmo()
    this._startLoop()
    this._bindEvents()

    this.picker = new FacePicker(this.camera, canvas)
  }

  _initScene() {
    const w = this.canvas.clientWidth || 600
    const h = this.canvas.clientHeight || 400

    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, preserveDrawingBuffer: true })
    this.renderer.setPixelRatio(window.devicePixelRatio)
    this.renderer.setSize(w, h, false)
    this.renderer.autoClear = false

    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(0x15171c)

    this.camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 1000)
    this.camera.position.set(0, 20, 60)

    this._grid = new THREE.GridHelper(200, 40, 0x2f343e, 0x2f343e)
    this._grid.position.y = -25
    this.scene.add(this._grid)

    this._axesHelper = new THREE.AxesHelper(20)
    this._axesHelper.rotation.x = -Math.PI / 2 // named as slicers do, with Z up
    this._axesHelper.visible = false
    this.scene.add(this._axesHelper)
  }

  _initLights() {
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.5))

    const dir1 = new THREE.DirectionalLight(0xffffff, 0.8)
    dir1.position.set(50, 80, 50)
    this.scene.add(dir1)

    const dir2 = new THREE.DirectionalLight(0x442200, 0.4)
    dir2.position.set(-50, -20, -30)
    this.scene.add(dir2)
  }

  _initGizmo() {
    this._gizmoScene = new THREE.Scene()
    this._gizmoCamera = new THREE.PerspectiveCamera(50, 1, 0.1, 100)

    const addAxis = (dir, color, label) => {
      const d = new THREE.Vector3(...dir)
      const arrow = new THREE.ArrowHelper(d, new THREE.Vector3(0, 0, 0), 0.65, color, 0.22, 0.09)
      this._gizmoScene.add(arrow)

      // Canvas sprite label
      const c = document.createElement('canvas')
      c.width = 32; c.height = 32
      const ctx = c.getContext('2d')
      ctx.font = 'bold 22px Arial'
      ctx.fillStyle = '#' + color.toString(16).padStart(6, '0')
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(label, 16, 16)
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }))
      sprite.position.copy(d.multiplyScalar(0.88))
      sprite.scale.set(0.28, 0.28, 0.28)
      this._gizmoScene.add(sprite)
    }

    addAxis([1, 0, 0], 0xff4444, 'X')
    // Named as in the exported file and in slicers, where Z is up. In the scene itself, up is Y.
    addAxis([0, 0, -1], 0x44dd44, 'Y')
    addAxis([0, 1, 0], 0x4488ff, 'Z')

    this._gizmoScene.add(new THREE.AmbientLight(0xffffff, 2))
  }

  _initControls() {
    this.controls = new OrbitControls(this.camera, this.canvas)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.25  // short glide, so the die keeps up with the mouse
    this.controls.enablePan = false     // the die always stays in the middle of the view
    this.controls.minDistance = 5
    this.controls.maxDistance = 200
  }

  /**
   * OrbitControls only reads camera.up when it is created, but flying to a face
   * changes it. Without this, dragging afterwards turns about the wrong axis.
   */
  _syncControlsUp() {
    this.controls._quat.setFromUnitVectors(this.camera.up, new THREE.Vector3(0, 1, 0))
    this.controls._quatInverse.copy(this.controls._quat).invert()
  }

  /** Match drag speed to the zoom level, so the point you grab follows the mouse */
  _updateRotateSpeed() {
    const r = this._dieRadius
    if (!r) return
    const toSurface = Math.max(r * 0.2, this.camera.position.distanceTo(this.controls.target) - r)
    const visibleHeight = 2 * toSurface * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))
    this.controls.rotateSpeed = Math.min(1, visibleHeight / (2 * Math.PI * r))
  }

  /** One frame of a flight: turn the whole camera, tilt included, part of the way round the die */
  _flyStep() {
    const target = this.controls.target
    const offset = this._camTargetPos.clone().sub(target)
    const goal = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().lookAt(this._camTargetPos, target, this._camTargetUp))
    const distance = this.camera.position.distanceTo(target)

    this.camera.quaternion.slerp(goal, 0.06)
    const radius = THREE.MathUtils.lerp(distance, offset.length(), 0.06)
    this.camera.position.set(0, 0, radius).applyQuaternion(this.camera.quaternion).add(target)
    this.camera.up.set(0, 1, 0).applyQuaternion(this.camera.quaternion)

    if (this.camera.quaternion.angleTo(goal) < 0.01 && Math.abs(radius - offset.length()) < 0.01 * radius) {
      this.camera.position.copy(this._camTargetPos)
      this.camera.up.copy(this._camTargetUp)
      this.camera.lookAt(target)
      this._camTargetPos = null
      this._camTargetUp = null
      this._syncControlsUp()
      this.controls.update()
    }
  }

  /** Stop flying as soon as the user takes over */
  _cancelFlight() {
    if (!this._camTargetPos) return
    // Going back upright: don't leave the view tilted halfway
    if (!this._onFace) this.camera.up.set(0, 1, 0)
    this._camTargetPos = null
    this._camTargetUp = null
    this._syncControlsUp()
  }

  _startLoop() {
    const animate = () => {
      this._animId = requestAnimationFrame(animate)

      if (this._camTargetPos) {
        this._flyStep()
      } else {
        this._updateRotateSpeed()
        this.controls.update()
      }

      const w = this.canvas.clientWidth || 600
      const h = this.canvas.clientHeight || 400

      // Main scene — full viewport
      this.renderer.setViewport(0, 0, w, h)
      this.renderer.setScissor(0, 0, w, h)
      this.renderer.setScissorTest(true)
      this.renderer.clear()
      this.renderer.render(this.scene, this.camera)

      // Axis navigator — bottom-left corner (100×100 CSS px), clear of the buttons
      const gs = 100
      this._gizmoCamera.position.copy(this.camera.position).normalize().multiplyScalar(3)
      this._gizmoCamera.up.copy(this.camera.up)
      this._gizmoCamera.lookAt(0, 0, 0)
      this.renderer.setViewport(0, 0, gs, gs)
      this.renderer.setScissor(0, 0, gs, gs)
      this.renderer.clearDepth()
      this.renderer.render(this._gizmoScene, this._gizmoCamera)

      this.renderer.setScissorTest(false)
    }
    animate()
  }

  _bindEvents() {
    // So that a view that has been replaced stops reacting
    this._ended = new AbortController()
    const { signal } = this._ended
    const ro = new ResizeObserver(() => this._onResize())
    signal.addEventListener('abort', () => ro.disconnect())
    ro.observe(this.canvas.parentElement || this.canvas)

    this.canvas.addEventListener('pointermove', e => {
      if (this._partFaces) this._markPart(e.buttons ? null : this._partUnder(e))
      else if (this._onColumn) this._markColumn(e.buttons ? null : this._columnUnder(e))
      else if (this._case?.userData.onDie) this.canvas.style.cursor = !e.buttons && this._dieUnder(e) >= 0 ? 'pointer' : ''
    }, { signal })
    this.canvas.addEventListener('pointerleave', () => { if (this._partFaces || this._onColumn) this._markPart(null) }, { signal })

    let downX = 0, downY = 0
    this.canvas.addEventListener('pointerdown', e => {
      downX = e.clientX
      downY = e.clientY
      this._cancelFlight()
    }, { signal })
    this.canvas.addEventListener('wheel', () => this._cancelFlight(), { passive: true, signal })

    this.canvas.addEventListener('click', e => {
      const dx = e.clientX - downX
      const dy = e.clientY - downY
      if (dx * dx + dy * dy > 25) return  // >5 px movement = drag, not click
      this._handleClick(e)
    }, { signal })
  }

  _onResize() {
    const el = this.canvas.parentElement || this.canvas
    const w = el.clientWidth
    const h = el.clientHeight
    if (!w || !h) return
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(w, h, false)
  }

  /** Let the user pick a face, edge or corner: onPick gets { stand, on }. Null faces ends it. */
  setPartPicker(faces, onPick) {
    this._partFaces = faces
    this._onPart = onPick
    this._markPart(null)
  }

  /** Let the user pick support columns: onPick gets { id, faceIndex, u, v }. Null ends it. */
  setColumnPicker(onPick) {
    this._onColumn = onPick
    this._markPart(null)
  }

  /** A ray from the camera through the mouse, and the size of a pixel at a distance of 1 */
  _rayUnder(event) {
    const box = this.canvas.getBoundingClientRect()
    const ray = new THREE.Raycaster()
    ray.setFromCamera(new THREE.Vector2(
      (event.clientX - box.left) / box.width * 2 - 1, 1 - (event.clientY - box.top) / box.height * 2), this.camera)
    return { ray, pixel: 2 * Math.tan(this.camera.fov * Math.PI / 360) / box.height }
  }

  /** The column at the mouse, or just beside it, as they are thin. Not one hidden behind something. */
  _columnUnder(event) {
    const { ray, pixel } = this._rayUnder(event)
    const shown = this._supports?.children.filter(part => part.visible) ?? []
    const inFront = [...shown.map(part => part.children[0]), ...(this._faded || !this._solidMesh ? [] : [this._solidMesh])]
    const wall = ray.intersectObjects(inFront.filter(o => !o.parent?.userData.columns?.length), false)[0]?.distance ?? Infinity
    let found = null, best = Infinity
    for (const column of shown.flatMap(part => part.userData.columns)) {
      const path = this._columnPath(column)
      let off = Infinity, distance = 0
      path.slice(1).forEach((end, i) => {
        const onRay = new THREE.Vector3()
        const d = Math.sqrt(ray.ray.distanceSqToSegment(path[i], end, onRay))
        if (d < off) { off = d; distance = onRay.distanceTo(ray.ray.origin) }
      })
      if (off > Math.max(column.radius, 6 * pixel * distance) || distance - column.radius > wall) continue
      // The nearest of those right under the mouse, or else the one closest to it
      const score = off <= column.radius ? distance - 1e6 : off
      if (score < best) { best = score; found = column }
    }
    return found
  }

  /** From its foot to the die, by way of its bend if it has one */
  _columnPath({ top, knee, bottom }) {
    const [x, , z] = knee ?? top
    return [[x, bottom, z], ...(knee ? [knee] : []), top].map(p => new THREE.Vector3(...p))
  }

  _markColumn(column) {
    this._markPart(null)
    if (!column) return
    const points = this._columnPath(column)
    const path = new THREE.CurvePath()
    points.slice(1).forEach((end, i) => path.add(new THREE.LineCurve3(points[i], end)))
    this._partMarker = new THREE.Mesh(
      new THREE.TubeGeometry(path, 40, column.radius * 1.3, 16),
      new THREE.MeshBasicMaterial({ color: 0xff5a4d, depthTest: false }))
    this._partMarker.renderOrder = 10
    this.canvas.style.cursor = 'pointer'
    this.scene.add(this._partMarker)
  }

  _partUnder(event) {
    const { ray, pixel } = this._rayUnder(event)
    return partAt(this._partFaces, ray.ray.origin.toArray(), ray.ray.direction.toArray(), distance => distance * pixel)
  }

  /** Light up a part of the die, or nothing */
  _markPart(part) {
    if (this._partMarker) {
      this.scene.remove(this._partMarker)
      this._partMarker.geometry.dispose()
      this._partMarker.material.dispose()
      this._partMarker = null
    }
    this.canvas.style.cursor = part ? 'pointer' : ''
    if (!part) return
    const points = part.points.map(p => new THREE.Vector3(...p))
    const thick = this.camera.position.distanceTo(points[0]) * 0.006
    let geo
    if (part.stand === 'point') geo = new THREE.SphereGeometry(thick * 1.7, 20, 14).translate(...part.points[0])
    else if (part.stand === 'edge') geo = new THREE.TubeGeometry(new THREE.LineCurve3(...points), 1, thick * 0.8, 10)
    else {
      geo = new THREE.BufferGeometry().setFromPoints(points)
      geo.setIndex(points.slice(2).flatMap((_, i) => [0, i + 1, i + 2]))
    }
    this._partMarker = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: part.stand === 'face' ? 0.45 : 1, side: THREE.DoubleSide, depthTest: false,
    }))
    this._partMarker.renderOrder = 10
    this.scene.add(this._partMarker)
  }

  /** Which of several dice is at the mouse, or -1 */
  _dieUnder(event) {
    const hit = this._rayUnder(event).ray.intersectObjects(this._case.children.filter(o => o.isMesh), false)[0]
    return hit?.object.userData.die ?? -1
  }

  _handleClick(event) {
    if (this._case) {
      const { onDie } = this._case.userData
      const die = onDie ? this._dieUnder(event) : -1
      if (die >= 0) onDie(die)
      return
    }
    if (this._partFaces) {
      const part = this._partUnder(event)
      if (part) this._onPart(part)
      return
    }
    if (this._onColumn) {
      const column = this._columnUnder(event)
      this._markPart(null)
      if (column) this._onColumn({ id: column.id, ...this.picker.locate(new THREE.Vector3(...column.top)) })
      return
    }
    const { faceIndex, u, v } = this.picker.pick(event)
    if (faceIndex >= 0) {
      // Callback returns false to suppress camera focus (used in pin placement mode)
      const result = this._onFaceClick ? this._onFaceClick(faceIndex, u, v) : undefined
      if (result !== false) this.focusFace(this._faces[faceIndex])
    }
  }

  setColors(dieColorHex, engraveColorHex) {
    this._dieColor = parseInt(dieColorHex.replace('#', ''), 16)
    this._engraveColor = parseInt(engraveColorHex.replace('#', ''), 16)
    for (const mesh of [this._solidMesh, ...(this._case?.children ?? []).filter(o => o.userData.die !== undefined)]) {
      const mats = mesh?.material
      if (Array.isArray(mats)) {
        if (mats[0]) mats[0].color.setHex(this._dieColor)
        if (mats[1]) mats[1].color.setHex(this._engraveColor)
      }
    }
  }

  setDie(faces, classificationFaces, allFaces) {
    if (this._diceMeshObj) { this.scene.remove(this._diceMeshObj); this._diceMeshObj = null }
    this._updateHighlightOverlay(-1)

    this._faces = faces
    this._classificationFaces = classificationFaces ?? faces
    this._allFaces = allFaces ?? faces
    this._highlightedFace = -1

    if (!faces?.length) return

    // Never drawn: this plain mesh is only for measuring the die and picking faces.
    // The previous die stays on screen until updateSolidMesh has the engraved one.
    const hexColor = '#' + this._dieColor.toString(16).padStart(6, '0')
    const { mesh, setFaceHighlight: _setHL, setFaceTexture, setBumpTexture } = createDiceMesh(faces, hexColor)
    this._diceMeshObj = mesh
    this._setFaceHighlight = _setHL
    this._setFaceTexture = setFaceTexture
    this._setBumpTexture = setBumpTexture
    mesh.visible = false
    this.scene.add(mesh)
    this._dieIsNew = true

    this.picker.setDiceMesh(mesh, faces)
  }

  /** Swap the outline and refit the view, once a new die is ready to be shown */
  _showNewDie() {
    this._dieIsNew = false
    const faces = this._allFaces
    if (this._edgesMesh) {
      this.scene.remove(this._edgesMesh)
      this._edgesMesh.geometry?.dispose()
      this._edgesMesh.material?.dispose()
    }
    this._edgesMesh = createEdgesMesh(faces)
    this.scene.add(this._edgesMesh)

    // Every die is modelled around the origin, so that is always the pivot.
    // Keep the current viewing angle, and scale the distance to suit the new size.
    const previousSize = this._dieSize
    this._dieSize = this._measureDie()
    this._dieRadius = Math.max(...faces.flatMap(f => f.vertices.map(v => Math.hypot(...v))))
    this._setZoomLimits()
    if (this._case) return // the view suits the case for now, and is reset afterwards
    if (previousSize) {
      const scale = this._dieSize / previousSize
      this.camera.position.multiplyScalar(scale)
      this._camTargetPos?.multiplyScalar(scale)
    } else {
      this.camera.position.set(0, this._dieSize * 0.3, this._dieSize * 1.2)
    }
    if (!this._camTargetPos) this.controls.update()
  }

  /** Show a case or mold with dice in it instead of the die, or null to go back:
   *  { tray, lid, placeLid, dice: [{ solid, place, classificationDescriptors }] }. The lid may be null, and stays where it is printed without placeLid.
   *  Without a tray the dice stand by themselves, seen from the front, and onDie(index) is called when one is clicked.
   *  A mold also has pieces, [{ solid, place }], and silicone, which can be seen through. `isTidy` is as for outlineOf.
   *  What is drawn for a solid is kept for as long as the solid is, so showing the same one again is quick. */
  showCase(what) {
    const before = this._case
    if (!what && !before) return
    if (before) {
      this.scene.remove(before)
      before.traverse(o => { o.geometry?.dispose(); [o.material].flat().forEach(m => m?.dispose()) })
      this._case = null
    }
    if (what) {
      const group = new THREE.Group()
      const put = (object, place) => {
        const at = new THREE.Vector3(...place([0, 0, 0]))
        const [x, y, z] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(p => new THREE.Vector3(...place(p)).sub(at))
        object.applyMatrix4(new THREE.Matrix4().makeBasis(x, y, z).setPosition(at))
        group.add(object)
      }
      for (const [solid, place, color] of [[what.tray, what.placeTray ?? (p => p)], [what.lid, what.placeLid ?? (p => p)], [what.ring, what.placeRing ?? (p => p)], ...(what.pieces ?? []).map(p => [p.solid, p.place, p.color])]) {
        if (!solid) continue
        const [shape, outline] = drawingOf(solid, () => [buildSimpleThreeGeometry(solid), outlineOf(solid, 35, what.isTidy)])
        put(new THREE.Mesh(shape, new THREE.MeshStandardMaterial({
          color: color ?? (solid !== what.tray && solid !== what.lid ? 0xdfe4ee : 0x8d95a5), roughness: 0.85, metalness: 0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
        })), place)
        put(new THREE.LineSegments(outline, new THREE.LineBasicMaterial({ color: 0x23272f })), place)
      }
      for (const [i, { solid, place, classificationDescriptors, allFaces }] of what.dice.entries()) {
        const mesh = new THREE.Mesh(drawingOf(solid, () => jscadToThreeGeometry(solid, classificationDescriptors)), [
          new THREE.MeshStandardMaterial({ color: this._dieColor, roughness: 0.4, metalness: 0.35, side: THREE.DoubleSide }),
          new THREE.MeshStandardMaterial({ color: this._engraveColor, roughness: 0.7, metalness: 0, side: THREE.DoubleSide }),
        ])
        mesh.userData.die = i
        put(mesh, place)
        if (!what.tray) put(createEdgesMesh(allFaces), place)
      }
      if (what.silicone) {
        put(new THREE.Mesh(buildSimpleThreeGeometry(what.silicone), new THREE.MeshStandardMaterial({
          color: 0x7fc4d8, roughness: 0.5, transparent: true, opacity: 0.35, depthWrite: false,
        })), p => p)
      }
      const bounds = new THREE.Box3().setFromObject(group)
      group.userData.size = bounds.getSize(new THREE.Vector3()).length()
      if (!what.tray) group.userData.front = bounds.getSize(new THREE.Vector3())
      group.userData.onDie = what.onDie
      bounds.getCenter(group.position).negate() // the view turns about its middle
      group.userData.view = what.view
      this._case = group
      this.scene.add(group)
    }
    this.canvas.style.cursor = ''
    this._applyCase()
    this._setZoomLimits()
    if (!before || !what || Boolean(before.userData.view) !== Boolean(what.view)) this.resetView() // but keep the angle while its settings change
  }

  /** The die, its outline and its supports are out of sight while a case is shown */
  _applyCase() {
    for (const o of [this._solidMesh, this._edgesMesh, this._supports, this._faceOverlay]) if (o) o.visible = !this._case
    this._layPlate()
  }

  _measureDie() {
    const points = this._allFaces.flatMap(f => f.vertices.map(v => new THREE.Vector3(...v)))
    return new THREE.Box3().setFromPoints(points).getSize(new THREE.Vector3()).length()
  }

  _setZoomLimits() {
    this.controls.minDistance = this._case ? 40 : this._dieRadius * 1.2  // never inside the die
    this.controls.maxDistance = this._banana || this._case ? 600 : 200
  }

  focusFace(face) {
    if (!face) return
    const dist = this.camera.position.distanceTo(this.controls.target)
    this._camTargetPos = new THREE.Vector3(...face.normal).multiplyScalar(dist)
    this._camTargetUp  = new THREE.Vector3(...face.vBasis)
    this._onFace = true
  }

  /**
   * Go back to looking at the whole die, upright, from the same side and distance.
   * Flying to a face tilts the camera to suit it, and dragging turns about that tilt.
   */
  releaseFace() {
    if (!this._onFace) return
    this._onFace = false
    const from = this.camera.position.clone().sub(this.controls.target)
    const distance = from.length()
    from.y = 0
    // Straight above or below, there is no side to keep
    if (from.length() < distance * 0.05) from.set(0, 0, 1)
    from.normalize()
    from.y = 0.4 / 1.8 // the same height as the usual view
    this._camTargetPos = from.setLength(distance).add(this.controls.target)
    this._camTargetUp = new THREE.Vector3(0, 1, 0)
  }

  /** @param {Array} supports  [{ kind, geom, columns }], see combineForPreview */
  updateSolidMesh(jscadGeom, supports = []) {
    if (this._solidMesh) {
      this.scene.remove(this._solidMesh)
      this._solidMesh.geometry?.dispose()
      const mats = this._solidMesh.material
      if (Array.isArray(mats)) mats.forEach(m => m.dispose())
      else mats?.dispose()
      this._solidMesh = null
    }

    const geo = jscadToThreeGeometry(jscadGeom, this._classificationFaces)
    geo.computeVertexNormals()

    const materials = [
      new THREE.MeshStandardMaterial({ color: this._dieColor,     roughness: 0.4, metalness: 0.35, side: THREE.DoubleSide }),
      new THREE.MeshStandardMaterial({ color: this._engraveColor, roughness: 0.7, metalness: 0.0,  side: THREE.DoubleSide }),
    ]
    this._solidMesh = new THREE.Mesh(geo, materials)
    this._applyFade()
    this.scene.add(this._solidMesh)

    if (this._dieIsNew) this._showNewDie()

    this._showSupports(supports)
    this._applyCase()
  }

  /** Supports are solid, in a colour for each kind, with their edges drawn so that they stand apart */
  _showSupports(supports) {
    if (this._supports) {
      this.scene.remove(this._supports)
      this._supports.traverse(o => { o.geometry?.dispose(); o.material?.dispose() })
    }
    this._supports = new THREE.Group()
    for (const { kind, geom, columns } of supports) {
      const part = new THREE.Group()
      part.name = kind
      part.userData.columns = columns
      this._supports.add(part)
      const color = new THREE.Color(SUPPORT_COLORS[kind])
      const geo = buildSimpleThreeGeometry(geom)
      part.add(
        new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
          color, roughness: 0.8, metalness: 0,
          polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, // keeps the edges in front
        })),
        new THREE.LineSegments(new THREE.EdgesGeometry(geo, 35),
          new THREE.LineBasicMaterial({ color: color.clone().multiplyScalar(0.25) })))
    }
    this.scene.add(this._supports)
    this.hideSupports(this._hiddenSupports)
    this._layPlate()
  }

  /** Bring the build plate up to whatever prints first: the raft, else the supports, else the die. The banana goes on it too. */
  _layPlate() {
    const printed = new THREE.Box3()
    // Hidden supports count, as they are still exported
    for (const o of this._case ? [this._case] : [this._solidMesh, ...(this._supports?.children ?? [])]) if (o) printed.expandByObject(o)
    if (!printed.isEmpty()) this._grid.position.y = printed.min.y - 0.02 // just clear, so the lines don't flicker
    // Behind the die, so that neither hides the other's ends
    this._banana?.position.set(0, this._grid.position.y, (printed.isEmpty() ? 0 : printed.min.z) - 35)
  }

  /** Leave some kinds of support out of the preview, to see past them */
  hideSupports(kinds) {
    this._hiddenSupports = kinds
    this._supports?.children.forEach(part => { part.visible = !kinds.includes(part.name) })
  }

  /** Make the die see-through, or solid again */
  setFaded(faded) {
    this._faded = faded
    this._applyFade()
  }

  _applyFade() {
    this._solidMesh?.material.forEach((m, i) => {
      m.transparent = this._faded
      m.opacity = this._faded ? (i ? 0.45 : 0.18) : 1
      m.depthWrite = !this._faded
      m.side = this._faded ? THREE.FrontSide : THREE.DoubleSide
      m.needsUpdate = true
    })
  }

  updateFaceTextures(fi, colorCanvas, bumpCanvas) {
    if (this._setFaceTexture) this._setFaceTexture(fi, colorCanvas)
    if (this._setBumpTexture && bumpCanvas) this._setBumpTexture(fi, bumpCanvas)
  }

  highlightFace(fi) {
    if (this._setFaceHighlight) {
      if (this._highlightedFace >= 0) this._setFaceHighlight(this._highlightedFace, false)
      if (fi >= 0) this._setFaceHighlight(fi, true)
    }
    this._highlightedFace = fi
    this._updateHighlightOverlay(fi)
  }

  _updateHighlightOverlay(fi) {
    if (this._faceOverlay) {
      this.scene.remove(this._faceOverlay)
      this._faceOverlay.geometry.dispose()
      this._faceOverlay.material.dispose()
      this._faceOverlay = null
    }
    if (fi < 0 || !this._faces[fi]) return

    const face = this._faces[fi]
    const n = face.normal
    const offset = 0.08
    const verts = face.vertices

    const positions = []
    for (const v of verts) {
      positions.push(v[0] + n[0] * offset, v[1] + n[1] * offset, v[2] + n[2] * offset)
    }

    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    const indices = []
    for (let i = 1; i < verts.length - 1; i++) indices.push(0, i, i + 1)
    geo.setIndex(indices)

    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    })

    this._faceOverlay = new THREE.Mesh(geo, mat)
    this.scene.add(this._faceOverlay)
  }

  resetView() {
    if (!this._diceMeshObj) return
    // Cancel any in-progress transition
    this._onFace = false
    this._camTargetPos = null
    this._camTargetUp = null
    const size = this._measureDie()
    this._dieSize = size // the distance below already suits this size, so don't scale it again
    this.camera.up.set(0, 1, 0)
    this._syncControlsUp()
    if (this._case?.userData.front) {
      // Just far enough away to see them all, and from higher up if some stand behind others
      const { x, y, z } = this._case.userData.front
      const rise = z > 70 ? 0.6 : 0.2
      const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))
      const beside = this.canvas.clientWidth < 600 ? 1.4 : 1.12 // room for the buttons on small screens
      const far = z / 2 + Math.max(beside * x / 2 / (half * this.camera.aspect), 1.12 * (y + rise * z) / 2 / half)
      this.camera.position.set(0, rise, 1).setLength(Math.min(far, this.controls.maxDistance))
    } else if (this._case) {
      const far = this._case.userData.size * Math.max(1, 1 / this.camera.aspect)
      this.camera.position.set(...(this._case.userData.view ?? [0, 0.95, 0.85]).map(v => v * far)) // from above, to see into the pockets
    } else this.camera.position.set(0, size * 0.4, size * 1.8)
    this.controls.update()
  }

  toggleBanana() {
    if (this._banana) {
      this.scene.remove(this._banana)
      this._banana.geometry.dispose()
      this._banana.material.dispose()
      this._banana = null
      this._setZoomLimits()
      this.resetView()
      return
    }

    this._banana = createBanana()
    this._layPlate()
    this.scene.add(this._banana)

    // Extend zoom range and zoom out to fit both die and banana,
    // keeping the camera target on the die center
    this._setZoomLimits()

    const box = new THREE.Box3()
    if (this._case)      box.expandByObject(this._case)
    if (this._solidMesh)   box.expandByObject(this._solidMesh)
    if (this._diceMeshObj) box.expandByObject(this._diceMeshObj)
    if (this._banana)      box.expandByObject(this._banana)
    if (box.isEmpty()) return

    const size = box.getSize(new THREE.Vector3()).length()
    const fov  = this.camera.fov * (Math.PI / 180)
    const dist = (size / 2) / Math.tan(fov / 2) * 1.3

    // Pull camera back along its current direction — target stays on the die
    const dir = this.camera.position.clone().sub(this.controls.target).normalize()
    this._camTargetPos = this.controls.target.clone().add(dir.multiplyScalar(dist))
    this._camTargetUp  = this.camera.up.clone()
  }

  getThumbnail(size = 128) {
    const src = this.renderer.domElement
    const sw = src.width, sh = src.height
    // Centre-crop to a square so the thumbnail isn't stretched
    const sq = Math.min(sw, sh)
    const sx = Math.floor((sw - sq) / 2)
    const sy = Math.floor((sh - sq) / 2)
    const c = document.createElement('canvas')
    c.width = size; c.height = size
    c.getContext('2d').drawImage(src, sx, sy, sq, sq, 0, 0, size, size)
    return c.toDataURL('image/png')
  }

  setGridVisible(v)  { if (this._grid)       this._grid.visible       = v }
  setAxesVisible(v)  { if (this._axesHelper) this._axesHelper.visible = v }

  onFaceClick(cb) { this._onFaceClick = cb }

  dispose() {
    cancelAnimationFrame(this._animId)
    this._ended.abort()
    this.controls.dispose()
    this._updateHighlightOverlay(-1)
    this.renderer.dispose()
  }
}
