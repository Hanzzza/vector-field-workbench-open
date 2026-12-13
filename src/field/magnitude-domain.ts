import type { ColorDomain, PlotStyle, SampleBatch } from '../contracts'
const quantiles = new WeakMap<Float64Array, ColorDomain>()
export function domain(magnitudes: Float64Array, range: PlotStyle['range'] = 'full'): ColorDomain {
  if (range === 'percentile') {
    const cached = quantiles.get(magnitudes)
    if (cached) return cached
    const sorted = magnitudes.filter((v) => v > 0 && Number.isFinite(v)).sort()
    const first = sorted[0] ?? 0,
      last = sorted[sorted.length - 1] ?? 0
    const percentile = (p: number) => {
      const index = (sorted.length - 1) * p,
        i = Math.floor(index)
      return sorted[i] + (sorted[Math.ceil(index)] - sorted[i]) * (index - i)
    }
    let min = first,
      max = last,
      bounds: ColorDomain['bounds'] = 'percentile'
    if (last - first <= 1e-12 * last) min = max
    else {
      min = percentile(0.05)
      max = percentile(0.95)
      if (max <= min) {
        min = first
        max = last
        bounds = 'full'
      }
    }
    const result = { min, max, positiveMin: min || null, bounds }
    quantiles.set(magnitudes, result)
    return result
  }
  let min = Infinity,
    max = 0,
    positiveMin = Infinity
  for (const m of magnitudes)
    if (Number.isFinite(m)) {
      min = Math.min(min, m)
      max = Math.max(max, m)
      if (m > 0) positiveMin = Math.min(positiveMin, m)
    }
  return {
    min: min === Infinity ? 0 : min,
    max,
    positiveMin: positiveMin === Infinity ? null : positiveMin,
  }
}

// Equal increments in world-space arclength. Counting adaptive RK vertices
// directly would give the last few microns near a pole most of the colour ramp.
export function trailSamples(lines: NonNullable<SampleBatch['global3']>, count = 12288) {
  const lengths = new Float64Array(lines.reduce((n, l) => n + Math.max(0, l.points.length - 1), 0))
  let n = 0,
    total = 0
  for (const { points } of lines) {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i]
      total += lengths[n++] = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
    }
  }
  if (!(total > 0) || !Number.isFinite(total)) return new Float64Array()
  const result = new Float64Array(count)
  let arc = 0,
    next = 0
  n = 0
  for (const { points, magnitudes } of lines) {
    for (let i = 1; i < points.length; i++) {
      arc += lengths[n++]
      while (next < count && arc >= total * ((next + 0.5) / count)) {
        result[next++] = 0.5 * magnitudes[i - 1] + 0.5 * magnitudes[i]
      }
    }
  }
  return result
}
