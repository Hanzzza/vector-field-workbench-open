// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { colorFraction, domain } from './scales'
import type { AnimationSettings, Axes, GridAxis, SampleBatch, PlotStyle, ColorDomain } from '../contracts'

const references = new WeakMap<Float64Array, number>()
export function speedReference(magnitudes: Float64Array) {
  const cached = references.get(magnitudes)
  if (cached !== undefined) return cached
  const positive = magnitudes.filter((m) => m > 0 && Number.isFinite(m)).sort()
  const ref = positive[Math.ceil(positive.length * 0.95) - 1] ?? 0
  references.set(magnitudes, ref)
  return ref
}
export class Tracers {
  readonly positions: Float64Array
  readonly previous: Float64Array
  readonly strength: Float64Array
  private readonly bins: number
  private readonly occupied: Uint16Array
  private readonly cellOf: Int32Array
  private readonly oldest: Int32Array
  private readonly retiring: Uint8Array
  private readonly debt: Float32Array
  // For a uniform tracer density the continuity equation requires births at positive
  // divergence of display velocity and retirements at negative divergence.
  private flux?: { key: string; n: number; divergence: Float32Array; births: Float64Array }
  private fluxDirty = true
  private building?: {
    key: string
    n: number
    divergence: Float32Array
    births: Float64Array
    next: number
    total: number
  }
  private ages: Float32Array
  private velocity = new Float64Array(3)
  readonly steps: Uint8Array
  readonly vertices: Float64Array // four accepted RK2 endpoints per frame, in world coordinates
  readonly opacity: Float32Array
  private cachedVelocity: Float64Array
  private cachedSpeed: Float64Array
  private elapsed: Float32Array
  private middle = new Float64Array(3)
  private end = new Float64Array(3)
  private limit = Infinity
  private perspective?: { x: number; y: number; z: number; w: number }
  private colors: ColorDomain
  private colorScale: PlotStyle['colorScale'] = 'linear'
  setPixelScale(pixelsPerWorld: number) {
    this.limit = 3 / pixelsPerWorld
    this.perspective = undefined
  }
  /** Affine eye distance in world coordinates. The near plane of the box
   * is not a conservative scale for a particle on the far side of it. */
  setPerspectiveScale(pixelsAtUnitDepth: number, view: ArrayLike<number>, center: number[], span: number) {
    this.limit = 3 / pixelsAtUnitDepth
    const x = -view[2] / span, y = -view[6] / span, z = -view[10] / span
    this.perspective = { x, y, z, w: -view[14] - x * center[0] - y * center[1] - z * center[2] }
  }
  private stepLimit(x: number, y: number, z: number) {
    const p = this.perspective
    if (!p) return this.limit
    const depth = p.w + x * p.x + y * p.y + z * p.z
    // Behind-eye particles must still be able to enter the frustum.
    return this.limit * (depth < 0.01 ? 1 : depth)
  }
  setColors(colors: ColorDomain, scale: PlotStyle['colorScale']) {
    this.colors = colors
    this.colorScale = scale
  }
  private visible?: readonly [number, number, number, number]
  private spawnAxes: Axes<GridAxis>
  setVisible(xmin: number, xmax: number, ymin: number, ymax: number) {
    if (
      this.visible &&
      xmin === this.visible[0] &&
      xmax === this.visible[1] &&
      ymin === this.visible[2] &&
      ymax === this.visible[3]
    )
      return
    this.fluxDirty = true
    this.visible = [xmin, xmax, ymin, ymax]
    this.refreshSpawnBounds()
  }
  private refreshSpawnBounds() {
    const r = this.visible
    if (!r || this.axes.length === 3) {
      this.spawnAxes = this.axes
      return
    }
    this.spawnAxes = [
      { ...this.axes[0], min: Math.max(this.axes[0].min, r[0]), max: Math.min(this.axes[0].max, r[1]) },
      { ...this.axes[1], min: Math.max(this.axes[1].min, r[2]), max: Math.min(this.axes[1].max, r[3]) },
    ]
  }
  private reference = 1
  private length = 1
  constructor(
    readonly count: number,
    private axes: Axes<GridAxis>,
    batch: SampleBatch,
    private query: VelocityQuery,
    private random = Math.random,
  ) {
    this.spawnAxes = axes
    this.bins = Math.min(axes.length === 3 ? 10 : 24, Math.max(1, Math.floor(count ** (1 / axes.length))))
    this.occupied = new Uint16Array(this.bins ** axes.length)
    this.debt = new Float32Array(this.occupied.length)
    this.oldest = new Int32Array(this.occupied.length)
    this.cellOf = new Int32Array(count).fill(-1)
    this.retiring = new Uint8Array(count)
    this.positions = new Float64Array(3 * count)
    this.previous = new Float64Array(3 * count)
    this.strength = new Float64Array(count)
    this.ages = new Float32Array(count)
    this.steps = new Uint8Array(count)
    this.vertices = new Float64Array(12 * count)
    this.opacity = new Float32Array(count)
    this.elapsed = new Float32Array(count)
    this.cachedVelocity = new Float64Array(3 * count)
    this.cachedSpeed = new Float64Array(count)
    this.colors = domain(batch.magnitudes, 'percentile')
    this.bind(axes, batch, query)
    for (let i = 0; i < count; i++) this.spawn(i)
  }
  bind(axes: Axes<GridAxis>, batch: SampleBatch, query: VelocityQuery) {
    this.axes = axes
    this.refreshSpawnBounds()
    this.fluxDirty = true
    this.query = query
    this.cachedSpeed.fill(0)
    this.length = Math.min(...axes.map((a) => a.max - a.min))
    // P95 keeps a single near-pole from making the rest of the field look stationary.
    this.reference = speedReference(batch.magnitudes) || 1
  }
  // Counts steer births and deaths only. RK2 always queries the original velocity.
  private census(dt: number) {
    this.occupied.fill(0)
    this.oldest.fill(-1)
    for (let i = 0; i < this.count; i++) {
      let cell = 0,
        stride = 1
      for (let d = 0; d < this.axes.length; d++) {
        const a = this.spawnAxes[d]
        const slot = Math.floor((this.bins * (this.positions[i * 3 + d] - a.min)) / (a.max - a.min))
        if (slot < 0 || slot >= this.bins) {
          cell = -1
          break
        }
        cell += slot * stride
        stride *= this.bins
      }
      this.cellOf[i] = cell
      if (cell < 0 || this.retiring[i]) continue
      this.occupied[cell]++
      const prior = this.oldest[cell]
      if (prior < 0 || this.elapsed[prior] < this.elapsed[i]) this.oldest[cell] = i
    }
    const target = this.count / this.occupied.length
    const births = this.flux?.births
    // Shorten residence time when the measured field exports particles quickly.
    // A near-incompressible rotation retains its full-length uninterrupted ribbons.
    const outflow = births ? Math.max(0, births[births.length - 1] / births.length - 0.5) : 0
    const crowdLimit = target * (2.75 - 1.15 * Math.min(1, outflow * 3.5))
    for (let k = 0; k < this.occupied.length; k++) {
      const deficit = target - this.occupied[k]
      this.debt[k] = Math.max(-target, Math.min(target * 3, this.debt[k] + dt * 12 * deficit))
      const i = this.oldest[k]
      if (i >= 0 && this.occupied[k] > crowdLimit && this.elapsed[i] > 0.12) {
        this.retiring[i] = 1
        this.ages[i] = Math.min(this.ages[i], 0.08)
        this.occupied[k]--
      }
    }
  }
  private prepareFlux(options: Pick<AnimationSettings, 'speed' | 'motion'>, dt: number) {
    if (this.bins < 2) return
    const key = options.speed + '/' + options.motion + '/' + this.limit
    if (!this.fluxDirty && this.flux?.key === key && !this.building) return
    const dim = this.axes.length,
      n = this.bins * 2,
      cells = n ** dim
    const build = (this.building ??= {
      key,
      n,
      divergence: new Float32Array(cells),
      births: new Float64Array(cells),
      next: 0,
      total: 0,
    })
    if (build.next === 0) this.fluxDirty = false
    const { divergence, births } = build
    const v = new Float64Array(3),
      pos = [0, 0, 0]
    const step = this.spawnAxes.map((a) => (a.max - a.min) / n)
    let total = build.total
    const stop = Math.min(cells, build.next + 192)
    for (let cell = build.next; cell < stop; cell++) {
      for (let axis = 0, k = cell; axis < dim; axis++, k = Math.floor(k / n))
        pos[axis] = this.spawnAxes[axis].min + ((k % n) + 0.5) * step[axis]
      let div = 0
      for (let axis = 0; axis < dim; axis++) {
        const center = pos[axis]
        for (let sign = -1; sign <= 1; sign += 2) {
          pos[axis] = center + sign * 0.5 * step[axis]
          if (this.query(pos[0], pos[1], pos[2], v)) {
            const m = Math.hypot(v[0], v[1], v[2])
            if (m > 0)
              div +=
                (sign * v[axis] * Math.min(this.rate(m, options), (4 * this.stepLimit(pos[0], pos[1], pos[2])) / (dt * m))) / step[axis]
          }
        }
        pos[axis] = center
      }
      divergence[cell] = div
      total += 0.5 + Math.max(0, div)
      births[cell] = total
    }
    build.next = stop
    build.total = total
    if (stop === cells) {
      this.flux = build
      this.building = undefined
    }
  }
  private spawn(i: number) {
    const old = this.cellOf[i]
    if (old >= 0 && !this.retiring[i] && this.occupied[old]) this.occupied[old]--
    let chosen = 0,
      best = -Infinity
    for (let attempt = 0; attempt < 24; attempt++) {
      const k = Math.floor(this.random() * this.occupied.length)
      const priority = this.debt[k] - this.occupied[k]
      if (priority > best) {
        best = priority
        chosen = k
      }
    }
    let spawnBin = chosen,
      bins = this.bins
    const flux = this.flux
    if (flux && this.random() < 0.86) {
      const dist = flux.births,
        weight = this.random() * dist[dist.length - 1]
      let lo = 0,
        hi = dist.length - 1
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (dist[mid] < weight) lo = mid + 1
        else hi = mid
      }
      spawnBin = lo
      bins = flux.n
      chosen = 0
      for (
        let k = lo, d = 0, stride = 1;
        d < this.axes.length;
        d++, stride *= this.bins, k = Math.floor(k / bins)
      )
        chosen += Math.floor((k % bins) / 2) * stride
    }
    this.cellOf[i] = chosen
    this.occupied[chosen]++
    this.debt[chosen] -= 1
    this.retiring[i] = 0
    for (let d = 0, k = spawnBin; d < this.axes.length; d++, k = Math.floor(k / bins)) {
      const a = this.spawnAxes[d]
      this.positions[3 * i + d] = a.min + (((k % bins) + this.random()) / bins) * (a.max - a.min)
    }
    this.cachedSpeed[i] = 0
    this.steps[i] = 0
    this.elapsed[i] = 0
    this.opacity[i] = 0
    this.strength[i] = -1
    this.ages[i] = 0.4 + this.random() * 3.8
  }
  private rate(m: number, options: Pick<AnimationSettings, 'speed' | 'motion'>) {
    return options.motion === 'physical'
      ? options.speed
      : (options.speed * this.length * 0.18 * Math.log1p(9 * Math.min(2, m / this.reference))) /
          (Math.LN10 * m)
  }
  step(seconds: number, options: Pick<AnimationSettings, 'speed' | 'motion'>) {
    const dt = Math.max(0, Math.min(seconds, 0.05)),
      pos = this.positions,
      a = this.velocity,
      b = this.middle,
      c = this.end
    const ax = this.spawnAxes[0],
      ay = this.spawnAxes[1],
      az = this.spawnAxes[2]
    this.steps.fill(0)
    if (ax.max <= ax.min || ay.max <= ay.min) {
      this.strength.fill(-1)
      return
    }
    this.prepareFlux(options, dt)
    this.census(dt)
    this.previous.set(pos)
    for (let i = 0; i < this.count; i++) {
      const n = i * 3
      let x = pos[n],
        y = pos[n + 1],
        z = pos[n + 2],
        remaining = dt
      const flux = this.flux
      if (flux && !this.retiring[i] && this.cellOf[i] >= 0) {
        let cell = 0,
          stride = 1
        for (let d = 0; d < this.axes.length; d++) {
          const axis = this.spawnAxes[d]
          cell +=
            Math.min(flux.n - 1, Math.floor(((pos[n + d] - axis.min) * flux.n) / (axis.max - axis.min))) *
            stride
          stride *= flux.n
        }
        const div = flux.divergence[cell]
        if (div < 0 && this.random() < -Math.expm1(dt * div)) {
          this.retiring[i] = 1
          this.ages[i] = Math.min(this.ages[i], 0.05)
        }
      }
      this.ages[i] -= dt
      this.elapsed[i] += dt
      if (this.ages[i] <= 0 || x < ax.min || x > ax.max || y < ay.min || y > ay.max) {
        this.spawn(i)
        continue
      }
      let m = this.cachedSpeed[i]
      if (m > 0) {
        a[0] = this.cachedVelocity[n]
        a[1] = this.cachedVelocity[n + 1]
        a[2] = this.cachedVelocity[n + 2]
      } else {
        if (!this.query(x, y, z, a)) {
          this.spawn(i)
          continue
        }
        m = Math.hypot(a[0], a[1], a[2])
      }
      if (!(m > 0 && Number.isFinite(m))) {
        this.spawn(i)
        continue
      }
      let valid = true
      for (let j = 0; j < 4 && remaining > 1e-8; j++) {
        const rate = this.rate(m, options)
        const limit = this.stepLimit(x, y, z)
        // Leave headroom for the RK midpoint's small speed increase. Without it,
        // even circular motion can spuriously halve every limited step.
        let h = Math.min(remaining, 0.998 * limit / (rate * m))
        let advanced = false
        for (let refine = 0; refine < 4; refine++, h *= 0.5) {
          const half = 0.5 * h * rate
          if (!this.query(x + half * a[0], y + half * a[1], z + half * a[2], b)) continue
          const mid = Math.hypot(b[0], b[1], b[2])
          if (!aligned(a, m, b, mid)) continue
          const factor = h * this.rate(mid, options)
          if (factor * mid > limit * (1 + 1e-12)) continue
          const tx = x + b[0] * factor,
            ty = y + b[1] * factor,
            tz = z + b[2] * factor
          if (
            tx < ax.min ||
            tx > ax.max ||
            ty < ay.min ||
            ty > ay.max ||
            (az && (tz < az.min || tz > az.max))
          )
            break
          if (!this.query(tx, ty, tz, c)) continue
          const end = Math.hypot(c[0], c[1], c[2])
          if (!aligned(b, mid, c, end) || !aligned(a, m, c, end)) continue
          x = tx
          y = ty
          z = tz
          const vertex = i * 12 + j * 3
          this.vertices[vertex] = x
          this.vertices[vertex + 1] = y
          this.vertices[vertex + 2] = z
          this.steps[i]++
          a.set(c)
          m = end
          remaining -= h
          advanced = true
          break
        }
        if (!advanced) {
          valid = false
          break
        }
      }
      if (!valid) {
        this.spawn(i)
        continue
      }
      pos[n] = x
      pos[n + 1] = y
      pos[n + 2] = z
      this.cachedSpeed[i] = m
      this.cachedVelocity.set(a, n)
      this.strength[i] = colorFraction(m, this.colors, this.colorScale)
      this.opacity[i] = Math.min(1, this.elapsed[i] / 0.048, this.ages[i] / (this.retiring[i] ? 0.08 : 0.16))
    }
  }
}
export type VelocityQuery = (x: number, y: number, z: number, out: Float64Array) => boolean
function aligned(a: Float64Array, m: number, b: Float64Array, k: number) {
  if (!(k > 0 && Number.isFinite(k)) || Math.min(m, k) < 0.35 * Math.max(m, k)) return false
  return (a[0] / m) * (b[0] / k) + (a[1] / m) * (b[1] / k) + (a[2] / m) * (b[2] / k) > 0.94
}
