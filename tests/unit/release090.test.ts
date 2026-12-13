// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { it, expect } from 'vitest'
import { sequenceScale } from '../../src/field/sequence'
import { background } from '../../src/field/background'
import { seedMirrors } from '../../src/field/symmetric-seeds'
import { volumeBudget } from '../../src/field/volume-budget'
import { globalStreamlines } from '../../src/field/streamline3'
import { analyze } from '../../src/math/binding/document'
import { compileField } from '../../src/math/evaluate/program'
import { exactVelocity } from '../../src/field/velocity'
import { sample } from '../../src/field/sample'
import { volumePresets } from '../../src/scene/presets'
import { playbackRate, rates, sequenceLength } from '../../src/field/rate'
import { Tracers } from '../../src/render/advection'
import { volumeFigure } from '../../src/render/volume-figure'
import { domain } from '../../src/render/scales'
import type { XYZ } from '../../src/contracts'

const dipole = volumePresets.find((p) => p.name === '三维电偶极子')!
const { axes } = dipole.settings.volume
function field(scene = dipole) {
  const { programs, definitions, model } = compileField(analyze(scene.draft))
  const environment = { definitions, model, time: 0, values: { a: 1 } }
  const batch = sample({ id: 1, programs, axes, environment })
  const fn = exactVelocity(programs, environment)
  const v = new Float64Array(3)
  const at = ([x, y, z]: XYZ): XYZ => (fn(x, y, z, v) ? [v[0], v[1], v[2]] : [NaN, NaN, NaN])
  return { batch, at, fn }
}
it('recognises direction-reversing and direction-preserving mirrors, without presuming a symmetry', () => {
  expect(seedMirrors(axes, field().at).map((m) => m.reversing)).toEqual([true, false, false])
  expect(seedMirrors(axes, ([x, y, z]) => [x + y + 0.01, y - z, x * z])).toHaveLength(0)
})
it.each([false, true])(
  'all three reflections have matching, forward-integrated dipole anchors (optical %s)',
  (light) => {
    const { at } = field()
    const limit = volumeBudget(axes, light, 1.5)
    const lines = globalStreamlines(at, axes, limit, [], light)
    const key = (p: readonly number[]) => p.map((x) => Math.round(1e9 * x)).join(',')
    const anchors = new Set(lines.map((l) => key(l.anchor!)))
    expect(anchors.size).toBe(limit)
    const bySeed = new Map(lines.map((l) => [key(l.anchor!), l.points]))
    let maxDelta = 0
    for (const { anchor, points, magnitudes } of lines) {
      for (let axis = 0; axis < 3; axis++) {
        const target = key(anchor!.map((v, j) => (axis === j ? -v : v)))
        const opposite = bySeed.get(target)
        expect(opposite?.length).toBe(points.length)
        for (let i = 0; i < points.length; i++) {
          const p = points[i]
          const q = opposite![axis === 0 ? points.length - 1 - i : i]
          for (let j = 0; j < 3; j++)
            maxDelta = Math.max(maxDelta, Math.abs(p[j] - (axis === j ? -q[j] : q[j])))
        }
      }
      const k = points.indexOf(anchor!)
      expect(k).toBeGreaterThanOrEqual(0)
      expect(magnitudes[k]).toBeCloseTo(Math.hypot(...at(anchor!)), 9)
      if (k + 1 < points.length) {
        const direction = at(anchor!)
        expect(direction.reduce((s, v, j) => s + v * (points[k + 1][j] - anchor![j]), 0)).toBeGreaterThan(0)
      }
    }
    const total = lines.reduce((n, l) => n + l.points.length - 1, 0)
    expect(total).toBeLessThanOrEqual(light ? 96000 : 48000)
    console.log(
      'V09_MIRRORS',
      JSON.stringify({ light, lines: lines.length, segments: total, matched: 3 * lines.length, maxDelta }),
    )
    expect(maxDelta).toBeLessThan(1e-7)
  },
)
it('hides sampled zero markers for flow while keeping real grid zeros and invalid diagnostics', () => {
  const { batch } = field(volumePresets[0])
  batch.magnitudes[42] = 0
  batch.status[62] = 1
  const grid = { ...dipole.settings.style, invalid: true }
  for (const mode of ['grid', 'light', 'lines', 'particles']) {
    const data = mode === 'lines' ? { ...batch, global3: [] } : batch
    const fig = volumeFigure(
      axes,
      data,
      { ...grid, particlesOnly: mode === 'particles' },
      domain(batch.magnitudes),
      'viridis',
      mode === 'light',
    )
    expect(fig.marks.some((m) => m.index === 42)).toBe(mode === 'grid')
    expect(fig.marks.some((m) => m.invalid && m.index === 62)).toBe(true)
  }
})
it('entering the cube must not clamp every helix particle to the camera near plane', () => {
  const { batch, fn } = field(volumePresets[0])
  const cloud = new Tracers(1, axes, batch, fn, () => 0.5)
  const view = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -0.8, 1]
  cloud.setPerspectiveScale(540, view, [0, 0, 0], 2)
  cloud.positions.set([0.8, 0, -1])
  for (let i = 0; i < 30; i++) cloud.step(1 / 60, { motion: 'physical', speed: 1 })
  expect(cloud.positions[2]).toBeCloseTo(-0.5, 6)
  expect(cloud.positions[1]).toBeCloseTo(0.8 * Math.sin(0.5), 4)
})
it('frame rate is independent of duration and five earlier scene formats keep their time windows', () => {
  expect(rates).toEqual([12, 24, 30, 60])
  expect(sequenceLength(playbackRate(600, 10), 10)).toBe(600)
  expect(sequenceLength(playbackRate(600, 1.5), 1.5)).toBe(90)
  expect(playbackRate(36, 3)).toBe(12)
  expect(playbackRate(60, 2)).toBe(30)
  expect(playbackRate(96, 4)).toBe(24)
})

import { presets } from '../../src/scene/presets'
import { defaultSettings } from '../../src/scene/defaults'
import { flowGeometry } from '../../src/field/flow'
import type { PlaneAxes, SampleRequest } from '../../src/contracts'
import { periodicCells } from '../../src/field/periodic-cells'

const area = (x: number, y: number, w: number, h: number): PlaneAxes => [
  { min: x, max: x + w, count: 33 },
  { min: y, max: y + h, count: 33 },
]
function planeJob(visible: PlaneAxes, name: string, time = 0): SampleRequest {
  const { draft } = presets.find((p) => p.name === name)!
  const { programs, definitions, model } = compileField(analyze(draft))
  const [a, b] = visible,
    w = a.max - a.min,
    h = b.max - b.min
  return {
    id: 1,
    axes: area(a.min - w * 0.3, b.min - h * 0.3, w * 1.6, h * 1.6),
    visibleAxes: visible,
    flow: { ...defaultSettings().flow, mode: 'densityB', referencePixels: 1700 },
    programs,
    environment: { definitions, model, values: {}, time },
  }
}
it('wide wave views reuse only certified closed vortex families, with opposite directions and no gaps', () => {
  const input = planeJob(area(-40, -22, 80, 44), '行波涡旋', 2.5)
  const result = flowGeometry(input)!
  expect(result.tile).toMatchObject({ width: 2, height: 2, instances: 7040 })
  const { x, y } = result.tile!
  expect(x % 2).toBeCloseTo(x > 0 ? 1.5 : -0.5, 9)
  expect(y % 2).toBeCloseTo(0, 9)
  expect(result.lines.length).toBe(8)
  for (const l of result.lines) {
    expect(l.closed).toBe(true)
    const next = l.points[1]
    const [a, b] = l.points[0]
    const q = -Math.cos(Math.PI * (a - 1.5)) * Math.sin(Math.PI * b)
    expect((next[1] - b) * q).toBeGreaterThan(0)
  }
  expect(
    periodicCells({
      ...input,
      programs: [
        input.programs[0],
        [...input.programs[1], { op: 'axis', axis: 0 }, { op: '+', source: { start: 0, end: 0 } }],
      ],
    }),
  ).toBeUndefined()
  console.log(
    'V09_PERIODS',
    JSON.stringify({ count: result.tile?.instances, integrated: result.lines.length }),
  )
})

it('samples the full signed curl even when every wide-view calibration point aliases to a zero', () => {
  const axes = area(-32, -16, 64, 32)
  const request = {
    ...planeJob(axes, '行波涡旋', 2.5),
    planId: 1,
    analysisSettings: {
      source: 'curl' as const,
      heat: true,
      contours: true,
      levels: 9,
      particles: [],
    },
  }
  const scalar = background(request)!
  expect(scalar.periodic).toBe(true)
  for (const axis of scalar.axes) {
    expect(axis.count).toBe(81)
    expect(axis.max - axis.min).toBeCloseTo(2, 10)
  }
  expect(scalar.values[20 * 81 + 20]).toBeCloseTo(2 * Math.PI, 10)
  expect(scalar.values[60 * 81 + 20]).toBeCloseTo(-2 * Math.PI, 10)
  expect(scalar.lines.length).toBeGreaterThan(10)
  const scale = sequenceScale({
    request,
    mode: 'densityB',
    interval: [0, 10],
    count: 600,
    view: { axes, camera: { cx: 0, cy: 0, zoom: 1 }, fill: true, width: 1050, height: 525, dpr: 2 },
    style: defaultSettings().style,
    manualColor: null,
  })
  expect(scale.colors.scalar?.max).toBeGreaterThan(5)
  expect(scale.M).toBeGreaterThan(0.8)
})
