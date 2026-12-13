import { expect, it } from 'vitest'
import { sampleVolumeDensity, volumeSpacing } from '../../src/field/volume-density'
import { exactVelocity } from '../../src/field/velocity'
import { cubeFrame } from '../../src/field/space'
import { sample } from '../../src/field/sample'
import { analyze } from '../../src/math/binding/document'
import { compileField } from '../../src/math/evaluate/program'
import { volumeFigure } from '../../src/render/volume-figure'
import { fieldGeometry } from '../../src/render/field'
import { domain } from '../../src/render/scales'
import { defaultVolumeDensity } from '../../src/scene/defaults'
import { planePresets, volumePresets } from '../../src/scene/presets'
import { parseScene, serializeScene } from '../../src/scene/exchange'

const dip = volumePresets.find((p) => p.name === '三维电偶极子')!
const plane = planePresets.find((p) => p.name === '电偶极子（三维截面）')!
const axis = { min: -1.2, max: 1.2, count: 10 }
const axes = [axis, axis, axis] as const,
  axes2 = [axis, axis] as const
const frame = cubeFrame(axes)
const defaults = defaultVolumeDensity()
function compiled(doc: typeof dip.draft) {
  const { programs, definitions, model } = compileField(analyze(doc))
  return { programs, environment: { definitions, model, values: {}, time: 0 } }
}
it.each([1, 4.95, 5, 10])('二维/三维偶极子实际端点、相邻包围球与格心 %s×', (scale) => {
  const style = { ...dip.settings.style, mode: 'adaptive' as const, scale }
  const batch = sample({ id: 1, axes, ...compiled(dip.draft) })
  const f = volumeFigure(axes, batch, style, domain(batch.magnitudes))
  const flat = sample({ id: 1, axes: axes2, ...compiled(plane.draft) })
  const g = fieldGeometry(axes2, flat, style, domain(flat.magnitudes))
  const step = (axis.max - axis.min) / (axis.count - 1)
  const glyphs = [
    g.glyphs
      .filter((v) => v.kind === 'arrow')
      .map((v) => ({
        index: v.index,
        center: [g.cx + (v.x + v.dx / 2) * g.unit, g.cy - (v.y + v.dy / 2) * g.unit],
        len: Math.hypot(v.dx, v.dy) * g.unit,
      })),
    f.arrows.map((v) => ({
      index: v.index,
      center: v.a.map((a, i) => ((a + v.b[i]) / 2) * frame.span),
      len: Math.hypot(...v.a.map((a, i) => a - v.b[i])) * frame.span,
    })),
  ]
  for (const glyph of glyphs) {
    const byIndex = new Map(glyph.map((v) => [v.index, v]))
    let shortestGap = Infinity,
      max = 0
    for (const v of glyph) {
      max = Math.max(max, v.len / step)
      for (let j = 0; j < v.center.length; j++) {
        const stride = 10 ** j,
          k = Math.floor(v.index / stride) % 10
        expect(v.center[j]).toBeCloseTo(axis.min + k * step, 13)
        const adj = k < 9 ? byIndex.get(v.index + stride) : undefined
        if (adj)
          shortestGap = Math.min(
            shortestGap,
            (Math.hypot(...adj.center.map((n, i) => n - v.center[i])) - (adj.len + v.len) / 2) / step,
          )
      }
    }
    expect(max).toBeLessThanOrEqual(0.85)
    expect(max).toBeCloseTo(scale === 1 ? 0.82 : 0.85, 12)
    expect(shortestGap).toBeGreaterThan(0.14999999999)
  }
})
it('立方权重、有限正模长、手动/冻结参考优先级与独立 13³ 参考格', () => {
  expect(volumeSpacing(0.5, 1, 2) ** -3).toBeCloseTo(0.5 * (1 + 1 / 8), 14)
  const zero = sampleVolumeDensity(axes, () => false, defaults)
  expect(zero.samples.length).toBe(0)
  expect(zero.M).toBeNull()
  const at = (x: number, _y: number, _z: number, v: Float64Array) => {
    v[0] = 2 + x
    v[1] = v[2] = 0
    return true
  }
  const c = { ...defaults, minPercent: 13, maxPercent: 16 }
  const b = sampleVolumeDensity(axes, at, c)
  const other = { ...axis, count: 21 }
  expect(b.M).toBeCloseTo(3.2, 14)
  expect(sampleVolumeDensity([other, other, other], at, c).samples).toEqual(b.samples)
  expect(sampleVolumeDensity(axes, at, c, 5).M).toBe(5)
  expect(sampleVolumeDensity(axes, at, { ...c, lockedM: 3 }, 5).M).toBe(3)
})
it('分层候选在相等体积强/弱半区实现约四倍的体密度，各对中心与全部箭长满足排斥约束', () => {
  const minPercent = 7,
    maxPercent = minPercent * Math.cbrt(4)
  const ratios: number[] = []
  let worst = Infinity,
    minGap = Infinity
  for (let seed = 0; seed < 10; seed++) {
    const d = sampleVolumeDensity(
      axes,
      (x, _y, _z, v) => {
        v[0] = x < 0 ? 0.000001 : 1
        v[1] = v[2] = 0
        return true
      },
      { ...defaults, minPercent, maxPercent, randomSeed: seed },
    )
    const s = d.samples
    let weak = 0,
      strong = 0
    for (let i = 0; i < s.length; i += 8) {
      if (
        Math.abs(s[i]) > 0.23 &&
        Math.abs(s[i]) < 1.03 &&
        Math.abs(s[i + 1]) < 1.03 &&
        Math.abs(s[i + 2]) < 1.03
      ) {
        if (s[i] < 0) weak++
        else strong++
      }
      for (let j = 0; j < i; j += 8) {
        const dd = Math.hypot(s[i] - s[j], s[i + 1] - s[j + 1], s[i + 2] - s[j + 2])
        worst = Math.min(worst, dd / Math.max(s[i + 7], s[j + 7]))
        minGap = Math.min(minGap, dd - d.length)
      }
    }
    ratios.push(strong / weak)
    expect(d.length).toBeLessThanOrEqual((0.8 * 2.4 * minPercent) / 100)
  }
  const mean = ratios.reduce((a, b) => a + b, 0) / ratios.length
  expect(worst).toBeGreaterThanOrEqual(1)
  expect(minGap).toBeGreaterThan(0)
  expect(mean).toBeGreaterThan(3.2)
  expect(mean).toBeLessThan(4.8)
  console.log('V5C_VOLUME_RATIO', JSON.stringify({ mean, worst, minGap, ratios }))
})
it('实际电偶极子限制完整和预览预算；网格、等长居中几何与精确求值一致', () => {
  const plan = compiled(dip.draft),
    query = exactVelocity(plan.programs, plan.environment)
  const cfg = { ...defaults, minPercent: 1, maxPercent: 2 }
  const full = sampleVolumeDensity(axes, query, cfg),
    small = sampleVolumeDensity(axes, query, cfg, null, true)
  expect(full.limit).toBe('arrows')
  expect(full.samples.length / 8).toBe(4000)
  expect(small.samples.length / 8).toBe(1200)
  expect(small.attempts).toBeLessThanOrEqual(16000)
  expect(full.attempts).toBeLessThanOrEqual(120000)
  const batch = { ...sample({ id: 1, axes, ...plan }), density3: full }
  const fig = volumeFigure(
    axes,
    batch,
    { ...dip.settings.style, scale: 10, anchor: 'tail' },
    domain(batch.magnitudes),
  )
  const v = new Float64Array(3)
  for (const arrow of fig.arrows) {
    const p = arrow.densityPoint!
    expect(query(...p, v)).toBe(true)
    expect(Math.hypot(...v)).toBeCloseTo(full.samples[8 * arrow.index + 6], 10)
    expect(Math.hypot(...arrow.b.map((n, i) => n - arrow.a[i])) * frame.span).toBeCloseTo(full.length, 13)
    expect(frame.local(p)).toEqual(arrow.sample)
    for (let i = 0; i < 3; i++) expect((arrow.a[i] + arrow.b[i]) / 2).toBeCloseTo(arrow.sample![i], 14)
  }
  console.log(
    'V5C_BUDGET',
    JSON.stringify({
      arrows: full.samples.length / 8,
      attempts: full.attempts,
      preview: small.samples.length / 8,
      previewAttempts: small.attempts,
    }),
  )
})
it('体密度配置与锁定 M 持久化；旧场景缺省为规则格，非法间距/冲突模式在临时态拒绝', () => {
  const prev = JSON.parse(serializeScene(dip))
  delete prev.volume.densityEnabled
  delete prev.volume.density
  expect(parseScene(JSON.stringify(prev)).settings.volume.densityEnabled).toBeFalsy()
  const data = {
    ...dip,
    settings: {
      ...dip.settings,
      volume: {
        ...dip.settings.volume,
        densityEnabled: true,
        density: { ...defaults, lockedM: 1.6 },
        referenceM: 1.6,
      },
    },
  }
  const scene = JSON.parse(serializeScene(data))
  expect(parseScene(JSON.stringify(scene)).settings.volume).toEqual(data.settings.volume)
  scene.volume.density.maxPercent = 0.2
  expect(() => parseScene(JSON.stringify(scene))).toThrow(/volume.density/)
  scene.volume.density = defaults
  scene.style.particlesOnly = true
  expect(() => parseScene(JSON.stringify(scene))).toThrow(/volume.densityEnabled/)
})
