// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { legendText, type PlotLanguage } from './legendText'
import { compact } from './legend'
import type { ScalarGrid, XY, ParticleTrail, ColorDomain, PlotStyle } from '../contracts'
import { colorAt, formatNumber, colorFraction, rangeEnds, domain } from './scales'
export const particleColor = '#b32670'
const sources = {
  magnitude: '模长 |F|',
  divergence: '散度 div F',
  curl: '标量旋度',
  potential: '势 f',
  none: '',
} as const
export function scalarColor(t: number, signed: boolean, theme?: PlotStyle['theme']) {
  t = Math.min(1, Math.max(0, t))
  const mix = (a: number[], b: number[], u: number) =>
    '#' +
    a
      .map((v, i) =>
        Math.round(v * (1 - u) + b[i] * u)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  if (!signed) return colorAt(t, theme)
  if (theme === 'dark') {
    const zero = [11, 20, 33]
    return mix(zero, t < .5 ? [33, 149, 245] : [241, 112, 54], Math.abs(2*t-1))
  }
  return t < 0.5
    ? mix([100, 151, 204], [250, 249, 245], 2 * t)
    : mix([250, 249, 245], [218, 118, 100], 2 * t - 1)
}
export function scalarLimits(grid: ScalarGrid, range: PlotStyle['range'], magnitudes: ColorDomain) {
  if (grid.source === 'magnitude') return { source: grid.source, min: magnitudes.min, max: magnitudes.max }
  let { min, max } = grid
  if (range === 'percentile' && min !== max) {
    let actualMin = Infinity,
      actualMax = -Infinity
    for (const v of grid.visibleValues ?? grid.values)
      if (Number.isFinite(v)) {
        actualMin = Math.min(actualMin, v)
        actualMax = Math.max(actualMax, v)
      }
    if (actualMax - actualMin <= 1e-12 * Math.max(Math.abs(actualMin), Math.abs(actualMax)))
      return { source: grid.source, min: actualMax, max: actualMax }
    const strength = domain((grid.visibleValues ?? grid.values).map(Math.abs), 'percentile')
    if (strength.max > 0)
      return {
        source: grid.source,
        min: -strength.max,
        max: strength.max,
        inner: strength.min < strength.max ? strength.min : 0,
      }
  }
  return { source: grid.source, min, max }
}
export function signedFraction(value: number, inner: number, span: number) {
  return 0.5 + 0.5 * Math.sign(value) * Math.min(1, Math.max(0, (Math.abs(value) - inner) / span))
}

export function scalarFigure(
  grid: ScalarGrid | undefined,
  pixel: (p: XY) => XY,
  colors?: ColorDomain,
  style?: PlotStyle,
  language:PlotLanguage='zh',
) {
  if (!grid) return
  const say=legendText(language)
  const [x, y] = grid.axes,
    n = x.count,
    v = grid.values,
    signed = grid.source !== 'magnitude'
  const cells: { x: number; y: number; w: number; h: number; color: string }[] = []
  const xs = Array.from({ length: n }, (_, i) => pixel([x.min + (x.max - x.min) * (i / (n - 1)), y.min])[0])
  const ys = Array.from(
    { length: y.count },
    (_, i) => pixel([x.min, y.min + (y.max - y.min) * (i / (y.count - 1))])[1],
  )
  const { min, max } = colors?.scalar?.source === grid.source ? colors.scalar : grid
  const inner = colors?.scalar?.source === grid.source ? (colors.scalar.inner ?? 0) : 0
  const single = min === max
  const fraction = (mean: number) =>
    single
      ? 0.5
      : signed
        ? signedFraction(mean, inner, max - inner || 1)
        : colors
          ? colorFraction(mean, colors, style?.colorScale ?? 'linear')
          : (mean - min) / (max - min)
  const heat = grid.heat
  let built = false
  function vectorCells() {
    if (built) return cells
    built = true
    if (heat)
      for (let j = 0; j < y.count - 1; j++)
        for (let i = 0; i < n - 1; i++) {
          const k = j * n + i,
            mean = v[k] / 4 + v[k + 1] / 4 + v[k + n] / 4 + v[k + n + 1] / 4
          if (!Number.isFinite(mean)) continue
          const t = fraction(mean)
          cells.push({
            x: xs[i],
            y: ys[j + 1],
            w: xs[i + 1] - xs[i],
            h: ys[j] - ys[j + 1],
            color: scalarColor(t, signed, style?.theme),
          })
        }
    return cells
  }
  return {
    get cells() {
      return vectorCells()
    },
    grid,
    period:grid.periodic?{x:xs[0],y:ys.at(-1)!,width:xs.at(-1)!-xs[0],height:ys[0]-ys.at(-1)!}:undefined,
    xs,
    ys,
    fraction,
    paletteKey: [min, max, inner, signed, style?.colorScale, style?.theme, colors?.positiveMin].join('/'),
    lines: grid.lines.map((l) => ({ a: pixel(l.a), b: pixel(l.b), level: l.level })),
    signed,
    single,
    min,
    max,
    inner,
    language,
    caption: say(sources[grid.source]),
    label:
      say(sources[grid.source]) +
      ' · ' +
      (!grid.valid ? say('无有效点') : single ? say('单值 ') + compact(min) : signed ? say('零居中') : say('场强渐变')),
  }
}
// Count levels whose actual segments cross the crop. A sampling buffer
// extends beyond the view, and the configured levels can also be outside
// the field's range, so neither a requested count nor all sampled values work.
export function contourCaption(
  scalar: NonNullable<ReturnType<typeof scalarFigure>>,
  clip: { x: number; y: number; width: number; height: number },
) {
  const source = scalar.caption, say=legendText(scalar.language)
  const levels = new Set<number>()
  for (const { a, b, level } of scalar.lines) {
    if (levels.has(level)) continue
    let enter = 0,
      leave = 1
    for (let j = 0; j < 2; j++) {
      const low = j === 0 ? clip.x : clip.y
      const high = low + (j === 0 ? clip.width : clip.height)
      if (a[j] === b[j]) {
        if (a[j] < low || a[j] > high) {
          leave = -1
          break
        }
        continue
      }
      const u = (low - a[j]) / (b[j] - a[j]),
        v = (high - a[j]) / (b[j] - a[j])
      enter = Math.max(enter, Math.min(u, v))
      leave = Math.min(leave, Math.max(u, v))
    }
    if (leave > enter) levels.add(level)
  }
  if (!levels.size)
    return {
      text: scalar.single || !scalar.grid.valid ? scalar.label : source + say(' · 视窗内无等高线'),
      key: false,
    }
  const [lo, hi] = rangeEnds(Math.min(...levels), Math.max(...levels))
  return {
    text: source + say(' · 等高线 ') + levels.size + say(' 级 · ') + (levels.size === 1 ? lo : lo + ' … ' + hi),
    key: true,
  }
}

/** Lay out scientific captions without depending on the DOM or a browser font cache.
 * Reserve a full em for non-numeric glyphs and an upper bound for tabular digits.
 */
export function captionWidth(text: string, fontSize: number) {
  let em = 0
  for (const ch of text) em += /[ .|]/.test(ch) ? 0.45 : /[0-9+efFP-]/.test(ch) ? 0.68 : 1
  return em * fontSize
}
export function scalarLegend(text: string, available: number, fontSize: number) {
  const padding = 6
  const maxTextWidth = Math.max(fontSize, Math.min(300, available) - 2 * padding)
  const measure = (s: string) => captionWidth(s, fontSize)
  const rows: string[] = []
  let row = ''
  for (const word of text.split(' ')) {
    const next = row ? row + ' ' + word : word
    if (row && measure(next) > maxTextWidth) {
      rows.push(row)
      row = ''
    }
    if (measure(word) > maxTextWidth) {
      for (const ch of word) {
        if (row && measure(row + ch) > maxTextWidth) {
          rows.push(row)
          row = ''
        }
        row += ch
      }
    } else row = row ? row + ' ' + word : word
  }
  if (row) rows.push(row)
  return {
    rows,
    padding,
    width: Math.min(available, Math.ceil(Math.max(92, ...rows.map(measure))) + 2 * padding),
  }
}

export function particleFigure(paths: ParticleTrail[] | undefined, pixel: (p: XY) => XY) {
  return paths?.filter((l) => l.visible.length).map((l) => l.visible.map((p) => pixel([p[0], p[1]]))) ?? []
}
