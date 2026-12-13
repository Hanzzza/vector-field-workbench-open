import type { Axes, GridAxis, PointError, SampleBatch, SampleRequest } from '../contracts'
import { fieldEvaluator } from './calculus'

export const grid: readonly [GridAxis, GridAxis] = [
  { min: -2, max: 2, count: 33 },
  { min: -2, max: 2, count: 33 },
]

export function sample(
  { id, axes, programs, environment, visibleAxes }: SampleRequest,
  velocity?: ReturnType<typeof import('./velocity').exactVelocity>,
  omitComponents = false,
): SampleBatch {
  if (axes.length !== programs.length) throw new Error('轴数与分量数不一致。')
  for (const { min, max, count } of axes) {
    if (
      !Number.isFinite(min) ||
      !Number.isFinite(max - min) ||
      max <= min ||
      !Number.isInteger(count) ||
      count < 2 ||
      count > (axes.length === 3 ? 33 : visibleAxes ? 207 : 129)
    )
      throw new Error('网格范围或点数无效。')
  }
  const size = axes.reduce((n, axis) => n * axis.count, 1)
  if (size > (visibleAxes && axes.length === 2 ? 207 ** 2 : 35937)) throw new Error('网格超过采样预算。')
  const vectorSize = omitComponents ? 0 : size
  // A resident velocity plan serves archived frames. Bind diagnostics only
  // on its first fault, avoiding a second set of frame-invariant operations.
  let at = velocity ? undefined : fieldEvaluator(programs, environment)
  const vector = at?.result.vector ?? new Float64Array(3)
  const components: Axes<Float64Array> =
    programs.length === 2
      ? [new Float64Array(vectorSize), new Float64Array(vectorSize)]
      : [new Float64Array(vectorSize), new Float64Array(vectorSize), new Float64Array(vectorSize)]
  const magnitudes = new Float64Array(size)
  const status = new Uint8Array(size)
  const errors = new Map<number, PointError>()
  const ox = visibleAxes ? (axes[0].count - visibleAxes[0].count) / 2 : 0
  const oy = visibleAxes ? (axes[1].count - visibleAxes[1].count) / 2 : 0
  const anomalies = new Map<string, { error: PointError; count: number }>()
  function record(index: number, error: PointError) {
    if (!errors.has(index)) errors.set(index, error)
    if (visibleAxes) {
      const x = (index % axes[0].count) - ox,
        y = Math.floor(index / axes[0].count) - oy
      if (x < 0 || x >= visibleAxes[0].count || y < 0 || y >= visibleAxes[1].count) return
    }
    const key = JSON.stringify(error),
      entry = anomalies.get(key)
    if (entry) entry.count++
    else anomalies.set(key, { error, count: 1 })
  }
  const coordinates = axes.map(({ min, max, count }) => {
    const axis = new Float64Array(count)
    for (let j = 0; j < count; j++) axis[j] = min + (max - min) * (j / (count - 1))
    return axis
  })
  const [xs, ys, zs] = coordinates
  let ix = 0,
    iy = 0,
    iz = 0
  // Axis 0 varies fastest. Advance integer cursors instead of dividing at every axis.
  for (let i = 0; i < size; i++) {
    const x = xs[ix],
      y = ys[iy],
      z = zs?.[iz] ?? 0
    if (++ix === xs.length) {
      ix = 0
      if (++iy === ys.length) {
        iy = 0
        iz++
      }
    }
    if (!velocity || !velocity(x, y, z, vector)) {
      at ??= fieldEvaluator(programs, environment)
      const valid = at.valueInto(x, y, z)
      if (velocity) vector.set(at.result.vector)
      if (!valid) {
        const result = at.readValue()
        for (let k = 0; k < programs.length; k++) {
          const e = result.faults[k]
          if (e && (e.component === k || (k === 0 && e.component < 0))) record(i, e)
        }
      }
    }
    if (!omitComponents) for (let k = 0; k < programs.length; k++) components[k][i] = vector[k]
    const magnitude =
      axes.length === 2 ? Math.hypot(vector[0], vector[1]) : Math.hypot(vector[0], vector[1], vector[2])
    if (!Number.isFinite(magnitude) && !errors.has(i)) {
      // No single subexpression overflowed. The aggregate norm did.
      record(i, { reason: 'nonfinite', component: -1, span: { start: 0, end: 0 } })
    }
    const error = errors.size ? errors.get(i) : undefined
    magnitudes[i] = error ? NaN : magnitude
    if (error) status[i] = error.reason === 'division-by-zero' ? 1 : 2
  }
  if (visibleAxes && axes.length === 2) {
    const [vx, vy] = visibleAxes,
      nx = axes[0].count
    const visibleMagnitudes = new Float64Array(vx.count * vy.count)
    let visibleErrors = 0
    for (let j = 0; j < vy.count; j++) {
      const first = (oy + j) * nx + ox
      visibleMagnitudes.set(magnitudes.subarray(first, first + vx.count), j * vx.count)
      for (let i = 0; i < vx.count; i++) if (status[first + i]) visibleErrors++
    }
    return {
      id,
      components,
      magnitudes,
      status,
      errors,
      anomalies: [...anomalies.values()],
      visibleMagnitudes,
      visibleErrors,
    }
  }
  return { id, components, magnitudes, status, errors, anomalies: [...anomalies.values()] }
}
