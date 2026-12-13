// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import type { AnimationSettings, ColorDomain } from '../contracts'
import type { Figure } from './figure'
import { lightInk } from './light-ink'
import { colorFraction } from './scales'

interface Ray {
  x: Float32Array
  y: Float32Array
  arc: Float32Array
  color: Uint8Array
  left: number
  right: number
  top: number
  bottom: number
  total: number
  stride: number
  cycles: number
  offset: number
  closed: boolean
}
type Context = CanvasRenderingContext2D
const shades = 48
const fixed = (x: number) => Math.round(x * 100) / 100
const fraction = (v: number) => v - Math.floor(v)
const phaseOf = (ray: Ray, phase: number) => fraction(ray.offset + phase * ray.cycles) * ray.stride
// Geometry and the weak, stationary filaments are built just once per view.
// Time is an optical phase in cycles. Nothing here advances the simulation clock.
export function lightEnvelope(s: number, total: number, closed: boolean) {
  if (closed) return 1
  const u = Math.max(0, Math.min(1, Math.min(s, total - s) / Math.min(18, total * 0.28)))
  return u * u * (3 - 2 * u)
}

// The phase belongs to the integration seed, never to a row number in this
// frame. If one path disappears, all later paths keep their own lights.
export function rayMotion(id: number, anchor: number, total: number, closed: boolean) {
  const spacing = 128 + 48 * fraction(id * 0.61803398875)
  const stride = closed ? total / Math.max(1, Math.round(total / spacing)) : Math.min(total * 1.22, spacing)
  return { stride, closed, cycles: 2, offset: fraction(id * 0.41421356237 + anchor / stride) }
}
export function lightScene(
  data: Float64Array,
  fig: Figure,
  colors: ColorDomain,
  solid: boolean,
  seeds?: Float64Array,
  sweep = 0,
) {
  const { style, clip, field } = fig,
    dark = style.theme === 'dark',
    heat = !!fig.scalar?.grid.heat,
    day = style.theme === 'default' && !heat
  const lookup = Array.from({ length: shades }, (_, i) => {
    const u = i / (shades - 1)
    if (heat) return dark ? '#ffffff' : '#0f141e'
    if (solid) return fig.theme.arrow
    return lightInk(u, style.theme)
  })
  const core = dark ? '#f1fffe' : day ? '#ffffff' : '#101923'
  const rays: Ray[] = []
  const scale = fig.scale / field.unit
  for (let pos = 0, idx = 1; pos < data.length; idx++) {
    const n = data[pos++]
    const x = new Float32Array(n),
      y = new Float32Array(n),
      arc = new Float32Array(n),
      color = new Uint8Array(n)
    let total = 0,
      left = Infinity,
      right = -Infinity,
      top = Infinity,
      bottom = -Infinity
    for (let i = 0; i < n; i++) {
      x[i] = fig.ox + (data[pos++] - field.cx) * scale
      y[i] = fig.oy - (data[pos++] - field.cy) * scale
      color[i] = Math.round(colorFraction(data[pos++], colors, style.colorScale) * (shades - 1))
      if (i) total += Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1])
      arc[i] = total
      top = Math.min(top, y[i])
      bottom = Math.max(bottom, y[i])
      if (y[i] >= clip.y - 8 && y[i] <= clip.y + clip.height + 8) {
        left = Math.min(left, x[i])
        right = Math.max(right, x[i])
      }
    }
    if (
      right + Math.max(0, sweep) < clip.x - 8 ||
      left + Math.min(0, sweep) > clip.x + clip.width + 8 ||
      total < 4
    )
      continue
    // A straight 300 px stretch can contain hundreds of adaptive RK steps.
    // Compact only the display polyline. Keep the source field and arc-length
    // parameter untouched. Never shortcut a bend or an intensity extremum.
    let last = 0
    for (let j = 1; j < n - 1; j++) {
      const dx = x[j + 1] - x[last],
        dy = y[j + 1] - y[last],
        length = Math.hypot(dx, dy)
      if (
        length > 0 &&
        length < 13 &&
        color[j] === color[last] &&
        color[j] === color[j + 1] &&
        Math.abs((x[j] - x[last]) * dy - (y[j] - y[last]) * dx) < 0.04 * length &&
        arc[j + 1] - arc[last] <= length + 0.003
      )
        continue
      last++
      x[last] = x[j]
      y[last] = y[j]
      arc[last] = arc[j]
      color[last] = color[j]
    }
    last++
    x[last] = x[n - 1]
    y[last] = y[n - 1]
    arc[last] = arc[n - 1]
    color[last] = color[n - 1]
    const end = last + 1
    const id = seeds?.[2 * idx - 2] ?? idx,
      anchor = (seeds?.[2 * idx - 1] ?? 0) * scale
    const closed = Math.hypot(x[0] - x[n - 1], y[0] - y[n - 1]) < 1
    rays.push({
      x: x.subarray(0, end),
      y: y.subarray(0, end),
      arc: arc.subarray(0, end),
      color: color.subarray(0, end),
      total,
      left,
      right,
      top,
      bottom,
      ...rayMotion(id, anchor, total, closed),
    })
  }

  // WebKit spends disproportionate time tessellating one huge overlapping
  // stroke at a sink. Bound each path without discarding any RK vertices.
  const paths = lookup.map(() => [] as Path2D[])
  const sizes = new Uint16Array(shades)
  for (const ray of rays) {
    const { x, y, color } = ray
    for (let i = 1; i < x.length; i++) {
      const band = color[i]
      const group = paths[band]
      if (!group.length || sizes[band] >= 144) {
        group.push(new Path2D())
        sizes[band] = 0
      }
      const path = group[group.length - 1]
      if (!sizes[band] || i === 1 || band !== color[i - 1]) path.moveTo(x[i - 1], y[i - 1])
      sizes[band]++
      path.lineTo(x[i], y[i])
    }
  }
  function background(c: Context, deforming = false) {
    c.save()
    c.lineJoin = 'round'
    c.lineCap = 'round'
    if (dark && !heat) {
      c.globalCompositeOperation = 'lighter'
      // The moving cores keep their own glow. Re-stroking every spiral
      // with a second 5px bloom on every time step stalls WebKit at a sink.
      if (!deforming) {
        c.lineWidth = 5
        c.globalAlpha = 0.036
        for (let i = 0; i < shades; i++) {
          c.strokeStyle = lookup[i]
          for (const path of paths[i]) c.stroke(path)
        }
      }
    } else if (heat) {
      c.strokeStyle = dark ? '#060c15' : 'white'
      c.lineWidth = 2.8
      c.globalAlpha = 0.75
      for (const group of paths) for (const path of group) c.stroke(path)
    }
    c.globalAlpha = heat ? 0.48 : dark ? (deforming ? 0.45 : 0.46) : day ? 0.39 : 0.34
    c.lineWidth = day ? 0.94 : 0.85
    for (let i = 0; i < shades; i++) {
      c.strokeStyle = lookup[i]
      for (const path of paths[i]) c.stroke(path)
    }
    c.restore()
  }
  function inView(ray: Ray, dx: number, r = clip) {
    return (
      ray.right + dx >= r.x - 8 &&
      ray.left + dx <= r.x + r.width + 8 &&
      ray.bottom >= r.y - 8 &&
      ray.top <= r.y + r.height + 8
    )
  }
  function countAt(dx: number, region = clip) {
    return rays.reduce((n, r) => n + Number(inView(r, dx, region)), 0)
  }
  function sparks(c: Context, phase: number, trail: number, dx = 0, region = clip) {
    const heads = Array.from({ length: 13 }, () => new Path2D())
    const rims = day ? new Array<Path2D | undefined>(shades) : null
    const levels = 6
    const sections = new Array<Path2D | undefined>(shades * levels)
    for (const ray of rays) {
      if (!inView(ray, dx, region)) continue
      const { x, y, arc, total, stride, color, closed } = ray
      const tail = stride * Math.min(0.55, 0.06 + trail * 0.28)
      const shift = phaseOf(ray, phase)
      let i = 1
      for (let tip = shift; tip < total + tail; tip += stride) {
        const start = Math.max(0, tip - tail)
        while (i < arc.length && arc[i] < start) i++
        let previous: Path2D | undefined
        for (let k = i; k < arc.length && arc[k - 1] < tip; k++) {
          const s = arc[k - 1],
            d = arc[k] - s
          if (d <= 0) continue
          const a = Math.max(start, s),
            b = Math.min(arc[k], tip)
          const dx = (x[k] - x[k - 1]) / d,
            dy = (y[k] - y[k - 1]) / d
          const x1 = x[k - 1] + dx * (b - s),
            y1 = y[k - 1] + dy * (b - s)
          const mid = (a + b) / 2
          const power = lightEnvelope(mid, total, closed) * Math.max(0, 1 - (tip - mid) / tail)
          const group = Math.max(0, Math.min(levels - 1, Math.floor(levels * power)))
          const part = (sections[group * shades + color[k]] ??= new Path2D())
          if (previous !== part) part.moveTo(x[k - 1] + dx * (a - s), y[k - 1] + dy * (a - s))
          previous = part
          part.lineTo(x1, y1)
          if (b === tip && b > s) {
            const fade = lightEnvelope(tip, total, closed)
            if (rims && fade > 0) {
              // Batch coloured nibs by local field strength. Their area
              // diminishes with the same endpoint envelope as the glint.
              const rim = (rims[color[k]] ??= new Path2D())
              const r = 1.55 * Math.sqrt(fade)
              rim.moveTo(x1 + r, y1)
              rim.arc(x1, y1, r, 0, 2 * Math.PI)
            }
            const head = heads[Math.round(12 * fade)]
            head.moveTo(x1, y1)
            const extent = day ? 0.24 : 1.1
            head.lineTo(x1 - dx * extent, y1 - dy * extent)
          }
        }
      }
    }
    c.save()
    c.lineCap = 'round'
    if (dark && !heat) c.globalCompositeOperation = 'lighter'
    for (let k = 0; k < sections.length; k++) {
      const path = sections[k]
      if (!path) continue
      const u = Math.floor(k / shades) / (levels - 1)
      c.strokeStyle = lookup[k % shades]
      if (day && u >= 0.6) {
        c.lineWidth = 4.5
        c.globalAlpha = 0.1 * u
        c.stroke(path)
      }
      c.lineWidth = day ? 0.9 + u * 0.95 : 0.85 + u * 0.56
      c.globalAlpha = (dark && !heat ? 0.59 : 0.96) * (0.07 + 0.93 * u)
      c.stroke(path)
    }
    if (rims) {
      c.globalAlpha = 1
      rims.forEach((path, band) => {
        if (!path) return
        c.fillStyle = lookup[band]
        c.fill(path)
      })
    }
    c.strokeStyle = core
    for (let level = 1; level <= 12; level++) {
      if (dark && !heat) {
        c.lineWidth = 5
        c.globalAlpha = (0.09 * level) / 12
        c.stroke(heads[level])
      }
      if (heat) {
        c.strokeStyle = dark ? '#060c15' : '#fff'
        c.lineWidth = 4.6
        c.globalAlpha = (0.9 * level) / 12
        c.stroke(heads[level])
        c.strokeStyle = core
      }
      c.lineWidth = heat ? 2.5 : day ? 1.36 : 1.95
      c.globalAlpha = (0.95 * level) / 12
      c.stroke(heads[level])
    }
    c.restore()
  }
  // A self-contained, editable SVG. A static renderer sees a full useful frame.
  function vector(phase: number, options: AnimationSettings, animate = false) {
    // Reuse one coloured path per intensity band. A moving mask reveals
    // brighter tails without flattening a whole ray to a single midpoint hue.
    const bands = lookup.map(() => [] as string[])
    const geometry: string[] = [],
      tails: string[] = [],
      nibs: string[] = [],
      tips: string[] = []
    const point = (r: Ray, j: number) => fixed(r.x[j]) + ' ' + fixed(r.y[j])
    rays.forEach((r, i) => {
      let d = 'M' + point(r, 0)
      for (let j = 1; j < r.x.length; j++) {
        const next = 'L' + point(r, j)
        const band = bands[r.color[j]]
        if (j === 1 || r.color[j] !== r.color[j - 1]) band.push('M' + point(r, j - 1))
        band.push(next)
        d += next
      }
      const id = 'ray-' + i
      geometry.push('<path id="' + id + '" d="' + d + '"/>')
      const segment = (len: number, width: number, col: string) => {
        const shift = len - phaseOf(r, phase)
        const movement = animate
          ? '<animate attributeName="stroke-dashoffset" from="' +
            fixed(shift) +
            '" to="' +
            fixed(shift - r.stride) +
            '" dur="' +
            4 / options.speed / r.cycles +
            's" repeatCount="indefinite"/>'
          : ''
        return (
          '<use href="#' +
          id +
          '" stroke="' +
          col +
          '" stroke-width="' +
          width +
          '" stroke-dasharray="' +
          fixed(len) +
          ' ' +
          fixed(r.stride - len) +
          '" stroke-dashoffset="' +
          fixed(shift) +
          '">' +
          movement +
          '</use>'
        )
      }
      tails.push(segment(r.stride * (0.06 + options.trail * 0.28), 2, 'white'))
      if (day) nibs.push(segment(0.24, 3.1, 'white'))
      tips.push(day ? segment(0.24, 1.36, core) : segment(1.2, 2, core))
    })
    const ink = bands
      .map((paths, i) =>
        paths.length ? '<path stroke="' + lookup[i] + '" d="' + paths.join('') + '"/>' : '',
      )
      .join('')
    return (
      '<g data-kind="light-traces" fill="none" stroke-linecap="round" stroke-linejoin="round">' +
      '<defs>' +
      geometry.join('') +
      '<g id="ray-ink">' +
      ink +
      '</g>' +
      '<mask id="travelling" maskUnits="userSpaceOnUse" x="' +
      Math.min(0, clip.x - sweep) +
      '" y="' +
      Math.min(0, clip.y) +
      '" width="' +
      (Math.max(fig.w, clip.width) + Math.abs(sweep)) +
      '" height="' +
      Math.max(fig.h, clip.height) +
      '">' +
      tails.join('') +
      '</mask>' +
      (day
        ? '<mask id="light-nibs" maskUnits="userSpaceOnUse" x="' +
          Math.min(0, clip.x - sweep) +
          '" y="' +
          Math.min(0, clip.y) +
          '" width="' +
          (Math.max(fig.w, clip.width) + Math.abs(sweep)) +
          '" height="' +
          Math.max(fig.h, clip.height) +
          '">' +
          nibs.join('') +
          '</mask>'
        : '') +
      '</defs>' +
      (heat
        ? '<g stroke="' +
          (dark ? '#060c15' : 'white') +
          '" opacity=".75" stroke-width="2.8">' +
          rays.map((_, i) => '<use href="#ray-' + i + '"/>').join('') +
          '</g>'
        : '') +
      (dark && !heat ? '<use href="#ray-ink" opacity=".05" stroke-width="5"/>' : '') +
      (day
        ? '<use href="#ray-ink" opacity=".39" stroke-width=".94"/>' +
          '<use href="#ray-ink" mask="url(#travelling)" stroke-width="1.85"/>' +
          '<use href="#ray-ink" mask="url(#light-nibs)" stroke-width="3.1"/>'
        : '<use href="#ray-ink" opacity=".46" stroke-width=".95"/>' +
          '<use href="#ray-ink" mask="url(#travelling)" stroke-width="1.45"/>') +
      tips.join('') +
      '</g>'
    )
  }
  return { background, sparks, vector, count: countAt(0), countAt, sweep }
}
export type LightScene = ReturnType<typeof lightScene>

// Geometry and the background are shared across the entire translation.
// Apply exactly the same screen-space displacement to exports and live playback.
export function shiftedLight(
  sheet: LightScene,
  dx: number,
  { x, y, k }: { x: number; y: number; k: number },
  clip: Figure['clip'],
): LightScene {
  const r = sourceClip(clip, { x, y, k })
  function shift(c: Context, draw: () => void) {
    c.save()
    c.translate(x + dx * k, y)
    c.scale(k, k)
    draw()
    c.restore()
  }
  return {
    ...sheet,
    count: sheet.countAt(dx, r),
    background: (c) => shift(c, () => sheet.background(c)),
    sparks: (c, phase, trail) => shift(c, () => sheet.sparks(c, phase, trail, dx, r)),
    vector: (...args) =>
      '<g transform="translate(' +
      (x + dx * k) +
      ' ' +
      y +
      ') scale(' +
      k +
      ')">' +
      sheet.vector(...args) +
      '</g>',
  }
}
export function sourceClip(r: Figure['clip'], { x, y, k }: { x: number; y: number; k: number }) {
  return { x: (r.x - x) / k, y: (r.y - y) / k, width: r.width / k, height: r.height / k }
}
