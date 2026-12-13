import { expect, it } from 'vitest'
import { planePresets, presets, volumePresets } from '../../src/scene/presets'
import { serializeScene, parseScene } from '../../src/scene/exchange'
import { analyze } from '../../src/math/binding/document'
import { compileField } from '../../src/math/evaluate/program'
import { exactVelocity } from '../../src/field/velocity'
import { fieldDocument, defaultSettings } from '../../src/scene/defaults'
import { sample } from '../../src/field/sample'
import { Tracers } from '../../src/render/advection'
import type { Axes, GridAxis } from '../../src/contracts'

it('旧三维叠加场景迁移，时间区间/倍速和体密度倍率可往返', () => {
  const old = JSON.parse(serializeScene(volumePresets[0]))
  old.animation.volume = true
  old.style.particlesOnly = false
  const migrated = parseScene(JSON.stringify(old))
  expect(migrated.settings.style).toMatchObject({ particlesOnly: true, referenceArrows: true })
  expect(migrated.settings.animation.volume).toBe(true)
  const original = presets.find((p) => p.name === '行波涡旋')!
  const scene = {
    ...original,
    settings: {
      ...original.settings,
      time: 3,
      timeSpeed: 2 as const,
      timeWindow: [2, 6] as const,
      flow: { ...original.settings.flow, mode: 'densityA' as const, densityFactor: 1.8 },
    },
  }
  expect(parseScene(serializeScene(scene)).settings).toMatchObject({
    time: 3,
    timeSpeed: 2,
    timeWindow: [2, 6],
    flow: { densityFactor: 1.8 },
  })
  const invalid = JSON.parse(serializeScene(scene))
  invalid.time.speed = 99
  expect(() => parseScene(JSON.stringify(invalid))).toThrow(/time.speed/)
  expect(planePresets.find((x) => x.name === '含时旋转场')!.settings.playing).toBe(false)
})
it('教学预设的相速度、源汇转换与初始暂停', () => {
  for (const name of ['行波涡旋', '呼吸源汇']) {
    const preset = presets.find((p) => p.name === name)!
    expect(preset.settings.playing).toBe(false)
    const plan = compileField(analyze(preset.draft))
    const env = { definitions: plan.definitions, values: {}, time: 0, model: plan.model }
    const query = exactVelocity(plan.programs, env),
      out = new Float64Array(3)
    query(0.3, 0.2, 0, out)
    const initial = out.slice()
    if (name === '行波涡旋') {
      query.setEnvironment({ ...env, time: 1 })
      query(0.9, 0.2, 0, out)
      expect(out[0]).toBeCloseTo(initial[0], 12)
      expect(out[1]).toBeCloseTo(initial[1], 12)
    } else {
      query.setEnvironment({ ...env, time: Math.PI })
      query(0.3, 0.2, 0, out)
      expect(initial[0] * 0.3 + initial[1] * 0.2).toBeGreaterThan(0)
      expect(out[0] * 0.3 + out[1] * 0.2).toBeLessThan(0)
    }
  }
})
it.each([2, 3])('%iD 同一速度计划随时刻反转粒子实际位移', (dim) => {
  const d = fieldDocument('cos(t)', '0')
  if (dim === 3) {
    d.lock = '3d'
    d.R.text = '0'
  }
  const plan = compileField(analyze(d))
  const env = { definitions: plan.definitions, values: {}, time: 0, model: plan.model }
  const settings = defaultSettings(),
    axes: Axes<GridAxis> = dim === 2 ? settings.axes : settings.volume.axes
  const batch = sample({ axes, programs: plan.programs, environment: env, id: 1 })
  const query = exactVelocity(plan.programs, env)
  const cloud = new Tracers(10, axes, batch, query, () => 0.47)
  for (const [t, sign] of [
    [0, 1],
    [Math.PI, -1],
  ]) {
    query.setEnvironment({ ...env, time: t })
    cloud.bind(axes, batch, query)
    cloud.step(0.018, { motion: 'physical', speed: 1 })
    expect((cloud.positions[0] - cloud.previous[0]) * sign).toBeGreaterThan(0)
  }
})
it('时间与参数初值相同也使用独立槽，参数指数可从二次切换三次', () => {
  const d = fieldDocument('x^a+t', 't-a'),
    plan = compileField(analyze(d))
  const env = { definitions: [], values: { a: 2 }, time: 2 }
  const query = exactVelocity(plan.programs, env),
    out = new Float64Array(3)
  query(2, 0, 0, out)
  expect([...out]).toEqual([6, 0, 0])
  query.setEnvironment({ ...env, values: { a: 3 }, time: 4 })
  query(2, 0, 0, out)
  expect([...out]).toEqual([12, 1, 0])
})
