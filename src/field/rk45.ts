import type { Axes, Coordinates, GridAxis } from '../contracts'

// Dormand–Prince 5(4). k1 is the accepted endpoint derivative from the
// preceding step. Stages 2…6 and the new endpoint k7 are six fresh samples.
// Store stages 2…6 as differences from k1: a constant field advances by
// exactly h*f and the embedded estimator vanishes without cancellation.
const timeFraction = Float64Array.of(0, 1 / 5, 3 / 10, 4 / 5, 8 / 9, 1, 1)
function increment(k: Float64Array, i: number, s: number) {
  switch (s) {
    case 1:
      return k[i] / 5
    case 2:
      return (3 / 10) * k[i] + (9 / 40) * k[i + 3]
    case 3:
      return (4 / 5) * k[i] - (56 / 15) * k[i + 3] + (32 / 9) * k[i + 6]
    case 4:
      return (8 / 9) * k[i] - (25360 / 2187) * k[i + 3] + (64448 / 6561) * k[i + 6] - (212 / 729) * k[i + 9]
    case 5:
      return (
        k[i] -
        (355 / 33) * k[i + 3] +
        (46732 / 5247) * k[i + 6] +
        (49 / 176) * k[i + 9] -
        (5103 / 18656) * k[i + 12]
      )
    default:
      return (
        k[i] +
        (500 / 1113) * k[i + 6] +
        (125 / 192) * k[i + 9] -
        (2187 / 6784) * k[i + 12] +
        (11 / 84) * k[i + 15]
      )
  }
}

export function norm(x: number, y: number, z = 0) {
  const s = x * x + y * y + z * z
  return s > 1e-280 && s < Infinity ? Math.sqrt(s) : Math.hypot(x, y, z)
}

type Status = 'boundary' | 'invalid' | 'zero' | 'discontinuity' | undefined
type Sample<T extends Coordinates> = (point: T, time: number) => ArrayLike<number>
export function rk45<T extends Coordinates>(at: Sample<T>, axes: Axes<GridAxis>, arc: boolean) {
  const n = axes.length,
    spatial = n === 3
  const k = new Float64Array(21),
    error = new Float64Array(3)
  const next = spatial ? ([0, 0, 0] as [number, number, number]) : ([0, 0] as [number, number])
  const point = next as unknown as T
  const state = { next: point, error, k, magnitude: 0, endMagnitude: 0, fraction: 1 }
  const minX = axes[0].min,
    maxX = axes[0].max,
    minY = axes[1].min,
    maxY = axes[1].max
  const minZ = axes[2]?.min ?? -Infinity,
    maxZ = axes[2]?.max ?? Infinity
  const cosLimit = spatial ? 0.98 : 0.985

  function read(p: T, t: number, offset: number): Status {
    const f = at(p, t)
    if (f.length !== n) return 'invalid'
    let x = f[0],
      y = f[1],
      z = spatial ? f[2] : 0
    if (arc) {
      const m =
        offset === 0 || offset === 18 ? (spatial ? Math.hypot(x, y, z) : Math.hypot(x, y)) : norm(x, y, z)
      if (!Number.isFinite(m)) return 'invalid'
      if (!m) return 'zero'
      if (m < 2.2250738585072014e-308) {
        const scale = Math.max(Math.abs(x), Math.abs(y), Math.abs(z))
        x /= scale
        y /= scale
        z /= scale
        const r = norm(x, y, z)
        x /= r
        y /= r
        z /= r
      } else {
        x /= m
        y /= m
        z /= m
      }
      if (offset === 0) state.magnitude = m
      else {
        const start = state.magnitude
        if (x * k[0] + y * k[1] + z * k[2] < cosLimit || m < 0.2 * start || start < 0.2 * m)
          return 'discontinuity'
        if (offset === 18) state.endMagnitude = m
      }
    } else if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return 'invalid'
    if (offset && offset !== 18) {
      x -= k[0]
      y -= k[1]
      z -= k[2]
    }
    k[offset] = x
    k[offset + 1] = y
    k[offset + 2] = z
  }
  function start(p: T, t = 0): Status {
    if (
      !Number.isFinite(t) ||
      !Number.isFinite(p[0]) ||
      !Number.isFinite(p[1]) ||
      (spatial && !Number.isFinite(p[2]))
    )
      return 'invalid'
    if (
      p[0] < minX ||
      p[0] > maxX ||
      p[1] < minY ||
      p[1] > maxY ||
      (spatial && (p[2]! < minZ || p[2]! > maxZ))
    )
      return 'boundary'
    return read(p, t, 0)
  }
  function clip(p: T, s: number): Status {
    // Never evaluate the field outside the box. Keep the first face hit and
    // the corresponding fraction of the trial step for a much shorter retry.
    let face = -1,
      bound = 0,
      u = 1
    for (let j = 0; j < n; j++) {
      const v = next[j]!,
        a = axes[j]!
      if (v >= a.min && v <= a.max) continue
      if (!Number.isFinite(v)) return 'invalid'
      const b = v < a.min ? a.min : a.max
      const r = (b - p[j]!) / (v - p[j]!)
      if (r <= u) {
        face = j
        bound = b
        u = r
      }
    }
    if (face === -1) return 'invalid'
    for (let j = 0; j < n; j++) {
      const a = axes[j]!
      next[j] = j === face ? bound : Math.max(a.min, Math.min(a.max, p[j]! + u * (next[j]! - p[j]!)))
    }
    state.fraction = timeFraction[s] * u
    return 'boundary'
  }
  function step(p: T, t: number, h: number): Status {
    state.fraction = 1
    for (let s = 1; s <= 6; s++) {
      next[0] = p[0] + h * increment(k, 0, s)
      next[1] = p[1] + h * increment(k, 1, s)
      if (spatial) next[2] = p[2]! + h * increment(k, 2, s)
      if (
        !(
          next[0] >= minX &&
          next[0] <= maxX &&
          next[1] >= minY &&
          next[1] <= maxY &&
          (!spatial || (next[2]! >= minZ && next[2]! <= maxZ))
        )
      )
        return clip(p, s)
      const reason = read(point, t + h * timeFraction[s], 3 * s)
      if (reason) return reason
    }
    for (let i = 0; i < n; i++)
      error[i] =
        h *
        ((71 / 16695) * k[i + 6] -
          (71 / 1920) * k[i + 9] +
          (17253 / 339200) * k[i + 12] -
          (22 / 525) * k[i + 15] +
          (k[i + 18] - k[i]) / 40)
  }
  function commit() {
    k[0] = k[18]
    k[1] = k[19]
    k[2] = k[20]
    state.magnitude = state.endMagnitude
  }
  function copy() {
    return (spatial ? [next[0], next[1], next[2]] : [next[0], next[1]]) as unknown as T
  }
  return Object.assign(state, {
    start,
    step,
    commit,
    copy,
    checkHit: (time: number) => read(point, time, 18),
  })
}

// Leading coefficient of Shampine's quartic continuous extension of
// Dormand–Prince. In the endpoint-Hermite basis this multiplies u²(1-u)².
// The coefficients sum to zero, so differences from k1 are sufficient.
export function denseCorrection(k: Float64Array, j: number) {
  return (
    (87487479700 / 32700410799) * k[j + 6] -
    (10690763975 / 1880347072) * k[j + 9] +
    (701980252875 / 199316789632) * k[j + 12] -
    (1453857185 / 822651844) * k[j + 15] +
    (69997945 / 29380423) * (k[j + 18] - k[j])
  )
}
