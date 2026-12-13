import { initialDraft } from '../../src/app/history'
import { analyze } from '../../src/math/binding/document'
import { compileField } from '../../src/math/evaluate/program'
import { probe } from '../../src/field/probe'
import type { Dialect, FieldDocument } from '../../src/contracts'

export const src = (text: string, dialect: Dialect = 'text') => ({ text, dialect })
export const scalar = (text: string, dialect: Dialect = 'text'): FieldDocument => ({
  ...initialDraft,
  P: src(text, dialect),
})
export const vector = (text: string, dialect: Dialect = 'text'): FieldDocument => ({
  ...initialDraft,
  mode: 'vector',
  vector: src(text, dialect),
})
export function at(
  doc: FieldDocument,
  point: readonly [number, number] = [1, 2],
  values: Record<string, number> = {},
  time = 0,
) {
  const analysis = analyze(doc)
  if (analysis.issues.length) throw new Error(JSON.stringify(analysis.issues))
  const { programs, definitions } = compileField(analysis)
  return probe(programs, point, { definitions, time, values })
}
export function benchmarkSource(index: number, invalid: boolean) {
  const block = 'sin(x)*cos(y)+sqrt(1+x^2)+'
  const tail = (invalid ? 'sni' : 'sin') + '(x)+' + String(index % 100).padStart(2, '0')
  let text = block.repeat(Math.floor((512 - tail.length) / block.length))
  const n = 512 - tail.length - text.length
  if (n >= 2) text += '1'.repeat(n - 1) + '+'
  else text += ' '.repeat(n)
  return text + tail
}
