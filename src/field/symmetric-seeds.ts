// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import type { VolumeAxes, XYZ } from '../contracts'

type Mirror = { axis: number; mid: number; span: number; reversing: boolean }

// Only the *seed proposal* uses a parity test. A sampled symmetry is not
// a proof: even a barely resolved local perturbation must affect a trajectory.
// Every member of the orbit is integrated using the original field.
export function seedMirrors(axes: VolumeAxes, at: (p: XYZ) => XYZ) {
  const mirrors: Mirror[] = []
  axes.forEach(({ min, max }, axis) => {
    const mid = min + (max - min) / 2
    let positive = true,
      negative = true,
      good = 0
    for (let k = 1; k <= 13; k++) {
      const p = axes.map(
        ({ min, max }, j) =>
          min + (max - min) * (0.025 + 0.95 * ((k * [0.754877666, 0.56984029, 0.43851][j]) % 1)),
      ) as [number, number, number]
      // Some compiled evaluators reuse a single three-element output.
      const v = [...at(p)]
      p[axis] = mid + (mid - p[axis])
      const w = at(p)
      if (!v.every(Number.isFinite) || !w.every(Number.isFinite)) return
      for (let j = 0; j < 3; j++) {
        const reflected = j === axis ? -v[j] : v[j]
        const scale = Math.max(Math.abs(reflected), Math.abs(w[j]))
        if (!scale) continue
        positive &&= Math.abs(reflected - w[j]) <= scale * 2e-10
        negative &&= Math.abs(reflected + w[j]) <= scale * 2e-10
      }
      if (!positive && !negative) return
      if (v.some(Boolean)) good++
    }
    if (good >= 9) mirrors.push({ axis, mid, span: max - min, reversing: negative })
  })
  return mirrors
}

// A strand crossing a time-reversing plane maps to *itself*. Reseed
// on the transverse section and integrate both directions from there,
// instead of counting near-coincident copies as independent curves.
export function crossingSeed(points: readonly XYZ[], seed: XYZ, mirrors: readonly Mirror[]) {
  for (const { axis, mid, reversing, span } of mirrors) {
    if (!reversing || Math.abs(seed[axis] - mid) < span * 1e-9) continue
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i]
      if (a[axis] === b[axis] || a[axis] < mid === b[axis] < mid) continue
      const f = (mid - a[axis]) / (b[axis] - a[axis])
      return a.map((v, j) => (j === axis ? mid : v + f * (b[j] - v))) as [number, number, number]
    }
  }
}

export function seedOrbit(seed: XYZ, mirrors: readonly Mirror[], separation: number) {
  const root = [...seed] as [number, number, number]
  const orbit: [number, number, number][] = [root]
  for (const { axis, mid, span } of mirrors) {
    if (Math.abs(root[axis] - mid) <= span * Math.max(1e-9, separation / 2)) {
      root[axis] = mid
      for (let j = 1; j < orbit.length; j++) orbit[j][axis] = mid
      continue
    }
    const n = orbit.length
    for (let j = 0; j < n; j++) {
      const p = [...orbit[j]] as [number, number, number]
      p[axis] = mid + (mid - p[axis])
      orbit.push(p)
    }
  }
  return orbit
}
