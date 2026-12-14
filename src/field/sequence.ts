// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { periodicCells, vortexLattice } from './periodic-cells'
import { globalStreamlines } from './streamline3'
import { referenceUnit } from './density'
import type { XY, XYZ, PlaneAxes, SequenceSpec, SequenceScale, SampleRequest } from '../contracts'
import { domain, trailSamples } from './magnitude-domain'
import { fieldEvaluator } from './calculus'
import { exactVelocity } from './velocity'
import { sample } from './sample'
import { flowGeometry } from './flow'
import { addVolume } from './volume'
import { background } from './background'
import { pathSampler } from './pathline'
import { sampleLines } from './line-density'
import { lineProgress } from './line-refinement'

import { translation } from './translation'

export function frameTime(interval: readonly [number, number], count: number, k: number) {
  return k === count - 1 ? interval[1] : interval[0] + ((interval[1] - interval[0]) * k) / (count - 1)
}
export function nearestFrame(interval: readonly [number, number], count: number, t: number) {
  return Math.max(
    0,
    Math.min(count - 1, Math.round(((t - interval[0]) / (interval[1] - interval[0])) * (count - 1))),
  )
}

/** Stratify in space and in time. Use the visible domain for colour, not the
 * overscan margins or the biased locations of accepted density arrows. */
export function sequenceScale(
  spec: SequenceSpec,
  resident?: ReturnType<typeof exactVelocity>,
): SequenceScale {
  const req = spec.request,
    axes = req.visibleAxes ?? req.axes
  const n = axes.length === 3 ? 9 : 17
  const cells = n ** axes.length
  const magnitudes = new Float64Array(7 * cells)
  let count = 0,
    valid = 0,
    lo = Infinity,
    hi = -Infinity
  const [xs, ys, zs] = axes.map((axis) =>
    Float64Array.from({ length: n }, (_, i) => axis.min + ((axis.max - axis.min) * i) / (n - 1)),
  )
  const layers = req.analysisSettings
  const source = layers && (layers.heat || layers.contours) ? layers.source : undefined
  const env = {
    ...req.environment,
    definitions: req.environment?.definitions ?? [],
    values: req.environment?.values ?? {},
    time: 0,
  }
  const run = resident ?? exactVelocity(req.programs, env),
    out = new Float64Array(3)
  const evaluator =
    source && source !== 'none' && source !== 'magnitude' ? fieldEvaluator(req.programs, env) : undefined
  const scalar = new Float64Array(evaluator && !zs ? 7 * cells : 0)
  for (let k = 0; k < 7; k++) {
    env.time = frameTime(spec.interval, 7, k)
    run.setEnvironment(env)
    evaluator?.setEnvironment(env)
    // The viewport-wide reference lattice can hit a stagnation point on
    // every row when a harmonic period divides its pitch exactly.
    const motif = periodicCells({ ...req, environment: env })
    for (let j = 0; j < cells; j++) {
      const ix = j % n, iy = Math.floor(j / n) % n
      const x = motif ? motif.x + (2 * motif.w * ix) / (n - 1) : xs[ix],
        y = motif ? motif.y + (2 * motif.h * iy) / (n - 1) : ys[iy],
        z = zs ? zs[Math.floor(j / (n * n))] : 0
      if (!run(x, y, z, out)) continue
      const m = Math.hypot(out[0], out[1], out[2])
      if (!Number.isFinite(m)) continue
      magnitudes[count++] = m
      if (!evaluator || zs) continue
      let value: number
      if (source === 'potential') {
        if (!evaluator.valueInto(x, y, 0)) continue
        value = evaluator.result.potential
      } else {
        if (!evaluator.differentialInto(x, y, 0)) continue
        value = source === 'curl' ? evaluator.result.curl[0] : evaluator.result.div
      }
      if (!Number.isFinite(value)) continue
      lo = Math.min(lo, value)
      hi = Math.max(hi, value)
      scalar[valid++] = Math.abs(value)
    }
  }
  const values = magnitudes.subarray(0, count),
    percent = domain(values, 'percentile')
  const colors = { ...(spec.manualColor ?? domain(values, spec.style.range)) }
  if (!colors.scalar && source && source !== 'none') {
    if (source === 'magnitude') colors.scalar = { source, min: colors.min, max: colors.max }
    else if (valid) {
      const strength = domain(scalar.subarray(0, valid), spec.style.range)
      colors.scalar =
        lo === hi
          ? { source, min: lo, max: lo }
          : {
              source,
              min: -strength.max,
              max: strength.max,
              ...(spec.style.range === 'percentile' && strength.min < strength.max
                ? { inner: strength.min }
                : {}),
            }
    }
  }
  // A time-dependent field can vanish at every calibration node. Keep a fixed
  // unit reference in that case rather than silently rescaling individual frames.
  const M = percent.max > 0 ? percent.max : 1,
    scale: SequenceScale = { M, colors }
  env.time = spec.interval[0]
  run.setEnvironment(env)
  if (spec.mode === 'densityB' && req.axes.length === 2 && req.flow && !periodicCells(req)) {
    const focus = req.visibleAxes ?? req.axes,
      speed = translation(req)
    const width = focus[0].max - focus[0].min,
      travel = speed * (spec.interval[1] - env.time)
    const delta = Math.abs(travel) <= 2 * width ? travel : 0
    // Seed once over the swept viewport, including its entering edge.
    const sweep = ([x, y]: PlaneAxes): PlaneAxes => [
      { ...x, min: x.min - Math.max(delta, 0), max: x.max - Math.min(delta, 0) },
      y,
    ]
    const axes = sweep(req.axes)
    const flow = {
      ...req.flow,
      referencePixels: Math.max(...axes.map((a) => a.max - a.min)) / referenceUnit(req.axes, req.flow),
    }
    const count = Math.ceil(256 * (1 + Math.abs(delta) / width))
    const seeds = sampleLines(
      axes,
      ([x, y]) => (run(x, y, 0, out) ? [out[0], out[1]] : [NaN, NaN]),
      flow,
      req.flow.lockedM ?? req.frozenM ?? M,
      sweep(focus),
      [],
      count,
    )
    scale.anchors2 = seeds.lines.map((l) => l.anchor!)
    if (delta && scale.anchors2.length) scale.drift = speed
  }
  if (spec.mode === 'global3' && req.axes.length === 3 && req.volume?.globalLines) {
    const paths = globalStreamlines(
      ([x, y, z]) => (run(x, y, z, out) ? [out[0], out[1], out[2]] : [NaN, NaN, NaN]),
      req.axes,
      req.volume.globalLines,
      [],
      req.flow?.light3,
      vortexLattice({ ...req, environment: env }),
    )
    scale.anchors3 = paths.map((l) => l.anchor!)
    // Keep the same range for the entire animation. Include both the
    // visible paths and the multitime reference lattice.
    if (req.flow?.light3 && paths.length && spec.style.range === 'percentile' && !spec.manualColor) {
      const onCurve = trailSamples(paths)
      const samples = new Float64Array(values.length + onCurve.length)
      samples.set(values)
      samples.set(onCurve, values.length)
      scale.colors = domain(samples, 'percentile')
    }
  }
  if (!scale.drift && (scale.anchors2 || scale.anchors3) && spec.count >= 24) scale.chunk = 10
  return scale
}

export function sequenceEvaluator(spec: SequenceSpec, resident?: ReturnType<typeof exactVelocity>) {
  const base = spec.request,
    env = {
      ...base.environment,
      definitions: base.environment?.definitions ?? [],
      values: base.environment?.values ?? {},
      time: 0,
    }
  const velocity = resident ?? exactVelocity(base.programs, env),
    paths = pathSampler()
  let previous = -1,
    last2: XY[] | undefined,
    last3: XYZ[] | undefined
  return (index: number, scale: SequenceScale) => {
    env.time = frameTime(spec.interval, spec.count, index)
    velocity.setEnvironment(env)
    const req: SampleRequest = {
      ...base,
      id: base.id + index,
      environment: env,
      scalarPreview: false,
      frozenM: base.frozenM ?? scale.M,
      frozenVolumeM: base.volume?.referenceM ?? scale.M,
    }
    const start = performance.now(),
      batch = sample(req, velocity, req.axes.length === 2)
    // Chunk boundaries are deterministic, regardless of worker completion order.
    const resume = previous + 1 === index && index % (scale.chunk ?? 1) !== 0
    let anchors = resume ? last2 : scale.anchors2
    if (scale.drift && scale.anchors2) {
      const dx = scale.drift * (env.time - spec.interval[0]),
        x = (req.visibleAxes ?? req.axes)[0]
      const translated = scale.anchors2.map(([a, b]): XY => [a + dx, b])
      const gap = (p: XY) => Math.max(0, x.min - p[0], p[0] - x.max)
      anchors = translated.sort((a, b) => gap(a) - gap(b))
    }
    batch.flow = flowGeometry(
      req,
      (axes, at, c, M) => sampleLines(axes, at, c, M, req.visibleAxes, anchors, 256, !!scale.drift),
      velocity,
    )
    addVolume(
      req,
      batch,
      (at, axes, n, _, luminous, lattice) =>
        globalStreamlines(at, axes, n, resume ? last3 : scale.anchors3, luminous, lattice),
      velocity,
    )
    last2 = batch.flow?.lines.map((l) => l.anchor!)
    last3 = batch.global3?.map((l) => l.anchor!)
    previous = index
    if (req.analysisSettings?.heat || req.analysisSettings?.contours) batch.background = background(req)
    batch.paths = paths(req)
    const update = batch.global3
      ? { global3: batch.global3 }
      : batch.flow?.mode === 'densityB'
        ? { flow: batch.flow }
        : undefined
    if (update) batch.refinement = lineProgress(update, 'refined', performance.now() - start, req.axes)
    return batch
  }
}
