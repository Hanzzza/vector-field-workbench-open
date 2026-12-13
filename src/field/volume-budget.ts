// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { maxLightTrails, maxVolumeLines, type VolumeAxes } from '../contracts'

// A family of curves fills a cross section. Give slender volumes a
// smaller budget, without forcing the user to pick a seed count. Store
// the resulting integer in the existing scene slot for reproducibility.
function baseline(axes: VolumeAxes, light: boolean) {
  const [w, h, d] = axes.map((a) => a.max - a.min)
  const aspect = Math.sqrt((w * h + h * d + w * d) / 3) / Math.max(w, h, d)
  const resolution = Math.cbrt(axes.reduce((p, a) => p * a.count, 1)) / 13
  const fraction = Math.max(0.5, Math.min(1, Math.sqrt(aspect * resolution)))
  return Math.round(64 * fraction) * (light ? 4 : 1)
}
export function volumeBudget(axes: VolumeAxes, light: boolean, density = 1) {
  const ideal = baseline(axes, light) * density
  return Math.min(light ? maxLightTrails : maxVolumeLines, Math.max(8, 2 * Math.round(ideal / 2)))
}
export function relativeLines(axes: VolumeAxes, light: boolean, count: number) {
  return Math.round((20 * count) / baseline(axes, light)) / 20
}
