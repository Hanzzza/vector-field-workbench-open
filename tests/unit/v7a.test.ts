import { describe, expect, it } from 'vitest'
import type { PoolCommand, PoolReply, SequenceFrame, SequenceSpec } from '../../src/contracts'
import { launchPool, memoryBudget, poolSize, type Port } from '../../src/workers/pool'
import { frameTime, nearestFrame, sequenceScale, sequenceEvaluator } from '../../src/field/sequence'
import { sequenceChanged, heavyMode } from '../../src/app/useSequence'
import { defaultSettings, fieldDocument } from '../../src/scene/defaults'
import { analyze } from '../../src/math/binding/document'
import { compileField } from '../../src/math/evaluate/program'
import { openFrame, packFrame, frameTransfer } from '../../src/workers/frame-storage'

function spec(): SequenceSpec {
  const s = defaultSettings(),
    a = analyze(fieldDocument('1+t', '0')),
    plan = compileField(a)
  return {
    mode: 'densityB',
    count: 4,
    interval: [0, 10],
    manualColor: null,
    style: s.style,
    request: {
      planId: 5,
      id: 10,
      axes: s.axes,
      programs: plan.programs,
      environment: { definitions: [], values: {}, time: 0 },
      flow: { ...s.flow, mode: 'densityB', referencePixels: 128 },
    },
    view: { width: 360, height: 240, dpr: 1, fill: true, axes: s.axes, camera: s.camera },
  }
}
class Lane implements Port {
  commands: PoolCommand[] = []
  dead = false
  onmessage: Port['onmessage'] = null
  onerror: Port['onerror'] = null
  onmessageerror: Port['onmessageerror'] = null
  postMessage(c: PoolCommand) {
    this.commands.push(c)
  }
  terminate() {
    this.dead = true
  }
  send(d: PoolReply) {
    this.onmessage?.({ data: d } as MessageEvent<PoolReply>)
  }
}
function harness(budget = 100) {
  const lanes: Lane[] = [],
    progress: number[] = [],
    errors: string[] = [],
    retryCounts: (number | undefined)[] = [],
    result: number[][] = []
  const cancel = launchPool(
    spec(),
    2,
    () => {
      const lane = new Lane()
      lanes.push(lane)
      return lane
    },
    {
      progress: (n) => progress.push(n),
      error: (m, count) => {
        errors.push(m)
        retryCounts.push(count)
      },
      ready: (c) => result.push(c.frames.map((f) => f.time)),
    },
    budget,
  )
  lanes[0].send({ kind: 'scale', scale: { M: 1, colors: { min: 1, max: 1, positiveMin: 1 } } })
  function complete(lane: number, k: number, bytes = 10) {
    lanes[lane].send({ kind: 'frame', index: k, frame: { time: k, bytes } as SequenceFrame })
  }
  return { lanes, progress, errors, retryCounts, result, cancel, complete }
}
describe('有限帧池', () => {
  it('快线程领取剩余任务，乱序归位，每线程仅安装一次计划，结束回收', () => {
    const h = harness()
    h.complete(1, 1)
    h.complete(1, 2)
    h.complete(0, 0)
    h.complete(1, 3)
    expect(h.result).toEqual([[0, 1, 2, 3]])
    expect(h.progress).toEqual([1, 2, 3, 4])
    expect(h.lanes.every((w) => w.dead)).toBe(true)
    expect(h.lanes[1].commands.map((c) => (c.kind === 'init' ? 'plan' : c.index))).toEqual(['plan', 1, 2, 3])
  })
  it('取消后迟到响应不接管，内存超限或错号会回收每条线程', () => {
    const h = harness()
    const stale = h.lanes[0].onmessage!
    h.cancel()
    stale({ data: { kind: 'frame', index: 0, frame: {} } } as MessageEvent<PoolReply>)
    expect(h.result).toEqual([])
    expect(h.lanes.every((w) => w.dead)).toBe(true)
    const bad = harness(12)
    bad.complete(0, 0)
    bad.complete(1, 1)
    expect(bad.errors[0]).toContain('内存')
    expect(bad.retryCounts).toEqual([2])
    expect(bad.lanes.every((w) => w.dead)).toBe(true)
    expect(
      [memoryBudget(2), memoryBudget(4), memoryBudget(8, true), memoryBudget(), memoryBudget(8)].map(
        (b) => b / 1024 ** 2,
      ),
    ).toEqual([160, 320, 320, 768, 1024])
    const wrong = harness()
    wrong.complete(0, 2)
    expect(wrong.errors[0]).toContain('编号')
    expect(wrong.lanes.every((l) => l.dead)).toBe(true)
  })
  it('取消丢弃几何序列，迟到的双精度缓冲区不会重建缓存', () => {
    const h = harness()
    const frame = () => ({ bytes: 10, arrows: new Float64Array(5) }) as SequenceFrame
    const listener = h.lanes[0].onmessage!
    h.lanes[0].send({ kind: 'frame', index: 0, frame: frame() })
    h.cancel()
    h.cancel()
    listener({ data: { kind: 'frame', index: 2, frame: frame() } } as MessageEvent<PoolReply>)
    expect(h.lanes.every((l) => l.dead)).toBe(true)
    expect(h.result).toHaveLength(0)
  })
  it('隐藏标量层跳过计算，开启散度时采用序列一致色域', () => {
    const s = spec()
    s.request.analysisSettings = {
      ...defaultSettings().analysis,
      source: 'divergence',
      heat: false,
      contours: false,
    }
    expect(sequenceScale(s).colors.scalar).toBeUndefined()
    expect(sequenceEvaluator(s)(0, sequenceScale(s)).background).toBeUndefined()
    s.request.analysisSettings.heat = true
    const scale = sequenceScale(s)
    expect(scale.colors.scalar).toEqual({ source: 'divergence', min: 0, max: 0 })
    const plain = packFrame(sequenceEvaluator(s)(0, scale), 0)
    const visible = openFrame(plain)
    expect(visible.background?.source).toBe('divergence')
    expect(visible.background).not.toBe(plain.batch.background)
    expect(visible.background?.values).toBe(plain.batch.background?.values)
    s.request.flow = { ...s.request.flow!, lockedM: 7 }
    expect(sequenceEvaluator(s)(0, scale).flow?.M).toBe(7)
  })
  it('核心数有界，起点、终点和跨帧拖动用同一时刻', () => {
    expect([0, 1, 4, 16].map(poolSize)).toEqual([3, 2, 3, 8])
    for (const n of [36, 60, 96])
      for (let k = 0; k < n; k++) expect(nearestFrame([2, 9], n, frameTime([2, 9], n, k))).toBe(k)
  })
  it('七时刻共用 P95 和色标，支持手动参考，完整积分可无损打包', () => {
    const s = spec(),
      scale = sequenceScale(s)
    expect(scale.M).toBe(11)
    const run = sequenceEvaluator(s)
    const a = run(0, scale),
      b = run(3, scale)
    expect(a.flow?.M).toBe(11)
    expect(b.flow?.M).toBe(11)
    expect(b.refinement?.stage).toBe('refined')
    const original = structuredClone(b),
      f = packFrame(b, 10)
    expect(frameTransfer(f).length).toBeGreaterThan(4)
    expect(openFrame(f)).toEqual(original)
    expect(f.bytes).toBeGreaterThan(0)
    s.manualColor = { min: 2, max: 8, positiveMin: 2 }
    expect(sequenceScale(s).colors).toMatchObject(s.manualColor)
  })
  it('时间、暂停、倍速不失效；参数、范围、相机或显示配置立即失效', () => {
    const s = defaultSettings()
    expect(sequenceChanged(s, { ...s, time: 3, playing: true, timeSpeed: 2 })).toBe(false)
    for (const patch of [
      { values: { a: 4 } },
      { camera: { ...s.camera, zoom: 2 } },
      { orbit: { ...s.orbit } },
      { style: { ...s.style } },
      { timeWindow: [2, 7] as const },
    ])
      expect(sequenceChanged(s, { ...s, ...patch })).toBe(true)
    expect(heavyMode({ ...s, flow: { ...s.flow, mode: 'densityB' } }, 2, true)).toBe('densityB')
    expect(heavyMode({ ...s, flow: { ...s.flow, mode: 'densityB' } }, 2, false)).toBeUndefined()
    expect(heavyMode({ ...s, volume: { ...s.volume, globalLines: 48 } }, 3, true)).toBe('global3')
  })
})
