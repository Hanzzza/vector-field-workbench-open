import type { DensityArrow, FlowConfig, PlaneAxes, XY } from '../contracts'
import type { VectorAt } from './streamline'

export function strengthWeight(m: number, M: number, c: Pick<FlowConfig, 'weight' | 'gamma'>) {
  const u = Math.min(1, Math.max(0, m / M))
  if (c.weight === 'log') return Math.log1p(9 * u) / Math.log(10)
  return c.weight === 'power' ? u ** c.gamma : u
}
export function spacing(m: number, M: number, c: FlowConfig) {
  const w = strengthWeight(m, M, c)
  if (c.mode === 'densityB') return 1 / ((1 - w) / c.lineMax + w / c.lineMin)
  return 1 / Math.sqrt((1 - w) / c.dmax ** 2 + w / c.dmin ** 2)
}
export function referenceUnit(axes: PlaneAxes, c: FlowConfig) {
  return Math.max(...axes.map((a) => a.max - a.min)) / c.referencePixels
}
// Fixed independent lattice: preview density, seeds and candidate acceptance
// cannot bias the P95 towards strong regions.
export function estimateM(axes: PlaneAxes, at: VectorAt, locked: number | null = null) {
  const values: number[] = []
  const point: [number, number] = [0, 0]
  for (let j = 0; j < 33; j++)
    for (let i = 0; i < 33; i++) {
      const x = axes[0],
        y = axes[1]
      point[0] = x.min + (x.max - x.min) * (i / 32)
      point[1] = y.min + (y.max - y.min) * (j / 32)
      const v = at(point)
      const m = Math.hypot(v[0], v[1])
      if (m > 0 && Number.isFinite(m)) {
        if (locked !== null) return locked
        values.push(m)
      }
    }
  if (!values.length) return null
  values.sort((a, b) => a - b)
  return values[Math.ceil(values.length * 0.95) - 1] ?? null
}
// Shuffle a bounded lattice once per pass, then jitter inside each stratum.
// Even a truncated first pass covers the whole domain.
function candidateCursor(axes: PlaneAxes, unit: number, radius: number, seed: number, count: number) {
  let state = seed >>> 0
  function random() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 4294967296
  }
  const [x, y] = axes,
    width = x.max - x.min,
    height = y.max - y.min
  const cols = Math.max(1, Math.min(128, Math.ceil(width / (radius * unit))))
  const rows = Math.max(1, Math.min(128, Math.ceil(height / (radius * unit))))
  const order = new Uint32Array(cols * rows)
  for (let i = 0; i < order.length; i++) order[i] = i
  let produced = 0,
    cursor = order.length
  return (out: [number, number]) => {
    if (produced++ >= count) return false
    if (cursor === order.length) {
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1)),
          v = order[i]
        order[i] = order[j]
        order[j] = v
      }
      cursor = 0
    }
    const index = order[cursor++]
    out[0] = x.min + width * (((index % cols) + random()) / cols)
    out[1] = y.min + height * ((Math.floor(index / cols) + random()) / rows)
    return true
  }
}
export function* candidates(...args: Parameters<typeof candidateCursor>): Generator<XY> {
  const next = candidateCursor(...args),
    p: [number, number] = [0, 0]
  while (next(p)) yield [p[0], p[1]]
}
// Each equally sized legend strip samples a uniform positive field with the
// production rejection rule. Coordinates are in a 240 × 54 reference-pixel strip.
let lastLegend: { key: string; samples: XY[][] } | undefined
export function legendSamples(c: FlowConfig) {
  const key = [c.dmin, c.dmax, c.weight, c.gamma].join(',')
  if (lastLegend?.key === key) return lastLegend.samples
  const box: PlaneAxes = [
    { min: 0, max: 240, count: 33 },
    { min: 0, max: 54, count: 33 },
  ]
  const samples = [0.05, 0.5, 1].map((u) =>
    sampleArrows(box, () => [u, 0], { ...c, referencePixels: 240, randomSeed: 42 }, 1).arrows.map(
      (a) => a.point,
    ),
  )
  lastLegend = { key, samples }
  return samples
}
export function sampleArrows(axes: PlaneAxes, at: VectorAt, c: FlowConfig, M: number) {
  const unit = referenceUnit(axes, c)
  const w = (axes[0].max - axes[0].min) / unit,
    h = (axes[1].max - axes[1].min) / unit
  const limit = Math.min(150000, Math.max(256, Math.ceil((60 * w * h) / c.dmin ** 2)))
  const cell = Math.max(c.dmax, Math.max(w, h) / 512)
  const stride = Math.floor(w / cell) + 3
  const head = new Uint16Array(stride * (Math.floor(h / cell) + 3)),
    older = new Uint16Array(5000)
  const coords = new Float64Array(5000 * 3)
  const offsets = Int32Array.of(0, -1, 1, -stride, stride, -stride - 1, -stride + 1, stride - 1, stride + 1)
  const arrows: DensityArrow[] = []
  const strengths = new Float64Array(5000)
  const p: [number, number] = [0, 0]
  const next = candidateCursor(axes, unit, c.dmin, c.randomSeed, limit)
  let attempts = 0
  // Use reference-pixel coordinates to avoid overflow or underflow in d².
  trial: while (next(p)) {
    attempts++
    const v = at(p),
      u = v[0],
      f = v[1],
      m = Math.hypot(u, f)
    if (!(m > 0 && Number.isFinite(m))) continue
    const x = (p[0] - axes[0].min) / unit,
      y = (p[1] - axes[1].min) / unit
    const d = spacing(m, M, c),
      r2 = d * d
    const id = (1 + Math.floor(y / cell)) * stride + 1 + Math.floor(x / cell)
    for (let k = 0; k < 9; k++) {
      for (let j = head[id + offsets[k]]; j; j = older[j - 1]) {
        const o = (j - 1) * 3,
          dx = x - coords[o],
          dy = y - coords[o + 1]
        if (dx * dx + dy * dy < Math.max(r2, coords[o + 2])) continue trial
      }
    }
    const i = arrows.length
    older[i] = head[id]
    head[id] = i + 1
    coords[3 * i] = x
    coords[3 * i + 1] = y
    coords[3 * i + 2] = r2
    const largest = Math.max(Math.abs(u), Math.abs(f)),
      a = u / largest,
      b = f / largest,
      length = Math.hypot(a, b)
    strengths[i] = m
    arrows.push({ point: [p[0], p[1]], direction: [a / length, b / length], spacing: d * unit })
    if (arrows.length === 5000) break
  }
  return {
    arrows,
    arrowMagnitudes: strengths.slice(0, arrows.length),
    attempts,
    capped: arrows.length === 5000 || attempts === 150000,
  }
}
