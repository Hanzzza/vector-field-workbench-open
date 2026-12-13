import { describe, it, expect } from 'vitest'
import { Matrix4 } from 'three'
import type { SampleRequest, VolumeAxes, Slice, XYZ } from '../../src/contracts'
import { volumePresets, planePresets, presets } from '../../src/scene/presets'
import { defaultSettings, fieldDocument } from '../../src/scene/defaults'
import { parseScene, serializeScene, canonicalLatex, readVolumeAxes } from '../../src/scene/exchange'
import { analyze, switched } from '../../src/math/binding/document'
import { compileField } from '../../src/math/evaluate/program'
import { coordinate, cubeFrame, lift, normalIndex, planeIndices } from '../../src/field/space'
import { addVolume } from '../../src/field/volume'
import { probe } from '../../src/field/probe'
import { sample } from '../../src/field/sample'
import { integrate3 } from '../../src/field/streamline3'
import { volumeFigure } from '../../src/render/volume-figure'
import { clipSegment } from '../../src/render/volume-export'
import { domain } from '../../src/render/scales'

const defaults = defaultSettings()
function request(p: string, q: string, r: string, slice: Slice = defaults.volume.slice): SampleRequest {
  const draft = fieldDocument(p, q)
  draft.R.text = r
  const analysis = analyze(draft)
  expect(analysis.issues).toEqual([])
  const plan = compileField(analysis)
  return {
    id: 7,
    axes: defaults.volume.axes,
    programs: plan.programs,
    environment: { values: {}, time: 0, definitions: plan.definitions },
    volume: { ...defaults.volume, slice },
    flow: defaults.flow,
  }
}

describe('三维维度与文档', () => {
  it.each(['(-y,x,z)', '\\vec{F}(x,y,z)=\\langle -y,x,z\\rangle', 'x\\hat{k}'])(
    '整式与三分框来回 %s',
    (text) => {
      const d = fieldDocument()
      d.mode = 'vector'
      d.vector = { text, dialect: text.includes('\\') ? 'latex' : 'text' }
      expect(analyze(d).dimension).toBe(3)
      const c = { ...d, ...switched(d) }
      expect(c.mode).toBe('components')
      const copy = { ...c, ...switched(c) }
      for (const v of [
        d,
        c,
        copy,
        { ...d, vector: { text: canonicalLatex(d), dialect: 'latex' as const } },
      ]) {
        expect(analyze(v).issues).toEqual([])
        const values = probe(compileField(analyze(v)).programs, [1, 2, 3]).values.map((x) => x + 0)
        expect(values).toEqual(text.includes('hat') ? [0, 0, 1] : [-2, 1, 3])
      }
    },
  )
  it('自动维度只读取可达定义，显式锁与第三分量的保留', () => {
    const d = fieldDocument('u', 'x', 'u=z^2')
    expect(analyze(d).dimension).toBe(3)
    expect(analyze(d).components).toHaveLength(3)
    expect(analyze({ ...d, P: { text: 'y', dialect: 'text' } }).dimension).toBe(2)
    expect(analyze({ ...d, lock: '2d' }).issues.length).toBeGreaterThan(0)
    expect(analyze({ ...fieldDocument(), lock: '3d' }).dimension).toBe(3)
    const locked = { ...d, lock: '2d' as const, R: { text: 'z+1', dialect: 'text' as const } }
    expect(analyze(locked).issues.length).toBeGreaterThan(0)
    expect(locked.R.text).toBe('z+1')
  })
})
describe('三维网格、切片、积分', () => {
  it('三轴独立采样，最大 35,937，拒绝超界单轴', () => {
    const req = request('x', 'y', 'z')
    const axes: VolumeAxes = [
      { min: -1, max: 4, count: 33 },
      { min: -5, max: 2, count: 33 },
      { min: 2, max: 9, count: 33 },
    ]
    const batch = sample({ ...req, axes })
    expect(batch.status.length).toBe(35937)
    for (const i of [0, 16, 33, 1089, 32011, 35936]) {
      const xyz = coordinate(axes, i)
      expect(batch.components.map((v) => v[i])).toEqual(xyz)
      cubeFrame(axes)
        .world(cubeFrame(axes).local(xyz))
        .forEach((v, j) => expect(v).toBeCloseTo(xyz[j], 12))
    }
    expect(() => readVolumeAxes([...axes.slice(0, 2), { ...axes[2], count: 34 }])).toThrow(
      /volume.axes\[2\].count/,
    )
  })
  it.each(['x', 'y', 'z'] as const)('%s=c 切向投影与法向分量独立', (axis) => {
    const slice: Slice = { axis, value: 0.35, mode: 'grid' },
      req = request('x+1', 'y+2', 'z+3', slice)
    const batch = sample(req)
    addVolume(req, batch)
    const s = batch.slice!,
      [i, j] = planeIndices(slice),
      k = normalIndex(slice)
    const xyz = lift(slice, [-2, -2]),
      values = probe(req.programs, xyz).values
    expect(s.batch.components.map((v) => v[0])).toEqual([values[i], values[j]])
    expect(values[k]).toBeCloseTo(0.35 + k + 1, 12)
    expect(s.batch.magnitudes[0]).toBeCloseTo(Math.hypot(values[i], values[j]), 12)
  })
  it.each(['densityA', 'densityB'] as const)('%s 使用切向场强，法向奇点令整点无效', (mode) => {
    const req = request('0', '0', '1', { axis: 'z', value: 0, mode }),
      b = sample(req)
    addVolume(req, b)
    expect(b.slice!.batch.flow!.M).toBeNull()
    const bad = request('1', '0', '1/z', { axis: 'z', value: 0, mode }),
      bb = sample(bad)
    addVolume(bad, bb)
    expect(bb.slice!.batch.errors.size).toBe(169)
    expect(bb.slice!.batch.errors.get(0)).toMatchObject({ component: 2, reason: 'division-by-zero' })
    const valid = request('1', '0', '2', { axis: 'z', value: 0, mode }),
      v = sample(valid)
    addVolume(valid, v)
    expect(v.slice!.batch.flow!.M).toBe(1)
    expect(
      (mode === 'densityA' ? v.slice!.batch.flow!.arrows : v.slice!.batch.flow!.lines).length,
    ).toBeGreaterThan(1)
  })
  it('三种长度映射、零点、异常层和冻结色标共用同一图形几何', () => {
    const axes: VolumeAxes = [
      { min: 0, max: 2, count: 3 },
      { min: 0, max: 2, count: 3 },
      { min: 0, max: 2, count: 3 },
    ]
    const batch = sample({ ...request('x', '0', '0'), axes })
    const reference = { min: 0.5, positiveMin: 0.5, max: 3 }
    function arrows(mode: 'true' | 'log' | 'unit') {
      return volumeFigure(axes, batch, { ...defaults.style, mode, color: 'viridis' }, reference)
    }
    function len(f: ReturnType<typeof arrows>, index: number) {
      const v = f.arrows.find((v) => v.index === index)!
      return Math.hypot(...v.b.map((b, i) => b - v.a[i]))
    }
    for (const [mode, ratio] of [
      ['true', 2],
      ['log', 1 / (.12 + .88 * Math.log(2) / Math.log(3))],
      ['unit', 1],
    ] as const) {
      const fig = arrows(mode)
      expect(len(fig, 2) / len(fig, 1)).toBeCloseTo(ratio, 12)
      expect([fig.ticks[0].text, fig.ticks.at(-1)!.text]).toEqual(['0.5','3'])
      expect(fig.marks.filter((m) => !m.invalid)).toHaveLength(9)
    }
    const broken = sample({ ...request('1/x', '0', '0'), axes })
    for (const invalid of [false, true])
      expect(
        volumeFigure(axes, broken, { ...defaults.style, invalid }, domain(broken.magnitudes)).marks.filter(
          (m) => m.invalid,
        ),
      ).toHaveLength(invalid ? 9 : 0)
  })
  it('单位速度 RK4 双向螺旋与解析曲线一致，给定时间和箭长独立', () => {
    const req = request('-y', 'x', 't+1')
    req.volume = { ...req.volume!, seeds: [{ point: [1, 0, 0], time: 0 }] }
    req.environment = { ...req.environment!, time: 3 }
    const batch = sample(req)
    addVolume(req, batch)
    const line = batch.lines3![0]
    expect(line.stops).toEqual(['boundary', 'boundary'])
    expect(line.points[0][2]).toBeLessThan(-1.99)
    expect(line.points.at(-1)![2]).toBeGreaterThan(1.99)
    let maxError = 0
    for (const [x, y, z] of line.points)
      maxError = Math.max(maxError, Math.hypot(x - Math.cos(z), y - Math.sin(z)))
    expect(maxError).toBeLessThan(1e-4)
    const figure = volumeFigure(defaults.volume.axes, batch, defaults.style, domain(batch.magnitudes))
    expect(figure.arrows.filter((a) => a.index < 0).length).toBeGreaterThan(4)
    expect(figure.strokes.filter((g) => g.kind === 'streamline')).toHaveLength(line.points.length - 1)
    expect(integrate3(() => [0, 0, 0], defaults.volume.axes, [0, 0, 0]).stops).toEqual(['zero'])
    expect(integrate3(() => [NaN, 0, 0], defaults.volume.axes, [0, 0, 0]).stops).toEqual(['invalid'])
    expect(integrate3(([x, y]) => [-y, x, 0], defaults.volume.axes, [1, 0, 0]).stops).toEqual(['closed'])
  })
})
describe('三维场景文件与投影', () => {
  it.each(volumePresets.map((p) => [p.name, p] as const))(
    '%s 的源码、三轴、相机、种子时间和切片往返',
    (_, p) => {
      const s = structuredClone(p)
      s.settings.volume.slice = { axis: 'y', value: 0.125, mode: 'densityB' }
      s.settings.volume.seeds = [{ point: [1, 0.125, -1], time: 2.75 }]
      s.settings.orbit = { eye: [0.5, 4, 2], target: [0.25, -0.125, 0] }
      const encoded = serializeScene(s),
        loaded = parseScene(encoded)
      expect(JSON.parse(encoded).schemaVersion).toBe(3)
      expect(JSON.parse(serializeScene(loaded))).toEqual(JSON.parse(encoded))
      expect(loaded.settings.volume).toEqual(s.settings.volume)
    },
  )
  it('兼容 v1 与 v2 的各二维预设', () => {
    expect(presets.length).toBeGreaterThanOrEqual(15)
    for (const p of planePresets) {
      const raw = JSON.parse(serializeScene(p))
      for (const v of [1, 2]) {
        const original = { ...raw, schemaVersion: v }
        if (v === 1) {
          delete original.flow
          delete original.densityReference
        }
        expect(JSON.parse(serializeScene(parseScene(JSON.stringify(original))))).toEqual(raw)
      }
    }
  })
  it.each(['orbit', 'slice', 'seed', 'z'] as const)('无效的 %s 字段被精确拒绝', (field) => {
    const d = JSON.parse(serializeScene(volumePresets[0]))
    if (field === 'orbit') d.orbit.eye = d.orbit.target
    if (field === 'slice') d.volume.slice = { axis: 'x', mode: 'grid', value: 100 }
    if (field === 'seed') d.volume.seeds = [{ time: -1, point: [1, 0, 0] }]
    if (field === 'z') d.volume.axes[2].count = 34
    expect(() => parseScene(JSON.stringify(d))).toThrow(
      {
        orbit: /orbit/,
        slice: /volume.slice.value/,
        seed: /volume.seeds\[0\].time/,
        z: /volume.axes\[2\].count/,
      }[field],
    )
  })
  it('齐次视锥六面剔除，跨边线段裁剪后保留', () => {
    const m = new Matrix4().identity()
    for (let i = 0; i < 3; i++)
      for (const sign of [-1, 1]) {
        const p: [number, number, number] = [0, 0, 0]
        p[i] = sign * 2
        expect(clipSegment(p, p, m, 600, 400)).toBeNull()
        const clipped = clipSegment([0, 0, 0], p, m, 600, 400)!
        const end: XYZ =
          i === 0 ? [300 + 300 * sign, 200, 0] : i === 1 ? [300, 200 - 200 * sign, 0] : [300, 200, sign]
        expect(clipped).toEqual([[300, 200, 0], end])
      }
  })
})
