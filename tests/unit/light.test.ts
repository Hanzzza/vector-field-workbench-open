import { readFileSync } from 'node:fs'
import { projectedLine } from '../../src/render/flow'
import { lightEnvelope, rayMotion } from '../../src/render/light'
import { it, expect } from 'vitest'
import { luminousLines, makeLightSampler } from '../../src/field/light-paths'
import { analyze } from '../../src/math/binding/document'
import { compileField } from '../../src/math/evaluate/program'
import { sample } from '../../src/field/sample'
import { beginLinePlacement } from '../../src/field/line-refinement'
import { depthProfile } from '../../src/render/depth'
import { defaultSettings } from '../../src/scene/defaults'
import { volumeFigure } from '../../src/render/volume-figure'
import { domain } from '../../src/render/scales'
import { trailSamples } from '../../src/field/magnitude-domain'
import { maxLightTrails, maxVolumeLines } from '../../src/contracts'
import { concentrations } from '../../src/field/trail-foci'
import { cubeFrame } from '../../src/field/space'
import { globalStreamlines } from '../../src/field/streamline3'
import { exhibit } from '../../src/scene/exhibits'
import { frameDelay } from '../../src/field/frame-delay'
import { movieLimits, movieWarning } from '../../src/app/motion'
import { sampleScale } from '../../src/platform/files'
import { scalarColor } from '../../src/render/analysis'
import { particleInk, lightInk } from '../../src/render/light-ink'
import { AnimatedPNG } from '../../src/workers/animated-png'
import type { PlaneAxes, SequenceSpec } from '../../src/contracts'

import { parseScene, serializeScene } from '../../src/scene/exchange'
import { planePresets, volumePresets } from '../../src/scene/presets'

it('光迹默认近实远淡，离开时沿用网格默认值，用户明确选择的景深始终优先', () => {
  const style = Object.freeze(defaultSettings().style)
  expect(depthProfile(style, true)).toEqual({ mode: 'front-solid', falloff: 0.48 })
  expect(depthProfile(style, false)).toEqual({ mode: 'focus-core', falloff: 0.5 })
  expect(depthProfile({ ...style, depthMode: 'focus-core', falloff: 0 }, true)).toEqual({
    mode: 'focus-core',
    falloff: 0,
  })
})

const box: PlaneAxes = [
  { min: -1, max: 1, count: 33 },
  { min: -1, max: 1, count: 33 },
]
it('光迹沿真实场方向，数据可重现且在无效边界处终止', () => {
  const run = () => luminousLines(box, box, ([x, y]) => (Math.abs(x) < 0.1 ? [NaN, NaN] : [2 + y, 0]), true)
  const packed = run(),
    again = run()
  expect(packed.length).toBeGreaterThan(100)
  expect(packed.every(Number.isFinite)).toBe(true)
  expect(packed.every((v, i) => v === again[i])).toBeTruthy()
  let ok = true,
    count = 0
  for (let i = 0; i < packed.length; ) {
    const n = packed[i++]
    const initial = packed[i]
    for (let j = 0; j < n; j++, i += 3) {
      const [x, y, m] = packed.subarray(i, i + 3)
      if (
        Math.sign(x) !== Math.sign(initial) ||
        Math.abs(x) < 0.1 ||
        Math.abs(m - 2 - y) > 1e-10 ||
        (j > 0 && x < packed[i - 3])
      )
        ok = false
    }
    count += n - 1
  }
  expect(count).toBeLessThanOrEqual(23000)
  expect(ok).toBe(true)
})
it('零场不生成伪轨迹，线性色带端点不越界', () => {
  expect(luminousLines(box, box, () => [0, 0]).length).toBe(0)
  expect(lightInk(-1)).toBe(lightInk(0))
  expect(lightInk(2)).toBe(lightInk(1))
})
it('三维电偶极子光迹完整收束到两极，避让仍适用于普通全局流线', () => {
  const { draft, settings } = volumePresets.find((p) => p.name === '三维电偶极子')!
  const { programs, definitions, model } = compileField(analyze(draft))
  const axes = settings.volume.axes
  const run = (light3: boolean, limit = maxVolumeLines) => {
    const req = {
      id: 1,
      axes,
      programs,
      environment: { definitions, model, time: 0, values: {} },
      volume: { ...settings.volume, globalLines: limit },
      flow: { ...settings.flow, light3 },
    }
    const batch = sample(req)
    const cursor = beginLinePlacement(req, batch)!
    let { step } = cursor
    while (!step.done) step = cursor.advance()
    return Object.assign(batch, step.update)
  }
  expect(run(false).global3!.some((l) => l.stops.includes('spacing'))).toBe(true)
  const detailed = run(true, maxLightTrails).global3!
  expect(detailed).toHaveLength(384)
  expect(detailed.reduce((s, l) => s + l.points.length - 1, 0)).toBeLessThanOrEqual(96000)
  const { max, min } = domain(trailSamples(detailed), 'percentile')
  expect(min).toBeGreaterThan(0)
  expect(max).toBeGreaterThan(min * 100)
  expect(max).toBeLessThan(1000)
  const frame = cubeFrame(axes)
  const peaks = concentrations(detailed, frame)
  expect(peaks).toHaveLength(2)
  for (const { p, n } of peaks) {
    const [x, y, z] = frame.world(p)
    expect(Math.abs(x)).toBeCloseTo(0.5, 3)
    expect(Math.hypot(y, z)).toBeLessThan(0.001)
    expect(n).toBeGreaterThan(100)
  }
  const batch = run(true)
  const lines = batch.global3!
  expect(lines.some((l) => l.stops.includes('spacing'))).toBe(false)
  expect(lines.reduce((n, l) => n + l.points.length - 1, 0)).toBeLessThanOrEqual(48000)
  for (const pole of [-0.5, 0.5]) {
    const hits = lines.filter((l) => {
      const [x, y, z] = pole > 0 ? l.points[0] : l.points.at(-1)!
      return Math.hypot(x - pole, y, z) < 0.001
    })
    expect(hits.length).toBeGreaterThan(24)
  }
  for (const theme of ['dark', 'default', 'paper'] as const) {
    const fig = volumeFigure(
      axes,
      batch,
      // Preserve the original linear full-grid regression independently of preset defaults.
      { ...settings.style, theme, colorScale: 'linear' },
      domain(batch.magnitudes),
      'viridis',
      true,
    )
    const ink = new Set(fig.strokes.filter((s) => s.kind === 'global').map((s) => s.color))
    expect(ink.has(lightInk(1, theme))).toBe(true)
    expect(ink.has(lightInk(0, theme))).toBe(true)
  }
})
it('光迹按弧长而非积分步数估计色域，均匀、螺旋场和普通流线不会生成亮斑或突破预算', () => {
  const axes = volumePresets[0].settings.volume.axes
  for (const at of [() => [1, 0, 0] as const, ([x, y]: readonly number[]) => [-y, x, 1] as const]) {
    const lines = globalStreamlines(at, axes, 384)
    expect(lines.length).toBeLessThanOrEqual(96)
    const lit = globalStreamlines(at, axes, 384, [], true)
    expect(concentrations(lit, cubeFrame(axes))).toEqual([])
  }
  const paths = globalStreamlines(() => [1, 0, 0], axes, 1)
  const base = paths[0]
  const values = trailSamples([
    {
      ...base,
      points: [
        [0, 0, 0],
        [1, 0, 0],
        [1.00001, 0, 0],
        [1.00002, 0, 0],
      ],
      magnitudes: new Float64Array([1, 1, 1e9, 1e12]),
    },
  ])
  expect(domain(values, 'percentile').max).toBe(1)
})
it('高密度三维光迹保存后仍是光迹，普通流线不接受扩展上限', () => {
  const saved = serializeScene(exhibit('dipole'))
  const view = parseScene(saved)
  expect(view.settings.volume.globalLines).toBe(384)
  expect(view.settings.animation.light3).toBe(true)
  expect(view.settings.style.colorScale).toBe('log')
  const data = JSON.parse(saved)
  data.animation.light3 = false
  expect(() => parseScene(JSON.stringify(data))).toThrow('volume.globalLines')
  data.animation.light3 = true
  data.volume.globalLines++
  expect(() => parseScene(JSON.stringify(data))).toThrow('volume.globalLines')
})
it('旋转场的光迹保持半径、遵循逆时针方向', () => {
  const a = luminousLines(box, box, ([x, y]) => [-y, x], true)
  let error = 0,
    direction = Infinity
  for (let i = 0; i < a.length; ) {
    const n = a[i++],
      r = Math.hypot(a[i], a[i + 1])
    for (let j = 0; j < n; j++, i += 3) {
      error = Math.max(error, Math.abs(r - Math.hypot(a[i], a[i + 1])))
      if (j) direction = Math.min(direction, a[i - 3] * a[i + 1] - a[i - 2] * a[i])
    }
  }
  expect(error).toBeLessThan(1e-4)
  expect(direction).toBeGreaterThanOrEqual(-1e-9)
})
it('暗色速度与正负标量共用预览配色，出版白底不反色', () => {
  expect(particleInk(1, 'dark')).toBe('#fff08a')
  expect(particleInk(0, 'dark')).not.toBe(particleInk(1, 'dark'))
  expect(scalarColor(0.5, true, 'dark')).toBe('#0b1421')
  expect(scalarColor(0.5, true, 'paper')).toBe('#faf9f5')
  expect(scalarColor(0, true, 'dark')).toBe('#2195f5')
  expect(scalarColor(1, true, 'dark')).toBe('#f17036')
})
it('精细 PNG 保持输出尺寸，按绘图缓冲区选择可用的超采样倍率', () => {
  expect(sampleScale(1920, 1080)).toBe(2)
  expect(sampleScale(3840, 2160)).toBeGreaterThan(1)
  expect(sampleScale(8192, 1280)).toBe(1)
  for (const [w, h] of [
    [1440, 1050],
    [3840, 2800],
    [800, 8120],
  ]) {
    const k = sampleScale(w, h)
    expect(Math.floor(k * w) * Math.floor(k * h)).toBeLessThanOrEqual(16 * 1024 * 1024)
  }
})
it('GIF 与 APNG 时间取整无累积漂移、尺寸与帧率合法性和大文件预警分别处理', () => {
  for (const rate of [12, 24, 30, 60])
    for (const units of [100, 1000]) {
      const n = rate * 4
      expect(Array.from({ length: n }, (_, i) => frameDelay(i, n, 4, units)).reduce((a, b) => a + b, 0)).toBe(
        4 * units,
      )
    }
  const s = { format: 'APNG', frames: 96, width: 960, height: 640, seconds: 4 } as const
  expect(movieLimits(s)).toBeUndefined()
  expect(movieWarning(s)).toBeUndefined()
  const large = { ...s, width: 3840, height: 2160, frames: 360, seconds: 6 }
  expect(movieLimits(large)).toBeUndefined()
  expect(movieWarning(large, 8)).toBeGreaterThan(0)
  expect(movieWarning({ ...s, width: 1920, height: 1080 }, 2)).toBeGreaterThan(0)
  expect(movieLimits({ ...s, width: 1920, height: 1080 })).toBeUndefined()
  for (const patch of [{ width: NaN }, { height: 0 }, { width: 8193 }, { frames: 300 }, { seconds: -1 }]) {
    expect(movieLimits({ ...s, ...patch })).toBeTruthy()
  }
})
it('无损动图的块顺序、编号、尺寸和首帧回退', async () => {
  const a = new AnimatedPNG(2, 1, 2)
  await a.append(Uint8Array.of(255, 0, 0, 255, 0, 255, 0, 255), 40)
  await a.append(Uint8Array.of(0, 0, 255, 255, 0, 0, 0, 255), 43)
  const raw = await a.finish().arrayBuffer()
  const view = new DataView(raw),
    kinds: string[] = [],
    sequence: number[] = []
  for (let i = 8; i < view.byteLength; ) {
    const kind = new TextDecoder().decode(raw.slice(i + 4, i + 8))
    kinds.push(kind)
    if (kind === 'fcTL' || kind === 'fdAT') sequence.push(view.getUint32(i + 8))
    if (kind === 'acTL' || kind === 'IHDR') expect(view.getUint32(i + 8)).toBe(2)
    i += view.getUint32(i) + 12
  }
  expect(kinds).toEqual(['IHDR', 'acTL', 'fcTL', 'IDAT', 'fcTL', 'fdAT', 'IEND'])
  expect(sequence).toEqual([0, 1, 2])
})

it('二维和三维光迹随场景往返，拒绝非布尔开关，兼容无此标志的旧场景', () => {
  for (const [preset, spatial] of [
    [planePresets[3], false],
    [volumePresets[0], true],
  ] as const) {
    const { draft, settings } = structuredClone(preset)
    const flag = spatial ? 'light3' : 'light'
    expect(parseScene(serializeScene(preset)).settings.animation[flag]).toBeUndefined()
    if (spatial) settings.volume.globalLines = 96
    else settings.animation.plane = true
    settings.animation[flag] = true
    const text = serializeScene({ draft, settings })
    const restored = parseScene(text)
    expect(restored.settings.animation[flag]).toBe(true)
    expect(restored.settings.animation.plane).toBe(!spatial)
    const bad = JSON.parse(text)
    bad.animation[flag] = 'false'
    expect(() => parseScene(JSON.stringify(bad))).toThrow('animation.' + flag)
    expect(text).not.toContain('lightPaths')
  }
})
it('实时编码器可合并迟到帧，同时精确保留总时长', async () => {
  const a = new AnimatedPNG(1, 1, 60)
  const endpoints = [0, 1, 8, 35, 59, 60]
  for (let i = 0; i < endpoints.length - 1; i++)
    await a.append(Uint8Array.of(i, 23, 86, 255), frameDelay(endpoints[i], 60, 2, 1000, endpoints[i + 1]))
  const raw = await a.finish().arrayBuffer()
  const view = new DataView(raw)
  let duration = 0
  for (let i = 8; i < view.byteLength; i += view.getUint32(i) + 12) {
    const kind = new TextDecoder().decode(raw.slice(i + 4, i + 8))
    if (kind === 'fcTL') duration += view.getUint16(i + 28)
    if (kind === 'acTL') expect(view.getUint32(i + 8)).toBe(5)
  }
  expect(duration).toBe(2000)
})

it('流线在排斥带渐隐，实际边界与闭合回路保持完整', () => {
  const draw = (stop: 'spacing' | 'closed' | 'boundary') =>
    projectedLine(
      [
        [0, 0],
        [80, 0],
        [160, 0],
      ],
      (p) => p,
      'white',
      undefined,
      68,
      undefined,
      [stop, stop],
    )
  const arc = draw('spacing')
  expect(arc.runs[0].opacity).toBe(0)
  expect(arc.runs.at(-1)!.opacity).toBe(0)
  expect(arc.runs.some((r) => r.opacity === 1)).toBe(true)
  expect(new Set(arc.runs.map((r) => r.opacity)).size).toBeGreaterThan(8)
  for (const stop of ['boundary', 'closed'] as const)
    expect(draw(stop).runs.map((r) => r.opacity)).toEqual([1])
})
it('光点与种子同步，反向积分长度变化不改变种子处相位，开口渐隐而闭环无缝', () => {
  const a = rayMotion(97, 80, 320, false),
    b = rayMotion(97, 85, 325, false)
  const phase = (r: typeof a, s: number) => (r.offset + 1 - s / r.stride) % 1
  expect(phase(a, 80)).toBeCloseTo(phase(b, 85), 12)
  expect(lightEnvelope(0, 100, false)).toBe(0)
  expect(lightEnvelope(9, 100, false)).toBeCloseTo(0.5, 12)
  expect(lightEnvelope(100, 100, false)).toBe(0)
  const loop = rayMotion(4, 0, 491, true)
  expect(491 / loop.stride).toBeCloseTo(Math.round(491 / loop.stride), 12)
  expect(lightEnvelope(0, 491, true)).toBe(1)
})
it('行波整张平移，重采样不重抽光点，改参数会重建几何', () => {
  const { request } = JSON.parse(readFileSync('tests/fixtures/wave.json', 'utf8')) as SequenceSpec
  const run = makeLightSampler()
  const a = run(request)
  request.id++
  request.environment!.time = 0.125
  const b = run(request)
  expect(b.lightDrift!.id).toBe(a.lightDrift!.id)
  expect(b.lightDrift!.offset).toBeCloseTo(0.075, 12)
  expect(a.lightPaths.every((x, i) => x === b.lightPaths[i])).toBe(true)
  expect(a.lightSeeds.length).toBeGreaterThan(100)
  expect(b.lightSeeds).toEqual(a.lightSeeds)
  request.id++
  request.environment!.values = { k: 2 }
  expect(run(request).lightDrift!.id).not.toBe(a.lightDrift!.id)
})
