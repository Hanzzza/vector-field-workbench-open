import type { VolumeAxes, VolumeDensityConfig, VolumeDensityResult } from '../contracts'
import { strengthWeight } from './density'

type Velocity = (x: number, y: number, z: number, out: Float64Array) => boolean

/** In physical units. A camera operation never changes the reference volume. */
export function volumeSpacing(weight: number, near: number, far: number) {
  // Algebraically identical to the inverse cube root of the interpolated number density.
  return near / Math.cbrt(weight + (1 - weight) * (near / far) ** 3)
}

export function sampleVolumeDensity(
  axes: VolumeAxes,
  at: Velocity,
  config: VolumeDensityConfig,
  frozenM?: number | null,
  preview = false,
): VolumeDensityResult {
  const span = axes.map((a) => a.max - a.min),
    side = Math.max(...span)
  const scale = 1 / Math.cbrt(config.densityFactor ?? 1)
  const separation = (base: number) => side * (Math.max(1, Math.min(40, base * scale)) / 100)
  const near = separation(config.minPercent),
    far = separation(config.maxPercent)
  const v = new Float64Array(3)
  const values: number[] = []
  for (let k = 0; k < 13; k++)
    for (let j = 0; j < 13; j++)
      for (let i = 0; i < 13; i++) {
        if (
          !at(
            axes[0].min + span[0] * (i / 12),
            axes[1].min + span[1] * (j / 12),
            axes[2].min + span[2] * (k / 12),
            v,
          )
        )
          continue
        const m = Math.hypot(v[0], v[1], v[2])
        if (m > 0 && Number.isFinite(m)) values.push(m)
      }
  const locked = config.lockedM ?? frozenM
  // A manual reference can expose valid regions missed by all reference nodes.
  const M =
    locked ?? (values.length ? values.sort((a, b) => a - b)[Math.ceil(0.95 * values.length) - 1] : null)
  const referenceMagnitudes = Float64Array.from(values)
  const length = 0.78 * near
  if (M == null)
    return { referenceMagnitudes, samples: new Float64Array(), M, length, attempts: 0, limit: null }

  let state = config.randomSeed >>> 0
  function random() {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return state / 4294967296
  }
  // A one-cell halo removes clamping from all 27 neighbour probes. Check
  // the home bucket first. Each other bucket stores its own largest radius,
  // so its box can be rejected before visiting individual arrows.
  const cell = Math.max(far, side / 48)
  const [nx, ny, nz] = span.map((s) => Math.floor(s / cell) + 3)
  const heads = new Uint16Array(nx * ny * nz),
    maxR2 = new Float64Array(heads.length)
  const offsets = new Int32Array(27),
    faces = new Uint8Array(81),
    dist2 = new Float64Array(7)
  let k = 0
  for (let ring = 0; ring <= 3; ring++)
    for (let dz = -1; dz <= 1; dz++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if (dx * dx + dy * dy + dz * dz !== ring) continue
          offsets[k] = dx + nx * (dy + ny * dz)
          faces[3 * k] = dx === 0 ? 0 : dx === -1 ? 1 : 2
          faces[3 * k + 1] = dy === 0 ? 0 : dy === -1 ? 3 : 4
          faces[3 * k + 2] = dz === 0 ? 0 : dz === -1 ? 5 : 6
          k++
        }
  const metric = side > 1e140 || side < 1e-140 ? 1 / side : 1
  const ratio = (near / far) ** 3
  // Shuffle all strata in every sweep, including the preview. A short budget
  // consequently spans the volume rather than filling the first few z planes.
  const strata = span.map((s) => Math.max(1, Math.min(32, Math.ceil(s / near))))
  const order = new Uint32Array(strata[0] * strata[1] * strata[2])
  for (let i = 0; i < order.length; i++) order[i] = i
  const arrowLimit = preview ? 1200 : 4000,
    attemptLimit = preview ? 16000 : 120000
  const samples = new Float64Array(arrowLimit * 8),
    older = new Uint16Array(arrowLimit)
  let count = 0,
    attempts = 0,
    lastAccepted = 0
  while (count < arrowLimit && attempts < attemptLimit && attempts - lastAccepted < 4096) {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1)),
        old = order[i]
      order[i] = order[j]
      order[j] = old
    }
    trial: for (let pos = 0; pos < order.length; pos++) {
      const stratum = order[pos]
      if (count === arrowLimit || attempts === attemptLimit || attempts - lastAccepted >= 4096) break
      attempts++
      const row = Math.floor(stratum / strata[0])
      const x = axes[0].min + span[0] * (((stratum % strata[0]) + random()) / strata[0])
      const y = axes[1].min + span[1] * (((row % strata[1]) + random()) / strata[1])
      const z = axes[2].min + span[2] * ((Math.floor(row / strata[1]) + random()) / strata[2])
      if (!at(x, y, z, v)) continue
      const m = Math.hypot(v[0], v[1], v[2])
      if (!(m > 0) || !Number.isFinite(m)) continue
      const w = strengthWeight(m, M, config)
      const d = Math.max(near, Math.min(far, near / Math.cbrt(w + (1 - w) * ratio)))
      const X = x - axes[0].min,
        Y = y - axes[1].min,
        Z = z - axes[2].min
      const ix = Math.floor(X / cell),
        iy = Math.floor(Y / cell),
        iz = Math.floor(Z / cell)
      const key = ix + 1 + nx * (iy + 1 + ny * (iz + 1))
      const a0 = X - ix * cell,
        b0 = Y - iy * cell,
        c0 = Z - iz * cell
      const d2 = (d * metric) ** 2
      dist2[1] = (a0 * metric) ** 2
      dist2[2] = ((cell - a0) * metric) ** 2
      dist2[3] = (b0 * metric) ** 2
      dist2[4] = ((cell - b0) * metric) ** 2
      dist2[5] = (c0 * metric) ** 2
      dist2[6] = ((cell - c0) * metric) ** 2
      for (let t = 0; t < 27; t++) {
        const id = key + offsets[t]
        let entry = heads[id]
        if (!entry) continue
        const min2 = dist2[faces[3 * t]] + dist2[faces[3 * t + 1]] + dist2[faces[3 * t + 2]]
        if (min2 > Math.max(d2, maxR2[id])) continue
        while (entry) {
          const o = (entry - 1) * 8
          const dx = (x - samples[o]) * metric,
            dy = (y - samples[o + 1]) * metric,
            dz = (z - samples[o + 2]) * metric
          const r = Math.max(d, samples[o + 7]) * metric
          if (dx * dx + dy * dy + dz * dz < r * r) continue trial
          entry = older[entry - 1]
        }
      }
      const n = count * 8
      older[count] = heads[key]
      heads[key] = count + 1
      maxR2[key] = Math.max(maxR2[key], d2)
      samples[n] = x
      samples[n + 1] = y
      samples[n + 2] = z
      const largest = Math.max(Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2]))
      const a = v[0] / largest,
        b = v[1] / largest,
        c = v[2] / largest,
        norm = Math.hypot(a, b, c)
      samples[n + 3] = a / norm
      samples[n + 4] = b / norm
      samples[n + 5] = c / norm
      samples[n + 6] = m
      samples[n + 7] = d
      count++
      lastAccepted = attempts
    }
  }
  const sampled = samples.slice(0, count * 8)
  return {
    referenceMagnitudes: referenceMagnitudes.length
      ? referenceMagnitudes
      : Float64Array.from({ length: count }, (_, i) => sampled[8 * i + 6]),
    samples: sampled,
    M,
    length,
    attempts,
    limit: count === arrowLimit ? 'arrows' : attempts === attemptLimit ? 'attempts' : null,
  }
}
