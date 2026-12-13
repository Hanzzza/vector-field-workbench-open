// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { seedMirrors, seedOrbit, crossingSeed } from './symmetric-seeds'
import { maxLightTrails, maxVolumeLines } from '../contracts'
import type { Line3, VolumeAxes, XYZ } from '../contracts'
import { trace } from './streamline'

export function* integrationSteps3(
  at: (p: XYZ) => XYZ,
  axes: VolumeAxes,
  seed: XYZ,
  steps = 2048,
  tolerance = 1e-6,
) {
  const line = yield* trace(at, axes, seed, { budget: 2 * steps, relativeTolerance: tolerance })
  return { ...line, magnitudes: Float64Array.from(line.magnitudes) }
}

// If an integrated line runs between two strong interior concentrations,
// distribute additional seeds on their transverse disk. Uniform volume
// sampling otherwise misses the nested arches connecting nearby poles.
// This is only a seed proposal: every accepted strand uses the original
// velocity function in both directions, also for nonsymmetric fields.
function fluxSection(axes: VolumeAxes, line: Line3 & { magnitudes: Float64Array }, count: number) {
  const p = line.points[0],
    q = line.points.at(-1)!
  const ux = q[0] - p[0],
    uy = q[1] - p[1],
    uz = q[2] - p[2]
  const length = Math.hypot(ux, uy, uz)
  const size = Math.min(...axes.map((a) => a.max - a.min))
  if (length < size * 0.01 || line.stops.some((s) => s === 'budget' || s === 'boundary' || s === 'closed'))
    return
  const m = line.magnitudes
  if (Math.min(m[0], m[m.length - 1]) < 100 * m[Math.floor(m.length / 2)]) return
  const nx = ux / length,
    ny = uy / length,
    nz = uz / length
  const tangent = Math.abs(nz) < 0.8 ? [-ny, nx, 0] : [0, -nz, ny]
  const norm = Math.hypot(...tangent)
  const [x, y, z] = tangent.map((v) => v / norm)
  const other = [ny * z - nz * y, nz * x - nx * z, nx * y - ny * x]
  const center = p.map((v, i) => (v + q[i]) / 2)
  return (i: number) => {
    // Golden-angle spokes with a low discrepancy radius order. Even the
    // first few seeds span the disk; the fine core fills in progressively.
    const t = ((i + 0.5) * 0.4142135623730951) % 1
    const radius = Math.min(size * 0.48, length * 2.2) * (0.012 + 0.988 * t ** 1.38)
    const angle = i * 2.399963229728653
    const a = (radius * Math.cos(angle)) / norm,
      b = radius * Math.sin(angle)
    const seed = center.map((v, j) => v + a * tangent[j] + b * other[j]) as [number, number, number]
    if (!seed.every((v, j) => v >= axes[j].min && v <= axes[j].max)) return
    return { seed, exclusion: (0.058 + 0.31 * t) * Math.pow(maxVolumeLines / count, 1 / 6) }
  }
}

// The lattice permutation visits all strata before repeating. The exclusion index
// is shared across accepted curves and measured in fractions of the volume axes.
export function* volumeLinePlacement(
  at: (p: XYZ) => XYZ,
  axes: VolumeAxes,
  budget: number,
  inherited: readonly XYZ[] = [],
  luminous = false,
) {
  const count = Math.min(luminous ? maxLightTrails : maxVolumeLines, Math.max(0, Math.floor(budget))),
    side = 9,
    cells = side ** 3
  const lines: (Line3 & { magnitudes: Float64Array })[] = []
  const pitch = 0.48 / Math.cbrt(Math.max(1, count)),
    widths = axes.map((a) => a.max - a.min)
  const grid = (v: number, i: number) => (v - axes[i].min) / (widths[i] * pitch)
  let remaining = count > maxVolumeLines ? 96000 : 48000
  let section: ReturnType<typeof fluxSection>
  let cursor = 0
  // One link per accepted vertex, bounded by the segment budget plus one
  // seed per line. A one-cell halo covers both query radii (1 and 0.45).
  const stride = Math.floor(1 / pitch) + 3,
    plane = stride * stride
  const heads = new Uint32Array(plane * stride),
    older = new Uint32Array(remaining + count)
  const positions: number[] = []
  function insert(p: XYZ) {
    const x = grid(p[0], 0),
      y = grid(p[1], 1),
      z = grid(p[2], 2)
    const cell = 1 + Math.floor(x) + stride * (1 + Math.floor(y)) + plane * (1 + Math.floor(z))
    const index = positions.length / 3
    older[index] = heads[cell]
    heads[cell] = index + 1
    positions.push(x, y, z)
  }
  function near(p: XYZ, r: number) {
    const x = grid(p[0], 0),
      y = grid(p[1], 1),
      z = grid(p[2], 2)
    const x0 = Math.floor(x - r) + 1,
      x1 = Math.floor(x + r) + 1
    const y0 = (Math.floor(y - r) + 1) * stride,
      y1 = (Math.floor(y + r) + 1) * stride
    const z0 = (Math.floor(z - r) + 1) * plane,
      z1 = (Math.floor(z + r) + 1) * plane
    const threshold = r * r
    for (let iz = z0; iz <= z1; iz += plane)
      for (let iy = y0; iy <= y1; iy += stride)
        for (let ix = x0; ix <= x1; ix++) {
          for (let link = heads[iz + iy + ix]; link; link = older[link - 1]) {
            const j = (link - 1) * 3
            const dx = x - positions[j],
              dy = y - positions[j + 1],
              dz = z - positions[j + 2]
            if (dx * dx + dy * dy + dz * dz < threshold) return true
          }
        }
    return false
  }
  const mirrors = count > 1 ? seedMirrors(axes, at) : []
  // Do not insert a partial orbit: the greedy index would immediately
  // reject its partners. Budget, clipping and spacing must be decided
  // against the same previous set for all seeds in the group.
  function* solve(seed: XYZ, allowance: number) {
    const path = integrationSteps3(at, axes, seed, Math.min(512, Math.floor(allowance / 2)), 5e-7)
    let trial = path.next()
    while (!trial.done) {
      yield lines
      trial = path.next()
    }
    return trial.value
  }
  const shifts = [0.754877666, 0.56984029, 0.43851]
  // Two additional jittered passes probe still-empty regions after the first lattice.
  for (let k = -inherited.length; k < 3 * cells && lines.length < count && remaining > 6; k++) {
    yield lines
    const cell = (k * 283 + 364) % cells
    const candidate: XYZ =
      k < 0
        ? inherited[k + inherited.length]
        : (axes.map(
            (a, i) =>
              a.min +
              (widths[i] *
                ((Math.floor(cell / side ** i) % side) + 0.16 + 0.68 * ((k * shifts[i] + 0.5) % 1))) /
                side,
          ) as [number, number, number])
    // Mix in a small central stratum. In a converging field, outer seeds
    // alone miss the short arches in the middle. Keep the other strata
    // dispersed even during progressive refinement.
    const inner = luminous && k >= 0 && k % 3 === 1 && k < count
    const disk = section && k >= 0 && k % 6 !== 0 && cursor < 2 * count ? section(cursor++) : undefined
    const seed: XYZ =
      disk?.seed ??
      (inner
        ? (axes.map((a, i) => a.min + 0.3 * widths[i] + 0.4 * (candidate[i] - a.min)) as [
            number,
            number,
            number,
          ])
        : candidate)
    // When resuming from stable anchors, retain even the tighter core seeds.
    const outer = count > maxVolumeLines && k >= count ? 0.64 : 0.91
    const trailExclusion = disk?.exclusion ?? (k < 0 ? 0.028 : inner ? 0.46 : outer)
    const exclusion = luminous ? trailExclusion : k < 0 ? 0.85 : 1
    if (near(seed, exclusion)) continue
    let seeds = seedOrbit(seed, mirrors, pitch * exclusion)
    const first = seeds[0]
    if (near(first, exclusion)) continue
    let initial = yield* solve(first, remaining)
    if (luminous && !section) section = fluxSection(axes, initial, count)
    if (mirrors.length && seeds.length === 1 && count % 2 === 0) continue
    const mid = crossingSeed(initial.points, first, mirrors)
    if (mid) {
      seeds = seedOrbit(mid, mirrors, pitch * exclusion)
      if (near(seeds[0], exclusion)) continue
      initial = yield* solve(seeds[0], remaining)
    }
    if (
      seeds.length > count - lines.length ||
      seeds.length * 5 > remaining ||
      seeds.some((p) => near(p, exclusion))
    )
      continue
    const group: typeof lines = []
    let required = 0
    for (const anchor of seeds) {
      const line = group.length ? yield* solve(anchor, remaining) : initial
      let lo = 0,
        hi = line.points.length - 1
      if (!luminous) {
        // Reference streamlines honour spacing. Optical guides follow
        // their whole trajectories to a true boundary or solver stop.
        lo = hi = line.points.indexOf(anchor)
        while (lo > 0 && !near(line.points[lo - 1], 0.45)) lo--
        while (hi + 1 < line.points.length && !near(line.points[hi + 1], 0.45)) hi++
      }
      const points = luminous ? line.points : line.points.slice(lo, hi + 1)
      required += points.length - 1
      if (points.length < 6 || required > remaining) break
      group.push({
        anchor,
        points,
        stops: lo || hi + 1 < line.points.length ? ['spacing'] : line.stops,
        magnitudes: luminous ? line.magnitudes : line.magnitudes.slice(lo, hi + 1),
      })
    }
    if (group.length !== seeds.length) continue
    for (const item of group) {
      for (const p of item.points) insert(p)
      lines.push(item)
      remaining -= item.points.length - 1
      if (group.length > 1) yield lines
    }
  }
  return lines
}

export function globalStreamlines(
  at: (p: XYZ) => XYZ,
  axes: VolumeAxes,
  budget: number,
  inherited: readonly XYZ[] = [],
  luminous = false,
) {
  const job = volumeLinePlacement(at, axes, budget, inherited, luminous)
  let step = job.next()
  while (!step.done) step = job.next()
  return step.value
}

export function integrate3(...args: Parameters<typeof integrationSteps3>) {
  const job = integrationSteps3(...args)
  let step = job.next()
  while (!step.done) step = job.next()
  return step.value
}
