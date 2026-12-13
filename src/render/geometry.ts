import type { Camera, FlowConfig } from '../contracts'
import type { GridAxis } from '../contracts'

export type Point = readonly [number, number]
export type Plane = readonly [GridAxis, GridAxis]

export function plotInsets(mode: FlowConfig['mode'] = 'grid', width = 0, seeded = false) {
  return {
    top: mode === 'grid' ? 0 : width > 0 && width < 540 ? 89 : 41,
    bottom: mode === 'densityB' && width < 520 ? 17 : seeded ? 18 : 0,
  }
}
export function viewport(
  width: number,
  height: number,
  [x, y]: Plane,
  camera?: Camera,
  mode: FlowConfig['mode'] = 'grid',
  seeded = false,
) {
  const inset = plotInsets(mode, width, seeded)
  const cx = camera?.cx ?? x.min + (x.max - x.min) / 2,
    cy = camera?.cy ?? y.min + (y.max - y.min) / 2
  const scale =
    Math.min(
      Math.max(1, width - 72) / (x.max - x.min),
      Math.max(1, height - 88 - inset.top - inset.bottom) / (y.max - y.min),
    ) * (camera?.zoom ?? 1)
  const mx = width / 2,
    my = (height + inset.top - inset.bottom) / 2 - 10
  return {
    scale,
    pixel: ([px, py]: Point): Point => [mx + (px - cx) * scale, my - (py - cy) * scale],
    world: ([px, py]: Point): Point => [cx + (px - mx) / scale, cy - (py - my) / scale],
  }
}
export function zoomAbout(camera: Camera, anchor: Point, factor: number): Camera {
  const zoom = Math.max(0.05, Math.min(128, camera.zoom * factor)),
    ratio = camera.zoom / zoom
  return {
    zoom,
    cx: anchor[0] + (camera.cx - anchor[0]) * ratio,
    cy: anchor[1] + (camera.cy - anchor[1]) * ratio,
  }
}
export function niceTicks(min: number, max: number, pixels: number, minGap: number) {
  const raw = (max - min) / Math.max(1, pixels / minGap)
  if (!(raw > 0 && Number.isFinite(raw))) return []
  const decade = 10 ** Math.floor(Math.log10(raw)),
    n = raw / decade
  const step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * decade
  const first = Math.ceil(min / step),
    last = Math.floor(max / step)
  return Array.from({ length: Math.min(128, Math.max(0, last - first + 1)) }, (_, i) => (first + i) * step)
}

// When adjacent absolute coordinates need many digits, label an axis relative
// to a displayed origin and power of ten, preserving distinct tick labels.
export function axisLabels(lo: number, hi: number, pixels: number, gap: number, name: string) {
  const span = hi - lo,
    near = Math.max(Math.abs(lo), Math.abs(hi))
  const block = 10 ** Math.ceil(Math.log10(span))
  const origin = near > 100 * span && Number.isFinite(block) ? Math.floor(lo / block) * block : 0
  const exponent = span > 0 && (span < 0.005 || span >= 1e5) ? Math.floor(Math.log10(span)) : 0
  const unit = 10 ** exponent
  const ticks = niceTicks((lo - origin) / unit, (hi - origin) / unit, pixels, gap)
  const suffix = exponent ? ' × 10^' + exponent : ''
  return {
    ticks: ticks.map((value) => ({
      world: origin + value * unit,
      label: String(Number(value.toPrecision(7))),
    })),
    title:
      origin || exponent ? name + ' = ' + (origin ? String(origin) + ' + ' : '') + '刻度' + suffix : name,
  }
}

export function plotWindow(
  w: number,
  h: number,
  axes: Plane,
  camera: Camera,
  mode?: FlowConfig['mode'],
  seeded = false,
  fixedClip = false,
) {
  const view = viewport(w, h, axes, camera, mode, seeded)
  const margins = plotInsets(mode, w, seeded)
  const top = 27 + margins.top,
    height = Math.max(1, h - top - (fixedClip ? 45 : 47) - margins.bottom)
  const ymax = view.world([0, top])[1],
    ymin = view.world([0, top + height])[1]
  const yt = axisLabels(ymin, ymax, height, 42, 'y')
  const x = Math.max(37, ...yt.ticks.map((k) => k.label.length * 8 + 8))
  const width = Math.max(1, w - x - (fixedClip ? 20 : x))
  const clip = { x, y: top, width, height }
  const axis = (min: number, max: number, i: number) => ({ min, max, count: axes[i].count })
  const bounds: Plane = [axis(view.world([x, 0])[0], view.world([x + width, 0])[0], 0), axis(ymin, ymax, 1)]
  return { view, clip, yt, bounds, pixels: Math.max(width, height) }
}

// Whole-cell padding keeps every original sample on the very same lattice.
export function samplingWindow(visible: Plane, fill: boolean): Plane {
  function pad(axis: GridAxis) {
    const margin = Math.ceil(0.3 * (axis.count - 1)),
      step = (axis.max - axis.min) / (axis.count - 1)
    return { min: axis.min - margin * step, max: axis.max + margin * step, count: axis.count + 2 * margin }
  }
  return fill ? [pad(visible[0]), pad(visible[1])] : visible
}
export function bufferState(visible: Plane, buffer: Plane) {
  let refresh = false
  for (let i = 0; i < 2; i++) {
    const v = visible[i],
      b = buffer[i],
      span = b.max - b.min
    if (v.min < b.min || v.max > b.max) return 'exhausted'
    if (Math.min(v.min - b.min, b.max - v.max) < span * 0.025 || (v.max - v.min) / span < 0.42) refresh = true
  }
  return refresh ? 'refill' : 'covered'
}
/** Show the furthest covered camera until the asynchronously sampled buffer arrives. */
export function coveredCamera(camera: Camera, visible: Plane, buffer: Plane): Camera {
  const factor = Math.max(1, ...visible.map((a, i) => (a.max - a.min) / (buffer[i].max - buffer[i].min)))
  const centers = visible.map((a, i) => {
    const c = i === 0 ? camera.cx : camera.cy,
      b = buffer[i]
    return Math.max(b.min - (a.min - c) / factor, Math.min(b.max - (a.max - c) / factor, c))
  })
  return { cx: centers[0], cy: centers[1], zoom: camera.zoom * factor }
}
export function defaultArrowLength(axes: Plane) {
  return 0.82 * Math.min(...axes.map((a) => (a.max - a.min) / (a.count - 1)))
}
export function lengthMapping(axes: Plane, magnitudes: Float64Array) {
  let max = 0
  for (const m of magnitudes) if (Number.isFinite(m) && m > max) max = m
  const longest = defaultArrowLength(axes)
  return {
    reference: max,
    // Dividing first also handles subnormal fields whose scale factor overflows.
    offset: (u: number, v: number): Point => (max ? [longest * (u / max), longest * (v / max)] : [0, 0]),
  }
}

export function endpoint(view: ReturnType<typeof viewport>, tail: Point, delta: Point): Point {
  return view.pixel([tail[0] + delta[0], tail[1] + delta[1]])
}
