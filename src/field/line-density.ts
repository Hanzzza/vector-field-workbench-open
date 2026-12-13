// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { inViewPart } from './line-cache'
import type { FlowConfig, FlowLine, PlaneAxes, XY } from '../contracts'
import { candidates, referenceUnit, spacing } from './density'
import { distance, integrationSteps, type VectorAt } from './streamline'

import { segmentIndex } from './segment-index'

export function* linePlacement(
  axes: PlaneAxes,
  at: VectorAt,
  c: FlowConfig,
  M: number,
  focus?: PlaneAxes,
  inherited: readonly XY[] = [],
  limitLines = 256,
  fixed = false,
  previous?: readonly FlowLine[],
) {
  const segmentCap = Math.ceil((120000 * limitLines) / 256)
  const unit = referenceUnit(axes, c)
  const x0 = axes[0].min,
    y0 = axes[1].min
  const index = segmentIndex((axes[0].max - x0) / unit, (axes[1].max - y0) / unit, c.lineMax)
  const scratch: [number, number] = [0, 0]
  function magnitude(p: XY) {
    const v = at(p)
    return Math.hypot(v[0], v[1])
  }
  const radius = (p: XY) => spacing(magnitude(p), M, c)
  function occupied(p: XY, m: number, factor = 1) {
    const x = (p[0] - x0) / unit,
      y = (p[1] - y0) / unit
    return index.occupied(x, y, x, y, spacing(m, M, c), factor)
  }

  // Cache both branches by their signed step away from the seed. Each accepted
  // segment needs one actual midpoint check in addition to its two FSAL norms.
  // Clipping or closing a segment overwrites its trial radius before insertion.
  const radii = new Float64Array(8193)
  let seed: XY,
    seedStrength = 0,
    reverseClosed = false
  function excludes(a: XY, b: XY, ma: number, mb: number, step: number) {
    scratch[0] = a[0] + (b[0] - a[0]) / 2
    scratch[1] = a[1] + (b[1] - a[1]) / 2
    const m = magnitude(scratch)
    if (!Number.isFinite(m)) return true
    const r = spacing(Math.min(ma, m, mb), M, c)
    // A stream tube contracts on approach to a pole. Keep the full seed
    // exclusion and relax only the growing tip as the field strengthens.
    // This never extrapolates across a singularity or changes the RK steps.
    const neck = Math.abs(step) > 12 ? 0.4 : 0.5
    const contraction = Math.sqrt(Math.min(1, seedStrength / Math.max(ma, mb, seedStrength)))
    if (
      index.occupied(
        (a[0] - x0) / unit,
        (a[1] - y0) / unit,
        (b[0] - x0) / unit,
        (b[1] - y0) / unit,
        r,
        Math.max(0.21, neck * contraction),
      )
    )
      return true
    radii[4096 + step] = r
    if (b === seed) reverseClosed = step < 0
    return false
  }
  const lines: FlowLine[] = []
  let segments = 0,
    attempts = 0
  const area = ((axes[0].max - axes[0].min) / unit) * ((axes[1].max - axes[1].min) / unit)
  const limit = Math.min(12288, Math.max(256, Math.ceil((4 * area) / c.lineMin ** 2)))
  // More than one fully stratified pass is rarely useful once a strip
  // is saturated. Always reserve time for the entering edges.
  const wide = !!focus && !fixed && !inherited.length
  const pass = wide ? Math.min(limit, Math.max(1024, Math.ceil(area / (c.lineMax * c.lineMax)))) : limit
  const fallback = candidates(axes, unit, c.lineMax, c.randomSeed, pass)
  // For an archived view, spend the initial seed budget where the camera looks.
  // Integration still runs across the overscan margins, including boundary crossings.
  let priority = focus ? candidates(focus, unit, c.lineMax, c.randomSeed, pass) : undefined
  let priorityExhausted = false
  const outside: XY[] = []
  const queue: XY[] = []
  let head = 0
  const placement = { neighbours: 0, fallback: 0 }
  function* enqueueNeighbours(points: XY[]) {
    let remaining = 0
    for (let i = 1; i < points.length; i++) {
      if (i % 64 === 0) yield
      const a = points[i - 1],
        b = points[i]
      const length = distance(a, b)
      if (!length) continue
      while (remaining < length) {
        const t = remaining / length
        const p: XY = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]
        const sep = radius(p) * unit
        if (!(sep > 0 && Number.isFinite(sep))) break
        for (const side of [-1, 1]) {
          // Re-evaluate the required spacing on the other side of a strength gradient.
          const offset = (d: number): XY => [
            p[0] - (side * (b[1] - a[1]) * d) / length,
            p[1] + (side * (b[0] - a[0]) * d) / length,
          ]
          const q = offset(sep)
          if (inside(q)) {
            // Start on the local separation contour. Chords of a curved parent may
            // sit a fraction of a pixel inside it; re-test a slightly wider offset there.
            const target = Math.max(sep, unit * radius(q))
            let adjusted = offset((1 + 1e-10) * target)
            if (inside(adjusted) && occupied(adjusted, magnitude(adjusted))) adjusted = offset(1.035 * target)
            if (inside(adjusted)) {
              const inView =
                !focus || focus.every((axis, i) => adjusted[i] >= axis.min && adjusted[i] <= axis.max)
              const seeds = priority && !inView ? outside : queue
              seeds.push(adjusted)
            }
          }
        }
        remaining += sep
      }
      remaining = Math.max(0, remaining - length)
    }
  }
  function inside([x, y]: XY) {
    return x >= axes[0].min && x <= axes[0].max && y >= axes[1].min && y <= axes[1].max
  }
  let reused = 0
  if (focus && previous) {
    for (const carried of previous) {
      yield { lines, attempts, placement, capped: false, reused }
      if (reused >= limitLines * 0.76 || segments > segmentCap * 0.7) break
      const keep = inViewPart(carried, axes, focus)
      if (!keep || keep.points.length + segments > segmentCap) continue
      const { anchor, points, magnitudes } = keep
      const start = points.indexOf(anchor!)
      if (occupied(anchor!, magnitudes![start], 0.92)) continue
      // Prior steps are already RK-tolerance certified. Re-index physical
      // distances using the new screen scale and current reference M.
      let length = 0
      for (let i = 1; i < points.length; i++) length += distance(points[i - 1], points[i]) / unit
      if (length < 40) continue
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1],
          b = points[i]
        index.insert(
          (a[0] - x0) / unit,
          (a[1] - y0) / unit,
          (b[0] - x0) / unit,
          (b[1] - y0) / unit,
          spacing(Math.min(magnitudes![i - 1], magnitudes![i]), M, c),
        )
      }
      lines.push(keep)
      segments += points.length - 1
      reused++
    }
  }
  let cursor = 0
  while (!fixed || cursor < inherited.length) {
    yield { lines, attempts, placement, capped: false, reused }
    if (head === queue.length) {
      queue.length = 0
      head = 0
    }
    // Spread the first few seeds across the volume of the viewport before filling neighbours.
    const neighbour =
      queue.length > 0 &&
      (priority
        ? priorityExhausted || ((lines.length >= 28 || attempts >= 100) && attempts % 7 !== 0)
        : lines.length >= 5 || attempts >= 20)
    const carried = inherited[cursor++]
    const p = carried ?? (neighbour ? queue[head++] : (priority ?? fallback).next().value)
    if (!p && priority) {
      priorityExhausted = true
      if (head === queue.length) {
        priority = undefined
        for (const point of outside) queue.push(point)
        outside.length = 0
      }
      continue
    }
    if (!p) break
    if (!inside(p)) continue
    if (attempts >= 524288) break
    attempts++
    const m = magnitude(p)
    if (!(m > 0 && Number.isFinite(m)) || occupied(p, m, carried ? 0.85 : 1)) continue
    seed = p
    seedStrength = m
    reverseClosed = false
    const path = integrationSteps(at, axes, p, {
      relativeTolerance: 5e-7,
      maxStep: unit * c.lineMin * (wide ? 0.84 : 0.5),
      excludes,
      budget: Math.min(4096, segmentCap - segments + 64),
    })
    let trial = path.next()
    while (!trial.done) {
      yield { lines, attempts, placement, capped: false, reused }
      trial = path.next()
    }
    const line = trial.value
    const center = reverseClosed ? line.points.length - 1 : line.points.indexOf(seed)
    const remaining = segmentCap - segments
    if (line.points.length - 1 > remaining) {
      line.magnitudes.length = line.points.length = remaining + 1
      line.closed = false
      line.stops = [line.stops[0], 'budget']
    }
    let length = 0
    for (let i = 1; i < line.points.length; i++) length += distance(line.points[i - 1], line.points[i]) / unit
    if (
      length < 40 ||
      (length < 120 && line.stops.length > 0 && line.stops.every((stop) => stop === 'spacing'))
    )
      continue
    line.anchor = seed
    for (let i = 1; i < line.points.length; i++) {
      if (i % 64 === 0) yield { lines, attempts, placement, capped: false, reused }
      const a = line.points[i - 1],
        b = line.points[i]
      const step = i <= center ? i - 1 - center : i - center
      index.insert(
        (a[0] - x0) / unit,
        (a[1] - y0) / unit,
        (b[0] - x0) / unit,
        (b[1] - y0) / unit,
        radii[4096 + step],
      )
    }
    if (neighbour && !carried) placement.neighbours++
    else placement.fallback++
    if (!fixed)
      for (const _ of enqueueNeighbours(line.points))
        yield { lines, attempts, placement, capped: false, reused }
    lines.push(line)
    segments += line.points.length - 1
    if (lines.length >= limitLines || segments >= segmentCap) break
  }
  return {
    lines,
    attempts,
    placement,
    reused,
    capped: lines.length >= limitLines || segments >= segmentCap || attempts >= 524288,
  }
}

export function sampleLines(
  axes: PlaneAxes,
  at: VectorAt,
  c: FlowConfig,
  M: number,
  focus?: PlaneAxes,
  inherited: readonly XY[] = [],
  limitLines = 256,
  fixed = false,
) {
  const job = linePlacement(axes, at, c, M, focus, inherited, limitLines, fixed)
  let step = job.next()
  while (!step.done) step = job.next()
  return step.value
}
