import { describe, expect, it, vi } from 'vitest'
import { analyze, patchSource, switched } from '../../src/math/binding/document'
import { compileField } from '../../src/math/evaluate/program'
import { functions } from '../../src/math/language/functions'
import { sample, grid } from '../../src/field/sample'
import { DocumentHistory, initialDraft } from '../../src/app/history'
import { defaultRange, inRange } from '../../src/app/Parameters'
import { at, scalar, src, vector } from '../fixtures/mvpa'

const defined = (definitions: string, P = '-y/r', Q = 'x/r') => ({
  ...scalar(P),
  Q: src(Q),
  definitions: src(definitions, 'latex'),
})
describe('定义依赖、坐标与参数', () => {
  it('共享定义在一批 1089 点恰好调用 1089 次，并提供除法及声明区间', () => {
    const doc = defined('r = \\sqrt{x^2+y^2}'),
      analysis = analyze(doc)
    expect(at(doc, [3, 4]).values).toEqual([-0.8, 0.6])
    expect(at(doc, [0, 0]).error).toEqual({
      component: 0,
      reason: 'division-by-zero',
      span: { start: 3, end: 4 },
      trace: ['r'],
    })
    const fn = vi.spyOn(functions.get('sqrt')!, 'calc')
    try {
      const plan = compileField(analysis)
      const batch = sample({
        id: 2,
        axes: grid,
        programs: plan.programs,
        environment: { definitions: plan.definitions, values: {}, time: 0 },
      })
      expect(fn).toHaveBeenCalledTimes(1089)
      expect(batch.errors.size).toBe(1)
      expect(batch.anomalies?.map((a) => a.error.component)).toEqual([0, 1])
      expect(plan.definitions[0].span).toEqual({ start: 0, end: 1 })
    } finally {
      fn.mockRestore()
    }
  })
  it('前向引用按依赖顺序执行，可达定义内参数和时间入槽', () => {
    const doc = defined('r = sqrt(q)\nq = x^2+a*y^2+t\nunused = ln(-1)+k')
    expect(analyze(doc)).toMatchObject({
      parameters: ['a'],
      timed: true,
      definitions: [{ name: 'q' }, { name: 'r' }],
    })
    expect(at(doc, [3, 4], { a: 1 }, 0).values).toEqual([-0.8, 0.6])
    expect(at(doc, [3, 4], { a: 2 }, 8).values).toEqual([-4 / 7, 3 / 7])
  })
  it('Q 引入的定义与 R 引入的参数也参与绑定', () => {
    const doc = { ...vector('(x, q, k*z)'), definitions: src('q=b*t') }
    expect(analyze(doc)).toMatchObject({ dimension: 3, parameters: ['b', 'k'], timed: true, issues: [] })
  })
  it('域错误源于嵌套定义，偏移锚定原多行源码', () => {
    const raw = 'r = u+1\nu = sqrt(-x)'
    const doc = defined(raw, 'r', 'x')
    expect(at(doc).error).toEqual({
      component: 0,
      definition: 'u',
      trace: ['r', 'u'],
      reason: 'negative-root',
      span: { start: raw.indexOf('sqrt'), end: raw.length },
    })
  })
  it.each([
    ['a=a+1', 'a → a', '1 → 1'],
    ['a=b\nb=a', 'a → b → a', '1 → 2 → 1'],
    ['a=b\nb=c\nc=a', 'a → b → c → a', '1 → 2 → 3 → 1'],
  ])('完整循环 %s', (text, path, lines) => {
    const issue = analyze(defined(text, 'x', 'y')).issues[0]
    expect(issue.code).toBe('cycle')
    expect(issue.message).toContain(path)
    expect(issue.message).toContain(lines)
  })
  it.each(['x', 'y', 'z', 't', 'pi', 'e', 'sqrt', 'sin', 'arctan'])('保留名 %s', (name) =>
    expect(analyze(defined(name + '=3', 'x', 'y')).issues[0]).toMatchObject({
      code: 'binding',
      start: 0,
      end: name.length,
    }),
  )
  it('重复名、滑块冲突、显式解绑后采用新定义', () => {
    expect(analyze(defined('r=x\nr=y')).issues[0].message).toContain('第 1 行重名')
    const h = new DocumentHistory()
    h.commit(0, { P: src('a*x') })
    expect(h.snapshot().draft.autoParameters).toEqual(['a'])
    h.commit(1, { definitions: src('a=2') })
    expect(analyze(h.snapshot().draft).issues[0].message).toContain('解除滑块绑定')
    h.commit(2, { autoParameters: [] })
    expect(at(h.snapshot().draft).values[0]).toBe(2)
    expect(analyze(h.snapshot().draft).parameters).toEqual([])
    h.undo()
    expect(analyze(h.snapshot().draft).issues[0].code).toBe('binding')
  })
  it('32 定义、总 AST 预算按图计数，不展开指数树', () => {
    const lines = ['v0=1', ...Array.from({ length: 31 }, (_, i) => 'v' + (i + 1) + '=v' + i + '+v' + i)]
    expect(at(defined(lines.join('\n'), 'v31', 'x')).values[0]).toBe(2 ** 31)
    expect(analyze(defined([...lines, 'last=x'].join('\n'))).issues[0].code).toBe('limit')
    const long = Array(550).fill('x').join('+')
    expect(analyze(defined('r=' + long, long, 'y')).issues[0].code).toBe('limit')
  })
  it('时间与参数槽值使用同一份已编译计划', () => {
    const doc = defined('r=a*t', 'r', 'longname')
    doc.declared = ['longname']
    const plan = compileField(analyze(doc))
    for (const [a, t, v] of [
      [1, 0, 4],
      [0.25, 8, -3],
      [-2, 3, 2],
    ]) {
      const batch = sample({
        id: 1,
        axes: grid,
        programs: plan.programs,
        environment: { definitions: plan.definitions, values: { a, longname: v }, time: t },
      })
      expect(batch.components.map((p) => p[0])).toEqual([a * t, v])
    }
    expect(defaultRange).toEqual({ min: -5, max: 5, step: 0.01 })
    expect(inRange(-5, defaultRange)).toBe(true)
    expect(inRange(5.1, defaultRange)).toBe(false)
  })
})
describe('整式与文档事务', () => {
  it.each([
    '(-y, x)',
    '[-y, x]',
    '\\langle -y, x \\rangle',
    '-y\\hat{i} + x\\hat{j}',
    'F(x,y)=(-y,x)',
    'F(x,y)=-y\\hat{i}+x\\hat{j}',
  ])('%s 双向转换', (text) => {
    const doc = vector(text, 'latex'),
      components = { ...doc, ...switched(doc) },
      again = { ...components, ...switched(components) }
    expect(components.mode).toBe('components')
    expect(again.mode).toBe('vector')
    for (const d of [doc, components, again]) expect(at(d, [3, 4]).values).toEqual([-4, 3])
  })
  it('混合方言、括号、函数、参数与前向定义', () => {
    const doc = defined('r=\\sqrt{x^2+y^2}', '(sin(x)+a)*r', '\\frac{y}{r}')
    doc.Q.dialect = 'latex'
    const changed = { ...doc, ...switched(doc) }
    expect(changed.mode).toBe('vector')
    expect(at(changed, [3, 4], { a: 2 }).values).toEqual(at(doc, [3, 4], { a: 2 }).values)
  })
  it.each(['(x,', '(x, y, z, 0)', '(-y, x, 0)', 'F(x,y,z)=(x,y,z)'])('保留草稿/三维 %s', (text) => {
    const doc = vector(text)
    if(analyze(doc).issues.length) expect(switched(doc)).toBeUndefined()
    else expect(analyze({...doc,...switched(doc)})).toMatchObject({dimension:3,issues:[]})
    expect(doc.vector.text).toBe(text)
  })
  it('整式修复只替换错误分量源区间，模式和修复均可撤销', () => {
    const h = new DocumentHistory()
    h.commit(0, switched(initialDraft)!)
    const raw = 'F(x,y)=[-y, sni(x)]'
    h.commit(1, { vector: src(raw) })
    const d = analyze(h.snapshot().draft).issues[0]
    expect(raw.slice(d.start, d.end)).toBe('sni')
    h.repair('vector', 2, d.fix!)
    expect(h.snapshot().draft.vector.text).toBe(raw.replace('sni', 'sin'))
    h.undo()
    expect(h.snapshot().draft.vector.text).toBe(raw)
    h.undo()
    h.undo()
    expect(h.snapshot().draft.mode).toBe('components')
  })
})
describe('显式消歧与会话记忆', () => {
  it('同位置重用、清除、撤销记忆与重做均原子化', () => {
    const h = new DocumentHistory()
    h.commit(0, { P: src('xy') })
    const d = analyze(h.snapshot().draft).issues[0]
    expect(h.snapshot().draft.memory).toEqual({})
    h.repair('P', 1, d.fix!, d.memoryKey)
    expect(h.snapshot().draft.P.text).toBe('x*y')
    expect(Object.keys(h.snapshot().draft.memory)).toHaveLength(1)
    h.undo()
    expect(h.snapshot().draft.P.text).toBe('xy')
    expect(h.snapshot().draft.memory).toEqual({})
    h.redo()
    h.commit(4, { P: src('xy+y') })
    expect(h.snapshot().draft.P.text).toBe('x*y+y')
    h.commit(5, { memory: {} })
    h.commit(6, { P: src('xy') })
    expect(h.snapshot().draft.P.text).toBe('xy')
  })
  it('相同词形，异方言、函数参数位置或定义绑定更改时不命中', () => {
    const key = (d: ReturnType<typeof scalar>) => analyze(d).issues[0]?.memoryKey
    const d = scalar('ab'),
      k = key(d)
    for (const other of [
      scalar('ab', 'latex'),
      scalar('sin(ab)'),
      defined('a=x', 'ab', 'y'),
      { ...initialDraft, Q: src('ab') },
    ])
      expect(key(other)).not.toBe(k)
    expect(key(defined('a=x', 'ab', 'y'))).not.toBe(key(defined('a=y', 'ab', 'y')))
    expect(analyze({ ...d, declared: ['ab'] }).issues).toEqual([])
    expect(new DocumentHistory().snapshot().draft.memory).toEqual({})
  })
  it('多字母选择通过声明物化，低置信度输入保持逐字草稿', () => {
    const d = scalar('sinx'),
      issue = analyze(d).issues[0]
    const named = patchSource(d, 'P', issue.choices!.find((c) => c.declare)!)
    expect(named.P.text).toBe('sinx')
    expect(named.declared).toEqual(['sinx'])
    expect(at(named, [1, 2], { sinx: 7 }).values[0]).toBe(7)
    const h = new DocumentHistory()
    for (const text of ['sni(x)', 'sni(y)', 'xy', 'sinx', 'xyx', 'sii(x)', 'unknown(x)', 'x*/y']) {
      h.commit(h.snapshot().revision, { P: src(text) })
      expect(h.snapshot().draft.P.text).toBe(text)
    }
  })
})
it('同一源码内两个歧义可独立确认，或先确认后面的词形', () => {
  const doc = scalar('xy+sinx')
  const issues = analyze(doc).issues
  expect(issues.map((i) => i.start)).toEqual([0, 3])
  for (const issue of issues) {
    expect(issue.choices).toHaveLength(2)
    for (const fix of issue.choices!) {
      const updated = patchSource(doc, issue.field, fix)
      expect(analyze(updated).issues).toHaveLength(1)
    }
  }
})
