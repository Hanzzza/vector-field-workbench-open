// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
export type FilmPose = { time: number; intro: number; yaw: number; roll: number }
export interface Camera {
  basis: Float32Array
  // In CSS pixels, positive y up
  origin: number[]
  scale: number
  distance: number
}
export type FilmRequest = { surface: OffscreenCanvas } |
  { view: Camera; pose: FilmPose; w: number; h: number; width: number; height: number }
