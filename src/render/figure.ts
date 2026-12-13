// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { legendText, type PlotLanguage } from './legendText'
import type { Camera, ColorDomain, PlaneAxes, PlotStyle } from '../contracts'
import { lightInk } from './light-ink'
import { projectedLine } from './flow'
import { plotWindow, axisLabels, plotInsets } from './geometry'
import type { FieldGeometry, Glyph } from './field'
import { colorFraction, colorAt, formatNumber, mappedLength, themes } from './scales'

import { compact, legendTicks } from './legend'
export interface Line {
  x: number
  y: number
  tx: number
  ty: number
  color: string
  width: number
}
export interface Label {
  x: number
  y: number
  text: string
  tick?: boolean
  anchor: 'start' | 'middle' | 'end'
}
import {
  scalarFigure,
  particleFigure,
  scalarColor,
  scalarLegend,
  captionWidth,
  contourCaption,
} from './analysis'
export interface Swatch {
  x: number
  y: number
  width: number
  height: number
  color: string
}
export function figure(
  w: number,
  h: number,
  axes: PlaneAxes,
  field: FieldGeometry,
  camera: Camera,
  style: PlotStyle,
  colors: ColorDomain,
  fixedClip = true,
  playback = false,
  language: PlotLanguage = 'zh',
) {
  const textFor = legendText(language)
  const { view, clip, yt } = plotWindow(
      w,
      h,
      axes,
      camera,
      field.flow?.mode,
      field.flow?.mode === 'grid',
      fixedClip,
    ),
    theme = themes[style.theme]
  const [ox, oy] = view.pixel([field.cx, field.cy]),
    scale = view.scale * field.unit
  const flow = field.flow,
    density = flow && flow.mode !== 'grid'
  const insetSpace = plotInsets(flow?.mode, w, flow?.mode === 'grid')
  const y1 = clip.y + clip.height
  const x1 = clip.x + clip.width,
    xmin = view.world([clip.x, 0])[0],
    xmax = view.world([x1, 0])[0]
  const lines: Line[] = [],
    labels: Label[] = [],
    swatches: Swatch[] = []
  const label = (x: number, y: number, text: string, anchor: Label['anchor'] = 'start') =>
    labels.push({ x, y, text: text.replace('刻度', textFor('刻度')), anchor })
  const fmt = (v: number) => formatNumber(v)
  const gap = Math.max(48, 9 * Math.max(fmt(xmin).length, fmt(xmax).length) + 12)
  const xt = axisLabels(xmin, xmax, clip.width, gap, 'x')
  for (const k of xt.ticks) {
    const [x] = view.pixel([k.world, camera.cy])
    lines.push({
      x,
      y: clip.y,
      tx: x,
      ty: y1,
      color: k.world === 0 ? theme.axis : theme.grid,
      width: k.world === 0 ? 1.3 : 0.8,
    })
    label(x, y1 + 16, k.label, 'middle')
  }
  for (const k of yt.ticks) {
    const y = view.pixel([camera.cx, k.world])[1]
    lines.push({
      x: clip.x,
      y,
      tx: x1,
      ty: y,
      color: k.world === 0 ? theme.axis : theme.grid,
      width: k.world === 0 ? 1.3 : 0.8,
    })
    label(clip.x - 5, y + 4, k.label, 'end')
  }
  if (xt.title === 'x') label(x1 + 10, y1 + 16, 'x')
  else label(x1, y1 + 30, xt.title, 'end')
  if (yt.title === 'y') {
    // Put the axis name in the gutter, clear of both data and the top tick.
    const last = yt.ticks.at(-1)
    const top = last ? view.pixel([camera.cx, last.world])[1] + 4 : Infinity
    label(clip.x - 5, top < clip.y + 27 ? top + 19 : clip.y + 10, '↑ y', 'end')
  } else label(x1, clip.y + 5, yt.title, 'end')
  const lowBound = style.colorScale === 'log' ? (colors.positiveMin ?? 0) : colors.min
  const scalar = scalarFigure(field.background, view.pixel, colors, style, language)
  const heat = !!(scalar?.grid.heat && scalar.grid.valid)
  const repeat = flow?.tile
  const tile = repeat && {
    x: view.pixel([repeat.x, repeat.y])[0],
    y: view.pixel([repeat.x, repeat.y + repeat.height])[1],
    width: repeat.width * view.scale,
    height: repeat.height * view.scale,
  }
  const short = tile ? Math.min(tile.width, tile.height) / 2 : Infinity
  const texture = !!tile && !heat && style.theme !== 'paper' && style.color === 'viridis' && short < 86
  const withColor = !field.animated && !density && (style.mode === 'unit' || style.color === 'viridis')
  const fieldKey = !!(
    (withColor && field.valid) ||
    field.animated === 'viridis' ||
    (density && style.color === 'viridis' && flow.M !== null)
  )
  const shared = fieldKey && heat && scalar?.grid.source === 'magnitude'
  const scalarKey = heat && !shared
  const keys = Number(fieldKey) + Number(scalarKey)
  const stacked = density && w < 540
  const total = density && !stacked ? Math.min(w - 252, keys * 264) : w - 24
  const slot = total / (keys || 1)
  const densityBandRight = density && !stacked && keys ? w - 12 - total : w
  let cursor = density && !stacked ? densityBandRight : 12
  function ramp(caption: string, min: number, max: number, signed = false, inner = 0) {
    const x = cursor
    cursor += slot
    const dy = stacked ? 57 : 0
    const log = !signed && style.colorScale === 'log'
    const offsetLabel =
      legendTicks(min, max, 300, log, inner).offset !== undefined
        ? textFor(' · 基准 ') + compact(min) + textFor(' 加')
        : ''
    const titleWidth = density ? 0 : Math.ceil(captionWidth(caption + offsetLabel, 12)) + 14
    const box = Math.min(330, slot - titleWidth)
    const pad = Math.min(27, box * 0.115)
    const left = x + titleWidth + pad,
      width = Math.max(1, box - pad * 2),
      y = density ? 24 + dy : 2
    const ink = (t: number) =>
      field.light && !signed && !heat ? lightInk(t, style.theme) : scalarColor(t, signed, style.theme)
    if (min === max) {
      const title =
        caption + ' · ' + (log && !min ? textFor('参考范围无正值') : textFor('单值 ') + compact(min))
      label(x, 17 + dy, title)
      swatches.push({
        x: x + captionWidth(title, 12) + 8,
        y: 9 + dy,
        width: 14,
        height: 7,
        color: ink(0.5),
      })
      return
    }
    const { ticks, offset } = legendTicks(min, max, width, log, inner)
    label(x, 17 + dy, caption + (offset !== undefined ? offsetLabel : ''))
    for (let i = 0; i < 32; i++)
      swatches.push({
        x: left + (i * width) / 32,
        y,
        width: width / 32,
        height: density ? 7 : 5,
        color: ink(i / 31),
      })
    const base = y + (density ? 7 : 5)
    for (const tick of ticks) {
      const tx = left + width * tick.u
      lines.push({ x: tx, y: base, tx, ty: base + 4, width: 1, color: theme.ink })
      labels.push({ x: tx, y: base + 16, text: tick.text, anchor: 'middle', tick: true })
    }
  }
  if (fieldKey)
    ramp(
      (field.light
        ? textFor('场强 ')
        : field.animated
          ? textFor('粒子速度 ')
          : shared
            ? textFor('模长 ')
            : '') +
        '|F| · ' +
        (style.colorScale === 'log' ? textFor('对数') : textFor('线性')) +
        (shared && (density || flow?.lines.length) ? textFor(' · 高对比叠绘') : ''),
      lowBound,
      colors.max,
    )
  if (scalarKey && scalar)
    ramp(
      scalar.caption + (scalar.signed && !scalar.single ? textFor(' · 零居中') : ''),
      scalar.signed ? scalar.min : lowBound,
      scalar.signed ? scalar.max : colors.max,
      scalar.signed,
      scalar.inner,
    )
  const ref = style.mode === 'true' ? field.max : (field.lengthLimits?.max ?? field.max)
  const refLength = mappedLength(ref, field.max, field.L0, style.mode, style.m0, field.lengthLimits) * scale
  const key: Glyph[] = []
  if (density && flow.tile) {
    label(12, 17, textFor('周期流纹 · 完整闭合流线'))
    label(12, 36, textFor('放大可看清每个涡旋的流向'))
    label(12, h - 12, texture ? textFor('流纹沿场方向渐亮') : textFor('每条线没有固定通量'))
  } else if (density) {
    const a = flow.mode === 'densityA'
    label(
      12,
      17,
      (a ? textFor('面密度 · 等长短箭头') : textFor('流线密度 · 局部场强')) +
        (flow.M === null ? textFor(' · 无有效非零参考值') : ''),
    )
    if (flow.M !== null) {
      const band = Math.min(138, (densityBandRight - 24) / 3)
      for (let j = 0; j < 3; j++) {
        const left = 12 + j * band,
          pitch = flow.legendSpacing[j] / 3
        const width = Math.max(3, band - 12)
        const strength = flow.M * [0.05, 0.5, 1][j]
        const ink =
          style.color === 'viridis'
            ? colorAt(colorFraction(strength, colors, style.colorScale), style.theme)
            : a
              ? theme.arrow
              : theme.stream
        if (a) {
          const shrink = Math.min(width / (240 + flow.arrowLength / flow.referenceUnit), 22 / 54)
          for (const [px, py] of flow.legendSamples?.[j] ?? []) {
            key.push({
              index: -1,
              kind: 'arrow',
              x: left + px * shrink,
              y: 22 + py * shrink,
              dx: Math.max(6.2, (flow.arrowLength / flow.referenceUnit) * shrink),
              dy: 0,
              color: ink,
            })
          }
        } else {
          for (let k = 0; k < Math.max(1, Math.floor(width / pitch)); k++)
            lines.push({
              x: left + k * pitch,
              y: 24,
              tx: left + k * pitch + 3,
              ty: 38,
              color: ink,
              width: 1.4,
            })
        }
        const prefix = [textFor('低'), textFor('中'), textFor('高')][j]
        const text = prefix + ' ' + compact(strength)
        label(left, 58, text)
      }
    }
    if (a) label(12, h - 12, textFor('短箭头越密，局部场强越高'))
    else if (insetSpace.bottom) {
      label(12, h - 29, textFor('流线越密，局部场强越高。'))
      label(12, h - 12, textFor('每条线没有固定通量'))
    } else label(12, h - 12, textFor('流线越密，局部场强越高。每条线没有固定通量'))
  } else if (field.light) label(14, h - 12, textFor('光迹 · 亮点沿场线移动，仅表示方向'))
  else if (field.animated) label(14, h - 12, textFor('流动粒子 · 尾迹显示最近运动方向'))
  else if (field.max > 0) {
    if (refLength > 0 && refLength < w * 0.32)
      key.push({ index: -1, kind: 'arrow', x: 14, y: h - 16, dx: refLength, dy: 0, color: theme.arrow })
    const text =
      style.mode === 'unit'
        ? textFor('等长方向箭头')
        : style.mode === 'log'
          ? textFor('参考 |F| ') + compact(ref)
          : textFor('参考 |F| ') + compact(ref)
    label(key.length ? 24 + refLength : 14, h - 12, text)
  } else label(14, h - 12, field.valid ? textFor('零向量场') : textFor('无有效采样点'))
  if (field.zero || (style.colorScale === 'log' && withColor)) {
    const x = w - 78,
      y = w < 270 ? h - 32 : h - 16
    key.push({ index: -1, kind: 'zero', x, y, dx: 4, dy: 0, color: theme.zero })
    label(x + 9, y + 4, '|F| = 0')
  }
  if (flow?.mode === 'grid') {
    const times = flow.times ?? []
    key.push({ index: -1, kind: 'arrow', x: 14, y: h - 34, dx: 16, dy: 0, color: theme.stream })
    label(
      38,
      h - 30,
      textFor('点击流线 · ') +
        flow.lines.length +
        textFor(' 颗种子 · 冻结 t = ') +
        times.slice(0, 3).map(fmt).join('、') +
        (times.length > 3 ? '…' : ''),
    )
  }
  const overlay = overlayInk(!!scalar?.grid.heat, scalar?.grid.source === 'magnitude', style)
  // Keep the actual seed colour in the centre. A light and a dark edge
  // remain legible even when the scalar field has the same hue as the arrow.
  const casings = glyphCasings(!!scalar?.grid.heat, flow?.mode === 'densityA', style)
  // Only interactive archive playback has a fixed stroke budget. Static
  // figures and scientific exports retain every step in the source palette.
  const streamColor = (m: number) => {
    const fraction = colorFraction(m, colors, style.colorScale)
    return colorAt(playback ? Math.round(31 * fraction) / 31 : fraction, style.theme)
  }
  const layers = tile ? Math.max(1, flow!.lines.length / 4) : 1
  const lineWidth =
    flow?.mode === 'densityB'
      ? Math.min(1.4, Math.max(0.76, short * (texture ? 0.093 : 0.073)))
      : Math.max(1.65, style.width)
  const curves =
    flow?.lines
      .filter((l) => l.points.length > 1)
      .map((l, i) =>
        projectedLine(
          l.points,
          view.pixel,
          overlay.core ?? theme.stream,
          tile ? undefined : clip,
          flow.mode === 'densityB' ? 68 : 48,
          !overlay.core && style.color === 'viridis'
            ? l.magnitudes?.slice(1).map((m, i) => streamColor(m / 2 + l.magnitudes![i] / 2))
            : undefined,
          flow.mode === 'densityB' ? l.stops : undefined,
          tile && i % layers && short < 26 ? 0 : Math.min(1, short / 23),
          texture ? 0.5 + (i % layers) * 0.381966 : undefined,
        ),
      ) ?? []
  const particles = particleFigure(field.paths, view.pixel)
  const fontSize = 12
  if (scalar && !heat && clip.width >= fontSize + 12) {
    const contours = contourCaption(scalar, clip)
    const full = contours.text
    const colorStrip = (x: number, y: number, width: number) => {
      if (contours.key) swatches.push({ x, y: y + 3, width, height: 1.25, color: overlay.contour })
    }
    // Share an existing scale row across Canvas and vector export. The lower
    // right of the plot may contain a source, a trajectory or a pinned point.
    function inline(text: string, baseline: number) {
      let left = baseline === 17 && fieldKey ? Math.max(12, ...swatches.map((s) => s.x + s.width + 40)) : 12,
        right = w - 14
      for (const item of labels)
        if (item.y === baseline) {
          if (item.anchor !== 'start') return false
          if (item.text === '|F| = 0') right = Math.min(right, item.x - 26)
          else left = Math.max(left, item.x + captionWidth(item.text, fontSize) + 18)
        }
      const spare = right - left - Math.ceil(captionWidth(text, fontSize)) - 10
      const width = contours.key ? 28 : 0
      if (spare < width) return false
      label(right - width - 10, baseline, text, 'end')
      colorStrip(right - width, baseline - 9, width)
      return true
    }
    const fits = !density && (inline(full, 17) || (xt.title === 'x' && inline(full, h - 12)))
    if (!fits) {
      const room = densityBandRight - 458
      const band = density && room >= 184 ? scalarLegend(full, room, fontSize) : undefined
      const above = band && band.rows.length <= 3
      const { rows, width, padding } = above ? band : scalarLegend(full, clip.width, fontSize)
      const x = above ? densityBandRight - 14 - width : x1 - width
      const height = rows.length * (fontSize + 3) + 17
      const y = above ? 4 : y1 - height - 1
      if (!above) swatches.push({ x, y, width, height, color: theme.background })
      rows.forEach((row, i) => label(x + padding, y + 13 + i * (fontSize + 3), row))
      colorStrip(x + 5, y + height - 13, width - 10)
    }
  }
  if (field.paths?.length) label(x1, clip.y + 16, textFor('粒子轨迹 · 洋红实点为当前位置'), 'end')
  return {
    language,
    scalar,
    overlay,
    casings,
    particles,
    curves,
    lineWidth,
    tile,
    contourWeight: scalar?.period
      ? Math.min(1, Math.max(0.145, Math.min(scalar.period.width, scalar.period.height) / 164))
      : 1,
    rimWidth: Math.min(2.2, Math.max(0.8, short * 0.065)),
    w,
    h,
    field,
    ox,
    oy,
    scale,
    clip,
    lines,
    labels,
    swatches,
    key,
    style,
    theme,
    fontSize,
  }
}
function glyphCasings(heat: boolean, density: boolean, style: PlotStyle) {
  const dark = style.theme === 'dark'
  if (heat && density)
    return [
      { color: dark ? '#080d14' : '#ffffff', width: style.width + 3.1 },
      { color: dark ? '#ffffff' : '#141c28', width: style.width + 1.45 },
    ]
  if (heat && dark && style.color === 'solid' && style.mode !== 'unit')
    return [{ color: 'rgba(6,17,31,.6)', width: style.width + 1.1 }]
  if (heat) return [{ color: '#ffffff', width: style.width + 1.2 }]
  if (style.theme === 'paper' && (style.color === 'viridis' || style.mode === 'unit'))
    return [{ color: themes.paper.ink, width: style.width + 0.7 }]
  return []
}
export function overlayInk(heat: boolean, magnitude: boolean, style: PlotStyle) {
  const dark = style.theme === 'dark'
  return {
    halo: heat ? (dark ? 'rgba(10,14,22,0.90)' : 'rgba(255,255,255,0.92)') : undefined,
    core: heat && magnitude && style.color === 'viridis' ? (dark ? '#ffffff' : '#0f141e') : undefined,
    contourHalo: heat && dark && !magnitude ? 'rgba(4,13,28,.28)' : undefined,
    contour: heat && dark && !magnitude ? 'rgba(230,246,255,.72)' : dark ? '#d7e5ee' : '#40485c',
  }
}
export type Figure = ReturnType<typeof figure>
