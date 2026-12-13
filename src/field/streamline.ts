import type { Axes, Coordinates, FlowLine, GridAxis, PlaneAxes, Stop, XY } from '../contracts'
import { denseCorrection, norm, rk45 } from './rk45'

export type VectorAt = (p: XY) => XY
export const distance = (a: XY, b: XY) => norm(b[0] - a[0], b[1] - a[1])

interface Options<T extends Coordinates> {
  maxStep?: number
  relativeTolerance?: number
  budget?: number
  excludes?: (a: T, b: T, ma: number, mb: number, signedStep: number) => boolean
}
interface Branch<T extends Coordinates> {
  points: T[]
  magnitudes: number[]
  stop: Stop
}

// A near hit with aligned tangents is also common on slow spirals and
// shallow helices. Intersect the RK quartic interpolant with the transverse
// section, then test the actual displacement there. All lengths are scaled
// by the step, avoiding squares of very large or very small world distances.
function returnsTo<T extends Coordinates>(
  p: T,
  q: T,
  origin: T,
  k: Float64Array,
  step: number,
  tolerance: number,
) {
  const x = (p[0] - origin[0]) / step,
    y = (p[1] - origin[1]) / step,
    z = ((p[2] ?? 0) - (origin[2] ?? 0)) / step
  const u = (q[0] - origin[0]) / step,
    v = (q[1] - origin[1]) / step,
    w = ((q[2] ?? 0) - (origin[2] ?? 0)) / step
  const a = x * k[0] + y * k[1] + z * k[2],
    b = u * k[0] + v * k[1] + w * k[2]
  if (a > 0 || b < 0 || b <= a) return false
  const end = k[18] * k[0] + k[19] * k[1] + k[20] * k[2]
  let t = -a / (b - a)
  const qx = denseCorrection(k, 0),
    qy = denseCorrection(k, 1),
    qz = denseCorrection(k, 2)
  const e = qx * k[0] + qy * k[1] + qz * k[2]
  const c = 3 * (b - a) - 2 - end + e,
    d = 2 * (a - b) + 1 + end - 2 * e
  for (let j = 0; j < 2; j++)
    t -= (a + t * (1 + t * (c + t * (d + e * t)))) / (1 + t * (2 * c + t * (3 * d + 4 * e * t)))
  if (!(t >= 0 && t <= 1)) return false
  const r = 1 - t,
    h = t * t * (1 + 2 * r),
    l = t * r * r,
    m = -t * t * r,
    j = t * t * r * r
  const dx = x + (u - x) * h + l * k[0] + m * k[18] + j * qx
  const dy = y + (v - y) * h + l * k[1] + m * k[19] + j * qy
  const dz = z + (w - z) * h + l * k[2] + m * k[20] + j * qz
  const limit = Math.min(0.001, Math.max(2e-5, 32 * tolerance))
  return dx * dx + dy * dy + dz * dz <= limit * limit
}

// Index prior transverse sections, without a string key or a point object per
// lookup. A branch visits at most 4096 cells along either axis from the seed.
function sections<T extends Coordinates>(
  points: T[],
  seed: T,
  cap: number,
  k: Float64Array,
  sign: number,
  tolerance: number,
) {
  const heads = new Map<number, number>(),
    older: number[] = [],
    lengths: number[] = []
  const cellX = (p: T) => Math.floor((p[0] - seed[0]) / cap)
  const cellY = (p: T) => Math.floor((p[1] - seed[1]) / cap)
  function revisit(p: T, q: T, h: number, arc: number) {
    const ix = cellX(q),
      iy = cellY(q)
    const dx = q[0] - p[0],
      dy = q[1] - p[1]
    for (let y = iy - 1; y <= iy + 1; y++)
      for (let x = ix - 1; x <= ix + 1; x++) {
        let i = heads.get(x + y * 16384) ?? -1
        for (; i >= 0; i = older[i]) {
          if (arc - lengths[i] < 8 * h) continue
          const old = points[i],
            a = q[0] - old[0],
            b = q[1] - old[1]
          if (Math.abs(a) > h || Math.abs(b) > h || norm(a, b) > h) continue
          const u = p[0] - old[0],
            v = p[1] - old[1]
          if (norm(u, v) > cap) continue
          const tx = (points[i + 1][0] - old[0]) / cap,
            ty = (points[i + 1][1] - old[1]) / cap
          if (
            (dx / h) * tx + (dy / h) * ty >= 0.995 * norm(dx / h, dy / h) * norm(tx, ty) &&
            returnsTo(p, q, old, k, sign * h, tolerance)
          )
            return i
        }
      }
    return -1
  }
  function insert(p: T, arc: number) {
    const key = cellX(p) + cellY(p) * 16384
    older.push(heads.get(key) ?? -1)
    heads.set(key, lengths.length)
    lengths.push(arc)
  }
  return { revisit, insert }
}

export function* trace<T extends Coordinates>(
  at: (p: T) => T,
  axes: Axes<GridAxis>,
  seed: T,
  options: Options<T>,
): Generator<void, { points: T[]; magnitudes: number[]; stops: Stop[] }, void> {
  const three = axes.length === 3
  const cap = Math.min(...axes.map((a) => (a.max - a.min) / (a.count - 1) / 4), options.maxStep ?? Infinity)
  const tolerance = options.relativeTolerance ?? 1e-6
  const limit = Math.min(4096, options.budget ?? 4096)
  let used = 0
  const first = rk45(at, axes, true)
  const bad = first.start(seed)
  if (bad) return { points: [seed], magnitudes: [bad === 'zero' ? 0 : NaN], stops: [bad] }
  const tx = first.k[0],
    ty = first.k[1],
    tz = first.k[2],
    m0 = first.magnitude
  function branch(sign: number) {
    const solver = sign > 0 ? first : rk45(at, axes, true)
    solver.k[0] = tx
    solver.k[1] = ty
    solver.k[2] = tz
    solver.magnitude = m0
    const points: T[] = [seed],
      magnitudes = [m0]
    const visited = three ? undefined : sections(points, seed, cap, solver.k, sign, tolerance)
    // The grid limits the longest chord. It cannot tell us the radius of a
    // vortex around this seed. Give the first smooth step room to resolve it,
    // then use the accepted step as the scale for the usual 12 subdivisions.
    // All retries still count against the same integration budget.
    let minStep = cap * 2 ** -32
    let p = seed,
      h = cap,
      arc = 0
    const finish = (stop: Stop): Branch<T> => ({ points, magnitudes, stop })
    return function* run(ceiling: number): Generator<void, Branch<T>, void> {
      while (used < ceiling) {
        if (used > 0 && used % 32 === 0) yield
        used++
        const reason = solver.step(p, 0, sign * h)
        const q = solver.next
        if (reason === 'boundary') {
          // Converge inside the box before clipping the final substep. Do
          // not bridge a singularity (or another curve) on the terminal face.
          const hit = h * solver.fraction
          if (hit > cap * 1e-6) {
            h = Math.min(h * 0.8, hit * 0.99)
            continue
          }
          if (hit > 0 && (q[0] !== p[0] || q[1] !== p[1] || q[2] !== p[2])) {
            const invalid = solver.checkHit(0)
            if (invalid) return finish(invalid)
            if (options.excludes?.(p, q, solver.magnitude, solver.endMagnitude, sign * points.length))
              return finish('spacing')
            points.push(solver.copy())
            magnitudes.push(solver.endMagnitude)
          }
          return finish('boundary')
        }
        if (reason) {
          if (h / 2 < minStep) return finish(reason)
          h /= 2
          continue
        }
        const e = solver.error,
          err = norm(e[0], e[1], e[2]),
          tol = h * tolerance
        if (!(err <= tol)) {
          if (h / 2 < minStep) return finish('min-step')
          h /= 2
          continue
        }
        const length = norm(q[0] - p[0], q[1] - p[1], three ? q[2]! - p[2]! : 0)
        if (!(length > 0 && length <= cap * (1 + 1e-10))) return finish('min-step')
        if (options.excludes?.(p, q, solver.magnitude, solver.endMagnitude, sign * points.length))
          return finish('spacing')
        if (points.length > 8 && arc > 5 * h) {
          const a = q[0] - seed[0],
            b = q[1] - seed[1],
            c = three ? q[2]! - seed[2]! : 0
          const d = p[0] - seed[0],
            f = p[1] - seed[1],
            g = three ? p[2]! - seed[2]! : 0
          if (
            Math.abs(a) <= h &&
            Math.abs(b) <= h &&
            norm(a, b, c) <= h &&
            norm(d, f, g) <= cap &&
            solver.k[18] * tx + solver.k[19] * ty + solver.k[20] * tz >= 0.98 &&
            returnsTo(p, q, seed, solver.k, sign * h, tolerance) &&
            !options.excludes?.(p, seed, solver.magnitude, m0, sign * points.length)
          ) {
            points.push(seed)
            magnitudes.push(m0)
            return finish('closed')
          }
          const loop = visited?.revisit(p, q, h, arc) ?? -1
          if (
            loop >= 0 &&
            !options.excludes?.(p, points[loop], solver.magnitude, magnitudes[loop], sign * points.length)
          ) {
            points.push(points[loop])
            magnitudes.push(magnitudes[loop])
            return finish('closed')
          }
        }
        if (points.length === 1) minStep = Math.max(minStep, h / 4096)
        visited?.insert(p, arc)
        p = solver.copy()
        points.push(p)
        magnitudes.push(solver.endMagnitude)
        arc += length
        solver.commit()
        if (h !== cap || err > tol * 0.5)
          h = Math.min(cap, h * (err === 0 ? 2 : Math.max(0.5, Math.min(2, 0.9 * (tol / err) ** 0.2))))
      }
      return finish('budget')
    }
  }
  const forward = branch(1)
  let front = yield* forward(Math.ceil(limit / 2))
  const closed = (s: Branch<T>) => s.stop === 'closed' && s.points.at(-1) === seed
  if (closed(front)) return { points: front.points, magnitudes: front.magnitudes, stops: ['closed'] }
  const back = yield* branch(-1)(three ? used + Math.floor(limit / 2) : limit)
  if (!three && front.stop === 'budget' && used < limit) front = yield* forward(limit)
  if (closed(front)) return { points: front.points, magnitudes: front.magnitudes, stops: ['closed'] }
  if (closed(back))
    return { points: back.points.reverse(), magnitudes: back.magnitudes.reverse(), stops: ['closed'] }
  const points = back.points.reverse(),
    magnitudes = back.magnitudes.reverse()
  for (let i = 1; i < front.points.length; i++) {
    points.push(front.points[i])
    magnitudes.push(front.magnitudes[i])
  }
  return { points, magnitudes, stops: [back.stop, front.stop] }
}
export function* integrationSteps(
  at: VectorAt,
  axes: PlaneAxes,
  seed: XY,
  options: Options<XY> = {},
): Generator<void, FlowLine & { magnitudes: number[] }, void> {
  const line = yield* trace(at, axes, seed, options)
  return { ...line, closed: line.stops.includes('closed') }
}
export function integrate(...args: Parameters<typeof integrationSteps>) {
  const job = integrationSteps(...args)
  let step = job.next()
  while (!step.done) step = job.next()
  return step.value
}
