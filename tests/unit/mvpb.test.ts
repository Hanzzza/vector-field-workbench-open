import { describe, expect, it } from 'vitest'
import type { SampleBatch } from '../../src/contracts'
import { DocumentHistory } from '../../src/app/history'
import { planePresets as presets } from '../../src/scene/presets'
import { defaultSettings, fieldDocument, home } from '../../src/scene/defaults'
import {
  canonicalLatex,
  parseScene,
  serializeScene,
  byteLimit,
  type Scene,
} from '../../src/scene/exchange'
import { analyze } from '../../src/math/binding/document'
import { compileField } from '../../src/math/evaluate/program'
import { probe } from '../../src/field/probe'
import { domain, colorAt, colorFraction, mappedLength, themes } from '../../src/render/scales'
import { axisLabels, viewport, zoomAbout } from '../../src/render/geometry'
import { fieldGeometry } from '../../src/render/field'
import { figure } from '../../src/render/figure'
import { svg } from '../../src/render/svg'
import { sample } from '../../src/field/sample'

function value(scene: Scene, point: readonly [number, number]) {
  const a = analyze(scene.draft),
    { programs, definitions } = compileField(a)
  return probe(programs, point, {
    definitions,
    values: Object.fromEntries(a.parameters.map((n) => [n, scene.settings.values[n] ?? 1])),
    time: scene.settings.time,
  })
}
describe('10 个场景的原文、配置、绑定与数值往返', () => {
  it.each(presets.map((p, i) => [i, p.name, p] as const))('%i · %s', (i, _name, p) => {
    const scene = structuredClone(p),
      s = scene.settings
    s.axes = [
      { min: -4, max: 3, count: 17 + i },
      { min: -3, max: 2, count: 29 + i },
    ]
    s.camera = { cx: i / 3, cy: -i / 5, zoom: 1 + i / 8 }
    s.style = {
      ...s.style,
      m0: 0.01 + i,
      scale: 0.5 + i / 10,
      width: 0.5 + i / 5,
      invalid: i % 2 === 0,
      theme: i % 2 ? 'paper' : 'default',
      colorScale: i % 2 ? 'log' : 'linear',
    }
    s.reference = { min: 0, positiveMin: 0.01, max: 64 }
    s.time = i / 2
    s.playing = i === 7
    if (i === 6) {
      s.values.a = -0.321
      s.ranges.a = { min: -7, max: 3, step: 0.003 }
    }
    if (i === 9) {
      scene.draft.declared = ['speed']
      scene.draft.mode = 'vector'
      scene.draft.vector = { dialect: 'latex', text: '\\mathbf{F}(x,y)=\\langle speed,0\\rangle' }
      s.values.speed = 2.3
    }
    const original = serializeScene(scene),
      memory = { old: 'unchanged' },
      parsed = parseScene(original, memory)
    expect(JSON.parse(serializeScene(parsed))).toEqual(JSON.parse(original))
    expect(parsed.draft.memory).toBe(memory)
    for (const point of [
      [0, 0],
      [1, 2],
      [0.25, -0.75],
    ] as const)
      expect(value(parsed, point)).toEqual(value(scene, point))
    const mixed = Object.assign(JSON.parse(original), {
      magnitudes: [123],
      status: [2],
      memory: { replace: true },
    })
    expect(JSON.parse(serializeScene(parseScene(JSON.stringify(mixed))))).toEqual(JSON.parse(original))
  })
})
it.each([
  ['schemaVersion', 6],
  ['dimension', 3],
  ['camera.cx', 'NaN'],
  ['axes[1].max', -2],
  ['axes[0].count', 130],
  ['style.m0', 0],
  ['reference.positiveMin', 3],
  ['parameters.a.value', 200],
  ['parameters.a.range.max', -6],
  ['time.playing', true],
  ['document.definitions.text', 'r=r'],
  ['document.P.text', 'x*/'],
] as const)('坏场景 %s 提供路径，撤销栈和场景均无改动', (field, badValue) => {
  const history = new DocumentHistory(),
    before = history.snapshot()
  const raw = JSON.parse(serializeScene(presets[6]))
  raw.reference = { min: 0, max: 2, positiveMin: 1 }
  const keys = field.replace(/\[(\d+)\]/g, '.$1').split('.')
  const key = keys.pop()!
  keys.reduce((obj, k) => obj[k], raw)[key] = badValue
  expect(() => {
    const { draft, settings } = parseScene(JSON.stringify(raw))
    history.replaceScene(draft, settings)
  }).toThrow(field)
  expect(history.snapshot()).toBe(before)
  expect(history.canUndo).toBe(false)
})
it('损坏 JSON 和 UTF-8 文件字节上限', () => {
  expect(() => parseScene('{')).toThrow('$')
  expect(() => parseScene('界'.repeat(Math.ceil(byteLimit / 3)))).toThrow('1 MiB')
})
it('场景替换原子撤销与重做，包括样式、相机、参数及原错误草稿', () => {
  const h = new DocumentHistory({ choice: 'x*y' })
  h.configure({ camera: { cx: 1, cy: 2, zoom: 2 }, time: 3 })
  h.commit(0, { P: { text: 'x+', dialect: 'text' } })
  const before = h.snapshot()
  h.replaceScene(presets[3].draft, presets[3].settings)
  const after = h.snapshot()
  expect(after.draft.memory).toBe(before.draft.memory)
  h.undo()
  expect(h.snapshot().draft).toBe(before.draft)
  expect(h.snapshot().settings).toBe(before.settings)
  h.redo()
  expect(h.snapshot().draft).toBe(after.draft)
  expect(h.snapshot().settings).toBe(after.settings)
})
it.each(['\\vec{F}', '\\mathbf{F}'])('LaTeX 外壳、定义、幂分组与向量语义往返 · %s', (head) => {
  const scene = { draft: fieldDocument(), settings: defaultSettings() }
  scene.draft.mode = 'vector'
  scene.draft.vector = { dialect: 'latex', text: head + '(x,y)=\\langle -r^{2}, 1/(1+r)\\rangle' }
  scene.draft.definitions = { dialect: 'text', text: 'unused=x+2\nr=sqrt(x^2+y^2)' }
  const full = canonicalLatex(scene.draft, true).split('\n'),
    vector = full.pop()!
  expect(full).toHaveLength(2)
  expect(vector).toBe(canonicalLatex(scene.draft, false))
  expect(vector).toContain('^{2}')
  const next = {
    draft: {
      ...scene.draft,
      definitions: { text: full.join('\n'), dialect: 'latex' as const },
      vector: { text: vector, dialect: 'latex' as const },
    },
    settings: scene.settings,
  }
  expect(value(next, [3, 4])).toEqual(value(scene, [3, 4]))
})
it('长度公式、线性比、对数参考值、单位长和极端数值', () => {
  const lengths = [0.01, 1, 100].map((m) => mappedLength(m, 100, 2, 'true', 1))
  expect(lengths[2] / lengths[1]).toBeCloseTo(100, 13)
  expect(mappedLength(3, 100, 2, 'log', 1)).toBeCloseTo(2*(.12+.88*Math.log(4)/Math.log(101)))
  expect(mappedLength(1e308, 1e308, 1, 'log', 1e-280)).toBe(1)
  for (const m of [0.01, 1, 100]) expect(mappedLength(m, 100, 2, 'unit', 1)).toBe(2)
  expect(mappedLength(0, 100, 2, 'unit', 1)).toBe(0)
})
it('原始模长 viridis、对数零分类、常数和全部无效的图例', () => {
  const limits = domain(new Float64Array([NaN, 0, 0.1, 1, 10]))
  expect(limits).toEqual({ min: 0, positiveMin: 0.1, max: 10 })
  expect(colorFraction(1, limits, 'log')).toBeCloseTo(0.5)
  expect([colorAt(0), colorAt(1)]).toEqual(['#440154', '#bc6d00'])
  for (const p of [presets[8], presets[9]]) {
    const a = analyze(p.draft),
      plan = compileField(a),
      s = p.settings
    const batch = sample({ id: 0, axes: s.axes, programs: plan.programs })
    const style = { ...s.style, mode: 'unit' as const },
      d = domain(batch.magnitudes),
      field = fieldGeometry(s.axes, batch, style, d)
    const fig = figure(800, 480, s.axes, field, s.camera, style, d)
    expect(fig.labels.some((l) => l.text.includes('单值'))).toBe(true)
    if (d.max === 0) expect(field.glyphs.every((g) => g.kind === 'zero')).toBe(true)
    const masked: SampleBatch = {
      ...batch,
      status: new Uint8Array(batch.status.length).fill(1),
      magnitudes: new Float64Array(batch.status.length).fill(NaN),
    }
    expect(fieldGeometry(s.axes, masked, style, d).glyphs).toHaveLength(0)
    expect(
      fieldGeometry(s.axes, masked, { ...style, invalid: true }, d).glyphs.every(
        (g) => g.kind === 'invalid',
      ),
    ).toBe(true)
  }
})
it('光标缩放世界点固定，1-2-5 刻度不重复且宽域不强制单位比例', () => {
  const s = defaultSettings(),
    axes = [
      { min: -235, max: 125, count: 65 },
      { min: 1, max: 270, count: 65 },
    ] as const
  const camera = home(axes),
    v = viewport(800, 480, axes, camera),
    anchor = v.world([483, 142])
  const next = viewport(800, 480, axes, zoomAbout(camera, anchor, 2))
  expect(next.pixel(anchor)[0]).toBeCloseTo(483)
  expect(next.pixel(anchor)[1]).toBeCloseTo(142)
  for (const [min, max] of [
    [-235, 125],
    [1e9, 1e9 + 0.001],
    [-1e-9, 1e-9],
  ]) {
    const t = axisLabels(min, max, 700, 65, 'x').ticks
    expect(t.length).toBeGreaterThan(2)
    expect(new Set(t.map((k) => k.label)).size).toBe(t.length)
    const step = t[1].world - t[0].world
    const unit = step / 10 ** Math.floor(Math.log10(step))
    expect(Math.min(...[1, 2, 5, 10].map((x) => Math.abs(unit - x)))).toBeLessThan(0.02)
  }
  expect(s.axes[0].count).toBe(33)
})
it('出版主题对比度与 SVG 可编辑标记', () => {
  const s = defaultSettings(),
    plan = compileField(analyze(presets[0].draft))
  const b = sample({ id: 1, axes: s.axes, programs: plan.programs })
  s.style.theme = 'paper'
  const d = domain(b.magnitudes),
    f = figure(960, 540, s.axes, fieldGeometry(s.axes, b, s.style, d), s.camera, s.style, d)
  const data = svg(f, 3840, 2160)
  expect(data.match(/data-index=/g)).toHaveLength(1089)
  expect(data).toContain('<text')
  expect(data).not.toMatch(/<image|data:image|foreignObject/i)
  const rgb = themes.paper.ink
    .slice(1)
    .match(/../g)!
    .map((x) => parseInt(x, 16) / 255)
    .map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4))
  expect(1.05 / (0.05 + 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2])).toBeGreaterThanOrEqual(4.5)
})

it('冻结单值参考时，原值居中、变化后的值使用相应端色', () => {
  const d = { min: 2, max: 2, positiveMin: 2 }
  for (const scale of ['linear', 'log'] as const) {
    expect([1, 2, 3].map((m) => colorFraction(m, d, scale))).toEqual([0, 0.5, 1])
  }
})
