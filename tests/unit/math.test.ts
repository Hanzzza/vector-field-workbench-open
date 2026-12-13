import { describe, expect, it } from 'vitest'
import type { Axes, Dialect, Program, Source } from '../../src/contracts'
import { compile, evaluate } from '../../src/math/evaluate/program'
import { parse } from '../../src/math/language/parse'
import { toLatex } from '../../src/math/language/latex'
import { grid, sample } from '../../src/field/sample'
import { brokenFraction, fixedFraction, pole, rotation } from '../fixtures/fields'

function node(text: string, dialect: Dialect = 'text') {
  const parsed = parse({ text, dialect })
  if (!parsed.ok) throw new Error(parsed.diagnostic.message)
  return parsed.node
}
function value(text: string, dialect: Dialect = 'text') {
  const program = compile(node(text, dialect))
  return evaluate(program, [2, 3], new Float64Array(program.length))
}
const programs = (sources: Axes<Source>) =>
  sources.map(source => compile(node(source.text, source.dialect))) as unknown as Axes<Program>

describe('语法与数值', () => {
  it.each([
    ['-x^2', -4], ['(-x)^2', 4], ['2^3^2', 512], ['2^-2', 0.25],
    ['x--y', 5], ['2x(y+1)', 16], ['.25e2/5', 5], ['8/4/2', 1],
  ])('%s → %s', (text, expected) => expect(value(text)).toEqual({ value: expected }))

  it('支持嵌套分式与 MathLive 的分组和乘法', () => {
    expect(value('\\frac{\\frac{x}{y}}{2}', 'latex')).toEqual({ value: 1/3 })
    expect(value('\\left(x+y\\right)\\cdot 2', 'latex')).toEqual({ value: 10 })
  })
  it('缺右括号使用原文末尾的零宽修复', () => {
    expect(parse(brokenFraction)).toMatchObject({ ok: false, diagnostic: {
      start: 10, end: 10, fix: { start: 10, end: 10, insert: '}' },
    } })
    expect(value(fixedFraction, 'latex')).toEqual({ value: 2/3 })
  })
  it('UTF-16 跨代理对，识别不支持的语法', () => {
    expect(parse({ text: 'x+🧭', dialect: 'text' })).toMatchObject({
      ok: false, diagnostic: { start: 2, end: 4, code: 'unsupported' },
    })
    for (const text of ['\\unknown', 'snail(x)', 'x=2', '\\frac{x}{y}']) {
      expect(parse({ text, dialect: 'text' })).toMatchObject({ ok: false, diagnostic: { code: 'unsupported' } })
    }
  })
  it('限制输入和嵌套，区分两种方言的长上标', () => {
    expect(parse({ text: 'x'.repeat(8193), dialect: 'text' })).toMatchObject({ ok: false, diagnostic: { code: 'limit' } })
    expect(parse({ text: '('.repeat(65)+'1'+')'.repeat(65), dialect: 'text' })).toMatchObject({ ok: false, diagnostic: { code: 'limit' } })
    expect(parse({ text: 'x^10', dialect: 'latex' })).toMatchObject({ ok: false, diagnostic: { code: 'ambiguous' } })
    expect(value('x^{10}', 'latex')).toEqual(value('x^10'))
  })
  it('公式预览写回保持求值与优先级', () => {
    for (const text of ['-x^2', '(-x)^2', '1/(x^2+y^2)', '1e-20^2', '2^3^2', 'x-(y-2)']) {
      expect(value(toLatex(node(text)), 'latex')).toEqual(value(text))
    }
  })
})

describe('实际网格与来源', () => {
  it('旋转场在 (1,2) 与 (0,0) 的分量和模长', () => {
    const batch = sample({ id: 12, axes: grid, programs: programs(rotation) })
    const i = 32*33 + 24, origin = 16*33 + 16
    expect(batch.components.map(a => a[i])).toEqual([-2, 1])
    expect(batch.magnitudes[i]).toBeCloseTo(Math.sqrt(5), 14)
    expect(batch.components.every(a => a[origin] === 0)).toBe(true)
    expect(batch.magnitudes[origin]).toBe(0)
    expect(batch.status[origin]).toBe(0)
    expect(batch.errors.size).toBe(0)
    expect(batch.components[0]).toBeInstanceOf(Float64Array)
  })
  it('单点除零、1088 有效，分母原文可定位', () => {
    const batch = sample({ id: 1, axes: grid, programs: programs(pole) })
    expect(batch.status.filter(v => v === 0)).toHaveLength(1088)
    expect(batch.status.filter(v => v === 1)).toHaveLength(1)
    expect([...batch.errors]).toEqual([[544, { reason: 'division-by-zero', component: 0, span: { start: 2, end: 11 } }]])
    expect(batch.magnitudes[544]).toBeNaN()
    expect(batch.components[1][544]).toBe(0)
  })
  it('修复的 x/y 屏蔽 y=0 的 33 个格点', () => {
    const batch = sample({ id: 2, axes: grid, programs: [compile(node(fixedFraction, 'latex')), compile(node('x'))] })
    expect(batch.errors.size).toBe(33)
    expect(batch.errors.get(544)?.span).toEqual({ start: 8, end: 11 })
  })
  it('有限分量、非法域和溢出分别处理', () => {
    expect(value('1/1e-300')).toHaveProperty('value')
    expect(value('(-1)^0.5')).toHaveProperty('reason','power-domain')
    expect(value('1e308*10')).toHaveProperty('reason','nonfinite')
  })
  it('三轴、三分量契约与维度不一致检查', () => {
    const axis = { min: 0, max: 1, count: 2 }
    const plans = ['1','2','3'].map(s => compile(node(s))) as [Program,Program,Program]
    const batch = sample({ id: 1, axes: [axis,axis,axis], programs: plans })
    expect(batch.status).toHaveLength(8)
    expect(batch.components.map(a => a[7])).toEqual([1,2,3])
    expect(() => sample({ id: 2, axes: grid, programs: plans })).toThrow('轴数')
  })
})
