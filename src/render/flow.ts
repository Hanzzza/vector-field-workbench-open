// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import type { XY, Stop } from '../contracts'
import type { Glyph } from './field'

export interface ProjectedLine {
  points: XY[]
  runs: { points: XY[]; color: string; opacity: number }[]
  marks: Glyph[]
}
export function projectedLine(
  points: XY[],
  pixel: (p: XY) => XY,
  color: string,
  clip?: { x: number; y: number; width: number; height: number },
  interval = 48,
  segmentColors?: string[],
  stops?: readonly Stop[],
  markerScale = 1,
  weave?: number,
): ProjectedLine {
  const projected = points.map(pixel),
    lengths: number[] = []
  let total = 0
  for (let i = 1; i < projected.length; i++) {
    const a = projected[i - 1],
      b = projected[i]
    const d = Math.hypot(b[0] - a[0], b[1] - a[1])
    lengths.push(d)
    total += d
  }
  const runs: ProjectedLine['runs'] = []
  // Only soften artificial stops. At a real domain boundary the last
  // in-domain sample should stay visible, and closed loops have no seam.
  const soft = (s?: Stop) => s === 'spacing' || s === 'budget' || s === 'min-step'
  const fadeIn = soft(stops?.[0]),
    fadeOut = soft(stops?.[1])
  const ramp = Math.min(42, total * 0.38)
  const opacityAt = (s: number) => {
    if (!ramp) return 1
    const t = Math.min(
      fadeIn ? s / (stops?.[0] === 'min-step' ? Math.min(5, ramp) : ramp) : 1,
      fadeOut ? (total - s) / (stops?.[1] === 'min-step' ? Math.min(5, ramp) : ramp) : 1,
      1,
    )
    return Math.round(12 * t * t * (3 - 2 * t)) / 12
  }
  let arc = 0
  for (let i = 0; i < lengths.length; i++) {
    const ink = segmentColors?.[i] ?? color
    const p = projected[i],
      q = projected[i + 1],
      d = lengths[i]
    if ((fadeIn && arc < ramp) || (fadeOut && arc + d > total - ramp)) {
      // Preserve subpixel samples at the pole, but also soften long chords
      // on a zoomed plot without changing their endpoints.
      const n = Math.min(64, Math.max(1, Math.ceil(d / 3)))
      let a = p
      for (let j = 1; j <= n; j++) {
        const b: XY = j === n ? q : [p[0] + ((q[0] - p[0]) * j) / n, p[1] + ((q[1] - p[1]) * j) / n]
        const opacity = opacityAt(arc + ((j - 0.5) * d) / n)
        const last = runs.at(-1)
        if (last?.color === ink && last.opacity === opacity) last.points.push(b)
        else runs.push({ points: [a, b], color: ink, opacity })
        a = b
      }
    } else {
      const last = runs.at(-1)
      if (last?.color === ink && last.opacity === 1) last.points.push(q)
      else runs.push({ points: [p, q], color: ink, opacity: 1 })
    }
    arc += d
  }
  if (weave !== undefined && total > 0) {
    // A compact directional texture on genuine, closed RK paths. Weight
    // the ink by arc length. Neighbouring contours have staggered tips;
    // their positions are stationary in the cell, never frame-random.
    let distance = 0
    for (const run of runs) {
      const begin = distance
      for (let j = 1; j < run.points.length; j++) {
        const a = run.points[j - 1],
          b = run.points[j]
        distance += Math.hypot(b[0] - a[0], b[1] - a[1])
      }
      const fraction = ((0.5 * (begin + distance)) / total + weave) % 1
      run.opacity = Math.round(16 * (0.32 + 0.68 * fraction ** 1.65)) / 16
    }
  }
  const marks: Glyph[] = []
  const markSize = (interval === 48 ? 16 : 9) * markerScale
  let target = total < 16 ? Infinity : total <= interval ? total / 2 : interval / 2
  let start = 0
  for (let i = 0; i < lengths.length; i++) {
    const d = lengths[i],
      a = projected[i],
      b = projected[i + 1]
    // Skip offscreen chevrons without changing their arc-length phase.
    if (
      clip &&
      (Math.max(a[0], b[0]) < clip.x - 10 ||
        Math.min(a[0], b[0]) > clip.x + clip.width + 10 ||
        Math.max(a[1], b[1]) < clip.y - 10 ||
        Math.min(a[1], b[1]) > clip.y + clip.height + 10)
    ) {
      if (target <= start + d) target += interval * (1 + Math.floor((start + d - target) / interval))
      start += d
      continue
    }
    while (d > 0 && target <= start + d) {
      const t = (target - start) / d,
        dx = ((b[0] - a[0]) / d) * markSize,
        dy = ((b[1] - a[1]) / d) * markSize
      if (markSize > 0 && opacityAt(target) >= 0.99)
        marks.push({
          index: -1,
          kind: 'arrow',
          x: a[0] + (b[0] - a[0]) * t - dx / 2,
          y: a[1] + (b[1] - a[1]) * t - dy / 2,
          dx,
          dy,
          color: segmentColors?.[i] ?? color,
        })
      target += interval
    }
    start += d
  }
  return { points: projected, marks, runs }
}
