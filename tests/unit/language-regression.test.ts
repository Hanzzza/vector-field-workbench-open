import { describe, expect, it } from 'vitest'
import { analyze, patchSource } from '../../src/math/binding/document'
import { parse } from '../../src/math/language/parse'
import { toLatex } from '../../src/math/language/latex'
import type { Dialect, Reason } from '../../src/contracts'
import { scalar, src, at, vector, benchmarkSource } from '../fixtures/mvpa'
import { sample, grid } from '../../src/field/sample'
import { compileField } from '../../src/math/evaluate/program'

const valid: Array<[string, number, Dialect?]> = [
  ['pi', Math.PI],
  ['\\pi', Math.PI, 'latex'],
  ['e', Math.E],
  ['2.*x', 2],
  ['y./x', 2],
  ['y.^3', 8],
  ['2^3^2', 512],
  ['-y^2', -4],
  ['(-y)^2', 4],
  ['2^-3', 1 / 8],
  ['x--y', 3],
  ['(x+y)(y-x)', 3],
  ['2x+3y', 8],
  ['2|x-y|', 2],
  ['|x-y|+|y|', 3],
  ['|x+|y||', 3],
  ['\\lvert x-y\\rvert', 1, 'latex'],
  ['\\sqrt{1+y^2}', Math.sqrt(5), 'latex'],
  ['\\frac{y}{x}', 2, 'latex'],
  ['\\sin(x)\\cos(y)', Math.sin(1) * Math.cos(2), 'latex'],
  ['\\arcsin(x)', Math.PI / 2, 'latex'],
  ['\\arccos(x)', 0, 'latex'],
  ['\\arctan(x)', Math.PI / 4, 'latex'],
  ['sin(pi/2)', 1],
  ['cos(pi)', -1],
  ['tan(pi/4)', 1],
  ['sin(asin(0.3))', 0.3],
  ['cos(acos(-0.3))', -0.3],
  ['tan(atan(2))', 2],
  ['sinh(asinh(-4))', -4],
  ['cosh(acosh(2))', 2],
  ['tanh(atanh(.3))', 0.3],
  ['exp(ln(4))', 4],
  ['log(e)', 1],
  ['log10(100)', 2],
  ['abs(-y)', 2],
  ['sqrt(0)', 0],
  ['ln(1)', 0],
  ['.125e2', 12.5],
]
const refs: Array<[string, (v: number) => number, number[]]> = [
  ['sin', Math.sin, [-1, 0, 2]],
  ['cos', Math.cos, [-2, 0, 1]],
  ['tan', Math.tan, [-0.7, 0, 0.7]],
  ['asin', Math.asin, [-1, 0, 1]],
  ['acos', Math.acos, [-1, 0, 1]],
  ['atan', Math.atan, [-3, 0, 3]],
  ['sinh', Math.sinh, [-3, 0, 3]],
  ['cosh', Math.cosh, [-3, 0, 3]],
  ['tanh', Math.tanh, [-3, 0, 3]],
  ['asinh', Math.asinh, [-3, 0, 3]],
  ['acosh', Math.acosh, [1, 2, 3]],
  ['atanh', Math.atanh, [-0.99, 0, 0.99]],
  ['exp', Math.exp, [-2, 0, 2]],
  ['ln', Math.log, [0.1, 1, 2]],
  ['log', Math.log, [0.01, 1, 2]],
  ['log10', Math.log10, [0.1, 1, 10]],
  ['sqrt', Math.sqrt, [0.25, 1, 4]],
  ['abs', Math.abs, [-2, 0, 2]],
]
for (const [name, oracle, inputs] of refs)
  for (const n of inputs) valid.push([name + '(' + n + ')', oracle(n)])
describe('合法语料和规范 LaTeX 等价性', () => {
  it.each(valid)('%s', (text, expected, dialect = 'text') => {
    const doc = scalar(text, dialect),
      res = analyze(doc)
    expect(res.issues).toEqual([])
    expect(at(doc).values[0]).toBeCloseTo(expected, 12)
    expect(at(scalar(toLatex(res.components[0]), 'latex')).values[0]).toBeCloseTo(expected, 12)
  })
})
const domains: Array<[string, Reason]> = [
  ['1/0', 'division-by-zero'],
  ['sqrt(-1)', 'negative-root'],
  ['ln(0)', 'nonpositive-log'],
  ['log(-2)', 'nonpositive-log'],
  ['log10(0)', 'nonpositive-log'],
  ['asin(1.1)', 'inverse-trig-domain'],
  ['acos(-1.001)', 'inverse-trig-domain'],
  ['acosh(.99)', 'inverse-hyperbolic-domain'],
  ['atanh(1)', 'inverse-hyperbolic-domain'],
  ['atanh(-1)', 'inverse-hyperbolic-domain'],
  ['exp(900)', 'nonfinite'],
  ['cosh(800)', 'nonfinite'],
  ['sinh(-800)', 'nonfinite'],
  ['1e308+1e308', 'nonfinite'],
  ['(-1)^0.5', 'power-domain'],
  ['0^-2', 'division-by-zero'],
  ['tan(pi/2)', 'tangent-pole'],
]
it.each(domains)('实数域 · %s', (input, reason) => {
  expect(at(scalar(input)).error).toMatchObject({ reason, component: 0 })
})
describe('规划中的 13 类诊断与歧义', () => {
  function repair(text: string, code: string, expected: string, dialect: Dialect = 'text') {
    const doc = scalar(text, dialect),
      d = analyze(doc).issues[0]
    expect(d.code).toBe(code)
    expect(d.choices!.length).toBeLessThanOrEqual(3)
    for (const c of d.choices!) expect(analyze(patchSource(doc, d.field, c)).issues).toEqual([])
    const patched = patchSource(doc, d.field, d.fix!)
    expect(patched.P.text).toBe(expected)
    return d
  }
  it('01 · 花括号与 UTF-16 插入点', () =>
    expect(repair('\\frac{x}{y', 'syntax', '\\frac{x}{y}', 'latex')).toMatchObject({
      start: 10,
      end: 10,
    }))
  it('02 · 右括号', () => expect(repair('(x+y', 'syntax', '(x+y)')).toMatchObject({ start: 4, end: 4 }))
  it('03 · 缺操作数', () => expect(repair('x+', 'syntax', 'x')).toMatchObject({ start: 2, end: 2 }))
  it('04 · 相邻冲突运算符', () =>
    expect(repair('x*/y', 'syntax', 'x*y')).toMatchObject({ start: 1, end: 3 }))
  it('05 · 两种方言的拼写均须手动确认', () => {
    expect(repair('sni(x)', 'unsupported', 'sin(x)').memoryKey).toBeUndefined()
    expect(repair('\\sni(x)', 'unsupported', '\\sin(x)', 'latex')).toMatchObject({ start: 0, end: 4 })
  })
  it('06 · 无歧义相乘与可选显示', () => {
    const doc = scalar('2x')
    const res = analyze(doc)
    expect(res.issues).toEqual([])
    expect(doc.P.text).toBe('2x')
    expect(patchSource(doc, 'P', res.hints.P![0]).P.text).toBe('2*x')
  })
  it('07 · 连写符号含两种候选', () =>
    expect(repair('xy', 'ambiguous', 'x*y').choices?.map((c) => c.declare)).toEqual([undefined, 'xy']))
  it('08 · 函数边界', () => expect(repair('sinx', 'ambiguous', 'sin(x)').memoryKey).toBeTruthy())
  it('09 · 裸上标两种含义可重解析', () => {
    const d = repair('x^10', 'ambiguous', 'x^{10}', 'latex')
    expect(patchSource(scalar('x^10', 'latex'), 'P', d.choices![1]).P.text).toBe('x^{1}\\cdot 0')
    expect(analyze(scalar('x^10')).issues).toEqual([])
  })
  it('10 · 二维 z 与合法三维', () => {
    expect(analyze(vector('(x, z)')).issues[0]).toMatchObject({ code: 'dimension', start: 4, end: 5 })
    expect(analyze(vector('(-y, x, z)'))).toMatchObject({ dimension: 3, issues: [] })
  })
  it('11 · 四分量须显式处理', () => {
    const doc = vector('(x, y, z, 1)'),
      [d] = analyze(doc).issues
    expect(d.code).toBe('dimension')
    expect(d.choices).toHaveLength(2)
    expect(analyze(patchSource(doc, 'vector', d.choices![1]))).toMatchObject({ dimension: 3, issues: [] })
  })
  it('12 · 自由参数与疑似函数分流', () => {
    expect(analyze(scalar('a*x')).parameters).toEqual(['a'])
    expect(analyze(scalar('sni(x)')).parameters).toEqual([])
    expect(analyze(scalar('fraggle(x)')).issues[0].choices).toEqual([])
  })
  it('13 · 采样除零与开方/对数的实数域定位', () => {
    for (const [text, reason, count] of [
      ['1/(x^2+y^2)', 'division-by-zero', 1],
      ['\\sqrt{-x}', 'negative-root', 16 * 33],
      ['\\ln(x)', 'nonpositive-log', 17 * 33],
    ] as const) {
      const { programs } = compileField(analyze(scalar(text, 'latex')))
      const batch = sample({ id: 1, axes: grid, programs })
      expect(batch.errors.size).toBe(count)
      expect(batch.anomalies).toMatchObject([{ count, error: { component: 0, reason } }])
    }
  })
})
it('512 字符冷文档绑定及验证全部候选的 P95', () => {
  for (const invalid of [false, true]) {
    const samples: number[] = []
    for (let i = 0; i < 240; i++) {
      const input = benchmarkSource(i, invalid)
      expect(input.length).toBe(512)
      const doc = scalar(input)
      const start = performance.now(),
        result = analyze(doc),
        elapsed = performance.now() - start
      if (i >= 40) samples.push(elapsed)
      expect(result.issues.length).toBe(invalid ? 1 : 0)
      if (invalid) expect(result.issues[0].fix!.insert).toBe('sin')
    }
    samples.sort((a, b) => a - b)
    const p95 = samples[Math.ceil(samples.length * 0.95) - 1]
    console.log(
      'MVPA_DIAGNOSTIC',
      invalid ? 'typo' : 'valid',
      samples.length,
      'P50',
      samples[99].toFixed(3),
      'P95',
      p95.toFixed(3),
      'ms',
    )
    expect(p95).toBeLessThanOrEqual(80)
  }
})
it('过滤会引入新错误的候选，保留原文', () => {
  const source = src('x*/)')
  const result = parse(source)
  expect(result).toMatchObject({ ok: false, diagnostic: { choices: [] } })
  expect(source.text).toBe('x*/)')
})
it.each(['\\log_{10}(100)', '\\log10(100)', '\\operatorname{log10}(100)'])(
  'LaTeX 十进对数 %s',
  (input) => {
    expect(at(scalar(input, 'latex')).values[0]).toBe(2)
  },
)
it.each(['sin()', 'cos(x,y)'])('按注册元数诊断 %s', (input) => {
  expect(analyze(scalar(input)).issues[0].message).toContain('1 个参数')
})
it('最小正双精度数经预览写回仍为相同的非零值', () => {
  const result = analyze(scalar('5e-324'))
  expect(at(scalar(toLatex(result.components[0]), 'latex')).values[0]).toBe(Number.MIN_VALUE)
})
