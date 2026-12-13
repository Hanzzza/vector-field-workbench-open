import type { SampleBatch } from '../contracts'
import type { PlaneAxes, PlotStyle, ColorDomain } from '../contracts'
import { arrowBudget, domain, colorAt, colorFraction, mappedLength, themes } from './scales'

export interface Glyph {
  index: number
  kind: 'arrow' | 'zero' | 'invalid'
  x: number
  y: number
  dx: number
  dy: number
  color: string
}
export interface FieldGeometry {
  light?: boolean
  lengthLimits?: ColorDomain
  animated?: 'solid' | 'viridis'
  paths?: SampleBatch['paths']
  background?: SampleBatch['background']
  flow?: SampleBatch['flow']
  glyphs: Glyph[]
  cx: number
  cy: number
  unit: number
  L0: number
  max: number
  zero: boolean
  valid: boolean
}
// Local plotting units keep cached paths close to the origin even for translated domains.
export function fieldGeometry(
  axes: PlaneAxes,
  batch: SampleBatch,
  style: PlotStyle,
  colors: ColorDomain,
  animated?: 'solid' | 'viridis',
): FieldGeometry {
  const [x, y] = axes,
    w = x.max - x.min,
    h = y.max - y.min,
    cx = x.min + w / 2,
    cy = y.min + h / 2,
    unit = Math.max(w, h) / 512
  const spacing = Math.min(w / (x.count - 1), h / (y.count - 1)) / unit
  const L0 = arrowBudget(spacing, style.mode, style.scale),
    theme = themes[style.theme]
  const lengthLimits = domain(batch.visibleMagnitudes ?? batch.magnitudes, 'percentile')
  let max = 0,
    zero = false,
    valid = false
  for (const m of batch.magnitudes)
    if (Number.isFinite(m)) {
      max = Math.max(max, m)
      valid = true
      if (m === 0) zero = true
    }
  const xPositions = Array.from({ length: x.count }, (_, i) => (x.min + w * (i / (x.count - 1)) - cx) / unit)
  const yPositions = Array.from(
    { length: y.count },
    (_, i) => (cy - (y.min + h * (i / (y.count - 1)))) / unit,
  )
  const offset = style.anchor === 'tail' ? 0 : 0.5
  const glyphs: Glyph[] = []
  for (let index = 0; index < batch.status.length; index++) {
    const invalid = batch.status[index] !== 0
    if (invalid && !style.invalid) continue
    const px = xPositions[index % x.count],
      py = yPositions[Math.floor(index / x.count)]
    const m = batch.magnitudes[index]
    if ((animated || (batch.flow && batch.flow.mode !== 'grid')) && !invalid && m !== 0) continue
    if (invalid || m === 0) {
      glyphs.push({
        index,
        kind: invalid ? 'invalid' : 'zero',
        x: px,
        y: py,
        dx: 0.22 * spacing,
        dy: 0,
        color: invalid ? theme.invalid : theme.zero,
      })
    } else {
      const len = mappedLength(m, max, L0, style.mode, style.m0, lengthLimits)
      const color =
        style.mode === 'unit' || style.color === 'viridis'
          ? colorAt(colorFraction(m, colors, style.colorScale), style.theme)
          : batch.background?.heat && style.theme === 'dark' ? '#f5fbff' : theme.arrow
      const u = batch.components[0][index],
        v = batch.components[1][index]
      // A subnormal norm can round to one component before normalization.
      const divisor = Math.max(Math.abs(u), Math.abs(v)),
        ux = u / divisor,
        uy = v / divisor
      const norm = Math.hypot(ux, uy)
      const dx = (ux / norm) * len,
        dy = (-uy / norm) * len
      glyphs.push({
        index,
        kind: 'arrow',
        x: px - dx * offset,
        y: py - dy * offset,
        dx,
        dy,
        color,
      })
    }
  }
  if (batch.flow?.mode === 'densityA') {
    const length = batch.flow.arrowLength / unit,
      strengths = batch.flow.arrowMagnitudes
    batch.flow.arrows.forEach((a, index) =>
      glyphs.push({
        index,
        kind: 'arrow',
        x: (a.point[0] - cx) / unit - offset * a.direction[0] * length,
        y: (cy - a.point[1]) / unit + offset * a.direction[1] * length,
        dx: a.direction[0] * length,
        dy: -a.direction[1] * length,
        color:
          style.color === 'viridis' && strengths
            ? colorAt(colorFraction(strengths[index], colors, style.colorScale), style.theme)
            : theme.arrow,
      }),
    )
  }
  return {
    lengthLimits,
    light: !!batch.lightPaths,
    animated,
    background: batch.background,
    paths: batch.paths,
    flow: batch.flow,
    glyphs,
    cx,
    cy,
    unit,
    L0,
    max,
    zero,
    valid,
  }
}
export interface Pen {
  moveTo(x: number, y: number): void
  lineTo(x: number, y: number): void
}
export function traceGlyph(pen: Pen, g: Glyph) {
  const { x, y, dx, dy } = g
  if (g.kind === 'zero') {
    pen.moveTo(x, y - dx)
    pen.lineTo(x + dx, y)
    pen.lineTo(x, y + dx)
    pen.lineTo(x - dx, y)
    pen.lineTo(x, y - dx)
    return
  }
  if (g.kind === 'invalid') {
    pen.moveTo(x - dx, y - dx)
    pen.lineTo(x + dx, y + dx)
    pen.moveTo(x + dx, y - dx)
    pen.lineTo(x - dx, y + dx)
    return
  }
  const tx = x + dx,
    ty = y + dy
  pen.moveTo(x, y)
  pen.lineTo(tx, ty)
  pen.moveTo(tx - 0.32 * dx + 0.16 * dy, ty - 0.32 * dy - 0.16 * dx)
  pen.lineTo(tx, ty)
  pen.lineTo(tx - 0.32 * dx - 0.16 * dy, ty - 0.32 * dy + 0.16 * dx)
}
