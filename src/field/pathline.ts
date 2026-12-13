import type {
  Axes,
  Coordinates,
  GridAxis,
  ParticleSeed,
  ParticleTrail,
  ParticleStop,
  SampleRequest,
} from '../contracts'
import { exactVelocity } from './velocity'
import { denseCorrection, rk45 } from './rk45'

interface IntegratedPath {
  points: Coordinates[]
  times: number[]
  slopes: number[]
  corrections: number[]
  stop: ParticleStop
}
export function integratePath(
  at: (p: Coordinates, t: number) => ArrayLike<number>,
  axes: Axes<GridAxis>,
  seed: ParticleSeed,
): IntegratedPath {
  const n = axes.length,
    points = [seed.point],
    times = [seed.time],
    slopes: number[] = [],
    corrections: number[] = []
  const end = seed.time + seed.duration,
    atol = axes.map((a) => (a.max - a.min) * 1e-8)
  const solver = rk45(at, axes, false)
  const initial = solver.start(seed.point, seed.time)
  if (initial)
    return {
      points: [],
      times: [],
      slopes,
      corrections,
      stop: initial === 'boundary' ? 'boundary' : 'invalid',
    }
  for (let k = 0; k < n; k++) slopes.push(solver.k[k])
  let t = seed.time,
    p = seed.point,
    h = Math.min(0.05, seed.duration / 8)
  let stop: ParticleStop = 'budget'
  for (let tries = 0; tries < 4096; tries++) {
    if (t >= end) {
      stop = 'duration'
      break
    }
    h = Math.min(h, end - t)
    if (t + h === t) {
      stop = 'min-step'
      break
    }
    const reason = solver.step(p, t, h)
    if (reason === 'boundary') {
      const hit = h * solver.fraction
      if (hit > 1e-10 && t + hit > t) {
        h = Math.min(h * 0.8, hit * 0.99)
        continue
      }
      stop = 'boundary'
      if (t + hit > t) {
        if (solver.checkHit(t + hit)) {
          stop = 'invalid'
          break
        }
        points.push(solver.copy())
        times.push(t + hit)
        for (let k = 0; k < n; k++) slopes.push(solver.k[18 + k])
      }
      break
    }
    let error = 0
    if (!reason)
      for (let k = 0; k < n; k++)
        error = Math.max(error, Math.abs(solver.error[k]) / (atol[k] + 1e-9 * Math.abs(solver.next[k]!)))
    if (reason || !(error <= 1)) {
      h *= 0.5
      if (h < 1e-9 || t + h === t) {
        stop = reason ? 'invalid' : 'min-step'
        break
      }
      continue
    }
    // The dense extension reuses the stage velocities before FSAL rotates
    // k7 into k1. Clipped terminal chords have no full RK stage set.
    for (let k = 0; k < n; k++) {
      const delta = h * denseCorrection(solver.k, k)
      corrections.push(Number.isFinite(delta) ? delta : 0)
    }
    solver.commit()
    t = h === end - t ? end : t + h
    p = solver.copy()
    points.push(p)
    times.push(t)
    for (let k = 0; k < n; k++) slopes.push(solver.k[k])
    if (h !== 0.05 || error > 0.5) h = Math.min(0.05, h * Math.min(2, 0.9 * Math.max(error, 1e-6) ** -0.2))
  }
  return { points, times, slopes, corrections, stop: t === end ? 'duration' : stop }
}

// The Hermite basis fixes both endpoint positions and physical velocities.
// The stage correction makes the interpolant exact through quartic paths.
export function prefix(trail: IntegratedPath, time: number): Coordinates[] {
  const { points, times, slopes, corrections } = trail
  if (!times.length || time < times[0]) return []
  if (time >= times[times.length - 1]) return points
  let lo = 0,
    hi = times.length - 1
  while (hi - lo > 1) {
    const j = (lo + hi) >>> 1
    if (times[j] <= time) lo = j
    else hi = j
  }
  const h = times[hi] - times[lo],
    u = (time - times[lo]) / h,
    v = 1 - u
  const line = points.slice(0, hi)
  if (u > 0) {
    const a = points[lo],
      b = points[hi],
      n = a.length
    const point = a.map(
      (x, i) =>
        x +
        (b[i]! - x) * u * u * (1 + 2 * v) +
        h * u * v * (v * slopes[lo * n + i] - u * slopes[hi * n + i]) +
        u * u * v * v * (corrections[lo * n + i] ?? 0),
    )
    line.push(point as unknown as Coordinates)
  }
  return line
}
// This cache belongs to one Worker. Playback only cuts already integrated trajectories.
export function pathSampler() {
  let cached: { programs: SampleRequest['programs']; key: string; trails: IntegratedPath[] } | undefined
  return (req: SampleRequest) => {
    const seeds = req.analysisSettings?.particles.filter((s) => s.point.length === req.axes.length)
    if (!seeds?.length) {
      cached = undefined
      return
    }
    const key = JSON.stringify([req.axes, seeds, req.environment?.values])
    if (cached?.programs !== req.programs || cached.key !== key) {
      const env = {
        values: req.environment?.values ?? {},
        definitions: req.environment?.definitions ?? [],
        model: req.environment?.model,
        time: 0,
      }
      const at = exactVelocity(req.programs, env),
        out = new Float64Array(3)
      const velocity = out.subarray(0, req.axes.length)
      cached = {
        programs: req.programs,
        key,
        trails: seeds.map((s) =>
          integratePath(
            (p, t) => {
              if (t !== env.time) {
                env.time = t
                at.setEnvironment(env)
              }
              if (!at(p[0], p[1], p[2] ?? 0, out)) out.fill(NaN)
              return velocity
            },
            req.axes,
            s,
          ),
        ),
      }
    }
    return cached.trails.map(
      (line): ParticleTrail => ({
        stop: line.stop,
        endTime: line.times.at(-1) ?? null,
        visible: prefix(line, req.environment?.time ?? 0),
      }),
    )
  }
}
