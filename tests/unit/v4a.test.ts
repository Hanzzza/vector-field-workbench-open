import { expect, it } from 'vitest'
import { analyze } from '../../src/math/binding/document'
import { compileField } from '../../src/math/evaluate/program'
import { exactVelocity } from '../../src/field/velocity'
import { fieldEvaluator } from '../../src/field/calculus'
import { grid, sample } from '../../src/field/sample'
import { globalStreamlines } from '../../src/field/streamline3'
import { fieldGeometry } from '../../src/render/field'
import { volumeFigure } from '../../src/render/volume-figure'
import { scalarLimits, scalarFigure } from '../../src/render/analysis'
import { depthOpacity } from '../../src/render/depth'
import { domain, colorFraction, rangeLabel } from '../../src/render/scales'
import { Tracers } from '../../src/render/advection'
import { planePresets } from '../../src/scene/presets'
import { fieldDocument, defaultSettings, defaultAnimation } from '../../src/scene/defaults'
import type { XYZ, ScalarGrid } from '../../src/contracts'
const dip = planePresets.find((p) => p.name === '电偶极子（三维截面）')!
function compiled(d = dip.draft) {
  const { programs, definitions, model } = compileField(analyze(d)),
    environment = { definitions, model, values: { a: 1 }, time: 0 }
  return { programs, environment, query: exactVelocity(programs, environment) }
}
const axis = { min: -2, max: 2, count: 13 },
  cube = [axis, axis, axis] as const
it('有效正样本 P5/P95 拉伸窄区间，排除零和异常，尖峰饱和；旧全范围独立', () => {
  const m = Float64Array.from([...Array.from({ length: 100 }, (_, i) => 2 + (0.05 * i) / 100), 2330, 0, NaN])
  const d = domain(m, 'percentile')
  expect(d.min).toBeCloseTo(2.0025, 13)
  expect(d.max).toBeCloseTo(2.0475, 13)
  for (const scale of ['linear', 'log'] as const) {
    expect(colorFraction(1, d, scale)).toBe(0)
    expect(colorFraction(2330, d, scale)).toBe(1)
    expect(colorFraction(2.025, d, scale)).toBeCloseTo(0.5, 2)
  }
  expect(domain(m).max).toBe(2330)
  expect(rangeLabel(domain(Float64Array.of(2, 2 + 1e-13), 'percentile'))).toContain('单值')
  expect(rangeLabel(domain(Float64Array.of(0, NaN), 'percentile'))).toBe('单值 0')
  expect(rangeLabel(domain(Float64Array.of(2, 2 + 1e-10), 'percentile'))).toMatch(/0*1/)
  expect(domain(Float64Array.from([...Array(100).fill(2), 9]), 'percentile')).toMatchObject({
    min: 2,
    max: 9,
    bounds: 'full',
  })
})
it('有符号窄热层使用正负对称分位拉伸，冻结范围可复用', () => {
  const style = defaultSettings().style
  const bg: ScalarGrid = {
    axes:grid,
    source: 'divergence',
    heat: true,
    valid: 1089,
    min: -2.05,
    max: 2.05,
    lines: [],
    values: Float64Array.from({ length: 1089 }, (_, i) => 2 + (0.05 * (i % 33)) / 32),
  }
  const d = domain(bg.values, 'percentile'),
    scalar = scalarLimits(bg, 'percentile', d)
  expect(scalar.min).toBe(-scalar.max)
  expect(scalar.inner).toBeGreaterThan(2)
  const rendered = scalarFigure(bg, (p) => p, { ...d, scalar }, style)!
  expect(new Set(rendered.cells.map((c) => c.color)).size).toBeGreaterThan(22)
  expect(rendered.label).toContain('零居中')
})
it.each(['adaptive', 'log', 'true', 'unit'] as const)(
  '二维、三维实际箭尾到尖端均符合格距硬上限 %s',
  (mode) => {
    const style = { ...defaultSettings().style, mode }
    const p = compiled(),
      s = sample({ id: 0, axes: grid, ...p })
    const f = fieldGeometry(grid, s, style, domain(s.magnitudes, 'percentile'))
    const d = fieldDocument('2.025+.01*x', '0')
    d.R.text = '0'
    const box = sample({ id: 0, axes: cube, ...compiled(d) }),
      fig = volumeFigure(cube, box, style, domain(box.magnitudes, 'percentile'))
    const lengths = f.glyphs
      .filter((g) => g.kind === 'arrow')
      .map((g) => (Math.hypot(g.dx, g.dy) * f.unit) / 0.125)
    const lengths3 = fig.arrows.map((v) => Math.hypot(...v.b.map((n, i) => n - v.a[i])) / fig.spacing)
    for (const arr of [lengths, lengths3]) {
      expect(Math.max(...arr)).toBeCloseTo(0.82, 12)
      if (mode === 'adaptive') expect(Math.min(...arr)).toBeCloseTo(0.24 * 0.82, 12)
    }
  },
)
it('体域分层与排斥覆盖八个卦限，预算、局部模长、流向、确定性与零场', () => {
  const at = ([x, y]: XYZ): XYZ => [-y, x, 1]
  const lines = globalStreamlines(at, cube, 48),
    octants = new Set<string>()
  expect(lines.length).toBe(48)
  let worst = 1,
    segments = 0
  for (const line of lines) {
    segments += line.points.length - 1
    line.points.forEach((p, i) => {
      expect(line.magnitudes[i]).toBeCloseTo(Math.hypot(...at(p)), 12)
      octants.add(p.map((v) => Number(v >= 0)).join(''))
      if (i === 0) return
      const a = line.points[i - 1],
        dx = p[0] - a[0],
        dy = p[1] - a[1],
        dz = p[2] - a[2],
        v = at([(p[0] + a[0]) / 2, (p[1] + a[1]) / 2, 0])
      worst = Math.min(worst, (dx * v[0] + dy * v[1] + dz) / (Math.hypot(dx, dy, dz) * Math.hypot(...v)))
    })
  }
  expect(worst).toBeGreaterThan(0.99)
  expect(octants.size).toBe(8)
  expect(segments).toBeLessThanOrEqual(48000)
  expect(globalStreamlines(at, cube, 48)).toEqual(lines)
  expect(globalStreamlines(() => [0, 0, 0], cube, 900)).toHaveLength(0)
  expect(globalStreamlines(() => [1, 0, 0], cube, 900).length).toBeLessThanOrEqual(96)
  console.log('V4A_GLOBAL', JSON.stringify({ lines: lines.length, segments, worst, octants: octants.size }))
})
it.each([0, 1, 2])('切片相机两侧、前后透明度以及隐藏方向 %i', (axis) => {
  const style = {...defaultSettings().style, depthMode:"front-solid" as const},
    depth = { half: [1, 1, 1] as [number, number, number], axis: -1, plane: 0, reference: false }
  for (const sign of [-1, 1]) {
    const near: [number, number, number] = [0, 0, 0]
    near[axis] = sign
    const far = near.map((v) => -v) as [number, number, number]
    expect(depthOpacity(near, near, near, depth, style, true)).toBeCloseTo(0.82, 12)
    expect(depthOpacity(far, near, near, depth, style, true)).toBeCloseTo(0.1804, 12)
    expect(depthOpacity(near, near, near, { ...depth, axis }, style, true)).toBeCloseTo(0.12, 4)
    expect(depthOpacity(near, near, near, { ...depth, axis }, { ...style, hideFront: true }, true)).toBe(0)
    expect(
      depthOpacity(far, near, near, { ...depth, axis }, { ...style, hideFront: true }, true),
    ).toBeGreaterThan(0.17)
  }
})
it.each(['cartesian', 'polar', 'spherical', 'cylindrical'] as const)(
  '精确速度与已提交探针的一阶势场、角度分支和奇点一致 %s',
  (chart) => {
    const d = fieldDocument()
    d.coordinates = chart
    d.kind = 'potential'
    const spatial = chart === 'spherical' || chart === 'cylindrical'
    if (spatial) d.lock = '3d'
    d.potential.text =
      chart === 'cartesian'
        ? 'abs(x*y)+x^2'
        : chart === 'spherical'
          ? 'r^2+sin(theta)*cos(phi)'
          : chart === 'polar'
            ? 'r^2+sin(theta)'
            : 'r^2+z*sin(theta)'
    const f = compiled(d),
      official = fieldEvaluator(f.programs, f.environment),
      out = new Float64Array(3)
    for (const [x, y, z] of [
      [1, 2, 3],
      [-1, 0, 1],
      [0, 0, 0],
      [0.000001, 0.02, 0.1],
    ]) {
      const p: XYZ | readonly [number, number] = spatial ? [x, y, z] : [x, y]
      const ref = official.value(p)
      expect(f.query(x, y, z, out)).toBe(ref.values.every(Number.isFinite))
      if (ref.values.every(Number.isFinite)) ref.values.forEach((v, i) => expect(out[i]).toBeCloseTo(v, 10))
    }
  },
)
it.each([3.6, 10])('偶极子放大 %s 倍：两极内环连续解析速度，子步限幅与方向', (zoom) => {
  const { programs, environment, query } = compiled(),
    velocity = new Float64Array(3)
  const batch = sample({ id: 0, axes: grid, programs, environment })
  const pixels = 160 * zoom,
    count = 192,
    cloud = new Tracers(count, grid, batch, query, () => 0.7)
  cloud.setPixelScale(pixels)
  for (const pole of [-0.5, 0.5]) expect(query(pole, 0, 0, velocity)).toBe(false)
  for (let i = 0; i < count; i++) {
    const pole = i % 2 ? 0.5 : -0.5,
      r = [0.005, 0.018, 0.04][i % 3],
      angle = (2 * Math.PI * Math.floor(i / 6)) / 32
    const x = pole + r * Math.cos(angle),
      y = r * Math.sin(angle)
    expect(query(x, y, 0, velocity)).toBe(true)
    const u = Math.hypot(x - 0.5, y) ** 3,
      v = Math.hypot(x + 0.5, y) ** 3
    expect(Math.abs(velocity[0] - ((x - 0.5) / u - (x + 0.5) / v))).toBeLessThan(2e-9)
    expect(Math.abs(velocity[1] - (y / u - y / v))).toBeLessThan(2e-9)
    cloud.positions.set([x, y, 0], 3 * i)
  }
  const directions = new Float64Array(count * 2)
  let maxPx = 0,
    minCos = 1,
    turnCos = 1,
    segments = 0,
    first = 0
  for (let frame = 0; frame < 12; frame++) {
    cloud.step(1 / 60, {...defaultAnimation(),speed:2.8})
    for (let i = 0; i < count; i++) {
      let x = cloud.previous[3 * i],
        y = cloud.previous[3 * i + 1]
      if (!cloud.steps[i]) directions[2 * i] = directions[2 * i + 1] = 0
      if (frame === 0 && cloud.steps[i]) first++
      for (let j = 0; j < cloud.steps[i]; j++) {
        const k = i * 12 + j * 3,
          X = cloud.vertices[k],
          Y = cloud.vertices[k + 1],
          dx = X - x,
          dy = Y - y,
          d = Math.hypot(dx, dy)
        expect(query((x + X) / 2, (y + Y) / 2, 0, velocity)).toBe(true)
        const cos = (velocity[0] * dx + velocity[1] * dy) / (Math.hypot(velocity[0], velocity[1]) * d)
        if (directions[2 * i] || directions[2 * i + 1])
          turnCos = Math.min(turnCos, (dx * directions[2 * i] + dy * directions[2 * i + 1]) / d)
        directions[2 * i] = dx / d
        directions[2 * i + 1] = dy / d
        minCos = Math.min(minCos, cos)
        maxPx = Math.max(maxPx, d * pixels)
        segments++
        x = X
        y = Y
      }
    }
  }
  expect(first).toBeGreaterThan(150)
  expect(segments).toBeGreaterThan(1000)
  expect(maxPx).toBeLessThanOrEqual(3 + 1e-9)
  expect(minCos).toBeGreaterThan(0.94)
  expect(turnCos).toBeGreaterThan(0.9)
  console.log(
    'V4A_DIPOLE',
    JSON.stringify({
      zoom,
      first,
      segments,
      maxPx,
      minCos,
      maxTurnDegrees: (Math.acos(turnCos) * 180) / Math.PI,
    }),
  )
})
