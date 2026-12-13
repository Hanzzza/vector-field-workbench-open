import type { Diagnostic, EditorId, FieldDocument, Node, Source, Span, Suggestion } from '../../contracts'
import { definitionRow } from '../language/dialect'
import { parse } from '../language/parse'
import { reserved } from '../language/functions'
import { splitVector } from '../language/vector'
import { toText } from '../language/text'

export type InputId = EditorId
export interface Issue extends Diagnostic {
  field: InputId
}
export interface Definition {
  name: string
  span: Span
  node: Node
  line: number
}
export interface Analysis {
  coordinates?: FieldDocument['coordinates']
  polar?: boolean
  potential?: Node
  previews: Partial<Record<'P' | 'Q' | 'R', Node>>
  components: Node[]
  allDefinitions: Definition[]
  definitions: Definition[]
  parameters: string[]
  timed: boolean
  issues: Issue[]
  dimension: 2 | 3
  hints: Partial<Record<InputId, Suggestion[]>>
}
export function walk(node: Node, visit: (n: Node) => void) {
  const todo = [node]
  while (todo.length) {
    const current = todo.pop()!
    visit(current)
    if (current.kind === 'binary') todo.push(current.right, current.left)
    else if (current.kind === 'negate' || current.kind === 'call') todo.push(current.child)
  }
}
export function parameterName(name: string) {
  return /^[a-zA-Z][a-zA-Z0-9_]*$/.test(name) && !reserved.has(name)
}
export function patchSource(doc: FieldDocument, field: InputId, fix: Suggestion): FieldDocument {
  const source = doc[field]
  return {
    ...doc,
    [field]: {
      ...source,
      text: source.text.slice(0, fix.start) + fix.insert + source.text.slice(fix.end),
    },
    declared:
      fix.declare && !doc.declared.includes(fix.declare) ? [...doc.declared, fix.declare] : doc.declared,
  }
}
function inspect(doc: FieldDocument): Analysis {
  const result: Analysis = {
    coordinates: doc.coordinates,
    polar: doc.coordinates === 'polar',
    previews: {},
    components: [],
    allDefinitions: [],
    definitions: [],
    parameters: [],
    timed: false,
    issues: [],
    dimension: doc.lock === '3d' || (doc.mode === 'components' && doc.lock !== '2d') ? 3 : 2,
    hints: {},
  }
  const { issues } = result
  const spatialChart = doc.coordinates === 'spherical' || doc.coordinates === 'cylindrical'
  const chartNames =
    result.polar || spatialChart ? ['r', 'theta', ...(doc.coordinates === 'spherical' ? ['phi'] : [])] : []
  if (
    (result.polar && doc.lock === '3d') ||
    (spatialChart && doc.lock === '2d') ||
    doc.declared.some((n) => chartNames.includes(n))
  )
    issues.push({
      field: 'definitions',
      start: 0,
      end: 0,
      code: 'binding',
      message: '坐标系与维度或参数声明冲突。保留坐标：' + chartNames.join('、'),
    })
  const rows = new Map<string, { offset: number; text: string; line: number; span: Span }>()
  const known = new Set(doc.declared),
    bindings = new Map(doc.declared.map((name) => [name, 'declared']))
  let offset = 0,
    line = 0,
    count = 0,
    nodes = 0
  if (doc.definitions.text.length > 16384) {
    issues.push({
      field: 'definitions',
      start: 16384,
      end: doc.definitions.text.length,
      code: 'limit',
      message: '定义区超过 16384 个 UTF-16 单元。',
    })
    return result
  }
  for (const text of doc.definitions.text.split('\n')) {
    const start = offset
    offset += text.length + 1
    line++
    if (!text.trim()) continue
    const match = /^(\s*)([A-Za-z][A-Za-z0-9_]*)(\s*=\s*)(.*)$/.exec(text)
    const name = match?.[2],
      span = {
        start: start + (match?.[1].length ?? 0),
        end: start + (match ? match[1].length + match[2].length : text.length),
      }
    const issue = (message: string, code: Diagnostic['code'] = 'binding') =>
      issues.push({ ...span, field: 'definitions', code, message: '第 ' + line + ' 行 · ' + message })
    if (++count > 32) {
      issue('定义最多 32 个。', 'limit')
      break
    }
    if (!match || !name) {
      issue('请使用 name = 标量表达式。')
      continue
    }
    if (reserved.has(name) || chartNames.includes(name)) {
      issue('「' + name + '」是保留名，请重命名。')
      continue
    }
    if (rows.has(name)) {
      issue('「' + name + '」与第 ' + rows.get(name)!.line + ' 行重名，请重命名其中一项。')
      continue
    }
    if (known.has(name) || doc.autoParameters.includes(name)) {
      issue('「' + name + '」已绑定滑块，请重命名定义或先解除滑块绑定。')
      continue
    }
    rows.set(name, { span, offset: start + text.length - match[4].length, text: match[4], line })
    bindings.set(name, 'definition:' + match[4])
    known.add(name)
  }
  // Only names visible in a candidate affect its memory. Include definitions
  // behind those names so changing a transitive dependency invalidates a choice.
  for (const name of rows.keys()) {
    const closure = new Set<string>(),
      todo = [name]
    while (todo.length) {
      const n = todo.pop()!
      if (closure.has(n)) continue
      closure.add(n)
      const row = rows.get(n)
      if (row)
        for (const match of row.text.matchAll(/[A-Za-z][A-Za-z0-9_]*/g)) {
          if (known.has(match[0])) todo.push(match[0])
        }
    }
    bindings.set(name, JSON.stringify([...closure].sort().map((n) => [n, rows.get(n)?.text ?? 'declared'])))
  }
  function scalar(field: InputId, source: Source, start: number, role: string): Node | undefined {
    const p = parse(source, {
      known,
      bindings,
      polar: result.polar,
      coordinates: doc.coordinates,
      dimension: result.dimension,
      offset: start,
      role,
    })
    if (!p.ok) {
      issues.push(...[p.diagnostic, ...(p.others ?? [])].map((d) => ({ ...d, field })))
      return
    }
    const node = p.node
    walk(node, () => nodes++)
    if (p.hints?.length) result.hints[field] = [...(result.hints[field] ?? []), ...p.hints].slice(0, 3)
    return node
  }
  if (doc.kind === 'potential') {
    result.dimension = doc.lock === '2d' || result.polar ? 2 : 3
    result.potential = scalar('potential', doc.potential, 0, 'potential')
    if (result.potential) result.components.push(result.potential)
  } else if (doc.mode === 'vector') {
    if (doc.vector.text.length > 8192)
      issues.push({
        field: 'vector',
        start: 8192,
        end: doc.vector.text.length,
        code: 'limit',
        message: '整式超过 8192 个 UTF-16 单元。',
      })
    else {
      const split = splitVector(doc.vector, doc.coordinates)
      if ('diagnostic' in split) issues.push({ ...split.diagnostic, field: 'vector' })
      else {
        result.dimension = split.dimension
        if ((doc.lock === '2d' && split.dimension === 3) || (doc.lock === '3d' && split.dimension === 2))
          issues.push({
            field: 'vector',
            start: 0,
            end: doc.vector.text.length,
            code: 'dimension',
            message: '向量分量数与锁定维度不一致。',
          })
        split.parts.forEach((p, i) => {
          const n = scalar('vector', { ...doc.vector, text: p.text }, p.offset, 'vector:' + 'PQR'[i])
          if (n) result.components.push(n)
        })
      }
    }
  } else {
    if (doc.lock === '2d' && doc.R.text.trim())
      issues.push({
        field: 'R',
        start: 0,
        end: doc.R.text.length,
        code: 'dimension',
        message: '锁定二维时请清空 R，或切换到三维。',
      })
    const fields = doc.R.text.trim() && doc.lock !== '2d' ? (['P', 'Q', 'R'] as const) : (['P', 'Q'] as const)
    for (const key of fields) {
      const n = scalar(key, doc[key], 0, key)
      if (n) {
        result.previews[key] = n
        result.components.push(n)
      }
    }
  }
  const definitions = new Map<string, Definition>()
  for (const [name, row] of rows) {
    const node = scalar(
      'definitions',
      definitionRow(doc.definitions, row.text),
      row.offset,
      'definition:' + name,
    )
    if (node) definitions.set(name, { name, node, line: row.line, span: row.span })
  }
  if (nodes > 2048) {
    const field = doc.kind === 'potential' ? 'potential' : doc.mode === 'vector' ? 'vector' : 'P'
    issues.push({
      field,
      start: 0,
      end: doc[field].text.length,
      code: 'limit',
      message: '分量与定义共享的 AST 超过 2048 个节点。',
    })
    return result
  }
  const visited = new Set<string>(),
    active: string[] = [],
    ordered: Definition[] = []
  const references = (node: Node) => {
    const names = new Set<string>()
    walk(node, (n) => {
      if (n.kind === 'symbol') names.add(n.name)
    })
    return names
  }
  function sort(name: string) {
    const def = definitions.get(name)
    if (!def || visited.has(name)) return
    const idx = active.indexOf(name)
    if (idx !== -1) {
      const cycle = [...active.slice(idx), name]
      issues.push({
        ...def.span,
        field: 'definitions',
        code: 'cycle',
        message:
          '循环引用 ' +
          cycle.join(' → ') +
          '（行 ' +
          cycle.map((k) => definitions.get(k)!.line).join(' → ') +
          '）。',
      })
      return
    }
    active.push(name)
    for (const ref of references(def.node)) sort(ref)
    active.pop()
    visited.add(name)
    ordered.push(def)
  }
  for (const name of definitions.keys()) sort(name)
  const required = new Set<string>()
  for (const node of result.components) for (const name of references(node)) required.add(name)
  for (const def of ordered.slice().reverse()) {
    if (required.has(def.name)) for (const ref of references(def.node)) required.add(ref)
  }
  result.allDefinitions = ordered
  result.definitions = ordered.filter((d) => required.has(d.name))
  if ((doc.kind === 'potential' || doc.mode === 'components') && doc.lock !== '2d') {
    let usesZ = false
    for (const node of [...result.components, ...result.definitions.map((d) => d.node)])
      walk(node, (n) => {
        if (n.kind === 'axis' && n.axis === 2) usesZ = true
      })
    result.dimension =
      spatialChart || doc.lock === '3d' || usesZ || (doc.kind !== 'potential' && doc.R.text.trim()) ? 3 : 2
    if (doc.kind !== 'potential' && result.dimension === 3 && !doc.R.text.trim())
      result.components.push({ kind: 'number', value: 0, span: { start: 0, end: 0 } })
  }
  if (spatialChart && result.dimension !== 3)
    issues.push({
      field: 'vector',
      start: 0,
      end: doc.vector.text.length,
      code: 'dimension',
      message: '柱坐标与球坐标需要三个物理分量。',
    })
  if (result.polar && result.dimension === 3)
    issues.push({
      field: doc.kind === 'potential' ? 'potential' : doc.mode === 'vector' ? 'vector' : 'R',
      start: 0,
      end: 0,
      code: 'dimension',
      message: '极坐标适配器仅支持二维。',
    })
  result.parameters = [...required].filter((n) => n !== 't' && !rows.has(n)).sort()
  result.timed = required.has('t')
  return result
}
const cache = new WeakMap<FieldDocument, Analysis>()
export function analyze(doc: FieldDocument): Analysis {
  const existing = cache.get(doc)
  if (existing) return existing
  const result = inspect(doc)
  // A trial edit is checked against the complete document, including symbol bindings.
  for (const issue of result.issues) {
    if (!issue.choices?.length) continue
    const others = result.issues.filter((i) => i !== issue)
    const choices = issue.choices
      .filter((fix) => {
        const trial = inspect(patchSource(doc, issue.field, fix))
        const remaining = others.slice()
        return trial.issues.every((i) => {
          const idx = remaining.findIndex(
            (old) => old.field === i.field && old.code === i.code && old.message === i.message,
          )
          if (idx < 0) return false
          remaining.splice(idx, 1)
          return true
        })
      })
      .slice(0, 3)
    issue.choices = choices
    issue.fix = choices[0]
  }
  cache.set(doc, result)
  return result
}
export function switched(doc: FieldDocument): Partial<FieldDocument> | undefined {
  const analysis = analyze(doc)
  if (analysis.issues.length) return
  let changes: Partial<FieldDocument>
  if (doc.mode === 'components') {
    const sources =
      analysis.dimension === 3
        ? [doc.P, doc.Q, doc.R.text.trim() ? doc.R : { ...doc.P, text: '0' }]
        : [doc.P, doc.Q]
    const dialect = sources.every((s) => s.dialect === doc.P.dialect) ? doc.P.dialect : 'text'
    const parts = sources.map((source, i) =>
      source.dialect === dialect ? source.text : toText(analysis.components[i]),
    )
    changes = { mode: 'vector', vector: { text: '(' + parts.join(', ') + ')', dialect } }
  } else {
    const vector = splitVector(doc.vector, doc.coordinates)
    if ('diagnostic' in vector) return
    const [P, Q, R] = vector.parts.map((part) => ({ text: part.text.trim(), dialect: doc.vector.dialect }))
    changes = { mode: 'components', P, Q, R: R ?? { text: '', dialect: P.dialect } }
  }
  return inspect({ ...doc, ...changes }).issues.length ? undefined : changes
}
