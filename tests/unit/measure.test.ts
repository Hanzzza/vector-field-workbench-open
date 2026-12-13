// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { expect, it } from 'vitest'
import type { MeasurePath, PlaneAxes } from '../../src/contracts'
import { analyze } from '../../src/math/binding/document'
import { compileField } from '../../src/math/evaluate/program'
import { fieldDocument } from '../../src/scene/defaults'
import { parseScene, serializeScene } from '../../src/scene/exchange'
import { planePresets } from '../../src/scene/presets'
import { measurePath } from '../../src/field/measure'
import { equilibria } from '../../src/field/equilibria'

const circle: MeasurePath = {
  kind: 'circle',
  a: [0, 0],
  b: [1, 0],
  reverse: false,
  x: 'cos(s)',
  y: 'sin(s)',
  start: 0,
  end: 2 * Math.PI,
}
const programs = (p: string, q: string) => compileField(analyze(fieldDocument(p, q, ''))).programs
function integral(curve: Partial<MeasurePath>, p: string, q: string) {
  const measured = measurePath({ ...circle, ...curve }, programs(p, q), {
    definitions: [],
    time: 1,
    values: { a: 3 },
  })
  if ('fault' in measured.result) throw Error(JSON.stringify(measured.result))
  return measured.result
}
it('integrates both oriented boundary integrals, reverses sign and keeps true weak fields', () => {
  const r = integral({}, '-y', 'x')
  expect(r.length).toBeCloseTo(2 * Math.PI, 12)
  expect(r.circulation).toBeCloseTo(2 * Math.PI, 12)
  expect(r.flux).toBe(0)
  expect(integral({ reverse: true }, 'x', 'y').flux).toBeCloseTo(-2 * Math.PI, 12)
  expect(integral({}, '-1e-15*y', '1e-15*x').circulation / 1e-15).toBeCloseTo(2 * Math.PI, 10)
  const b = integral({ kind: 'box', a: [2, 3], b: [-1, 1] }, 'x-y', 'y+x')
  expect(b.length).toBeCloseTo(10, 12)
  expect(b.circulation).toBeCloseTo(12, 12)
  expect(b.flux).toBeCloseTo(12, 12)
  const s = integral({ kind: 'segment', b: [3, 4] }, '1', '2')
  expect(s.circulation).toBeCloseTo(11, 12)
  expect(s.flux).toBeCloseTo(-2, 12)
})
it('uses automatic derivatives of custom LaTeX, local s, t and scene parameters', () => {
  const ellipse = integral({ kind: 'custom', x: 'a*cos(s)', y: '2\\sin(s)*t' }, '-y', 'x')
  expect(ellipse.circulation).toBeCloseTo(12 * Math.PI, 10)
  const cubic = integral({ kind: 'custom', x: 's', y: 's^3', start: 1, end: 0 }, '1', '2')
  expect(cubic.circulation).toBeCloseTo(-3, 11)
  expect(cubic.flux).toBeCloseTo(1, 11)
})
it('rejects malformed or out-of-scope code, poles, unresolved paths and zero lengths', () => {
  const line = (x: string) => measurePath({ ...circle, kind: 'custom', x }, programs('1', '0'))
  for (const term of ['window.open(1)', 'y', 'x', 'a+1', 's+', '\\frac{1}{s', 's'.repeat(400)]) {
    expect(line(term).result).toMatchObject({ fault: 'x' })
  }
  expect(line('1/s').result).toMatchObject({ fault: 'path' })
  expect(measurePath({ ...circle, b: [0, 0] }, programs('1', '0')).result).toMatchObject({ fault: 'range' })
  const cut = (x: string) =>
    measurePath({ ...circle, kind: 'segment' }, programs('1/(x-' + x + ')', '1')).result
  expect(cut('0')).toMatchObject({ fault: 'field' })
  expect(cut('0.5')).toMatchObject({ fault: 'field' })
  expect(cut('0.243867')).toMatchObject({ fault: 'resolution' })
})
it('integrates a regular contour even if it surrounds a singularity', () => {
  const phi = integral({}, '-y/(x^2+y^2)', 'x/(x^2+y^2)')
  expect(phi.circulation).toBeCloseTo(2 * Math.PI, 12)
})
it('round-trips measurement overlays without changing legacy documents or accepting unchecked data', () => {
  const preset = planePresets[0]
  const doc = serializeScene({
    ...preset,
    settings: { ...preset.settings, measure: circle, equilibria: true },
  })
  expect(parseScene(doc).settings).toMatchObject({ measure: circle, equilibria: true })
  expect(parseScene(serializeScene(preset)).settings.measure).toBeUndefined()
  expect(() => parseScene(doc.replace('circle', 'anything'))).toThrow(/measure/)
})
const bounds: PlaneAxes = [
  { min: -1, max: 1, count: 17 },
  { min: -1, max: 1, count: 17 },
]
it.each([
  ['-y', 'x', 'center'],
  ['x', '-y', 'saddle'],
  ['x', 'y', 'source'],
  ['-x', '-y', 'sink'],
  ['-x-y', 'x-y', 'spiralSink'],
  ['x-y', 'x+y', 'spiralSource'],
])('recovers and classifies (%s,%s) as %s', (p, q, kind) => {
  const roots = equilibria(programs(p, q), undefined, bounds)
  expect(roots).toHaveLength(1)
  expect(roots[0].type).toBe(kind)
  expect(Math.hypot(...roots[0].p)).toBeLessThan(1e-12)
})
it('does not identify lines of zeros, poles, or unresolved degenerate points as nodes', () => {
  for (const p of ['1/x', '0', 'x^3']) expect(equilibria(programs(p, 'y'), undefined, bounds)).toHaveLength(0)
})
