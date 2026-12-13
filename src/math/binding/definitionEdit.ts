// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import type { FieldDocument, Node, Source } from '../../contracts'
import { definitionSource } from '../language/dialect'
import { analyze, parameterName, walk, type InputId } from './document'

// Target only bound symbol tokens. Parentheses can widen a node's span, and
// vector expressions and definition lines use offsets into the whole document.
function sites(doc: FieldDocument, symbol: string) {
  const analysis = analyze(doc)
  const found = new Map<InputId, Set<number>>()
  function collect(field: InputId, node: Node) {
    walk(node, (part) => {
      if (part.kind !== 'symbol' || part.name !== symbol) return
      const { start, end } = part.span
      const original = doc[field].text.slice(start, end)
      for (const token of original.matchAll(/\\[A-Za-z]+|[A-Za-z][A-Za-z_0-9]*/g)) {
        if (token[0] !== symbol) continue
        if (!found.has(field)) found.set(field, new Set())
        found.get(field)!.add(start + token.index!)
      }
    })
  }
  if (analysis.potential) collect('potential', analysis.potential)
  else if (doc.mode === 'vector') analysis.components.forEach((n) => collect('vector', n))
  else
    for (const k of ['P', 'Q', 'R'] as const) {
      const n = analysis.previews[k]
      if (n) collect(k, n)
    }
  analysis.allDefinitions.forEach((d) => collect('definitions', d.node))
  return found
}

export function definitionInUse(doc: FieldDocument, name: string) {
  return sites(doc, name).size > 0
}

// A partial rename is dangerous: any surviving old symbol might become an
// independent parameter. Report conflicts before committing the working copy.
export function definitionNameIssue(doc: FieldDocument, line: number, name: string) {
  const next = name.trim()
  const a = analyze(doc)
  const old = a.allDefinitions.find((d) => d.line === line)
  if (old && old.name === next) return
  if (!parameterName(next)) return '请输入有效的变量名，避开坐标、常量和函数名。'
  if (
    a.allDefinitions.some((d) => d.name === next) ||
    a.parameters.includes(next) ||
    doc.declared.includes(next) ||
    doc.autoParameters.includes(next) ||
    (old && sites(doc, next).size)
  ) {
    return '该名称已被使用，请换一个变量名。'
  }
  if (old && a.issues.length) return '请先修复其他公式，再重命名变量。'
}

export function removeDefinition(doc: FieldDocument, line: number) {
  const rows = doc.definitions.text.split('\n')
  rows.splice(line - 1, 1)
  return { definitions: definitionSource(rows.join('\n')) }
}

// Rename dependent equations as one undo step. Never opportunistically change
// someone else's token or turn an existing parameter into a definition.
export function editDefinition(doc: FieldDocument, line: number, name: string, value?: string) {
  const patch: Partial<Record<InputId, Source>> = {}
  const a = analyze(doc)
  const old = a.allDefinitions.find((d) => d.line === line)
  const next = name.trim()
  if (old && next !== old.name) {
    if (definitionNameIssue(doc, line, next)) return patch
    for (const [id, offsets] of sites(doc, old.name)) {
      let text = doc[id].text
      for (const i of [...offsets].sort((x, y) => y - x))
        text = text.slice(0, i) + next + text.slice(i + old.name.length)
      patch[id] = { ...doc[id], text }
    }
  }
  const text = patch.definitions?.text ?? doc.definitions.text
  const rows = text.split('\n')
  if (old) {
    const row = rows[line - 1]
    const prefix = row.slice(0, row.indexOf('=')).replace(old.name, () => next)
    rows[line - 1] = prefix + (value === undefined ? row.slice(row.indexOf('=')) : '= ' + value)
  } else {
    if (!rows[rows.length - 1].trim()) rows.pop()
    rows.push(next + ' = ' + (value ?? ''))
  }
  patch.definitions = definitionSource(rows.join('\n'))
  // Even an incomplete right-hand side retains the reference changes.
  // Source diagnostics and undo then both refer to the same document.
  return patch
}
