// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import type { FlowConfig, FlowGeometry, PlaneAxes, SampleRequest, XY } from '../contracts'
import { periodicCells, periodicLines, type PeriodicCells } from './periodic-cells'
import { exactVelocity } from './velocity'
import { estimateM, legendSamples, referenceUnit, sampleArrows, spacing } from './density'
import { sampleLines } from './line-density'
import { integrate, type VectorAt } from './streamline'

export function flowGeometry(
  req: SampleRequest,
  place = sampleLines,
  resident?: ReturnType<typeof exactVelocity>,
): FlowGeometry | undefined {
  const c = req.flow
  if (!c || (c.mode === 'grid' && !c.seeds.length) || req.axes.length !== 2) return
  const axes = req.axes

  function evaluator(time: number): VectorAt {
    const env = {
      definitions: req.environment?.definitions ?? [],
      values: req.environment?.values ?? {},
      time,
    }
    const run =
        resident && c?.mode !== 'grid'
          ? resident
          : exactVelocity(req.programs, { ...env, model: req.environment?.model }),
      out = new Float64Array(3),
      v: [number, number] = [0, 0]
    return (p) => {
      if (run(p[0], p[1], 0, out)) {
        v[0] = out[0]
        v[1] = out[1]
      } else v[0] = v[1] = NaN
      return v
    }
  }
  return planeFlow(
    axes,
    c,
    evaluator,
    req.environment?.time ?? 0,
    req.frozenM,
    req.visibleAxes,
    place,
    periodicCells(req),
  )
}
export function planeFlow(
  axes: PlaneAxes,
  c: FlowConfig,
  evaluator: (t: number) => VectorAt,
  time: number,
  frozenM?: number | null,
  visibleAxes?: PlaneAxes,
  place = sampleLines,
  periodic?: PeriodicCells,
) {
  if (c.mode === 'densityA' && c.densityFactor && c.densityFactor !== 1) {
    const scale = 1 / Math.sqrt(c.densityFactor)
    const spacing = (base: number) => Math.max(10, Math.min(96, base * scale))
    c = { ...c, dmin: spacing(c.dmin), dmax: spacing(c.dmax) }
  }
  const unit = referenceUnit(axes, c)
  const base: FlowGeometry = {
    mode: c.mode,
    referenceUnit: unit,
    arrowLength: Math.max(10, 0.75 * c.dmin) * unit,
    arrows: [],
    lines: [],
    M: null,
    attempts: 0,
    capped: false,
    legendSpacing: [],
  }
  if (c.mode === 'grid') {
    base.times = [...new Set(c.seeds.map((s) => s.time))]
    base.lines = c.seeds.map((s) => {
      return integrate(evaluator(s.time), axes, [s.x, s.y])
    })
    return base
  }
  base.times = [time]
  const at = evaluator(base.times[0])
  // A grid with an integer number of periods between samples can alias a vector field to zero.
  const reference: PlaneAxes = periodic
    ? [
        { min: periodic.x, max: periodic.x + periodic.w, count: 33 },
        { min: periodic.y, max: periodic.y + periodic.h, count: 33 },
      ]
    : (visibleAxes ?? axes)
  const M = estimateM(reference, at, c.lockedM ?? frozenM ?? null)
  if (M === null) return base
  base.M = M
  if (c.mode === 'densityA') base.legendSamples = legendSamples(c)
  base.legendSpacing = [0.05, 0.5, 1].map((u) => spacing(M * u, M, c))
  const sheet = periodic && periodicLines(axes, at, c, M, periodic)
  return {
    ...base,
    ...(sheet ?? (c.mode === 'densityA' ? sampleArrows(axes, at, c, M) : place(axes, at, c, M, visibleAxes))),
  }
}
