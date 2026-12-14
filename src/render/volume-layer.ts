// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import * as T from 'three'
import type { XYZ } from '../contracts'
import type { DepthMaterial } from './depth'
import type { particleUniforms } from './particle-material'
import { headRadius, type VolumeFigure, type SpatialStroke } from './volume-figure'
import { TrailFlares } from './trail-flares'
import { StreamRibbons } from './stream-ribbons'

// Live and extended paths share one WebGL context, camera and depth settings,
// but never share mutable instance buffers or the trail depth prepass.
export class VolumeLayer {
  readonly scene = new T.Group()
  private readonly material = new T.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })
  private readonly rodShape = new T.CylinderGeometry(1, 1, 1, 5, 1, true)
  private readonly headShape = new T.ConeGeometry(1, 1, 6)
  private readonly zeroShape = new T.BoxGeometry(2, 2, 2)
  readonly flares: TrailFlares
  readonly ribbons: StreamRibbons
  rods?: T.InstancedMesh
  heads?: T.InstancedMesh
  zeros?: T.InstancedMesh
  segments?: T.LineSegments
  guideVertices = 0

  constructor(depth: DepthMaterial, view: ReturnType<typeof particleUniforms>) {
    depth.apply(this.material)
    this.flares = new TrailFlares(depth)
    this.ribbons = new StreamRibbons(depth, view)
    this.scene.add(this.ribbons, this.flares)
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
  update(fig: VolumeFigure, stats?: DOMStringMap) {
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
    if (stats) stats.zeroMarks = String(zero.length)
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
    if (stats) stats.ribbons = String(curves.length)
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
    if (stats) stats.arrowCount = String(n)
    if (stats) stats.instances = String(fig.arrows.filter((a) => a.index >= 0).length)
    if (stats) stats.globalSegments = String(fig.strokes.filter((s) => s.kind === 'global').length)
    if (stats) stats.lines = String(fig.strokes.filter((s) => s.kind === 'streamline').length)
  }
  dispose() {
    this.scene.removeFromParent()
    for (const mesh of [this.rods, this.heads, this.zeros]) mesh?.dispose()
    this.rodShape.dispose()
    this.headShape.dispose()
    this.zeroShape.dispose()
    this.material.dispose()
    this.ribbons.dispose()
    this.flares.dispose()
    this.segments?.geometry.dispose()
    ;(this.segments?.material as T.Material | undefined)?.dispose()
  }
}
