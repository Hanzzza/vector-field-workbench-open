// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { legendText, type PlotLanguage } from './legendText'
import { concentrations } from '../field/trail-foci'
import { spatialInk, particleInk } from './light-ink'
import type { XYZ, VolumeAxes, SampleBatch, ColorDomain, PlotStyle } from '../contracts'
import { coordinate, cubeFrame, lift } from '../field/space'
import { fieldGeometry } from './field'
import { arrowBudget, colorAt, colorFraction, mappedLength, themes, domain, formatNumber } from './scales'

import { legendTicks, compact } from './legend'
import { particleColor } from './analysis'
export interface SpatialArrow {
  densityPoint?: XYZ
  sample?: XYZ
  a: XYZ
  b: XYZ
  color: string
  cone?: boolean
  index: number
}
export function headRadius(length: number, spacing: number, width: number, cone: boolean) {
  return cone
    ? length * Math.min(0.36, 0.215 * Math.sqrt(width))
    : Math.min(length * 0.18, Math.min(length * 0.12, spacing * 0.1) * Math.sqrt(width))
}
export interface SpatialStroke {
  a: XYZ
  b: XYZ
  color: string
  kind: 'global' | 'frame' | 'axis' | 'streamline' | 'slice' | 'pathline' | 'particle'
  label?: string
  /** Set on the first segment. Phase is locked to the integration seed. */
  optical?: { start: number; frequency: number; total: number; closed: boolean; power: number }
}
export function volumeFigure(
  axes: VolumeAxes,
  batch: SampleBatch,
  style: PlotStyle,
  colors: ColorDomain,
  particleColorMode: 'solid' | 'viridis' = 'viridis',
  luminous = false,
  language: PlotLanguage = 'zh',
  showSliceField = !luminous,
) {
  const textFor = legendText(language)
  const ramp = luminous ? spatialInk : style.particlesOnly ? particleInk : colorAt
  const frame = cubeFrame(axes),
    theme = themes[style.theme],
    arrows: SpatialArrow[] = [],
    strokes: SpatialStroke[] = []
  const marks: { p: XYZ; index: number; invalid: boolean }[] = []
  const spacing = Math.min(...axes.map((a) => (a.max - a.min) / (a.count - 1))) / frame.span
  const lengthLimits = domain(batch.magnitudes, 'percentile')
  // In space keep every mode inside the same physical length budget.
  // Depth cues affect cross sections only, never this vector or its anchor.
  const base = arrowBudget(spacing, 'adaptive', style.scale)
  let max = 0,
    valid = false
  for (const m of batch.magnitudes)
    if (Number.isFinite(m)) {
      max = Math.max(max, m)
      valid = true
    }
  // The last sampled grid/density batch can still be visible for a frame
  // after selecting light trails. Only an explicit reference may add arrows.
  const density = luminous ? undefined : batch.density3
  const unitColor = style.mode === 'unit' && !batch.global3
  const gridVisible =
    !density && ((!luminous && !batch.global3 && !style.particlesOnly) || style.referenceArrows)
  for (let index = 0; index < batch.status.length; index++) {
    const m = batch.magnitudes[index],
      a = frame.local(coordinate(axes, index))
    if (batch.status[index] || !m) {
      if (batch.status[index] ? style.invalid : gridVisible)
        marks.push({ p: a, index, invalid: !!batch.status[index] })
      continue
    }
    if (!gridVisible) continue
    const length = mappedLength(m, max, base, style.mode, style.m0, lengthLimits),
      v = batch.components
    const largest = Math.max(...v.map((comp) => Math.abs(comp[index]))),
      u = v.map((comp) => comp[index] / largest),
      n = Math.hypot(...u)
    const offset = style.anchor === 'tail' ? 0 : 0.5
    const tail = a.map((v, i) => v - (offset * length * u[i]) / n) as unknown as XYZ
    const b = a.map((v, i) => v + ((1 - offset) * length * u[i]) / n) as unknown as XYZ
    const color =
      style.color === 'viridis' || unitColor
        ? ramp(colorFraction(m, colors, style.colorScale), style.theme)
        : theme.arrow
    arrows.push({ a: tail, b, sample: a, index, color })
  }
  if (density) {
    const { samples } = density
    valid ||= samples.length > 0
    const half = density.length / (2 * frame.span)
    for (let n = 0; n < samples.length; n += 8) {
      const point: XYZ = [samples[n], samples[n + 1], samples[n + 2]],
        p = frame.local(point)
      max = Math.max(max, samples[n + 6])
      const dx = half * samples[n + 3],
        dy = half * samples[n + 4],
        dz = half * samples[n + 5]
      const color =
        style.color === 'viridis'
          ? ramp(colorFraction(samples[n + 6], colors, style.colorScale), style.theme)
          : theme.arrow
      arrows.push({
        a: [p[0] - dx, p[1] - dy, p[2] - dz],
        b: [p[0] + dx, p[1] + dy, p[2] + dz],
        index: n / 8,
        sample: p,
        densityPoint: point,
        color,
      })
    }
  }
  const origin = axes.map((a) => Math.max(a.min, Math.min(0, a.max))) as [number, number, number]
  for (let i = 0; i < 3; i++) {
    const a: [number, number, number] = [...origin],
      b: [number, number, number] = [...origin]
    a[i] = axes[i].min
    b[i] = axes[i].max
    strokes.push({
      a: frame.local(a),
      b: frame.local(b),
      kind: 'axis',
      color: (style.theme === 'dark' ? ['#ff817b', '#67d7a0', '#79c9ff'] : ['#aa3332', '#187446', '#16659a'])[
        i
      ],
      label: 'xyz'[i],
    })
  }
  for (let axis = 0; axis < 3; axis++) {
    const j = (axis + 1) % 3,
      k = (axis + 2) % 3
    for (const edgeJ of ['min', 'max'] as const)
      for (const edgeK of ['min', 'max'] as const) {
        const a: [number, number, number] = [0, 0, 0]
        a[axis] = axes[axis].min
        a[j] = axes[j][edgeJ]
        a[k] = axes[k][edgeK]
        const b: [number, number, number] = [...a]
        b[axis] = axes[axis].max
        strokes.push({ a: frame.local(a), b: frame.local(b), kind: 'frame', color: theme.grid })
      }
  }
  function curve(
    points: XYZ[],
    kind: 'streamline' | 'slice' | 'global',
    magnitudes?: Float64Array,
    anchor?: XYZ,
  ) {
    const local = points.map(frame.local)
    const lengths = local
      .slice(1)
      .map((b, i) => Math.hypot(b[0] - local[i][0], b[1] - local[i][1], b[2] - local[i][2]))
    const total = lengths.reduce((a, b) => a + b, 0)
    if (!total) return
    const closed = points[0].every((u, j) => u === points.at(-1)![j])
    const first = strokes.length
    const gap = closed ? total / Math.max(1, Math.round(total / (2 * spacing))) : 2 * spacing
    let arc = 0,
      next = Math.min(gap / 2, total / 2)
    for (let i = 1; i < points.length; i++) {
      const a = local[i - 1],
        b = local[i]
      const color = magnitudes
        ? ramp(
            colorFraction(magnitudes[i - 1] / 2 + magnitudes[i] / 2, colors, style.colorScale),
            style.theme,
          )
        : theme.stream
      strokes.push({ a, b, color, kind })
      const d = lengths[i - 1]
      if ((!luminous || kind === 'slice') && d > 0 && arc + d >= next) {
        const k = (next - arc) / d,
          p: XYZ = [0, 1, 2].map((j) => a[j] + (b[j] - a[j]) * k) as [number, number, number]
        // Sample the tip on the polyline. Extrapolating a tangent on
        // tight bends can make the arrow point away from its own orbit.
        const end = next + Math.min(spacing * 0.42, total * (closed ? 0.065 : 0.42), total - next)
        let j = i,
          start = arc
        while (j < lengths.length && start + lengths[j - 1] < end) {
          start += lengths[j - 1]
          j++
        }
        const f = lengths[j - 1] ? Math.min(1, (end - start) / lengths[j - 1]) : 1
        const tip = local[j - 1].map((v, axis) => v + f * (local[j][axis] - v)) as [number, number, number]
        if (tip.some((v, axis) => v !== p[axis]))
          arrows.push({ a: p, b: tip, color, cone: kind !== 'slice', index: -1 })
        next += gap
      }
      arc += d
    }
    if (luminous && kind !== 'slice') {
      const seed = anchor ? points.findIndex((p) => p.every((u, j) => u === anchor[j])) : 0
      const i = Math.max(0, seed)
      const [x, y, z] = local[i]
      const rate = 1.08 + 0.23 * Math.sin(8.1 * x + 4.3 * y - 11.8 * z)
      const frequency = closed ? Math.max(1, Math.round(total * rate)) / total : rate
      const start =
        1.618 * x + 2.414 * y + 3.142 * z - frequency * lengths.slice(0, i).reduce((a, b) => a + b, 0)
      // The seed may stay fixed while the path before it changes length.
      // Do not key brightness to that changing phase or every frame will flicker.
      const jitter = Math.sin(132.7 * x + 263.3 * y + 81.9 * z) * 137.13
      const power = 0.24 + 0.85 * (jitter - Math.floor(jitter)) ** 2
      strokes[first].optical = { start, frequency, total, closed, power }
    }
  }
  batch.global3?.forEach((l) =>
    curve(l.points, 'global', style.color === 'viridis' ? l.magnitudes : undefined, l.anchor),
  )
  batch.lines3?.forEach((l) =>
    curve(l.points, 'streamline', style.color === 'viridis' ? l.magnitudes : undefined),
  )
  for (const trail of batch.paths ?? []) {
    const points = trail.visible.map((p) => frame.local(p as XYZ))
    for (let i = 1; i < points.length; i++)
      strokes.push({ a: points[i - 1], b: points[i], color: particleColor, kind: 'pathline' })
    const pos = points.at(-1)
    if (pos)
      for (let i = 0; i < 3; i++) {
        const a: [number, number, number] = [...pos],
          b: [number, number, number] = [...pos]
        a[i] -= spacing * 0.2
        b[i] += spacing * 0.2
        strokes.push({ a, b, color: particleColor, kind: 'particle' })
      }
  }
  const sl = batch.slice
  if (sl) {
    const [a, b] = sl.axes
    const corners = [
      [a.min, b.min],
      [a.max, b.min],
      [a.max, b.max],
      [a.min, b.max],
    ] as const
    corners.forEach((p, i) =>
      strokes.push({
        a: frame.local(lift(sl.plane, p)),
        b: frame.local(lift(sl.plane, corners[(i + 1) % 4])),
        color: theme.stream,
        kind: 'slice',
      }),
    )
    if (showSliceField) {
      const g = fieldGeometry(sl.axes, sl.batch, style, colors)
      const toWorld = (x: number, y: number) => lift(sl.plane, [g.cx + x * g.unit, g.cy - y * g.unit])
      for (const v of g.glyphs)
        if (v.kind === 'arrow') {
          arrows.push({
            a: frame.local(toWorld(v.x, v.y)),
            b: frame.local(toWorld(v.x + v.dx, v.y + v.dy)),
            color: v.color,
            index: -1,
          })
        }
      sl.batch.flow?.lines.forEach((l) =>
        curve(
          l.points.map((p) => lift(sl.plane, p)),
          'slice',
        ),
      )
    }
  }
  const caption =
    style.mode === 'unit'
      ? textFor('等长方向')
      : style.mode === 'log'
        ? textFor('对数长度')
        : style.mode === 'adaptive'
          ? textFor('自适应长度')
          : textFor('真实比例')
  const colored = style.particlesOnly
    ? particleColorMode === 'viridis' || !!(gridVisible && (unitColor || style.color === 'viridis'))
    : (gridVisible && unitColor) || style.color === 'viridis'
  const low = style.colorScale === 'log' ? (colors.positiveMin ?? 0) : colors.min
  const { ticks, offset } = legendTicks(low, colors.max, 160, style.colorScale === 'log')
  const legend = !valid
    ? textFor('当前网格无有效值')
    : (density
        ? textFor('等长短箭头')
        : batch.global3
          ? luminous
            ? textFor('光点仅指示方向')
            : textFor('流向')
          : style.particlesOnly
            ? textFor('粒子速度')
            : caption) +
      (colored
        ? '　|F| · ' +
          (style.colorScale === 'log' ? textFor('对数色标') : textFor('线性色标')) +
          (low === colors.max
            ? textFor(' · 单值 ') + compact(low)
            : offset !== undefined
              ? textFor(' · 基准 ') + compact(offset) + textFor(' 加刻度值')
              : '')
        : '　|F| 0 – ' + compact(max) + textFor(' · 单色'))
  return {
    language,
    ticks: colored && valid && low !== colors.max ? ticks : [],
    arrows,
    luminous,
    concentrations: luminous ? concentrations(batch.global3, frame) : [],
    marks,
    strokes,
    spacing,
    theme,
    style,
    depth: {
      half: axes.map((a) => (a.max - a.min) / (2 * frame.span)) as [number, number, number],
      axis: sl ? 'xyz'.indexOf(sl.plane.axis) : -1,
      plane: sl ? frame.local(lift(sl.plane, [0, 0]))['xyz'.indexOf(sl.plane.axis)] : 0,
      reference: !!(batch.global3 || style.particlesOnly),
    },
    legend:
      (density
        ? textFor('体密度随场强增加 · ') + density.samples.length / 8 + textFor(' 支　')
        : batch.global3
          ? (luminous ? textFor('光迹 · ') : textFor('三维全局流线 · ')) +
            batch.global3.length +
            textFor(' 条　')
          : style.particlesOnly
            ? textFor('三维流动粒子　')
            : '') +
      legend +
      (batch.paths?.length ? textFor(' · 洋红粒子轨迹') : ''),
    colored: colored && valid,
    constant: low === colors.max,
    axisStrokes: strokes.filter((s) => s.kind === 'axis'),
    sliceLabel: sl
      ? sl.plane.axis +
        ' = ' +
        formatNumber(sl.plane.value) +
        ' · ' +
        (!showSliceField
          ? textFor('切片轮廓')
          : sl.plane.mode === 'densityB'
            ? textFor('切片投影流线')
            : sl.plane.mode === 'densityA'
              ? textFor('切向场强面密度')
              : textFor('切向箭头'))
      : '',
    axes,
  }
}
export type VolumeFigure = ReturnType<typeof volumeFigure>
