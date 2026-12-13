// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
export interface Shot {
  yaw: number
  pitch: number
  zoom: number
  x: number
  y: number
}
export interface CameraKey extends Shot {
  at: number
}
export type Move = 'fixed' | 'orbit' | 'push' | 'custom'
export interface CameraPath {
  move: Move
  keys: CameraKey[]
}
export const anchorShot: Shot = { yaw: 0, pitch: 0, zoom: 1, x: 0, y: 0 }
export function firstKeys(): CameraKey[] {
  return [
    { ...anchorShot, at: 0 },
    { ...anchorShot, at: 0.5, yaw: 52, pitch: 18, zoom: 1.24 },
    { ...anchorShot, at: 1, yaw: 116, pitch: -4, zoom: 1.06 },
  ]
}

// Monotone Hermite tangents prevent the camera overshooting a framing
// limit at a key. Leave angles unwrapped so 0 → 360 is one full turn.
function channel(keys: CameraKey[], i: number, t: number, name: keyof Shot) {
  const get = (i: number) => (name === 'zoom' ? Math.log(keys[i].zoom) : keys[i][name])
  const h = (i: number) => keys[i + 1].at - keys[i].at
  const slope = (i: number) => (get(i + 1) - get(i)) / h(i)
  function tangent(i: number) {
    if (i === 0 || i === keys.length - 1) return 0
    const a = slope(i - 1),
      b = slope(i)
    if (a * b <= 0) return 0
    const p = 2 * h(i) + h(i - 1),
      q = h(i) + 2 * h(i - 1)
    return (p + q) / (p / a + q / b)
  }
  const blend = t * t * (3 - 2 * t)
  const value =
    get(i) * (1 - blend) +
    get(i + 1) * blend +
    h(i) * t * (1 - t) * ((1 - t) * tangent(i) - t * tangent(i + 1))
  return name === 'zoom' ? Math.exp(value) : value
}

export function cameraAt({ move, keys }: CameraPath, time: number): Shot {
  const t = Math.max(0, Math.min(1, time))
  if (move === 'orbit') return { ...anchorShot, yaw: t * 360 }
  if (move === 'push') {
    const u = t * t * (3 - 2 * t)
    return { ...anchorShot, yaw: 48 * u, pitch: 12 * u, zoom: Math.pow(1.65, u) }
  }
  if (move === 'fixed' || keys.length < 2) return anchorShot
  let i = 0
  while (i < keys.length - 2 && keys[i + 1].at < t) i++
  const f = (t - keys[i].at) / (keys[i + 1].at - keys[i].at)
  const at = (name: keyof Shot) => channel(keys, i, f, name)
  return { yaw: at('yaw'), pitch: at('pitch'), zoom: at('zoom'), x: at('x'), y: at('y') }
}
