// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { expect, it } from 'vitest'
import type { SampleRequest, SequenceSpec } from '../../src/contracts'
import { beginLinePlacement } from '../../src/field/line-refinement'
import { vortexLattice } from '../../src/field/periodic-cells'
import { sample } from '../../src/field/sample'
import { sequenceEvaluator, sequenceScale } from '../../src/field/sequence'
import { addVolume } from '../../src/field/volume'
import { analyze } from '../../src/math/binding/document'
import { compileField } from '../../src/math/evaluate/program'
import { presets } from '../../src/scene/presets'

const { draft, settings } = presets.find((p) => p.name === '行波涡旋')!
function request(time = 0, vertical = '0', q = draft.Q.text, count = 64): SampleRequest {
  const { programs, definitions, model } = compileField(
    analyze({
      ...draft,
      lock: '3d',
      R: { text: vertical, dialect: 'text' },
      Q: { ...draft.Q, text: q },
    }),
  )
  return {
    programs,
    id: 1,
    environment: { definitions, values: {}, time, model },
    axes: settings.volume.axes,
    volume: { ...settings.volume, globalLines: count },
  }
}

function lines(req: SampleRequest) {
  const batch = sample(req)
  addVolume(req, batch)
  return batch.global3!
}

it('a lifted traveling wave covers all 16 vortices with complete, correctly directed loops', () => {
  const req = request()
  const paths = lines(req)
  expect(paths).toHaveLength(64)
  const layers = new Map<string, Set<number>>()
  for (const { points, stops, magnitudes } of paths) {
    const [x, y, z] = points[0]
    const cell = Math.floor(x) + ',' + Math.floor(y)
    if (!layers.has(cell)) layers.set(cell, new Set())
    layers.get(cell)!.add(z)
    expect(stops).toEqual(['closed'])
    expect(points.at(-1)).toEqual(points[0])
    expect(points.length).toBeGreaterThan(35)
    expect(magnitudes.length).toBe(points.length)
    const psi = (x: number, y: number) => Math.sin(Math.PI * x) * Math.sin(Math.PI * y)
    expect(
      points.every(([a, b, c], i) => {
        if (c !== z || Math.abs(psi(a, b) - psi(x, y)) > 2e-6) return false
        if (!i) return true
        const [u, v] = points[i - 1]
        return (
          (a - u) * Math.sin(Math.PI * a) * Math.cos(Math.PI * b) -
            (b - v) * Math.cos(Math.PI * a) * Math.sin(Math.PI * b) >
          0
        )
      }),
    ).toBe(true)
  }
  expect(layers.size).toBe(16)
  expect([...layers.values()].every((s) => s.size === 4)).toBe(true)
})

it('progressive placement and cached playback agree at the current phase, including clipped edges', () => {
  const req = request()
  const batch = sample(req)
  const task = beginLinePlacement(req, batch)!
  const prefix = batch.global3!.slice()
  let step = task.step
  while (!step.done) step = task.advance()
  const full = lines(req)
  expect(prefix.length).toBeGreaterThan(0)
  expect(prefix.length).toBeLessThan(full.length)
  expect(prefix).toEqual(full.slice(0, prefix.length))
  expect(step.update).toEqual({ global3: full })
  const spec: SequenceSpec = {
    request: { ...req, planId: 1 },
    style: settings.style,
    mode: 'global3',
    interval: [0, 1.2],
    count: 4,
    manualColor: null,
    view: { axes: settings.axes, camera: settings.camera, fill: true, width: 800, height: 600, dpr: 1 },
  }
  const scale = sequenceScale(spec)
  const frame = sequenceEvaluator(spec)
  for (const k of [0, 1, 2, 3, 1]) {
    const paths = frame(k, scale).global3!
    expect(paths).toEqual(lines(request((1.2 * k) / 3)))
    expect(paths).toHaveLength(64)
    expect(paths.every((p) => p.stops.every((s) => s === 'closed' || s === 'boundary'))).toBe(true)
  }
})

it('vortex seeding respects partial budgets, third components and non-solenoidal fields', () => {
  for (const count of [1, 17, 55, 96]) {
    const paths = lines(request(0, '0', draft.Q.text, count))
    expect(paths).toHaveLength(count)
    expect(new Set(paths.map((l) => l.anchor!.join(','))).size).toBe(count)
  }
  expect(vortexLattice(request(0, '1e-14'))).toBeUndefined()
  expect(vortexLattice(request(0, '0', draft.Q.text.slice(1)))).toBeUndefined()
  expect(lines(request(0, '1')).some((l) => l.points.at(-1)![2] > l.points[0][2])).toBe(true)
})
