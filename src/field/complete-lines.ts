// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import type {
  Axes,
  Coordinates,
  Environment,
  FlowConfig,
  GridAxis,
  Program,
  SampleBatch,
  VolumeSettings,
  XY,
  XYZ,
} from '../contracts'
import { exactVelocity } from './velocity'
import { trace } from './streamline'

export interface Continuation {
  batch: SampleBatch
  axes: Axes<GridAxis>
  programs: Axes<Program>
  env?: Environment
  seeds?: FlowConfig['seeds']
  spatial?: VolumeSettings['seeds']
}

/** Extend only the existing family of curves. The guard band admits
 * trajectories that leave the view and return. There is no proximity
 * rejection here, no joining of endpoints and no extrapolated straight line. */
export function* continueLines({ axes, programs, env, batch, seeds, spatial }: Continuation) {
  const margin = axes.length === 2 ? 0.65 : 0.32
  const padded = axes.map((a) => {
    const m = (a.max - a.min) * margin
    return { ...a, min: a.min - m, max: a.max + m, count: 5 }
  }) as unknown as Axes<GridAxis>
  const step = Math.min(...axes.map((a) => a.max - a.min)) / (axes.length === 2 ? 85 : 48)
  let visited = 0,
    extended = 0,
    unresolved = 0,
    remaining = 600_000
  const output = { ...batch }
  const times = new Map<number, ReturnType<typeof exactVelocity>>()
  function* path<T extends Coordinates>(seed: T, time = env?.time ?? 0) {
    let velocity = times.get(time)
    if (!velocity) {
      velocity = exactVelocity(programs, {
        ...env,
        definitions: env?.definitions ?? [],
        values: env?.values ?? {},
        time,
      })
      times.set(time, velocity)
    }
    if (
      remaining < 64 ||
      !padded.every((a, i) => Number.isFinite(a.min + a.max) && seed[i]! >= a.min && seed[i]! <= a.max)
    ) {
      unresolved++
      return
    }
    const tmp = new Float64Array(3)
    const v = seed.length === 2 ? [0, 0] : [0, 0, 0]
    const result = yield* trace(
      (p: T) => {
        if (!velocity!(p[0], p[1], p[2] ?? 0, tmp)) v.fill(NaN)
        else for (let j = 0; j < p.length; j++) v[j] = tmp[j]
        return v as unknown as T
      },
      padded,
      seed,
      { maxStep: step, relativeTolerance: 2e-7, budget: Math.min(remaining, 3072) },
    )
    if (result.points.length < 2) {
      unresolved++
      return
    }
    remaining -= result.points.length
    if (result.stops.includes('budget')) unresolved++
    extended++
    return result
  }
  const flow = batch.flow
  if (flow?.lines.length && !flow.tile) {
    const lines = [...flow.lines]
    for (let i = 0; i < lines.length; i++) {
      yield
      const l = lines[i]
      visited++
      if (l.closed || !l.points.length) continue
      const seed = flow.mode === 'grid' ? seeds?.[i] : undefined
      const anchor: XY = seed ? [seed.x, seed.y] : (l.anchor ?? l.points[l.points.length >> 1])
      const more = yield* path(anchor, seed?.time)
      if (more) lines[i] = { ...more, anchor, closed: more.stops.includes('closed') }
    }
    output.flow = { ...flow, lines }
  }
  const data = batch.lightPaths
  if (data?.length) {
    const rays: number[] = [],
      phases: number[] = []
    let idx = 0
    const dx = batch.lightDrift?.offset ?? 0
    for (let k = 0; k < data.length; idx++) {
      yield
      const n = data[k++],
        end = k + 3 * n
      const id = batch.lightSeeds?.[2 * idx] ?? idx + 1,
        target = batch.lightSeeds?.[2 * idx + 1] ?? 0
      let best = Infinity,
        arc = 0,
        anchor: XY = [data[k] + dx, data[k + 1]]
      for (let i = k; i < end; i += 3) {
        if (i > k) arc += Math.hypot(data[i] - data[i - 3], data[i + 1] - data[i - 2])
        if (Math.abs(target - arc) < best) {
          best = Math.abs(target - arc)
          anchor = [data[i] + dx, data[i + 1]]
        }
      }
      const closed = data[k] === data[end - 3] && data[k + 1] === data[end - 2]
      visited++
      const next = closed ? undefined : yield* path(anchor)
      if (next) {
        const { points, magnitudes } = next
        rays.push(points.length)
        let distance = 0,
          origin = 0
        points.forEach((p, i) => {
          if (i) distance += Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1])
          if (p === anchor && i < points.length - 1) origin = distance
          rays.push(p[0], p[1], magnitudes[i])
        })
        phases.push(id, origin)
      } else {
        phases.push(id, target)
        rays.push(n)
        for (let i = k; i < end; i += 3) rays.push(data[i] + dx, data[i + 1], data[i + 2])
      }
      k = end
    }
    output.lightPaths = Float64Array.from(rays)
    output.lightSeeds = Float64Array.from(phases)
    output.lightDrift = undefined
  }
  for (const key of ['global3', 'lines3'] as const) {
    const input = batch[key]
    if (!input?.length) continue
    const lines = input.slice()
    for (let i = 0; i < input.length; i++) {
      yield
      const line = input[i]
      visited++
      if (!line.points.length || line.stops.includes('closed')) continue
      const seeded = key === 'lines3' ? spatial?.[i] : undefined
      const anchor: XYZ = seeded?.point ?? line.anchor ?? line.points[line.points.length >> 1]
      const more = yield* path(anchor, seeded?.time)
      if (more) lines[i] = { ...more, anchor, magnitudes: Float64Array.from(more.magnitudes) }
    }
    if (key === 'global3') output.global3 = lines as SampleBatch['global3']
    else output.lines3 = lines
  }
  return { batch: output, visited, extended, unresolved }
}
