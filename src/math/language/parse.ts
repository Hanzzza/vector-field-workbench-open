import type { Binary, Diagnostic, Node, Parsed, Source, Span, Suggestion } from '../../contracts'
import { aliases, functions } from './functions'

export interface ParseOptions {
  polar?: boolean
  coordinates?: import('../../contracts').Chart
  known?: ReadonlySet<string>
  dimension?: 2 | 3
  offset?: number
  role?: string
  bindings?: ReadonlyMap<string, string>
}
interface Token extends Span {
  value: string
  raw: string
}
class Failure extends Error {
  constructor(readonly diagnostic: Diagnostic) {
    super(diagnostic.message)
  }
}
function fail(
  at: Span,
  message: string,
  code: Diagnostic['code'] = 'syntax',
  choices: Suggestion[] = [],
  memoryKey?: string,
): never {
  throw new Failure({ start: at.start, end: at.end, message, code, choices, memoryKey })
}
function replace(at: Span, insert: string, label: string, declare?: string): Suggestion {
  return { start: at.start, end: at.end, insert, label, declare }
}
function lex(source: Source, offset: number) {
  const tokens: Token[] = []
  const pattern =
    /\s+|\\log(?:_\{10\}|10)(?![a-zA-Z0-9])|\\operatorname\{[a-zA-Z][a-zA-Z0-9]*\}|\\[a-zA-Z]+|\\[,!; ]|\.[*/^]|(?:\d+(?:\.(?![*/^])\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[a-zA-Z][a-zA-Z0-9_]*|./gsuy
  for (const match of source.text.matchAll(pattern)) {
    const raw = match[0],
      start = offset + match.index!,
      end = start + raw.length
    if (!raw.trim()) continue
    let value = raw
    if (raw.startsWith('\\')) {
      if (source.dialect !== 'latex') fail({ start, end }, 'LaTeX 命令需要切换输入格式。', 'unsupported')
      if (['\\left', '\\right', '\\,', '\\!', '\\;', '\\ '].includes(raw)) continue
      const special: Record<string, string> = {
        '\\cdot': '*',
        '\\times': '*',
        '\\lvert': '|',
        '\\rvert': 'closeBar',
        '\\vert': '|',
        '\\frac': 'fraction',
      }
      value =
        (raw === '\\log_{10}' || raw === '\\log10' ? 'log10' : special[raw]) ??
        (raw.startsWith('\\operatorname{') ? raw.slice(14, -1) : raw.slice(1))
    } else if (/^\.[*/^]$/.test(raw)) value = raw.slice(1)
    if (value === '−') value = '-'
    if (value === 'θ') value = 'theta'
    if (value === 'φ' || value === 'ϕ') value = 'phi'
    if (
      !/^(?:[A-Za-z][A-Za-z0-9_]*|(?:\d|\.\d).*|[-+*/^(),|{}])$/.test(value) ||
      (source.dialect === 'text' && /[{}]/.test(value))
    )
      fail({ start, end }, '不支持符号「' + raw + '」。', 'unsupported')
    tokens.push({ start, end, value, raw })
    if (tokens.length > 2048) fail({ start, end }, '表达式超过 2048 个记号。', 'limit')
  }
  const end = offset + source.text.length
  tokens.push({ start: end, end, value: '', raw: '' })
  return tokens
}
function near(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  if (a.length === b.length)
    return (
      a.slice(i + 1) === b.slice(i + 1) ||
      (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
    )
  return a.length < b.length ? a.slice(i) === b.slice(i + 1) : a.slice(i + 1) === b.slice(i)
}
class Parser {
  private pos = 0
  private depth = 0
  private bars = 0
  private context: string[] = []
  readonly hints: Suggestion[] = []
  constructor(
    private tokens: Token[],
    private source: Source,
    private options: ParseOptions,
  ) {}
  private get next() {
    return this.tokens[this.pos]
  }
  private take() {
    return this.tokens[this.pos++]
  }
  parse() {
    const root = this.expr(0)
    if (this.next.value) fail(this.next, '这里需要运算符或表达式结尾。')
    return root
  }
  private inside(label: string, min: number) {
    this.context.push(label)
    const node = this.expr(min)
    this.context.pop()
    return node
  }
  private ambiguous(t: Token, rule: string, message: string, choices: Suggestion[]): never {
    const related = [
      ...new Set([
        t.value,
        ...t.value,
        ...[...(this.options.known ?? [])].filter((n) => t.value.includes(n)),
      ]),
    ]
      .sort()
      .map((name) => [
        name,
        this.options.bindings?.get(name) ?? (this.options.known?.has(name) ? 'declared' : 'implicit'),
      ])
    const key = JSON.stringify([
      2,
      this.source.dialect,
      rule,
      t.raw,
      this.options.coordinates && this.options.coordinates !== 'cartesian'
        ? this.options.coordinates + ':' + this.options.role
        : this.options.role,
      ...this.context,
      related,
    ])
    fail(t, message, 'ambiguous', choices, key)
  }
  private group(open: Token, role = open.value, fnName?: string) {
    const bar = open.value === '|',
      close = bar ? '|' : open.value === '{' ? '}' : ')'
    const arity = fnName ? functions.get(fnName)!.arity : undefined
    if (arity && this.next.value === close)
      fail(this.next, '函数 ' + fnName + ' 需要 ' + arity + ' 个参数，参数不能为空。')
    if (bar) this.bars++
    const child = this.inside(role, 0)
    if (bar) this.bars--
    const tail = this.next
    if (arity && tail.value === ',') fail(tail, '函数 ' + fnName + ' 只接收 ' + arity + ' 个参数。')
    if (tail.value !== close && !(bar && tail.value === 'closeBar')) {
      const at = { start: tail.start, end: tail.start }
      fail(at, '缺少与起始定界符配对的 ' + close, 'syntax', [replace(at, close, '补全 ' + close)])
    }
    this.take()
    const span = { start: open.start, end: tail.end }
    return bar ? { kind: 'call' as const, name: 'abs', child, span } : { ...child, span }
  }
  private fracGroup() {
    if (this.next.value !== '{') fail(this.next, '分子、分母均需要花括号。')
    return this.group(this.take())
  }
  private atom(): Node {
    const t = this.next,
      { start, end, value } = t,
      span = { start, end }
    if (!value) {
      const prev = this.tokens[this.pos - 1]
      fail(
        span,
        '这里缺少操作数。',
        'syntax',
        prev && /^[+*/^-]$/.test(prev.value) ? [replace(prev, '', '删除末尾运算符')] : [],
      )
    }
    this.take()
    if (['(', '{', '|'].includes(value)) return this.group(t)
    if (value === '-' || value === '+') {
      const child = this.inside('unary', 3)
      return value === '-' ? { kind: 'negate', child, span: { start, end: child.span.end } } : child
    }
    // MathLive emits compact TeX for single digits (\frac12 and \sqrt2).
    // Consume only unambiguous tokens. Keep original spans for diagnostics.
    if (value === 'fraction' && t.raw === '\\frac') {
      if (/^\d{2}$/.test(this.next.value)) {
        const pair = this.take()
        const middle = pair.start + 1
        return {
          kind: 'binary', op: '/', span: {start, end: pair.end},
          left: {kind:'number', value:Number(pair.value[0]), span:{start:pair.start,end:middle}},
          right: {kind:'number', value:Number(pair.value[1]), span:{start:middle,end:pair.end}},
        }
      }
      const left = this.fracGroup(),
        right = this.fracGroup()
      return { kind: 'binary', op: '/', left, right, span: { start, end: right.span.end } }
    }
    if (t.raw === '\\sqrt' && /^\d$/.test(this.next.value)) {
      const digit = this.take()
      return { kind: 'call', name:'sqrt', child: {
        kind:'number', value:Number(digit.value), span: {start:digit.start, end:digit.end},
      }, span: {start, end:digit.end} }
    }
    if (/^[\d.]/.test(value)) {
      if (!Number.isFinite(Number(value))) fail(t, '数值字面量超出双精度范围。')
      return { kind: 'number', value: Number(value), span }
    }
    if (!/^[A-Za-z]/.test(value)) fail(t, '此处需要一个操作数。')
    if (t.raw.startsWith('\\') && ['x', 'y', 'z', 'e'].includes(value))
      fail(t, '未知 LaTeX 命令「' + t.raw + '」。', 'unsupported')
    if (value === 'pi' || value === 'e') return { kind: 'constant', name: value, span }
    const chart = this.options.coordinates
    if (chart === 'spherical' || chart === 'cylindrical') {
      const axis = (axis: 0 | 1 | 2, label?: 'r' | 'theta' | 'phi'): Node => ({
        kind: 'axis',
        axis,
        label,
        span,
      })
      const radius = axis(0, 'r'),
        theta = axis(1, 'theta'),
        phi = axis(2, 'phi')
      if (value === 'r') return radius
      if (value === 'theta') return theta
      if (chart === 'spherical' && value === 'phi') return phi
      const trig = (name: string, child: Node): Node => ({ kind: 'call', name, child, span })
      const product = (left: Node, right: Node): Node => ({ kind: 'binary', op: '*', left, right, span })
      if (value === 'z') return chart === 'spherical' ? product(radius, trig('cos', theta)) : axis(2)
      if (value === 'x' || value === 'y') {
        const horizontal = chart === 'spherical' ? product(radius, trig('sin', theta)) : radius
        return product(horizontal, trig(value === 'x' ? 'cos' : 'sin', chart === 'spherical' ? phi : theta))
      }
    }
    if (this.options.polar && (value === 'r' || value === 'theta'))
      return { kind: 'axis', axis: value === 'r' ? 0 : 1, label: value, span }
    if (['x', 'y', 'z'].includes(value)) {
      if (this.options.polar) {
        if (value === 'z') fail(t, '极坐标使用平面位置 r 与 theta。', 'dimension')
        const radius: Node = { kind: 'axis', axis: 0, label: 'r', span },
          angle: Node = { kind: 'axis', axis: 1, label: 'theta', span }
        return {
          kind: 'binary',
          op: '*',
          left: radius,
          right: { kind: 'call', name: value === 'x' ? 'cos' : 'sin', child: angle, span },
          span,
        }
      }
      if (value === 'z' && this.options.dimension !== 3)
        fail(t, '当前锁定二维，z 是第三个坐标。可改用平面坐标，或在整式中保留三个分量。', 'dimension', [
          replace(t, 'x', '使用坐标 x'),
          replace(t, 'y', '使用坐标 y'),
        ])
      return { kind: 'axis', axis: 'xyz'.indexOf(value) as 0 | 1 | 2, span }
    }
    const name = aliases.get(value) ?? value
    if (functions.has(name)) {
      if (!['(', '{'].includes(this.next.value)) fail(t, '函数 ' + name + ' 需要一个带括号的参数。')
      const child = this.group(this.take(), 'argument:' + name, name)
      return { kind: 'call', name, child, span: { start, end: child.span.end } }
    }
    if (!t.raw.startsWith('\\') && (this.options.known?.has(value) || /^[a-zA-Z]$/.test(value)))
      return { kind: 'symbol', name: value, span }
    if (t.raw.startsWith('\\') || this.next.value === '(') {
      const choices = [...functions.keys()]
        .filter((fn) => near(value, fn))
        .slice(0, 3)
        .map((fn) => replace(t, (t.raw.startsWith('\\') ? '\\' : '') + fn, '改为 ' + fn))
      fail(
        t,
        '未知函数「' + t.raw + '」。' + (choices.length ? '是否拼错了函数名？' : ''),
        'unsupported',
        choices,
      )
    }
    const fn = [...functions.keys()]
      .sort((a, b) => b.length - a.length)
      .find((f) => value.startsWith(f) && /^[a-zA-Z]$/.test(value.slice(f.length)))
    const declaration = replace(t, value, '声明参数 ' + value, value)
    if (fn)
      this.ambiguous(t, 'function-boundary', '请确认函数名与参数的边界。', [
        replace(
          t,
          (this.source.dialect === 'latex' ? '\\' : '') + fn + '(' + value.slice(fn.length) + ')',
          '解释为 ' + fn + '(' + value.slice(fn.length) + ')',
        ),
        declaration,
      ])
    if (/^[a-zA-Z]{2,3}$/.test(value))
      this.ambiguous(t, 'product', '请选择乘积或同名参数。', [
        replace(
          t,
          [...value].join(this.source.dialect === 'latex' ? '\\cdot ' : '*'),
          '解释为 ' + [...value].join(' × '),
        ),
        declaration,
      ])
    fail(t, '多字母标量「' + value + '」需要显式声明或定义。', 'binding', [declaration])
  }
  private expr(min: number): Node {
    if (++this.depth > 64) fail(this.next, '表达式嵌套超过 64 层。', 'limit')
    let left = this.atom()
    const levels = new Map<string, number>([
      ['+', 1],
      ['-', 1],
      ['*', 2],
      ['/', 2],
      ['^', 4],
    ])
    while (true) {
      const t = this.next
      const implicit =
        t.value !== 'closeBar' &&
        (/^[a-zA-Z]/.test(t.value) || t.value === '(' || (t.value === '|' && !this.bars))
      const precedence = implicit ? 2 : levels.get(t.value)
      if (precedence === undefined || precedence < min) break
      const op = implicit ? '*' : (this.take().value as Binary)
      if (implicit && this.hints.length < 3)
        this.hints.push(
          replace(
            { start: t.start, end: t.start },
            this.source.dialect === 'latex' ? '\\cdot ' : '*',
            '显示乘号',
          ),
        )
      if (!implicit && ['*', '/', '^'].includes(this.next.value)) {
        const conflict = { start: t.start, end: this.next.end }
        fail(
          conflict,
          '两个运算符冲突，请选用其中一个。',
          'syntax',
          [...new Set([op, this.next.value])].map((s) => replace(conflict, s, '保留 ' + s)),
        )
      }
      if (op === '^' && this.source.dialect === 'latex' && /^\d{2,}$/.test(this.next.value)) {
        const n = this.next
        this.ambiguous(n, 'superscript', 'LaTeX 裸上标只取首个字符，请明确分组。', [
          replace(n, '{' + n.value + '}', '整个数作为指数'),
          replace(n, '{' + n.value[0] + '}\\cdot ' + n.value.slice(1), '仅首位作为指数'),
        ])
      }
      const right = this.inside('right:' + op, op === '^' ? precedence : precedence + 1)
      left = { kind: 'binary', op, left, right, span: { start: left.span.start, end: right.span.end } }
    }
    this.depth--
    return left
  }
}
function rawParse(source: Source, options: ParseOptions): Parsed {
  const offset = options.offset ?? 0
  try {
    if (source.text.length > 8192)
      fail(
        { start: offset + 8192, end: offset + source.text.length },
        '源码超过 8192 个 UTF-16 单元。',
        'limit',
      )
    const parser = new Parser(lex(source, offset), source, options)
    return { ok: true, node: parser.parse(), hints: parser.hints }
  } catch (e) {
    if (e instanceof Failure) return { ok: false, diagnostic: e.diagnostic }
    throw e
  }
}
// Neutral operands let the diagnostic pass discover independent tokens after an
// unresolved name. Padding preserves the UTF-16 offsets of the original source.
function collect(source: Source, options: ParseOptions, first: Parsed): Diagnostic[] {
  const issues: Diagnostic[] = []
  let text = source.text,
    result = first
  const offset = options.offset ?? 0
  while (!result.ok) {
    const d = result.diagnostic
    issues.push(d)
    if (
      issues.length >= 16 ||
      d.start === d.end ||
      !['ambiguous', 'unsupported', 'binding', 'dimension'].includes(d.code)
    )
      break
    const from = d.start - offset,
      to = d.end - offset
    const atom = d.code === 'ambiguous' && d.message.includes('上标') ? '1' : 'x'
    const masked = text.slice(0, from) + atom.padEnd(to - from, ' ') + text.slice(to)
    if (masked === text) break
    text = masked
    result = rawParse({ ...source, text }, options)
  }
  return issues
}
export function parse(source: Source, options: ParseOptions = {}): Parsed {
  const result = rawParse(source, options),
    offset = options.offset ?? 0
  const issues = collect(source, options, result)
  function verified(fix: Suggestion, target?: Diagnostic) {
    const text = source.text.slice(0, fix.start - offset) + fix.insert + source.text.slice(fix.end - offset)
    const next = { ...source, text },
      scope = {
        ...options,
        known: new Set([...(options.known ?? []), ...(fix.declare ? [fix.declare] : [])]),
      }
    const trial = rawParse(next, scope)
    if (trial.ok) return true
    if (issues.length < 2) return false
    const delta = fix.insert.length - (fix.end - fix.start)
    return collect(next, scope, trial).every((d) =>
      issues.some((original) => {
        if (original === target || original.code !== d.code || original.message !== d.message) return false
        const shift = original.start >= fix.end ? delta : 0
        return d.start === original.start + shift && d.end === original.end + shift
      }),
    )
  }
  if (result.ok) return { ...result, hints: result.hints?.filter((f) => verified(f)) }
  const [diagnostic, ...others] = issues.map((d) => {
    const choices = d.choices?.filter((f) => verified(f, d)).slice(0, 3)
    return { ...d, choices, fix: choices?.[0] }
  })
  return { ok: false, diagnostic, others }
}
