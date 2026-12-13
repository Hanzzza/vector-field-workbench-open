// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import type { Shot } from './camera-motion'
import { screenRatio, softwareGL } from './screen-budget'
import { ParticleClock } from './particle-clock'
import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { particleUniforms, particleMaterial, ribbonGeometry } from './particle-material'
import { depthOpacity, DepthMaterial } from './depth'
import type { ColorDomain } from '../contracts'
import { Tracers, type VelocityQuery } from './advection'
import { particleInk } from './light-ink'
import type { AnimationSettings, SampleBatch, VolumeAxes, Orbit, Slice, XYZ } from '../contracts'
import { cubeFrame, normalIndex } from '../field/space'
import { headRadius, type VolumeFigure, type SpatialStroke } from './volume-figure'
import { TrailFlares } from './trail-flares'
import { StreamRibbons } from './stream-ribbons'
import { compassLayout, viewDirection, type ViewTarget } from './orientation'
import { drawOverlay, projectedSvg } from './volume-export'

export { alignedView, type AxialView } from './orientation'
export class VolumeView {
  private readonly renderer: T.WebGLRenderer
  private readonly scene = new T.Scene()
  private camera: T.PerspectiveCamera | T.OrthographicCamera = new T.PerspectiveCamera(38, 1, 0.01, 1000)
  private controls: OrbitControls
  private readonly material = new T.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })
  private readonly rodShape = new T.CylinderGeometry(1, 1, 1, 5, 1, true)
  private readonly headShape = new T.ConeGeometry(1, 1, 6)
  private readonly zeroShape = new T.BoxGeometry(2, 2, 2)
  private readonly depth = new DepthMaterial()
  private tails?: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>
  private readonly particleStyle = particleUniforms()
  private readonly flares = new TrailFlares(this.depth)
  private readonly ribbons = new StreamRibbons(this.depth, this.particleStyle)
  private particleConfig = ''
  private readonly trailFrames = 12
  private particleFrame = 0
  private trailElapsed = 0
  private trailRing = new Float32Array(0)
  private trailAges = new Uint8Array(0)
  private trailStrength = new Uint8Array(0)
  private trailCursor = 0
  private velocityQuery?: VelocityQuery
  private rods?: T.InstancedMesh
  private heads?: T.InstancedMesh
  private zeros?: T.InstancedMesh
  private cloud?: Tracers
  private nuclei?: T.Points<T.BufferGeometry, T.ShaderMaterial>
  private points?: T.Points<T.BufferGeometry, T.ShaderMaterial>
  particleClock?: ParticleClock
  private segments?: T.LineSegments
  private guideVertices = 0
  private readonly software: boolean
  private movieSize?: { w: number; h: number }
  private fig?: VolumeFigure
  private contextRecovery: WEBGL_lose_context | null
  private paused = false
  private timer?: ReturnType<typeof setTimeout>
  private size = { w: 1, h: 1 }
  private revision = -1
  private observer: ResizeObserver
  private readonly dialView = new T.Matrix4().makeScale(0, 0, 0)
  private flight = 0
  private display?: T.Camera
  constructor(
    private canvas: HTMLCanvasElement,
    private overlay: HTMLCanvasElement,
    orbit: Orbit,
    private onCamera: (o: Orbit) => void,
    private onState: (s: string) => void,
    private onOrientation?: (tips: ReturnType<typeof compassLayout>) => void,
  ) {
    this.depth.apply(this.material)
    this.scene.add(this.ribbons, this.flares)
    this.renderer = new T.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    })
    this.software = softwareGL(this.renderer.getContext())
    this.contextRecovery = this.renderer.getContext().getExtension('WEBGL_lose_context')
    this.camera.up.set(0, 0, 1)
    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.minDistance = 0.03
    this.controls.maxDistance = 350
    this.setOrbit(orbit)
    canvas.addEventListener('pointerdown', this.settle, true)
    canvas.addEventListener('wheel', this.settle, true)
    canvas.addEventListener('webglcontextlost', this.lost)
    canvas.addEventListener('webglcontextrestored', this.restored)
    this.observer = new ResizeObserver(() => this.resize())
    this.observer.observe(canvas)
    this.resize()
  }
  private cameraChanged = () => {
    this.onCamera({
      ...this.orthoSettings(),
      eye: this.camera.position.toArray() as XYZ,
      target: this.controls.target.toArray() as XYZ,
    })
    this.draw()
  }
  private orthoSettings(): Pick<Orbit, 'orthoHeight' | 'upAxis'> {
    return this.camera instanceof T.OrthographicCamera
      ? {
          orthoHeight: (this.camera.top - this.camera.bottom) / this.camera.zoom,
          upAxis: this.camera.up.y ? 'y' : 'z',
        }
      : {}
  }
  private quiet() {
    return this.fig?.style.theme === 'paper' || matchMedia('(prefers-reduced-motion: reduce)').matches
  }
  private settle = () => {
    if (!this.display) return
    cancelAnimationFrame(this.flight)
    this.display = undefined
    delete this.canvas.dataset.turn
    this.draw()
  }
  // OrbitControls and history see the final camera immediately. An auxiliary
  // camera interpolates rotation on the unit quaternion sphere around the
  // actual target. Normalize clip w at the target plane before blending the
  // projection matrices so the first perspective→parallel change is continuous.
  private turn(from: T.Camera, distance: number) {
    const start = performance.now(),
      target = this.controls.target.clone(),
      end = this.camera
    const camera = (this.display = new T.Camera())
    const beginMatrix = from.projectionMatrix.clone()
    const a = beginMatrix.elements,
      b = end.projectionMatrix.elements
    const atTarget = a[15] - distance * a[11]
    if (atTarget > 0) beginMatrix.multiplyScalar(1 / atTarget)
    const advance = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / 245))
      if (t >= 1 || this.quiet()) {
        this.settle()
        return
      }
      const u = 1 - (1 - t) ** 3
      camera.quaternion.slerpQuaternions(from.quaternion, end.quaternion, u)
      camera.position.set(0, 0, distance).applyQuaternion(camera.quaternion).add(target)
      for (let i = 0; i < 16; i++) camera.projectionMatrix.elements[i] = a[i] + u * (b[i] - a[i])
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
      this.canvas.dataset.turn = u.toFixed(5)
      this.draw()
      this.flight = requestAnimationFrame(advance)
    }
    advance(start)
  }
  align(plane: ViewTarget) {
    const direction = viewDirection(plane)
    const target = this.controls.target
    const distance = Math.max(0.05, target.distanceTo(this.camera.position))
    const eye = new T.Vector3(...direction).normalize().multiplyScalar(distance).add(target).toArray() as XYZ
    const start = this.quiet() ? undefined : (this.display ?? this.camera).clone()
    this.setOrbit(
      {
        eye,
        target: target.toArray() as XYZ,
        orthoHeight: this.orthoSettings().orthoHeight ?? 2 * distance * Math.tan((19 * Math.PI) / 180),
      },
      start,
    )
  }
  setOrbit(o: Orbit, start?: T.Camera) {
    cancelAnimationFrame(this.flight)
    this.display = undefined
    delete this.canvas.dataset.turn
    this.controls.removeEventListener('change', this.cameraChanged)
    const parallel = o.orthoHeight !== undefined
    const vertical = parallel && Math.hypot(o.eye[0] - o.target[0], o.eye[1] - o.target[1]) < 1e-5
    // XY starts with screen-up along +Y. Preserve that roll after a free orbit and scene reload.
    const yUp = parallel && (o.upAxis ? o.upAxis === 'y' : vertical)
    const up = yUp ? new T.Vector3(0, 1, 0) : new T.Vector3(0, 0, 1)
    if (parallel !== this.camera instanceof T.OrthographicCamera || !up.equals(this.camera.up)) {
      this.controls.dispose()
      this.camera = parallel
        ? new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 1000)
        : new T.PerspectiveCamera(38, 1, 0.01, 1000)
      this.camera.up.copy(up)
      this.controls = new OrbitControls(this.camera, this.canvas)
      this.controls.minDistance = 0.03
      this.controls.maxDistance = 350
      this.controls.minZoom = 0.002
      this.controls.maxZoom = 2000
    }
    if (this.camera instanceof T.OrthographicCamera) this.camera.zoom = 2 / o.orthoHeight!
    this.projection(this.size.w / this.size.h)
    this.camera.position.fromArray(o.eye)
    this.controls.target.fromArray(o.target)
    this.controls.update()
    this.controls.addEventListener('change', this.cameraChanged)
    this.camera.updateMatrixWorld()
    if (
      start &&
      (start.quaternion.angleTo(this.camera.quaternion) > 1e-6 ||
        !start.projectionMatrix.equals(this.camera.projectionMatrix))
    ) {
      this.turn(start, this.controls.target.distanceTo(this.camera.position))
    }
    if (this.fig) this.cameraChanged()
  }
  private lost = (e: Event) => {
    e.preventDefault()
    this.paused = true
    this.settle()
    this.onState('WebGL 上下文已丢失，正在恢复。可使用二维切片。')
    this.timer = setTimeout(() => {
      if (this.paused) this.contextRecovery?.restoreContext()
    }, 400)
  }
  private restored = () => {
    this.ribbons.invalidateDepth()
    this.paused = false
    clearTimeout(this.timer)
    this.contextRecovery = this.renderer.getContext().getExtension('WEBGL_lose_context')
    this.onState('')
    this.draw()
  }
  private projection(aspect: number) {
    if (this.camera instanceof T.PerspectiveCamera) this.camera.aspect = aspect
    else {
      this.camera.left = -aspect
      this.camera.right = aspect
    }
    this.camera.updateProjectionMatrix()
  }
  private resize() {
    this.settle()
    const w = this.canvas.clientWidth,
      h = this.canvas.clientHeight
    if (!w || !h) return
    this.size = { w, h }
    this.projection(w / h)
    const ratio = this.software
      ? screenRatio(w, h, window.devicePixelRatio, 950_000, 1)
      : screenRatio(w, h, window.devicePixelRatio, 3_200_000)
    this.particleStyle.pixelRatio.value = ratio
    this.particleStyle.cssHeight.value = h
    this.renderer.setPixelRatio(ratio)
    this.renderer.setSize(w, h, false)
    this.overlay.width = Math.round(w * ratio)
    this.overlay.height = Math.round(h * ratio)
    if (this.movieSize) this.outputSize(this.movieSize.w, this.movieSize.h)
    this.draw()
  }
  setParticles(
    axes: VolumeAxes,
    batch: SampleBatch,
    config: AnimationSettings,
    query: VelocityQuery | undefined,
    limits: ColorDomain,
  ) {
    if (!config.volume || !query) {
      if (this.points) {
        this.clearParticles()
        this.draw()
      }
      return
    }
    const cube = cubeFrame(axes),
      center = axes.map((a) => (a.min + a.max) / 2)
    const creating = this.cloud?.count !== config.count
    if (!this.cloud || creating) {
      this.clearParticles()
      this.cloud = new Tracers(config.count, axes, batch, query)
      const geometry = new T.BufferGeometry()
      for (const key of ['position', 'ink'])
        geometry.setAttribute(
          key,
          new T.BufferAttribute(
            new Float32Array((key === 'ink' ? 4 : 3) * config.count),
            key === 'ink' ? 4 : 3,
          ).setUsage(T.DynamicDrawUsage),
        )
      const material = particleMaterial(this.particleStyle, false)
      this.points = new T.Points(geometry, material)
      this.points.frustumCulled = false
      this.nuclei = new T.Points(geometry, particleMaterial(this.particleStyle, false, true))
      this.nuclei.frustumCulled = false
      this.nuclei.renderOrder = -1
      this.scene.add(this.nuclei, this.points)
      this.tails = new T.Mesh(
        ribbonGeometry((this.trailFrames - 1) * config.count),
        particleMaterial(this.particleStyle, true),
      )
      this.points.renderOrder = 2
      this.tails.renderOrder = 1
      this.tails.frustumCulled = false
      this.scene.add(this.tails)
      this.trailRing = new Float32Array(3 * this.trailFrames * config.count)
      this.trailStrength = new Uint8Array(this.trailFrames * config.count)
      this.trailAges = new Uint8Array(config.count)
      this.trailCursor = 0
    } else {
      if (this.velocityQuery !== query) this.trailAges.fill(0)
      this.cloud.bind(axes, batch, query)
    }
    this.velocityQuery = query
    this.cloud.setColors(limits, this.fig!.style.colorScale)
    const tails = this.tails!
    this.particleStyle.night.value = this.fig!.style.theme === 'dark' ? 1 : 0
    tails.material.blending = this.fig!.style.theme === 'dark' ? T.AdditiveBlending : T.NormalBlending
    const key = JSON.stringify([config, center, cube.span, this.fig!.style.theme])
    if (!creating && this.particleConfig === key && config.playing) return
    this.particleConfig = key
    this.particleClock?.stop()
    const tailStart = tails.geometry.getAttribute('startPoint'),
      tailEnd = tails.geometry.getAttribute('endPoint')
    const tailColor = tails.geometry.getAttribute('ink'),
      pastInk = tails.geometry.getAttribute('pastInk'),
      tailLife = tails.geometry.getAttribute('life')
    const points = this.points!,
      cloud = this.cloud
    const palette = Array.from(
      { length: 32 },
      (_, i) =>
        new T.Color(
          config.color === 'solid' ? this.fig!.theme.arrow : particleInk(i / 31, this.fig!.style.theme),
        ),
    )
    const positions = points.geometry.getAttribute('position'),
      colors = points.geometry.getAttribute('ink')
    const update = (dt: number) => {
      if (!this.paused && this.fig) {
        const camera = this.camera
        if (camera instanceof T.OrthographicCamera) {
          cloud.setPixelScale((this.size.h * camera.zoom) / (2 * cube.span))
        } else {
          const tan = Math.tan((camera.fov * Math.PI) / 360)
          cloud.setPerspectiveScale(
            (this.size.h * Math.hypot(1, tan, tan * camera.aspect)) / (2 * tan * cube.span),
            camera.matrixWorldInverse.elements,
            center,
            cube.span,
          )
        }
        if (config.playing && dt > 0) cloud.step(dt, config)
        // Keep a fixed vertex budget. The trail slider changes the time span.
        // This keeps its world-space length consistent on 60 and 120 Hz screens.
        const interval = (1000 * (0.13 + 1.12 * config.trail)) / (this.trailFrames - 1)
        if (config.playing) this.trailElapsed += dt * 1000
        this.particleStyle.trailPhase.value = Math.min(1, this.trailElapsed / interval)
        const recordTrail = config.playing && this.trailElapsed >= interval
        if (recordTrail) this.trailElapsed %= interval
        let tailCount = 0
        let visible = 0
        for (let i = 0; i < cloud.count; i++) {
          if (cloud.strength[i] < 0) {
            this.trailAges[i] = 0
            continue
          }
          const n = 3 * i,
            p = cloud.positions,
            bin = Math.round(cloud.strength[i] * 31),
            c = palette[bin]
          positions.setXYZ(
            visible,
            (p[n] - center[0]) / cube.span,
            (p[n + 1] - center[1]) / cube.span,
            (p[n + 2] - center[2]) / cube.span,
          )
          colors.setXYZW(visible, c.r, c.g, c.b, cloud.opacity[i])
          let sx = positions.getX(visible),
            sy = positions.getY(visible),
            sz = positions.getZ(visible)
          let tint = c
          const offset = 3 * (this.trailCursor * cloud.count + i)
          for (let j = 1; j <= Math.min(this.trailAges[i], this.trailFrames - 1); j++) {
            const k = 3 * (((this.trailCursor - j + this.trailFrames) % this.trailFrames) * cloud.count + i)
            const tx = this.trailRing[k],
              ty = this.trailRing[k + 1],
              tz = this.trailRing[k + 2]
            tailStart.setXYZ(tailCount, sx, sy, sz)
            tailEnd.setXYZ(tailCount, tx, ty, tz)
            tailLife.setX(tailCount, 1 - (j - 1) / (this.trailFrames - 1))
            tailColor.setXYZW(tailCount, tint.r, tint.g, tint.b, cloud.opacity[i])
            tint = palette[this.trailStrength[k / 3]]
            pastInk.setXYZ(tailCount, tint.r, tint.g, tint.b)
            tailCount++
            sx = tx
            sy = ty
            sz = tz
          }
          if (recordTrail) {
            this.trailStrength[offset / 3] = bin
            this.trailRing[offset] = positions.getX(visible)
            this.trailRing[offset + 1] = positions.getY(visible)
            this.trailRing[offset + 2] = positions.getZ(visible)
            this.trailAges[i] = Math.min(this.trailFrames, this.trailAges[i] + 1)
          }
          visible++
        }
        if (recordTrail) this.trailCursor = (this.trailCursor + 1) % this.trailFrames
        tails.geometry.instanceCount = tailCount
        tailStart.needsUpdate = tailEnd.needsUpdate = tailLife.needsUpdate = true
        pastInk.needsUpdate = tailColor.needsUpdate = true
        this.canvas.dataset.tailSegments = String(tailCount)
        this.canvas.dataset.trailFrames = String(this.trailFrames)
        this.canvas.dataset.particleFrame = String(++this.particleFrame)
        positions.needsUpdate = true
        colors.needsUpdate = true
        points.geometry.setDrawRange(0, visible)
        this.paint(this.display ?? this.camera)
        this.canvas.dataset.flowParticles = String(visible)
      }
    }
    if (creating && !config.playing) cloud.step(1 / 60, config)
    update(creating ? 1 / 60 : 0)
    this.particleClock = new ParticleClock(update, config.playing)
    if (config.playing) this.particleClock.start()
  }
  private clearParticles() {
    this.particleClock?.stop()
    this.particleClock = undefined
    this.trailElapsed = 0
    this.trailStrength = new Uint8Array(0)
    if (this.points) {
      if (this.nuclei) {
        this.scene.remove(this.nuclei)
        this.nuclei.material.dispose()
        this.nuclei = undefined
      }
      this.scene.remove(this.points)
      this.points.geometry.dispose()
      this.points.material.dispose()
      this.cloud = undefined
      this.points = undefined
    }
    if (this.tails) {
      this.scene.remove(this.tails)
      this.tails.geometry.dispose()
      this.tails.material.dispose()
      this.tails = undefined
    }
    this.particleConfig = ''
    this.velocityQuery = undefined
    delete this.canvas.dataset.trailFrames
    delete this.canvas.dataset.particleFrame
    delete this.canvas.dataset.tailSegments
    delete this.canvas.dataset.flowParticles
  }
  private matrix(camera: T.Camera = this.camera) {
    return new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  }
  private paint(camera: T.Camera, clean = false) {
    this.ribbons.prepareDepth(this.renderer, camera)
    if (clean) this.segments?.geometry.setDrawRange(this.guideVertices, Infinity)
    try {
      this.renderer.render(this.scene, camera)
    } finally {
      if (clean) this.segments?.geometry.setDrawRange(0, Infinity)
    }
  }
  private draw() {
    const start = performance.now()
    if (!this.fig || this.paused) return
    const camera = this.display ?? this.camera
    this.paint(camera)
    const { w, h } = this.size,
      c = this.overlay.getContext('2d')!
    c.setTransform(this.overlay.width / w, 0, 0, this.overlay.height / h, 0, 0)
    c.clearRect(0, 0, w, h)
    drawOverlay(c, this.fig, this.matrix(camera), w, h)
    if (this.onOrientation && !this.dialView.equals(camera.matrixWorldInverse)) {
      this.dialView.copy(camera.matrixWorldInverse)
      this.onOrientation(compassLayout(this.dialView))
    }
    this.canvas.dataset.drawnRevision = String(this.revision)
    this.canvas.dataset.paintMs = String(performance.now() - start)
    this.canvas.dataset.frame = String(Number(this.canvas.dataset.frame ?? 0) + 1)
  }
  private mesh(old: T.InstancedMesh | undefined, shape: T.BufferGeometry, count: number) {
    if (old && old.instanceMatrix.count >= count) {
      old.count = count
      return old
    }
    if (old) {
      this.scene.remove(old)
      old.dispose()
    }
    const mesh = new T.InstancedMesh(shape, this.material, Math.max(1, count))
    mesh.count = count
    mesh.frustumCulled = false
    this.scene.add(mesh)
    return mesh
  }
  private anchors(shape: T.BufferGeometry, points: Float32Array, roles: Float32Array) {
    for (const [name, data, size] of [
      ['fieldAnchor', points, 3],
      ['fieldRole', roles, 1],
    ] as const) {
      const prev = shape.getAttribute(name)
      if (prev && prev.array.length >= data.length) {
        prev.array.set(data)
        prev.needsUpdate = true
      } else {
        if (prev) shape.dispose()
        shape.setAttribute(name, new T.InstancedBufferAttribute(data, size))
      }
    }
  }
  setDepth(style: VolumeFigure['style']) {
    if (!this.fig || this.fig.style === style) return
    this.fig = { ...this.fig, style }
    this.depth.update(this.fig)
    this.ribbons.invalidateDepth()
    this.draw()
  }
  update(fig: VolumeFigure, id: number) {
    this.depth.update(fig)
    this.particleStyle.halfExtent.value.fromArray(fig.depth.half)
    this.fig = fig
    this.revision = id
    this.canvas.dataset.meshBuilds = String(Number(this.canvas.dataset.meshBuilds ?? 0) + 1)
    this.scene.background = new T.Color(fig.theme.background)
    const n = fig.arrows.length
    this.rods = this.mesh(this.rods, this.rodShape, n)
    this.heads = this.mesh(this.heads, this.headShape, n)
    this.heads.renderOrder = 2
    const pose = new T.Object3D(),
      up = new T.Vector3(0, 1, 0),
      v = new T.Vector3(),
      a = new T.Vector3(),
      color = new T.Color()
    const anchors = new Float32Array(n * 3),
      roles = new Float32Array(n)
    fig.arrows.forEach((g, i) => {
      anchors.set(g.sample ?? g.a, 3 * i)
      roles[i] = g.index >= 0 ? 0 : g.cone ? 1 : 2
      a.fromArray(g.a)
      v.fromArray(g.b).sub(a)
      const len = v.length()
      v.normalize()
      pose.quaternion.setFromUnitVectors(up, v)
      const radius = headRadius(len, fig.spacing, fig.style.width, !!g.cone)
      const rod = g.cone ? 0 : len * 0.68
      pose.position.copy(a).addScaledVector(v, rod / 2)
      pose.scale.set(radius * 0.37, rod, radius * 0.37)
      pose.updateMatrix()
      this.rods!.setMatrixAt(i, pose.matrix)
      this.rods!.setColorAt(i, color.set(g.color))
      pose.position.copy(a).addScaledVector(v, (rod + len) / 2)
      pose.scale.set(radius, len - rod, radius)
      pose.updateMatrix()
      this.heads!.setMatrixAt(i, pose.matrix)
      this.heads!.setColorAt(i, color)
    })
    for (const shape of [this.rodShape, this.headShape]) {
      this.anchors(shape, anchors, roles)
    }
    const zero = fig.marks.filter((m) => !m.invalid)
    this.canvas.dataset.zeroMarks = String(zero.length)
    this.zeros = this.mesh(this.zeros, this.zeroShape, zero.length)
    const zeroAnchors = new Float32Array(zero.length * 3)
    zero.forEach((g, i) => zeroAnchors.set(g.p, 3 * i))
    this.anchors(this.zeroShape, zeroAnchors, new Float32Array(zero.length).fill(-1))
    pose.quaternion.identity()
    pose.scale.setScalar(Math.min(0.024, fig.spacing * 0.085))
    zero.forEach((g, i) => {
      pose.position.fromArray(g.p)
      pose.updateMatrix()
      this.zeros!.setMatrixAt(i, pose.matrix)
      this.zeros!.setColorAt(i, color.set(fig.theme.zero))
    })
    for (const mesh of [this.rods, this.heads, this.zeros]) {
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      mesh.boundingSphere = null
    }
    if (this.segments) {
      this.scene.remove(this.segments)
      this.segments.geometry.dispose()
      ;(this.segments.material as T.Material).dispose()
    }
    const curves: SpatialStroke[] = []
    const positions: number[] = [],
      colors: number[] = []
    function segment(a: XYZ, b: XYZ, c: string) {
      positions.push(...a, ...b)
      color.set(c)
      colors.push(color.r, color.g, color.b, color.r, color.g, color.b)
    }
    // Keep only the bounding box in a removable prefix. Slice outlines,
    // invalid marks and real trajectories are data even in a clean export.
    for (const s of fig.strokes) if (s.kind === 'frame') segment(s.a, s.b, s.color)
    this.guideVertices = positions.length / 3
    for (const s of fig.strokes) {
      if (s.kind === 'frame') continue
      if (s.kind === 'global' || s.kind === 'streamline') curves.push(s)
      else if (s.kind !== 'axis') segment(s.a, s.b, s.color)
    }
    this.ribbons.material.uniforms.night.value = fig.style.theme === 'dark' ? 1 : 0
    this.ribbons.material.uniforms.paper.value = fig.style.theme === 'paper' ? 1 : 0
    this.ribbons.update(curves, fig.style.width, fig.luminous)
    this.flares.update(fig.style.theme === 'dark' ? fig.concentrations : [], fig.colored)
    this.canvas.dataset.ribbons = String(curves.length)
    for (const m of fig.marks)
      if (m.invalid) {
        const r = fig.spacing * 0.13,
          [x, y, z] = m.p
        segment([x - r, y - r, z - r], [x + r, y + r, z + r], fig.theme.invalid)
        segment([x + r, y - r, z - r], [x - r, y + r, z + r], fig.theme.invalid)
      }
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
    geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
    // Axes, frame and slice guides retain a technical hairline.
    const lineMaterial = new T.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false })
    if ((fig.luminous || fig.style.particlesOnly) && fig.style.theme === 'dark') lineMaterial.opacity = 0.5
    this.segments = new T.LineSegments(geo, lineMaterial)
    this.scene.add(this.segments)
    this.canvas.dataset.arrowCount = String(n)
    this.canvas.dataset.instances = String(fig.arrows.filter((a) => a.index >= 0).length)
    this.canvas.dataset.globalSegments = String(fig.strokes.filter((s) => s.kind === 'global').length)
    this.canvas.dataset.lines = String(fig.strokes.filter((s) => s.kind === 'streamline').length)
    this.draw()
  }
  pick(x: number, y: number, slice: Slice): { index?: number; point?: XYZ; densityPoint?: XYZ } | null {
    if (!this.fig || this.paused) return null
    const ray = new T.Raycaster()
    ray.setFromCamera(new T.Vector2((2 * x) / this.size.w - 1, 1 - (2 * y) / this.size.h), this.camera)
    if (slice.axis !== 'off') {
      const i = normalIndex(slice),
        axis = new T.Vector3().setComponent(i, 1),
        f = cubeFrame(this.fig.axes)
      const loc = [0, 0, 0] as [number, number, number]
      loc[i] = slice.value
      const hit = ray.ray.intersectPlane(new T.Plane(axis, -f.local(loc)[i]), new T.Vector3())
      if (!hit) return null
      const p = [...f.world(hit.toArray() as XYZ)] as [number, number, number]
      p[i] = slice.value
      return this.fig.axes.every((a, j) => p[j] >= a.min && p[j] <= a.max) ? { point: p } : null
    }
    const hits = ray.intersectObjects([this.heads!, this.rods!, this.zeros!], false)
    for (const hit of hits) {
      if (hit.instanceId === undefined) continue
      const idx =
        hit.object === this.zeros
          ? this.fig.marks.filter((m) => !m.invalid)[hit.instanceId].index
          : this.fig.arrows[hit.instanceId].index
      if (idx < 0) continue
      const anchor =
        hit.object === this.zeros
          ? this.fig.marks.find((m) => m.index === idx)!.p
          : this.fig.arrows[hit.instanceId].sample!
      const direction = this.camera.getWorldDirection(new T.Vector3()).negate().toArray() as XYZ
      if (
        depthOpacity(
          anchor,
          direction,
          this.camera.position.toArray() as XYZ,
          this.fig.depth,
          this.fig.style,
          true,
        ) > 0
      )
        return hit.object !== this.zeros && this.fig.arrows[hit.instanceId].densityPoint
          ? { densityPoint: this.fig.arrows[hit.instanceId].densityPoint }
          : { index: idx }
    }
    return null
  }
  // Capture immutable geometry and camera values together, before live playback
  // replaces this.fig. Keep output dimensions independent of the captured frame.
  freezeProjection(fig = this.fig!) {
    // Match PNG and the saved orbit, even during the 245 ms camera transition.
    const camera = this.camera
    const matrix = this.matrix(camera)
    const position = camera.position.toArray() as XYZ
    const direction = camera.getWorldDirection(new T.Vector3()).negate().toArray() as XYZ
    const { w, h } = this.size
    return (width: number, height: number) =>
      projectedSvg(fig, matrix, width, height, w / h, position, direction, w)
  }
  private glowTick = 0
  private glowPhase = 0
  setLight(options?: AnimationSettings) {
    cancelAnimationFrame(this.glowTick)
    const u = this.ribbons.material.uniforms
    if (!options && !u.pulse.value) return
    u.pulse.value = options ? 1 : 0
    u.tailWidth.value = 0.06 + 0.28 * (options?.trail ?? 0.55)
    let last = performance.now()
    const step = (now: number) => {
      if (options?.playing)
        this.glowPhase =
          (this.glowPhase + (Math.max(0, Math.min(0.036, (now - last) / 1000)) * options.speed) / 4) % 1
      last = now
      u.clockPhase.value = this.glowPhase
      if (this.fig && !this.paused) {
        this.paint(this.display ?? this.camera)
        this.canvas.dataset.lightPhase = String(this.glowPhase)
      }
      if (options?.playing) this.glowTick = requestAnimationFrame(step)
    }
    step(last)
  }
  get aspect() {
    return this.size.w / this.size.h
  }
  get lightPhase() {
    return this.glowPhase
  }
  private outputSize(w: number, h: number) {
    const scale = Math.min(w / this.size.w, h / this.size.h)
    const pw = Math.max(1, Math.round(this.size.w * scale)),
      ph = Math.max(1, Math.round(this.size.h * scale))
    if (Math.max(pw, ph) > this.renderer.capabilities.maxTextureSize) throw Error('导出尺寸超过 GPU 上限')
    this.particleStyle.pixelRatio.value = scale
    this.renderer.setDrawingBufferSize(pw, ph, 1)
    if (
      this.renderer.getContext().drawingBufferWidth !== pw ||
      this.renderer.getContext().drawingBufferHeight !== ph
    )
      throw Error('导出尺寸超过 GPU 上限')
    return { pw, ph, scale }
  }
  // Allocate once per movie. Keep the camera and CSS layout fixed; retain
  // high-DPI supersampling when the requested output is smaller than the view.
  beginMovie(w: number, h: number) {
    if (this.paused) throw Error('三维视图尚未就绪')
    if (w <= this.canvas.width && h <= this.canvas.height) return
    const restore = () => {
      this.movieSize = undefined
      if (!this.paused) this.resize()
    }
    try {
      this.movieSize = { w, h }
      this.outputSize(w, h)
      return restore
    } catch (error) {
      restore()
      throw error
    }
  }
  /** Capture against the current framebuffer without resizing the interactive renderer. */
  capture(out: HTMLCanvasElement, phase?: number, shot?: Shot, clean = false) {
    if (this.paused || !this.fig) throw Error('三维视图尚未就绪')
    const u = this.ribbons.material.uniforms
    const camera = this.camera.clone()
    if (shot) {
      // Compose rotations on the workbench basis. This also works directly
      // above a pole without a singular lookAt or an arbitrary roll flip.
      const rad = Math.PI / 180
      camera.rotateOnWorldAxis(new T.Vector3(0, 0, 1), shot.yaw * rad)
      camera.rotateX(-shot.pitch * rad)
      const target = this.controls.target
      const eye = camera.position.distanceTo(target)
      const ortho = camera instanceof T.OrthographicCamera
      const zoom = shot.zoom
      if (ortho) {
        camera.zoom *= zoom
        camera.updateProjectionMatrix()
      }
      const distance = ortho ? eye : Math.max(0.03, eye / zoom)
      const frame = ortho
        ? (camera.top - camera.bottom) / camera.zoom
        : 2 * distance * Math.tan((camera.fov * rad) / 2)
      camera.position
        .set(shot.x * frame, shot.y * frame, distance)
        .applyQuaternion(camera.quaternion)
        .add(target)
      camera.updateMatrixWorld()
    }
    const c = out.getContext('2d')!,
      { w, h } = this.size
    const fit = Math.min(out.width / w, out.height / h)
    c.fillStyle = this.fig.theme.background
    c.fillRect(0, 0, out.width, out.height)
    c.save()
    try {
      if (phase !== undefined) u.clockPhase.value = phase
      this.paint(camera, clean)
      c.imageSmoothingQuality = 'high'
      c.translate((out.width - w * fit) / 2, (out.height - h * fit) / 2)
      c.scale(fit, fit)
      c.drawImage(this.canvas, 0, 0, w, h)
      if (!clean) drawOverlay(c, this.fig, this.matrix(camera), w, h)
    } finally {
      c.restore()
      u.clockPhase.value = this.glowPhase
      if (clean || shot || phase !== undefined) this.paint(this.display ?? this.camera)
    }
  }
  // Print geometry lives only for the synchronous render. Even a failed
  // readback restores the live mesh, camera, lighting and sample revision.
  withPrint<T>(figure: VolumeFigure, render: () => T): T {
    const prior = this.fig,
      revision = this.revision
    if (!prior || this.paused) throw Error('三维视图尚未就绪')
    try {
      this.update(figure, revision)
      return render()
    } finally {
      this.update(prior, revision)
    }
  }
  png(w: number, h: number, clean = false) {
    if (this.paused) throw Error('请等待 WebGL 恢复，或使用二维切片。')
    const output = document.createElement('canvas')
    output.width = w
    output.height = h
    const c = output.getContext('2d')!,
      { w: sw, h: sh } = this.size,
      scale = Math.min(w / sw, h / sh)
    c.fillStyle = this.fig!.theme.background
    c.fillRect(0, 0, w, h)
    try {
      const { pw, ph } = this.outputSize(w, h)
      this.paint(this.camera, clean)
      c.translate((w - pw) / 2, (h - ph) / 2)
      c.drawImage(this.canvas, 0, 0)
      c.scale(scale, scale)
      if (!clean) drawOverlay(c, this.fig!, this.matrix(), sw, sh)
    } finally {
      this.resize()
    }
    return output
  }
  dispose() {
    cancelAnimationFrame(this.glowTick)
    cancelAnimationFrame(this.flight)
    this.canvas.removeEventListener('pointerdown', this.settle, true)
    this.canvas.removeEventListener('wheel', this.settle, true)
    this.clearParticles()
    clearTimeout(this.timer)
    this.observer.disconnect()
    this.canvas.removeEventListener('webglcontextlost', this.lost)
    this.canvas.removeEventListener('webglcontextrestored', this.restored)
    this.controls.dispose()
    for (const mesh of [this.rods, this.heads, this.zeros]) mesh?.dispose()
    this.rodShape.dispose()
    this.headShape.dispose()
    this.zeroShape.dispose()
    this.material.dispose()
    this.ribbons.dispose()
    this.flares.dispose()
    this.segments?.geometry.dispose()
    ;(this.segments?.material as T.Material | undefined)?.dispose()
    this.renderer.dispose()
    // A hidden React Activity detaches effects but keeps the canvas alive for
    // the next visit. Release the context only on a real DOM removal.
    queueMicrotask(() => {
      if (!this.canvas.isConnected) this.renderer.forceContextLoss()
    })
  }
}
