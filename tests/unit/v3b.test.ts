import { it, expect } from 'vitest'
import { chartPresets, presets, presetGroups } from '../../src/scene/presets'
import { parseScene, serializeScene, canonicalLatex } from '../../src/scene/exchange'
import { sharedText, shareUrl } from '../../src/platform/share'
import { analyze } from '../../src/math/binding/document'
import { polarTransition } from '../../src/math/binding/rename'
import { compileField } from '../../src/math/evaluate/program'
import { fieldEvaluator } from '../../src/field/calculus'
import { DocumentHistory } from '../../src/app/history'
import type { FieldDocument, XYZ } from '../../src/contracts'
const calc = (d: FieldDocument) => {
  const a = analyze(d)
  expect(a.issues).toEqual([])
  const c = compileField(a)
  return fieldEvaluator(c.programs, { definitions: c.definitions, values: {}, time: 0, model: c.model })
}
function close(values: readonly number[], target: readonly number[]) {
  values.forEach((v, i) => expect(v).toBeCloseTo(target[i], 10))
}
for (const [i, scene] of chartPresets.entries()) {
  const name = scene.name
  it(name + ' 物理分量、散度、旋度与坐标奇点', () => {
    const f = calc(scene.draft)
    for (const p of [
      [1, 2, 3],
      [-2, 1, -1],
      [-2, 0, 1],
    ] as XYZ[]) {
      close(f.value(p).values, i === 0 ? [-p[1], p[0], 0.65] : p.map((v) => v / Math.hypot(...p) ** 3))
      const j = f.differential(p)
      if ('error' in j) throw Error(j.error.reason)
      expect(j.div).toBeCloseTo(0, 10)
      close(j.curl as number[], i === 0 ? [0, 0, 2] : [0, 0, 0])
    }
    for (const [z, reason] of [
      [0, 'origin'],
      [2, 'axis'],
    ] as const) {
      expect(f.value([0, 0, z]).faults[0]?.singularity).toBe(reason)
      expect(f.differential([0, 0, z])).toMatchObject({ error: { singularity: reason } })
    }
  })
  it(name + ' 空间势函数、笛卡尔别名和 Hessian', () => {
    const doc = {
      ...scene.draft,
      kind: 'potential' as const,
      potential: { dialect: 'text' as const, text: 'x^2+2*y^2+3*z^2' },
    }
    const f = calc(doc),
      p = [1.3, 0.45, -0.7] as XYZ
    close(f.value(p).values, [2 * p[0], 4 * p[1], 6 * p[2]])
    const j = f.differential(p)
    if ('error' in j) throw Error(j.error.reason)
    expect(j.div).toBeCloseTo(12, 10)
    close(j.curl as number[], [0, 0, 0])
  })
  it(name + ' 规范向量与 v4 JSON 哈希链接往返', async () => {
    const settings = { ...scene.settings, style: { ...scene.settings.style, theme: 'dark' as const } }
    const json = serializeScene({ ...scene, settings })
    const url = new URL(await shareUrl(json, 'https://example.org/workbench/#old'))
    expect(url.hash).toMatch(/^#scene=[\w-]+$/)
    const restored = parseScene(await sharedText(url.hash))
    expect(JSON.parse(serializeScene(restored))).toEqual(JSON.parse(json))
    const formula = canonicalLatex(restored.draft, false)
    expect(
      analyze({ ...restored.draft, mode: 'vector', vector: { text: formula, dialect: 'latex' } }).issues,
    ).toEqual([])
  })
}
it('球坐标全域预览、声明/定义、范围与原子撤销', () => {
  const d = structuredClone(chartPresets[0].draft)
  d.coordinates = 'cartesian'
  d.definitions.text = 'r=2\ntheta=r+1'
  d.declared = ['phi']
  d.P.text = 'theta+phi'
  const hist = new DocumentHistory({}, { draft: d, settings: chartPresets[0].settings })
  const prev = hist.snapshot(),
    change = polarTransition(d, prev.settings, 'spherical')
  expect([...change.names.keys()]).toEqual(['r', 'theta', 'phi'])
  hist.replaceScene(change.draft, change.settings)
  expect(analyze(hist.snapshot().draft).issues).toEqual([])
  expect(hist.snapshot().draft.P.text).toBe('angle+azimuth')
  hist.undo()
  expect(hist.snapshot().draft).toEqual(prev.draft)
})
it('分组覆盖全部 20 个不同预设', () => {
  expect(new Set(presetGroups.flatMap((g) => g.items))).toEqual(new Set(presets))
  expect(presets.length).toBeGreaterThanOrEqual(20)
})
it('哈希 URL 检查边界、UTF-8 和解压限额', async () => {
  const unicode = '工作台 θ，φ'
  expect(await sharedText(new URL(await shareUrl(unicode, 'https://example.org')).hash)).toBe(unicode)
  for (const bad of ['#scene=', '#scene=broken', '#scene=**', '#scene=' + 'a'.repeat(8193)])
    await expect(sharedText(bad)).rejects.toThrow()
  await expect(
    sharedText(new URL(await shareUrl('x'.repeat(1048577), 'https://example.org/')).hash),
  ).rejects.toThrow('1 MiB')
  await expect(shareUrl(unicode, 'https://example.org/' + 'x'.repeat(8192))).rejects.toThrow('JSON')
})

it('球坐标角度的 Unicode、文本与 LaTeX 对应同一世界场', () => {
  const d = chartPresets[1].draft
  const common = { ...d, mode: 'vector' as const }
  const p: XYZ = [1, 2, -3]
  const values = [
    'F(r,θ,φ)=(r,θ,φ)',
    'F(r,theta,phi)=(r,theta,phi)',
    String.raw`F(r,\theta,\phi)=\langle r,\theta,\phi \rangle`,
  ].map(
    (text, i) => calc({ ...common, vector: { text, dialect: i === 2 ? 'latex' : 'text' } }).value(p).values,
  )
  close(values[0], values[1])
  close(values[1], values[2])
})
