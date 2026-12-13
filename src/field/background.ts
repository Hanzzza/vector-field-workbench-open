// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import type { PlaneAxes, ScalarGrid, SampleRequest, XY } from '../contracts'
import { periodicCells } from './periodic-cells'
import { fieldEvaluator } from './calculus'

// For a non-ambiguous mask the low and high nibbles are the two cut edges,
// in bottom/right/top/left order. 5 and 10 need the bilinear saddle test.
const cuts = Uint8Array.of(0, 0x30, 0x10, 0x31, 0x21, 0, 0x20, 0x32, 0x32, 0x20, 0, 0x21, 0x31, 0x10, 0x30, 0)
function fraction(a: number, b: number, level: number) {
  const width = b - a
  if (Number.isFinite(width)) return (level - a) / width
  const scale = Math.max(Math.abs(a), Math.abs(b))
  return (level / scale - a / scale) / (b / scale - a / scale)
}

// Compare the products on opposite corners (asymptotic decider).
// A zero determinant means the bilinear interpolant factors into two lines.
function saddle(a: number, b: number, c: number, d: number, level: number) {
  let aa = a - level,
    bb = b - level,
    cc = c - level,
    dd = d - level
  const scale = Math.max(Math.abs(aa), Math.abs(bb), Math.abs(cc), Math.abs(dd))
  if (!Number.isFinite(scale)) {
    aa = a / 2 - level / 2
    bb = b / 2 - level / 2
    cc = c / 2 - level / 2
    dd = d / 2 - level / 2
  }
  let u = aa * cc,
    v = bb * dd
  if (u === v && (!Number.isFinite(u) || u === 0)) {
    const m = Math.max(Math.abs(aa), Math.abs(bb), Math.abs(cc), Math.abs(dd))
    u = (aa / m) * (cc / m)
    v = (bb / m) * (dd / m)
  }
  // Products of the two separable factors can differ by a few ulps.
  // Resolve a numerically tied saddle as a crossing, not a diagonal detour.
  const delta = u - v
  return Number.isFinite(delta) && Math.abs(delta) <= 4 * Number.EPSILON * Math.max(u, v) ? 0 : delta
}

export function marchingSquares(
  axes: PlaneAxes,
  values: Float64Array,
  levels: number[],
): ScalarGrid['lines'] {
  const [x, y] = axes,
    n = x.count,
    m = y.count,
    lines: ScalarGrid['lines'] = []
  const width = x.max - x.min,
    height = y.max - y.min
  const tolerance = 1e-12 * Math.min(width / (n - 1), height / (m - 1))
  if (!levels.length) return lines
  if (levels.some((l, k) => k > 0 && levels[k - 1] === l)) levels = [...new Set(levels)]
  const sorted = levels.every((v, i) => Number.isFinite(v) && (i === 0 || v >= levels[i - 1]))
  // Cache one level interval per vertex. In a smooth field most cells lie
  // entirely in a single interval, and never touch the edge code.
  const bins = sorted ? new Uint32Array(values.length) : undefined
  if (bins)
    for (let k = 0; k < values.length; k++) {
      let lo = 0,
        hi = levels.length
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (values[k] >= levels[mid]) lo = mid + 1
        else hi = mid
      }
      // Even ranks denote open intervals. Odd ranks retain exact levels,
      // so a ridge with both neighbours on the same side cannot disappear.
      bins[k] = 2 * lo - (lo > 0 && values[k] === levels[lo - 1] ? 1 : 0)
    }
  let i = 0,
    j = 0,
    a = 0,
    b = 0,
    c = 0,
    d = 0,
    level = 0
  function vertex(dx: number, dy: number): XY {
    return [x.min + width * ((i + dx) / (n - 1)), y.min + height * ((j + dy) / (m - 1))]
  }
  function add(p: XY, q: XY) {
    if (Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1])) > tolerance) lines.push({ level, a: p, b: q })
  }
  // Evaluate a shared edge in the same direction in both adjacent cells.
  function point(edge: number): XY {
    const dx = edge === 0 ? fraction(a, b, level) : edge === 2 ? fraction(d, c, level) : edge === 1 ? 1 : 0
    const dy = edge === 1 ? fraction(b, c, level) : edge === 3 ? fraction(a, d, level) : edge === 2 ? 1 : 0
    return vertex(dx, dy)
  }
  function segment(first: number, last: number) {
    add(point(first), point(last))
  }

  function drawnBefore(p: number, q: number) {
    return Number.isFinite(p) && Number.isFinite(q) && (p !== level || q !== level)
  }
  // With a whole level edge the bilinear polynomial factors. Draw the edge
  // once and, if the opposite side changes sign, its transverse branch.
  // A constant plateau contributes only its boundary with nonconstant cells.
  function aligned(on: number, k: number) {
    if (on === 15) return
    if (on === 5 || on === 10) {
      if (on === 5 && b > level !== d > level) add(vertex(0, 0), vertex(1, 1))
      if (on === 10 && a > level !== c > level) add(vertex(1, 0), vertex(0, 1))
      return
    }
    if ((on & 3) === 3 && (j === 0 || !drawnBefore(values[k - n], values[k - n + 1])))
      add(vertex(0, 0), vertex(1, 0))
    if ((on & 6) === 6) add(vertex(1, 0), vertex(1, 1))
    if ((on & 12) === 12) add(vertex(0, 1), vertex(1, 1))
    if ((on & 9) === 9 && (i === 0 || !drawnBefore(values[k - 1], values[k + n - 1])))
      add(vertex(0, 0), vertex(0, 1))
    if (on === 3 || on === 12) {
      const u = on === 3 ? d : a,
        v = on === 3 ? c : b
      if (u > level !== v > level) {
        const dx = fraction(u, v, level)
        add(vertex(dx, 0), vertex(dx, 1))
      }
    } else if (on === 6 || on === 9) {
      const u = on === 6 ? a : b,
        v = on === 6 ? d : c
      if (u > level !== v > level) {
        const dy = fraction(u, v, level)
        add(vertex(0, dy), vertex(1, dy))
      }
    }
  }
  for (j = 0; j < m - 1; j++)
    for (i = 0; i < n - 1; i++) {
      const k = j * n + i
      let lo = 0,
        hi = levels.length
      if (bins) {
        const A = bins[k],
          B = bins[k + 1],
          C = bins[k + n + 1],
          D = bins[k + n]
        if (A === B && A === C && A === D) continue
        lo = Math.min(A, B, C, D) >>> 1
        hi = (Math.max(A, B, C, D) + 1) >>> 1
      }
      a = values[k]
      b = values[k + 1]
      c = values[k + n + 1]
      d = values[k + n]
      if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c) || !Number.isFinite(d)) continue
      for (let l = lo; l < hi; l++) {
        level = levels[l]
        const on =
          (a === level ? 1 : 0) | (b === level ? 2 : 0) | (c === level ? 4 : 0) | (d === level ? 8 : 0)
        if (on & (on - 1)) {
          aligned(on, k)
          continue
        }
        let mask = (a > level ? 1 : 0) | (b > level ? 2 : 0) | (c > level ? 4 : 0) | (d > level ? 8 : 0)
        // Classify a lone level corner like its next neighbour. This avoids
        // connecting an isolated touch to the opposite contour.
        if (on && mask & ((on << 1) | (on >> 3))) mask |= on
        const pair = cuts[mask]
        if (pair) segment(pair & 15, pair >> 4)
        else if (mask === 5 || mask === 10) {
          const sign = saddle(a, b, c, d, level)
          if (sign === 0) {
            segment(0, 2)
            segment(1, 3)
          } else if (sign > 0) {
            segment(0, 1)
            segment(2, 3)
          } else {
            segment(3, 0)
            segment(1, 2)
          }
        }
      }
    }
  return lines
}
export function scalarAxes(bounds: PlaneAxes, preview = false): PlaneAxes {
  const spans = bounds.map((a) => a.max - a.min),
    longest = Math.max(...spans)
  // Odd counts retain the central sample. Keep a square grid within ~20k AD calls.
  const halfIntervals = preview
    ? 32
    : Math.min(80, Math.floor((Math.sqrt(20000 * (longest / Math.min(...spans))) - 1) / 2))
  const axis = (i: number) => ({
    ...bounds[i],
    count: 1 + 2 * Math.max(preview ? 16 : 48, Math.round(halfIntervals * (spans[i] / longest))),
  })
  return [axis(0), axis(1)]
}
export function background(req: SampleRequest): ScalarGrid | undefined {
  const config = req.analysisSettings
  if (!config || config.source === 'none' || (!config.heat && !config.contours) || req.axes.length !== 2)
    return
  // The vector period also holds for the Jacobian. Resolve one full
  // period instead of aliasing hundreds of vortices to a coarse grid.
  const start = performance.now(), cell=periodicCells(req),
    count=req.scalarPreview ? 33 : 81,
    axes:PlaneAxes = cell ? [
      {min:cell.x,max:cell.x+2*cell.w,count},
      {min:cell.y,max:cell.y+2*cell.h,count}
    ] : scalarAxes(req.axes, req.scalarPreview),
    visibleValues: number[] = []
  const [x, y] = axes,
    values = new Float64Array(x.count * y.count).fill(NaN),
    at = fieldEvaluator(req.programs, req.environment)
  let min = Infinity,
    max = -Infinity,
    valid = 0
  const { result } = at
  const visible = req.visibleAxes
  for (let j = 0; j < y.count; j++) {
    const py = y.min + (y.max - y.min) * (j / (y.count - 1))
    const visibleRow = visible && py >= visible[1].min && py <= visible[1].max
    for (let i = 0; i < x.count; i++) {
      const px = x.min + (x.max - x.min) * (i / (x.count - 1))
      let value: number
      if (config.source === 'potential') {
        if (!at.valueInto(px, py, 0)) continue
        value = result.potential
      } else {
        // Magnitude needs the same differentiability mask as div/curl.
        // The dual pass already has the vector, including the metric transform.
        if (!at.differentialInto(px, py, 0)) continue
        if (config.source === 'curl') value = result.curl[0]
        else if (config.source === 'divergence') value = result.div
        else {
          value = Math.hypot(result.vector[0], result.vector[1])
          const jac = result.jac
          if (value === 0 && (jac[0] !== 0 || jac[1] !== 0 || jac[2] !== 0 || jac[3] !== 0)) continue
        }
      }
      if (!Number.isFinite(value)) continue
      values[j * x.count + i] = value
      if (visibleRow && px >= visible[0].min && px <= visible[0].max) visibleValues.push(value)
      min = Math.min(min, value)
      max = Math.max(max, value)
      valid++
    }
  }
  if (!valid) min = max = 0
  if (visibleValues.length) {
    min = Infinity
    max = -Infinity
    for (const v of visibleValues) {
      min = Math.min(min, v)
      max = Math.max(max, v)
    }
  }
  const extent = Math.max(Math.abs(min), Math.abs(max))
  const lo = config.source === 'magnitude' || min === max ? min : -extent,
    hi = config.source === 'magnitude' || min === max ? max : extent
  const levels = Array.from({ length: config.levels }, (_, i) => {
    const u = (i + 1) / (config.levels + 1)
    return lo * (1 - u) + hi * u
  })
  return {
    axes,
    ...(cell && {periodic:true}),
    visibleValues: visibleValues.length ? Float64Array.from(visibleValues) : undefined,
    source: config.source,
    heat: config.heat,
    valid,
    min: lo,
    max: hi,
    values,
    lines: valid && config.contours && min !== max ? marchingSquares(axes, values, levels) : [],
    computeMs: performance.now() - start,
  }
}
