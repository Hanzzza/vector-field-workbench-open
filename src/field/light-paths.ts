// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import type { PlaneAxes, SampleRequest, XY } from '../contracts'
import { integrate, type VectorAt } from './streamline'
import { translation } from './translation'
import { exactVelocity } from './velocity'

/** Occupancy is used only at seed selection. In particular, do not clip a ray
 * as it converges on a sink or the two poles of a dipole will look different. */
export function luminousLines(
  axes: PlaneAxes,
  visible: PlaneAxes,
  at: VectorAt,
  preview = false,
  seeds?: number[],
  stretch = 1,
  evolving = false,
) {
  const full = !preview && !evolving && stretch === 1 && visible !== axes
  // The render camera can reach any corner of the overscan window.
  // Seed that entire rectangle, with spacing measured in the visible one.
  const [x, y] = full ? axes : visible,
    w = x.max - x.min,
    h = y.max - y.min
  const size = Math.max((visible[0].max - visible[0].min) / stretch, visible[1].max - visible[1].min)
  // On deforming fields every time sample needs a fresh integration. Use
  // the same stationary seed lattice during play, scrubbing and pause.
  const pitch = size / (preview ? 157 : evolving ? 200 : 315)
  const step = size / (preview ? 128 : full ? 150 : 210)
  const nx = Math.ceil(w / pitch) + 2,
    ny = Math.ceil(h / pitch) + 2
  const occupied = new Uint8Array(nx * ny)
  const cell = (x0: number, y0: number) =>
    Math.floor((x0 - x.min) / pitch) + 1 + nx * (Math.floor((y0 - y.min) / pitch) + 1)
  const data: number[] = []
  let count = 0,
    segments = 0
  const cap = Math.ceil((preview ? 285 : full ? 1250 : 840) * stretch)
  const maxSegments = (preview ? 23000 : full ? 198000 : 122000) * stretch
  const range = (i: number) => {
    const a = axes[i]
    const border = size * 0.16
    return {
      min: Math.max(a.min, visible[i].min - border),
      max: Math.min(a.max, visible[i].max + border),
      count: 3,
    }
  }
  const region: PlaneAxes = full
    ? [
        { ...x, count: 3 },
        { ...y, count: 3 },
      ]
    : [range(0), range(1)]
  // The R2 sequence distributes the earliest seeds over all four quadrants.
  // Keep the same seed stream at every time step and in every colour scheme.
  for (let i = 1; i <= (full ? 15000 : 8192) && count < cap && segments < maxSegments; i++) {
    const seed: XY = [x.min + w * ((i * 0.7548776662466927) % 1), y.min + h * ((i * 0.5698402909980532) % 1)]
    const index = cell(...seed)
    if (occupied[index]) continue
    occupied[index] = 1
    const line = integrate(at, region, seed, {
      maxStep: step,
      relativeTolerance: 2e-6,
      budget: preview ? 460 : 950,
    })
    const n = line.points.length
    if (n < 3) continue
    if (segments + n - 1 > maxSegments) break
    let length = 0,
      anchor = 0
    for (let k = 1; k < n; k++) {
      const a = line.points[k - 1],
        b = line.points[k]
      length += Math.hypot(b[0] - a[0], b[1] - a[1])
      if (b === seed && k !== n - 1) anchor = length
    }
    if (length < pitch * 2.4) continue
    seeds?.push(i, anchor)
    count++
    segments += n - 1
    data.push(n)
    for (let k = 0; k < n; k++) {
      const p = line.points[k],
        prev = line.points[Math.max(0, k - 1)]
      data.push(p[0], p[1], line.magnitudes[k])
      for (let j = 0; j < 3; j++) {
        const ax = p[0] + (j * (prev[0] - p[0])) / 3,
          ay = p[1] + (j * (prev[1] - p[1])) / 3
        if (ax < x.min || ax > x.max || ay < y.min || ay > y.max) continue
        const id = cell(ax, ay)
        occupied[id] = occupied[id - 1] = occupied[id + 1] = occupied[id + nx] = occupied[id - nx] = 1
      }
    }
  }
  return new Float64Array(data)
}

function lightPaths(request: SampleRequest, seeds: number[], stretch = 1) {
  const { axes, programs, environment } = request
  if (axes.length !== 2) throw Error('光迹平面需要二维坐标')
  const velocity = exactVelocity(programs, environment)
  const scratch = new Float64Array(3),
    value: [number, number] = [0, 0]
  return luminousLines(
    axes,
    request.visibleAxes ?? axes,
    ([x, y]) => {
      if (velocity(x, y, 0, scratch)) {
        value[0] = scratch[0]
        value[1] = scratch[1]
      } else value[0] = value[1] = NaN
      return value
    },
    request.scalarPreview,
    seeds,
    stretch,
    stretch === 1 &&
      [...programs, ...(environment?.definitions.map((d) => d.program) ?? [])].some((program) =>
        program.some((op) => op.op === 'symbol' && op.name === 't'),
      ),
  )
}

// Keep just one bounded, co-moving sheet in the sampler. New frames translate
// the same rays instead of competing for seeds again. Never sweep a fixed
// domain or infer translation from just a handful of field evaluations.
export function makeLightSampler() {
  let sheet: { id: number; key: string; paths: Float64Array; seeds: Float64Array } | undefined
  return (request: SampleRequest) => {
    const { visibleAxes: visible, axes, environment: env, flow } = request
    const speed = translation(request)
    const [lo, hi] = flow?.lightInterval ?? [0, 10]
    const span = speed * (hi - lo)
    if (
      env &&
      env.time >= lo &&
      env.time <= hi &&
      visible &&
      axes.length === 2 &&
      span &&
      Math.abs(span) <= 1.5 * (visible[0].max - visible[0].min)
    ) {
      const key = JSON.stringify([request.programs, env.values, axes, visible, lo, hi, request.scalarPreview])
      if (sheet?.key !== key) {
        const sweep = ([x, y]: PlaneAxes): PlaneAxes => [
          { ...x, min: x.min - Math.max(0, span), max: x.max - Math.min(0, span) },
          y,
        ]
        const seeds: number[] = []
        const paths = lightPaths(
          { ...request, axes: sweep(axes), visibleAxes: sweep(visible), environment: { ...env, time: lo } },
          seeds,
          1 + Math.abs(span) / (visible[0].max - visible[0].min),
        )
        sheet = { id: request.id, key, paths, seeds: Float64Array.from(seeds) }
      }
      return {
        lightPaths: sheet.paths.slice(),
        lightSeeds: sheet.seeds.slice(),
        lightDrift: { id: sheet.id, offset: speed * (env.time - lo), span },
      }
    }
    sheet = undefined
    const seeds: number[] = []
    return { lightPaths: lightPaths(request, seeds), lightSeeds: Float64Array.from(seeds) }
  }
}
