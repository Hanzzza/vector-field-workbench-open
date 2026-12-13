import { RefinementGate } from '../../src/workers/refinement'
import { beginLinePlacement, lineProgress } from '../../src/field/line-refinement'
import { sample } from '../../src/field/sample'
import type { RefineControl } from '../../src/contracts'
import { it, expect, vi } from 'vitest'
import type { Coordinates, FieldDocument, SampleRequest } from '../../src/contracts'
import { compileField } from '../../src/math/evaluate/program'
import { analyze } from '../../src/math/binding/document'
import { fieldEvaluator } from '../../src/field/calculus'
import { background } from '../../src/field/background'
import { fieldDocument, defaultSettings } from '../../src/scene/defaults'
import { planePresets, volumePresets } from '../../src/scene/presets'
function request(d: FieldDocument): SampleRequest {
  const analysis = analyze(d)
  expect(analysis.issues).toEqual([])
  const plan = compileField(analysis),
    settings = defaultSettings()
  return {
    id: 1,
    axes: analysis.dimension === 2 ? settings.axes : settings.volume.axes,
    programs: plan.programs,
    environment: { definitions: plan.definitions, model: plan.model, values: {}, time: 0 },
    analysisSettings: { ...settings.analysis, source: 'curl' },
  }
}
const plane = planePresets.find((p) => p.name === '电偶极子（三维截面）')!.draft
const volume = volumePresets.find((p) => p.name === '三维电偶极子')!.draft
it('笛卡尔和曲线坐标的散度/旋度抵消，整张热图、两极近邻、奇点与原始 Jacobian', () => {
  let maxRatio = 0,
    rawPeak = 0,
    count = 0,
    nonzero = 0
  const documents = [
    plane,
    volume,
    fieldDocument('x/r^2', 'y/r^2', 'r=sqrt(x^2+y^2)'),
    volumePresets.find((p) => p.name === '三维点源')!.draft,
  ]
  for (const [index, doc] of documents.entries()) {
    const req = request(doc),
      at = fieldEvaluator(req.programs, req.environment),
      spatial = req.axes.length === 3
    function check(p: Coordinates) {
      const v = at.differential(p)
      if ('error' in v) {
        if ((index < 2 ? Math.abs(p[0]) === 0.5 : p[0] === 0) && p.slice(1).every((x) => x === 0)) return
        throw Error('非奇异点 ' + p + ' 意外出现 ' + v.error.reason)
      }
      const j = v.jacobian,
        raw = j[1][0] - j[0][1]
      rawPeak = Math.max(rawPeak, Math.abs(raw))
      maxRatio = Math.max(maxRatio, Math.abs(raw) / (Math.max(...j.flat().map(Math.abs)) || 1))
      if ([v.curl].flat().some((x) => x !== 0) || (index !== 0 && v.div !== 0)) nonzero++
      count++
    }
    for (let k = 0; k < (spatial ? 19 : 1); k++)
      for (let y = 0; y < 37; y++)
        for (let x = 0; x < 53; x++) {
          const a = -2 + (x * 4) / 52,
            b = -1.2 + (2.4 * y) / 36
          check(spatial ? [a, b, -1 + k / 9] : [a, b])
        }
    for (const sign of [-1, 1])
      for (let k = 1; k <= 12; k++) {
        const dx = 10 ** -k
        check(spatial ? [sign * 0.5 + dx, dx * 0.72, dx * 0.43] : [sign * 0.5 + dx, dx * 0.72])
      }
    for (const x of [10, 100, 1e3, 1e5, 1e8, 1e10]) check(spatial ? [x, 0.71 * x, 0.43 * x] : [x, 0.71 * x])
    if (index < 2) expect(at.differential(spatial ? [0.5, 0, 0] : [0.5, 0])).toHaveProperty('error')
    if (index === 0) {
      const bg = background(req)!
      expect(bg.values.filter(Number.isFinite).every((v) => v === 0)).toBe(true)
      expect([bg.min, bg.max, bg.lines.length]).toEqual([0, 0, 0])
      expect(at.differential([1, 2])).toMatchObject({ curl: 0 })
      expect(at.differential([1, 2])).not.toMatchObject({ div: 0 })
    }
  }
  console.log('V5D_CANCELLATION', JSON.stringify({ count, nonzero, rawPeak, maxRatio }))
  expect(nonzero).toBe(0)
  for (const chart of ['polar', 'spherical', 'cylindrical'] as const) {
    const d = fieldDocument('1/r^' + (chart === 'spherical' ? '2' : '1'), '0')
    d.coordinates = chart
    if (chart !== 'polar') {
      d.R.text = '0'
      d.lock = '3d'
    }
    const req = request(d),
      v = fieldEvaluator(req.programs, req.environment).differential(chart === 'polar' ? [1, 2] : [1, 2, 3])
    expect(v).toMatchObject({ div: 0, curl: chart === 'polar' ? 0 : [0, 0, 0] })
  }
})
it('真实微弱的绝对信号、无关强导数和强背景上的局部可分辨旋度', () => {
  for (const scale of ['1e-15', '1e-120', '1e+100']) {
    const evaluate = (p: string, q: string) => {
      const req = request(fieldDocument(p, q))
      return fieldEvaluator(req.programs, req.environment).differential([1, 2])
    }
    expect(evaluate('-' + scale + '*y', scale + '*x')).toMatchObject({ curl: 2 * Number(scale), div: 0 })
    expect(evaluate(scale + '*x', scale + '*y')).toMatchObject({ div: 2 * Number(scale), curl: 0 })
  }
  for (const [source, doc] of [
    ['curl', fieldDocument('-1e-15*y', '1e-15*x')],
    ['divergence', fieldDocument('1e-15*x', '1e-15*y')],
  ] as const) {
    const weak = request(doc)
    weak.analysisSettings!.source = source
    const layer = background(weak)!
    expect(layer.min).toBe(2e-15)
    expect(layer.max).toBe(2e-15)
    expect(layer.lines).toHaveLength(0)
  }
  const mixed = fieldDocument('1e8*x', '1e-15*x')
  const r = request(mixed)
  expect(fieldEvaluator(r.programs, r.environment).differential([1, 2])).toMatchObject({ curl: 1e-15 })
  const shear = request(fieldDocument('1e8*y + 1e-15*x', '1e-15*y'))
  expect(fieldEvaluator(shear.programs, shear.environment).differential([1, 2])).toMatchObject({ div: 2e-15 })
  const large = fieldDocument('1e308*x', '1e308*y')
  large.R.text = '-1e308*z'
  large.lock = '3d'
  const big = request(large)
  expect(fieldEvaluator(big.programs, big.environment).differential([0, 0, 0])).toMatchObject({ div: 1e308 })
  const perturbed = { ...plane, Q: { ...plane.Q, text: '(' + plane.Q.text + ')+1e-7*x' } }
  const req = request(perturbed),
    d = fieldEvaluator(req.programs, req.environment).differential([0.52, 0.02])
  console.log(
    'V5D_WEAK',
    JSON.stringify({ point: [0.52, 0.02], expected: 1e-7, actual: 'curl' in d ? d.curl : null }),
  )
  expect('curl' in d && Math.abs(Number(d.curl) - 1e-7)).toBeLessThan(2e-11)
})

it('渐进任务有界、首帧曲线在终帧逐点保留、相同输入重跑相同', () => {
  for (const spatial of [false, true]) {
    const req = request(spatial ? volumePresets[0].draft : plane)
    req.analysisSettings = undefined
    req.flow = { ...defaultSettings().flow, mode: spatial ? 'grid' : 'densityB' }
    req.environment!.values = { a: 1 }
    if (spatial) req.volume = { ...defaultSettings().volume, globalLines: 48 }
    function run() {
      const batch = sample(req),
        task = beginLinePlacement(req, batch)!
      const curves = (update: typeof task.step.update) =>
        'flow' in update ? update.flow.lines : update.global3
      const quick = curves(task.step.update).map((l) => l.points)
      const initial = lineProgress(task.step.update, 'preview', 0, req.axes)
      let n = 0
      while (!task.step.done) {
        task.step = task.advance()
        n++
      }
      const final = lineProgress(task.step.update, 'refined', 0, req.axes)
      const all = curves(task.step.update).map((l) => l.points)
      // A single spatial seed can yield at each group of 32 RK trials in both branches.
      if (spatial) expect(n).toBeLessThanOrEqual(3 * 9 ** 3 * (1 + 2 * Math.ceil(512 / 32)) + 1)
      else if ('flow' in task.step.update) expect(task.step.update.flow.attempts).toBeLessThanOrEqual(524288)
      expect(quick.length).toBeGreaterThan(0)
      expect(quick.length).toBeLessThanOrEqual(5)
      expect(all.slice(0, quick.length)).toEqual(quick)
      expect(final.lines).toBeGreaterThan(initial.lines)
      expect(final.coverageCells).toBeGreaterThan(initial.coverageCells)
      expect(final.segments).toBeLessThanOrEqual(spatial ? 48000 : 120000)
      return all
    }
    expect(run()).toEqual(run())
  }
})
it('停手一次恢复；相机暂停、旧票和跨公式旧编号拒收；完成和取消后零定时任务', () => {
  vi.useFakeTimers()
  try {
    const messages: RefineControl[] = []
    const g = new RefinementGate((c) => messages.push(c))
    g.begin(1, false)
    expect(messages).toEqual([])
    vi.advanceTimersByTime(120)
    const first = messages.at(-1)!
    expect(first.control).toBe('resume')
    g.activity()
    expect(messages.at(-1)?.control).toBe('pause')
    expect(g.finish(1, first.ticket)).toBe(false)
    for (let i = 0; i < 15; i++) {
      vi.advanceTimersByTime(50)
      g.activity()
    }
    expect(messages).toHaveLength(2)
    vi.advanceTimersByTime(120)
    const late = messages.at(-1)!
    g.begin(2, false)
    expect(g.finish(1, late.ticket)).toBe(false)
    vi.advanceTimersByTime(120)
    expect(g.finish(2, messages.at(-1)!.ticket)).toBe(true)
    const count = messages.length
    g.activity()
    vi.advanceTimersByTime(5000)
    expect(messages.length).toBe(count)
    g.begin(3, true)
    vi.advanceTimersByTime(5000)
    expect(messages.length).toBe(count)
    g.discard()
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})
