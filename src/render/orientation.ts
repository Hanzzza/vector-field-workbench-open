// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import type { Matrix4 } from 'three'
import type { Orbit, XYZ } from '../contracts'

export const compassAxes = ['X', 'Y', 'Z'] as const
export type AxisName = (typeof compassAxes)[number]
export type Pole = `${'+' | '-'}${AxisName}`
export type AxialView = 'XY' | 'XZ' | 'YZ' | 'iso'
export type ViewTarget = AxialView | Pole

const directions: Record<ViewTarget, XYZ> = {
  XY: [0, 0, 1],
  XZ: [0, -1, 0],
  YZ: [1, 0, 0],
  iso: [1, -1, 1],
  '+X': [1, 0, 0],
  '-X': [-1, 0, 0],
  '+Y': [0, 1, 0],
  '-Y': [0, -1, 0],
  '+Z': [0, 0, 1],
  '-Z': [0, 0, -1],
}
export function viewDirection(target: ViewTarget) {
  return directions[target]
}

export function alignedTarget(orbit: Orbit): Pole | 'iso' | undefined {
  if (orbit.orthoHeight === undefined) return
  const dir = orbit.eye.map((p, i) => p - orbit.target[i])
  const distance = Math.hypot(...dir)
  if (!distance) return
  const index = dir.findIndex((d) => Math.abs(d / distance) > 1 - 5e-10)
  if (index >= 0) return `${dir[index] > 0 ? '+' : '-'}${compassAxes[index]}`
  if (dir.every((d, i) => Math.abs(d / distance - directions.iso[i] / Math.sqrt(3)) < 1e-5)) return 'iso'
}

export function alignedView(orbit: Orbit): AxialView | undefined {
  const target = alignedTarget(orbit)
  if (!target || target === 'iso') return target
  return target[1] === 'X' ? 'YZ' : target[1] === 'Y' ? 'XZ' : 'XY'
}

export function nextPole(axis: AxisName, aligned?: Pole | 'iso'): Pole {
  return aligned === '+' + axis ? `-${axis}` : `+${axis}`
}

// Rotation only. Panning, zoom and device pixel ratio never move the compass.
// Project the true tips first. Where two tips coincide (including an end-on
// view), keep the centre clickable and fan out just the labels with leaders.
export function compassLayout(view: Matrix4) {
  const r = view.elements
  const tips = compassAxes.map((axis, i) => {
    const dx = 43 * r[4 * i],
      dy = -43 * r[4 * i + 1]
    return { axis, dx, dy, x: dx, y: dy, depth: r[4 * i + 2] }
  })
  const placed = [{ x: 0, y: 0 }]
  for (const tip of [...tips].sort((a, b) => Math.abs(a.depth) - Math.abs(b.depth))) {
    const { dx, dy } = tip
    const free = (x: number, y: number) => placed.every((p) => Math.hypot(p.x - x, p.y - y) >= 28)
    if (!free(dx, dy)) {
      const angle = Math.hypot(dx, dy) < 0.1 ? (3 * Math.PI) / 4 : Math.atan2(dy, dx)
      let best = Infinity
      for (const radius of [29, 36, 43]) {
        for (let i = 0; i < 72; ++i) {
          const a = angle + (i * Math.PI) / 36
          const x = radius * Math.cos(a),
            y = radius * Math.sin(a)
          const distance = (x - dx) ** 2 + (y - dy) ** 2 + i * 1e-8
          if (distance < best && free(x, y)) {
            best = distance
            tip.x = x
            tip.y = y
          }
        }
      }
    }
    placed.push(tip)
  }
  return tips
}
