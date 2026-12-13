import { it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import type { SequenceSpec, FlowLine } from '../../src/contracts'
import { sequenceEvaluator, sequenceScale } from '../../src/field/sequence'
import { legendTicks, compact } from '../../src/render/legend'
import { packFrame, openFrame, frameTransfer } from '../../src/workers/frame-storage'
import { fieldGeometry } from '../../src/render/field'
import { figure } from '../../src/render/figure'
import { paint } from '../../src/render/canvas'

function wave(): SequenceSpec {
  return { ...JSON.parse(readFileSync('tests/fixtures/wave.json', 'utf8')), count: 240 }
}
it('色标按映射反算线性、对称含中性带、对数档及窄范围差值', () => {
  expect([0, -0, 0.11333, 0.049591, 1.5, 12.35, 1200, 0.000012].map(compact)).toEqual([
    '0',
    '0',
    '0.11',
    '0.05',
    '1.5',
    '12.3',
    '1.2e3',
    '1.2e-5',
  ])
  expect(legendTicks(0, 10, 224).ticks.map((t) => t.value)).toEqual([0, 2.5, 5, 7.5, 10])
  expect(legendTicks(-8, 8, 240, false, 2).ticks.map((t) => t.value)).toEqual([-8, -5, 0, 5, 8])
  expect(legendTicks(0.01, 100, 240, true).ticks.map((t) => t.text)).toEqual([
    '0.01',
    '0.1',
    '1',
    '10',
    '100',
  ])
  expect(legendTicks(2, 2, 240).ticks).toHaveLength(1)
  const narrow = legendTicks(2, 2 + 1e-7, 240)
  expect(narrow.offset).toBe(2)
  expect(new Set(narrow.ticks.map((t) => t.text)).size).toBe(narrow.ticks.length)
})
it('2D 序列只传双精度几何，每个颜色桶一次描边，原生 3 倍画布直接绘制', () => {
  const spec = wave(),
    scale = sequenceScale(spec)
  const frame = packFrame(sequenceEvaluator(spec)(0, scale), 0)
  expect(frameTransfer(frame).every((b) => b instanceof ArrayBuffer)).toBe(true)
  expect(frame).not.toHaveProperty('image')
  expect(frame.curves?.vertices).toBeInstanceOf(Float64Array)
  const batch = openFrame(frame)
  if (spec.request.axes.length !== 2) throw Error('二维')
  const field = fieldGeometry(spec.request.axes, batch, spec.style, scale.colors)
  const { width, height, axes, camera } = spec.view
  const fig = figure(width, height, axes, field, camera, spec.style, scale.colors, false, true)
  expect(fig.curves.length).toBeGreaterThan(180)
  let strokes = 0
  const noop = () => {}
  class Path {
    moveTo = noop
    lineTo = noop
    closePath = noop
    arc = noop
    addPath = noop
  }
  vi.stubGlobal('Path2D', Path)
  const context = new Proxy(
    {
      stroke(path: unknown) {
        if (path instanceof Path) strokes++
      },
      drawImage() {
        throw Error('bitmap')
      },
    },
    { get: (t, k) => Reflect.get(t, k) ?? noop },
  )
  const canvas = { width: 0, height: 0, getContext: () => context } as unknown as HTMLCanvasElement
  try {
    paint(canvas, fig, 3 * width, 3 * height)
  } finally {
    vi.unstubAllGlobals()
  }
  expect(canvas.width).toBe(width * 3)
  expect(canvas.height).toBe(height * 3)
  const pointBuckets = new Set(fig.field.glyphs.map((g) => g.color)).size
  const lineBuckets = new Set(fig.curves.flatMap((l) => l.runs.map((r) => r.color))).size
  expect(lineBuckets).toBeGreaterThan(12)
  expect(lineBuckets).toBeLessThanOrEqual(32)
  // Each distinct fade alpha is a separate pen, still batched across all
  // lines. Neither the 32-colour ceiling nor the native DPR is relaxed.
  const pens = new Set<string>()
  for (const l of fig.curves) {
    for (const r of l.runs) if (r.opacity) pens.add(r.color + '/' + r.opacity)
    for (const mark of l.marks) pens.add(mark.color + '/1')
  }
  expect(strokes).toBe(pointBuckets + pens.size)
  expect(pens.size).toBeLessThanOrEqual(32 * 12)
  const full = figure(width, height, axes, field, camera, spec.style, scale.colors, false)
  expect(new Set(full.curves.flatMap((l) => l.runs.map((r) => r.color))).size).toBeGreaterThan(128)
})
function coverage(lines: FlowLine[], dx: number) {
  const pixels = new Set<number>()
  for (const l of lines) {
    let length = 0
    for (let i = 1; i < l.points.length; i++) {
      const [x, y] = l.points[i - 1],
        a = l.points[i][0] - x,
        b = l.points[i][1] - y,
        d = Math.hypot(a, b),
        n = Math.ceil(d * 160)
      length += d
      for (let j = 0; j < n; j++) {
        const xx = x + (a * j) / n - dx,
          yy = y + (b * j) / n
        if (Math.abs(xx) < 2.6 && Math.abs(yy) < 1.85)
          pixels.add(Math.round(xx * 72) + 4096 * Math.round(yy * 72))
      }
    }
    if (length * 142.25 < 40) throw Error('过短碎弧')
  }
  return pixels
}
it('行波在共同内区补偿平移后，24 对相邻帧平均覆盖重合度高于 90%', () => {
  const s = wave(),
    scale = sequenceScale(s),
    get = sequenceEvaluator(s)
  expect(scale.drift).toBe(0.6)
  let prev = coverage(get(0, scale).flow!.lines, 0),
    sum = 0
  for (let k = 1; k <= 24; k++) {
    const cur = coverage(get(k, scale).flow!.lines, (0.6 * k * 10) / 239)
    let common = 0
    for (const x of cur) if (prev.has(x)) common++
    sum += common / (prev.size + cur.size - common)
    prev = cur
  }
  expect(sum / 24).toBeGreaterThan(0.9)
}, 15000)

it('行波涡旋的 9 级旋度等高线无损转移，240 帧允许保留完整流线和热力图', () => {
  const s = wave()
  s.request.analysisSettings = { source: 'curl', heat: true, contours: true, levels: 9, particles: [] }
  const scale = sequenceScale(s)
  const batch = sequenceEvaluator(s)(0, scale)
  const lines = batch.background!.lines.slice()
  const frame = packFrame(batch, 0)
  expect(lines.length).toBeGreaterThan(1000)
  expect(frame.batch.background!.lines).toEqual([])
  const transfer = frameTransfer(frame)
  expect(transfer).toContain(frame.contours!.buffer)
  expect(frame.bytes * 240).toBeLessThan(512 * 1024 ** 2)
  const sent = structuredClone(frame, { transfer })
  expect(frame.contours!.byteLength).toBe(0)
  const current = openFrame(sent)
  expect(current.background!.lines).toEqual(lines)
  expect(current.flow!.lines.length).toBeGreaterThan(180)
  expect(sent.batch.background!.lines).toEqual([])
})
