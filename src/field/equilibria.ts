// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import type { Axes, Environment, PlaneAxes, Program, XY } from '../contracts'
import { fieldEvaluator } from './calculus'

/** The Jacobian alone cannot establish a nonlinear centre. Names with
 * imaginary eigenvalues describe the linearisation only. */
export function linearType(j: ArrayLike<number>) {
  const m = Math.max(Math.abs(j[0]), Math.abs(j[1]), Math.abs(j[2]), Math.abs(j[3]))
  if (!Number.isFinite(m) || !m) return
  const a = j[0] / m,
    b = j[1] / m,
    c = j[2] / m,
    d = j[3] / m
  const tr = a + d,
    det = a * d - b * c,
    disc = (a - d) ** 2 + 4 * b * c
  if (Math.abs(det) < 1e-10) return
  if (det < 0) return 'saddle'
  if (disc < -1e-11) {
    if (Math.abs(tr) < 128 * Number.EPSILON) return 'center'
    return tr < 0 ? 'spiralSink' : 'spiralSource'
  }
  return tr < 0 ? 'sink' : 'source'
}

export type Equilibrium = {
  p: XY
  type: NonNullable<ReturnType<typeof linearType>>
  trace: number
  determinant: number
}

/** Bounded search for isolated equilibria. A sign change is only a
 * candidate: a discontinuity or a pole cannot pass the residual test.
 * Reject singular Jacobians and unresolved roots instead of labelling
 * an entire zero line or a degenerate fixed point as nodes. */
export function equilibria(programs: Axes<Program>, env: Environment | undefined, axes: PlaneAxes) {
  const ev = fieldEvaluator(programs, env)
  const found: Equilibrium[] = []
  const [x, y] = axes,
    w = x.max - x.min,
    h = y.max - y.min
  const step = Math.max(w, h) / 18
  const nx = Math.ceil(w / step),
    ny = Math.ceil(h / step)
  const { jac: j, vector: v } = ev.result
  function solve(px: number, py: number) {
    for (let i = 0; i < 14; i++) {
      if (!ev.differentialInto(px, py, 0)) return
      const type = linearType(j)
      if (!type) return
      const m = Math.max(Math.abs(j[0]), Math.abs(j[1]), Math.abs(j[2]), Math.abs(j[3]))
      const a = j[0] / m,
        b = j[1] / m,
        c = j[2] / m,
        d = j[3] / m,
        f = v[0] / m,
        g = v[1] / m,
        det = a * d - b * c
      const dx = (d * f - b * g) / det,
        dy = (a * g - c * f) / det
      const offset = Math.hypot(dx, dy)
      if (!(offset <= step * 1.8)) return
      if (offset < 1e-10 * step && Math.hypot(f, g) < 1e-10 * step) {
        const p: XY = [px - dx, py - dy]
        if (
          p[0] < x.min ||
          p[0] > x.max ||
          p[1] < y.min ||
          p[1] > y.max ||
          found.some((entry) => Math.hypot(entry.p[0] - p[0], entry.p[1] - p[1]) < step * 1e-5)
        )
          return
        // Re-evaluate at the polished root. Do not infer existence from
        // the two sides of an undefined coordinate origin.
        if (
          !ev.differentialInto(p[0], p[1], 0) ||
          Math.hypot(v[0], v[1]) / m > 1e-10 * step ||
          linearType(j) !== type
        )
          return
        found.push({ p, type, trace: j[0] + j[3], determinant: j[0] * j[3] - j[1] * j[2] })
        return
      }
      px -= dx
      py -= dy
      if (px < x.min - step || px > x.max + step || py < y.min - step || py > y.max + step) return
    }
  }
  const table: XY[] = []
  for (let r = 0; r <= ny; r++) {
    for (let col = 0; col <= nx; col++) {
      const px = x.min + (w * col) / nx,
        py = y.min + (h * r) / ny
      table.push(ev.valueInto(px, py, 0) ? [v[0], v[1]] : [NaN, NaN])
      if (!r || !col) continue
      const k = table.length - 1
      const crosses = (n: number) => {
        const a = table[k][n],
          b = table[k - 1][n],
          c = table[k - nx - 1][n],
          d = table[k - nx - 2][n]
        return Math.min(a, b, c, d) <= 0 && Math.max(a, b, c, d) >= 0
      }
      if (crosses(0) && crosses(1)) solve(px - w / (2 * nx), py - h / (2 * ny))
      if (found.length >= 64) return found
    }
  }
  return found
}
