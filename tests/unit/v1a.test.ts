import { describe, it, expect } from 'vitest'
import type { FlowConfig, PlaneAxes, XY } from '../../src/contracts'
import { candidates, estimateM, sampleArrows, spacing, strengthWeight } from '../../src/field/density'
import { integrate, distance, type VectorAt } from '../../src/field/streamline'
import { sampleLines } from '../../src/field/line-density'
import { flowGeometry } from '../../src/field/flow'
import { grid } from '../../src/field/sample'
import { defaultFlow } from '../../src/scene/defaults'
import { parseScene, serializeScene } from '../../src/scene/exchange'
import { planePresets as presets } from '../../src/scene/presets'
import { projectedLine } from '../../src/render/flow'
import { analyze } from '../../src/math/binding/document'
import { compileField } from '../../src/math/evaluate/program'

const rot: VectorAt = ([x, y]) => [-y, x]
const settings = (p: Partial<FlowConfig> = {}): FlowConfig => ({ ...defaultFlow(), mode: 'densityA', ...p })
const plane = (w: number, h: number): PlaneAxes => [
  { min: 0, max: w, count: 33 },
  { min: 0, max: h, count: 33 },
]
const mean = (s: number[]) => s.reduce((a, b) => a + b, 0) / s.length
const positive: VectorAt = () => [1, 0]
describe('弧长 RK4', () => {
  it('旋转一周的半径、弧长、闭合切向与位移上限', () => {
    const line = integrate(rot, grid, [1, 0]),
      p = line.points
    expect(line.closed).toBe(true)
    expect(p.at(-1)).toEqual(p[0])
    const steps = p.slice(1).map((q, i) => distance(p[i], q)),
      arc = steps.reduce((a, b) => a + b, 0)
    const drift = Math.max(...p.map((q) => Math.abs(Math.hypot(...q) - 1)))
    console.log(
      'V1A_ROTATION',
      JSON.stringify({ drift, arc, segments: steps.length, maxStep: Math.max(...steps) }),
    )
    expect(arc).toBeCloseTo(2 * Math.PI, 2)
    expect(drift).toBeLessThanOrEqual(1e-3)
    expect(Math.max(...steps)).toBeLessThanOrEqual(0.03125 + 1e-13)
    expect(p[1][1]).toBeGreaterThan(0)
  })
  it('无效、零、边界、预算；开曲线按正向排列', () => {
    for (const [at, stop] of [
      [(): XY => [NaN, 0], 'invalid'],
      [(): XY => [0, 0], 'zero'],
    ] as const)
      expect(integrate(at, grid, [0, 0]).stops).toEqual([stop])
    const line = integrate(positive, grid, [0, 0])
    expect(line.stops).toEqual(['boundary', 'boundary'])
    expect(line.points[0][0]).toBeCloseTo(-2, 4)
    expect(line.points.at(-1)![0]).toBeCloseTo(2, 4)
    expect(integrate(positive, grid, [0, 0], { budget: 10 }).points.length).toBeLessThanOrEqual(11)
    expect(integrate(positive, grid, [0, 0], { budget: 10 }).stops).toContain('budget')
  })
  it('无效中间点或方向跳变先细分，绝不连接断点两侧', () => {
    for (const at of [
      (p: XY): XY => (p[0] >= 0 ? [NaN, NaN] : [1, 0]),
      (p: XY): XY => (p[0] >= 0 ? [-1, 0] : [1, 0]),
    ]) {
      const line = integrate(at, grid, [-0.251, 0])
      expect(Math.max(...line.points.map((p) => p[0]))).toBeLessThan(0)
      expect(['invalid', 'discontinuity', 'min-step']).toContain(line.stops[1])
    }
  })
  it('每颗种子冻结自己的 t0，图层随场景时间更新时保留其几何', () => {
    const p = presets[7],
      { programs, definitions } = compileField(analyze(p.draft))
    const flow = settings({
      mode: 'grid',
      seeds: [
        { x: 1, y: 0, time: 0 },
        { x: 1, y: 0, time: Math.PI / 2 },
      ],
    })
    const draw = (time: number) =>
      flowGeometry({ id: 1, programs, axes: grid, environment: { definitions, values: {}, time }, flow })!
        .lines
    const first = draw(0)
    expect(draw(2)).toEqual(first)
    expect(first[1].closed).toBe(true)
    expect(first[0].points.every((p) => p[1] === 0)).toBe(true)
  })
})

describe('变半径泊松盘', () => {
  it('强度参考仅取有效非零值，压缩与反平方间距', () => {
    expect(estimateM(grid, () => [NaN, 1])).toBeNull()
    expect(estimateM(grid, () => [0, 0])).toBeNull()
    expect(estimateM(grid, ([x]) => (x < 0 ? [0, 0] : [2, 0]))).toBe(2)
    expect(strengthWeight(0.5, 1, settings({ weight: 'log' }))).toBeCloseTo(Math.log(5.5) / Math.log(10))
    expect(strengthWeight(0.5, 1, settings({ weight: 'power', gamma: 2 }))).toBe(0.25)
    expect(spacing(0, 1, settings())).toBe(52)
    expect(spacing(40, 1, settings())).toBe(16)
  })
  it('固定等面积两区，20 个种子平均强弱比 3.2–4.8，全部样本预算内', () => {
    const axes = plane(800, 400)
    // Choose positive weak strength that yields d=32 with dmin=16, dmax=52.
    const weak = (1 / 32 ** 2 - 1 / 52 ** 2) / (1 / 16 ** 2 - 1 / 52 ** 2)
    const ratios: number[] = []
    for (let randomSeed = 0; randomSeed < 20; randomSeed++) {
      const result = sampleArrows(
        axes,
        ([x]) => [x < 400 ? weak : 1, 0],
        settings({ referencePixels: 800, randomSeed }),
        1,
      )
      expect(result.capped).toBe(false)
      const xs = result.arrows
        .map((a) => a.point)
        .filter(([x, y]) => y >= 42 && y < 358 && x % 400 >= 42 && x % 400 < 358)
      ratios.push(xs.filter(([x]) => x >= 400).length / xs.filter(([x]) => x < 400).length)
    }
    console.log('V1A_AREA', JSON.stringify({ mean: mean(ratios), ratios }))
    expect(mean(ratios)).toBeGreaterThanOrEqual(3.2)
    expect(mean(ratios)).toBeLessThanOrEqual(4.8)
  })
  it('复现、均匀场、每对最大排斥距离、无效域及点源奇点', () => {
    const c = settings({ referencePixels: 360 })
    const at: VectorAt = ([x, y]) =>
      x < 0 ? [NaN, 0] : [x / (x * x + y * y) ** 1.5, y / (x * x + y * y) ** 1.5]
    const M = estimateM(grid, at)!,
      first = sampleArrows(grid, at, c, M)
    expect(sampleArrows(grid, at, c, M)).toEqual(first)
    for (let i = 0; i < first.arrows.length; i++) {
      const a = first.arrows[i]
      expect(a.point[0]).toBeGreaterThanOrEqual(0)
      expect(a.direction.every(Number.isFinite)).toBe(true)
      for (const b of first.arrows.slice(0, i))
        expect(distance(a.point, b.point) + 1e-12).toBeGreaterThanOrEqual(Math.max(a.spacing, b.spacing))
    }
    const halves = [0, 0]
    for (const a of sampleArrows(grid, positive, c, 1).arrows) halves[Number(a.point[0] > 0)]++
    expect(halves[0] / halves[1]).toBeGreaterThan(0.8)
    expect(halves[0] / halves[1]).toBeLessThan(1.25)
  })
  it('5,000 支和 150,000 次两道独立上限', () => {
    const c = settings({ referencePixels: 4096 })
    const dense = sampleArrows(grid, positive, c, 1)
    expect(dense.arrows.length).toBe(5000)
    expect(dense.attempts).toBeLessThan(150000)
    expect(dense.capped).toBe(true)
    const bad = sampleArrows(grid, () => [NaN, NaN], c, 1)
    expect(bad.attempts).toBe(150000)
    expect(bad.arrows).toEqual([])
    expect(bad.capped).toBe(true)
    expect([...candidates(grid, 0.1, 16, 42, 13)]).toHaveLength(13)
  })
})

it('零场、全无效与孤立奇点走真实的二维分布入口', () => {
  const literal = (value: number) => [{ op: 'literal' as const, value }]
  const invalid = [...literal(1), ...literal(0), { op: '/' as const, source: { start: 0, end: 1 } }]
  for (const mode of ['densityA', 'densityB'] as const)
    for (const program of [literal(0), invalid]) {
      const f = flowGeometry({
        id: 0,
        axes: grid,
        programs: [program, literal(0)],
        flow: settings({ mode, lockedM: 5 }),
      })!
      expect([f.arrows.length, f.lines.length, f.attempts]).toEqual([0, 0, 0])
      expect(f.M).toBeNull()
    }
  const { programs, definitions } = compileField(analyze(presets[1].draft))
  const run = (count: number) =>
    flowGeometry({
      id: 8,
      axes: [
        { ...grid[0], count },
        { ...grid[1], count },
      ],
      programs,
      environment: { definitions, values: {}, time: 0 },
      flow: settings(),
    })!
  const full = run(65)
  expect(run(17)).toEqual(full)
  expect(full.arrows.length).toBeGreaterThan(50)
  expect(full.arrows.every((a) => a.point.some(Boolean) && a.direction.every(Number.isFinite))).toBe(true)
})
it('偏离种子的吸引极限环在同一位置和切向重访时结束', () => {
  const at: VectorAt = ([x, y]) => {
    const radial = 1 - x * x - y * y
    return [x * radial - y, y * radial + x]
  }
  const line = integrate(at, grid, [1.4, 0])
  expect(line.stops).toContain('closed')
  expect(line.stops).toContain('boundary')
  expect(line.points.length).toBeLessThan(4096)
})
describe('横向流线密度', () => {
  it('密集长域与窄域分别验证实际线段和曲线预算', () => {
    const count = (axes: PlaneAxes, referencePixels: number) => {
      const result = sampleLines(axes, positive, settings({ mode: 'densityB', referencePixels }), 1)
      const segments = result.lines.reduce((n, l) => n + l.points.length - 1, 0)
      expect(segments).toBeLessThanOrEqual(120000)
      expect(result.lines.length).toBeLessThanOrEqual(256)
      return { lines: result.lines.length, segments, capped: result.capped }
    }
    const narrow = count(plane(200, 10000), 10000),
      wide = count(plane(4096, 4096), 4096)
    console.log('V1A_LINE_BUDGET', JSON.stringify({ narrow, wide }))
    expect(narrow.lines).toBe(256)
    expect(wide.segments).toBe(120000)
    expect(wide.capped).toBe(true)
  }, 20000)
  it('两条平行水平流带的横截间距，强区显著更密', () => {
    const axes = plane(400, 400),
      c = settings({ mode: 'densityB', referencePixels: 400 })
    const result = sampleLines(axes, ([, y]) => [y < 200 ? 0.01 : 1, 0], c, 1)
    const cross = result.lines
      .filter((l) => l.points[0][0] < 200 && l.points.at(-1)![0] > 200)
      .map((l) => l.points[0][1])
      .sort((a, b) => a - b)
    const gaps = (lo: number, hi: number) => {
      const ys = cross.filter((y) => y >= lo && y < hi)
      return ys.slice(1).map((y, i) => y - ys[i])
    }
    const weak = gaps(15, 185),
      strong = gaps(215, 385)
    console.log(
      'V1A_BANDS',
      JSON.stringify({
        weak: mean(weak),
        strong: mean(strong),
        counts: [weak.length, strong.length],
        lines: result.lines.length,
      }),
    )
    expect(weak.length).toBeGreaterThan(2)
    expect(mean(strong)).toBeLessThan(mean(weak) * 0.6)
    expect(Math.min(...strong)).toBeGreaterThanOrEqual(8 - 1e-8)
    expect(result.lines.length).toBeLessThanOrEqual(256)
    expect(result.lines.reduce((n, l) => n + l.points.length - 1, 0)).toBeLessThanOrEqual(120000)
  })
  it('旋转场屏幕方向标与当地单位方向一致，短流线中点补标', () => {
    const c = settings({ mode: 'densityB', referencePixels: 256 }),
      at = sampleLines(grid, rot, c, estimateM(grid, rot)!)
    let minimum = 1,
      count = 0
    for (const line of at.lines)
      for (const m of projectedLine(line.points, ([x, y]) => [x * 64, -y * 64], 'black').marks) {
        const q: XY = [(m.x + m.dx / 2) / 64, -(m.y + m.dy / 2) / 64]
        const [u, v] = rot(q),
          n = Math.hypot(u, v) * Math.hypot(m.dx, m.dy)
        minimum = Math.min(minimum, (u * m.dx - v * m.dy) / n)
        count++
      }
    console.log('V1A_MARKERS', JSON.stringify({ minimum, count, lines: at.lines.length }))
    expect(count).toBeGreaterThan(20)
    expect(minimum).toBeGreaterThanOrEqual(0.99)
    for (const d of [16, 27, 48]) {
      const marks = projectedLine(
        [
          [0, 0],
          [d, 0],
        ],
        (p) => p,
        'black',
      ).marks
      expect(marks).toHaveLength(1)
      expect(marks[0].x + marks[0].dx / 2).toBe(d / 2)
    }
  })
})
it('v1 无损迁移；v2 配置种子往返；错误字段原子拒绝', () => {
  for (const p of presets) {
    const v1 = JSON.parse(serializeScene(p))
    delete v1.flow
    delete v1.densityReference
    v1.schemaVersion = 1
    const migrated = parseScene(JSON.stringify(v1))
    expect(migrated.settings.flow).toEqual(defaultFlow())
    const newer = JSON.parse(serializeScene(migrated))
    delete newer.flow
    delete newer.densityReference
    newer.schemaVersion = 1
    expect(newer).toEqual(v1)
  }
  const p = structuredClone(presets[0])
  p.settings.flow = settings({
    mode: 'densityB',
    weight: 'power',
    gamma: 3,
    lockedM: 3,
    seeds: [{ x: 1, y: 0, time: 2.5 }],
    randomSeed: 123,
    referencePixels: 415,
  })
  const text = serializeScene(p)
  expect(parseScene(text).settings.flow).toEqual(p.settings.flow)
  for (const [patch, key] of [
    [{ dmin: 35, dmax: 16 }, 'dmax'],
    [{ seeds: [{ x: 0, y: 0, time: -1 }] }, 'time'],
    [{ gamma: 5 }, 'gamma'],
    [{ lockedM: 0 }, 'lockedM'],
  ] as const) {
    const scene = JSON.parse(text)
    Object.assign(scene.flow, patch)
    expect(() => parseScene(JSON.stringify(scene))).toThrow(key)
  }
})
