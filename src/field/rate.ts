// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import type { SceneSettings } from '../contracts'

export const rates = [12, 24, 30, 60] as const
export type SequenceRate = (typeof rates)[number]

// v5 encodes a ten-second reference frame count: 240 denotes 24 fps.
// The first three legacy options instead recorded a fixed frame count.
// Keep their original payload on import, map them once for the current interval.
export function playbackRate(target: SceneSettings['sequenceFrames'], duration: number): SequenceRate {
  const requested = !target ? 24 : target >= 120 ? target / 10 : target / Math.max(0.01, duration)
  return rates.reduce((best, fps) => (Math.abs(fps - requested) < Math.abs(best - requested) ? fps : best))
}
export function sequenceLength(rate: SequenceRate, duration: number) {
  return Math.max(2, Math.min(600, Math.round(rate * duration)))
}
