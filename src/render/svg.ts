// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { particleColor } from './analysis'
import type { Figure } from './figure'
import { traceGlyph, type Glyph } from './field'
function path(g: Glyph, scale = 1, ox = 0, oy = 0) {
  const parts: string[] = []
  function point(op: string, x: number, y: number) {
    parts.push(op + (x * scale + ox) + ' ' + (y * scale + oy))
  }
  traceGlyph({ moveTo: (x, y) => point('M', x, y), lineTo: (x, y) => point('L', x, y) }, g)
  return parts.join(' ')
}
function escape(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')
}
export function svg(f: Figure, width: number, height: number, lightMarkup = '') {
  const r = f.clip,
    fit = Math.min(width / f.w, height / f.h)
  const chunks = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
      width +
      '" height="' +
      height +
      '" viewBox="0 0 ' +
      width +
      ' ' +
      height +
      '">',
    '<title>' +
      (f.language === 'en' ? '2D vector field' : '二维向量场') +
      '</title><rect width="100%" height="100%" fill="' +
      f.theme.background +
      '"/>',
    '<g transform="translate(' +
      (width - fit * f.w) / 2 +
      ' ' +
      (height - fit * f.h) / 2 +
      ') scale(' +
      fit +
      ')">',
    '<defs><clipPath id="plot"><rect x="' +
      r.x +
      '" y="' +
      r.y +
      '" width="' +
      r.width +
      '" height="' +
      r.height +
      '"/></clipPath></defs>',
  ]
  function repeat(id: string, rect?: Figure['clip']) {
    if (!rect) return () => {}
    const { x, y, width: w, height: h } = rect
    chunks.push(
      '<defs><pattern id="' +
        id +
        '" patternUnits="userSpaceOnUse" x="' +
        x +
        '" y="' +
        y +
        '" width="' +
        w +
        '" height="' +
        h +
        '" viewBox="' +
        [x, y, w, h].join(' ') +
        '"><g fill="none" stroke-linejoin="round" stroke-linecap="round">',
    )
    return () =>
      chunks.push(
        '</g></pattern></defs><rect data-kind="' +
          id +
          '" x="' +
          r.x +
          '" y="' +
          r.y +
          '" width="' +
          r.width +
          '" height="' +
          r.height +
          '" fill="url(#' +
          id +
          ')"/>',
      )
  }
  if (f.scalar) {
    chunks.push('<g clip-path="url(#plot)" data-kind="heatmap" shape-rendering="crispEdges">')
    const end = repeat('periodic-heat', f.scalar.grid.heat ? f.scalar.period : undefined)
    // Shared, rounded edges keep neighboring vector cells joined at export resolution.
    const round = (v: number) => Math.round(v * 1000) / 1000
    for (const s of f.scalar.cells) {
      const x = round(s.x),
        y = round(s.y)
      chunks.push(
        '<rect x="' +
          x +
          '" y="' +
          y +
          '" width="' +
          round(round(s.x + s.w) - x) +
          '" height="' +
          round(round(s.y + s.h) - y) +
          '" fill="' +
          s.color +
          '"/>',
      )
    }
    end()
    chunks.push('</g>')
  }
  for (const l of f.lines)
    chunks.push(
      '<path d="M' +
        l.x +
        ' ' +
        l.y +
        ' L' +
        l.tx +
        ' ' +
        l.ty +
        '" stroke="' +
        l.color +
        '" stroke-width="' +
        l.width +
        '"/>',
    )
  chunks.push('<g clip-path="url(#plot)" fill="none" stroke-linejoin="round" stroke-linecap="round">')
  const endContours = repeat('periodic-contours', f.scalar?.lines.length ? f.scalar.period : undefined)
  if (f.scalar && f.overlay.halo && f.scalar.lines.length) {
    const d = f.scalar.lines.map((l) => 'M' + l.a.join(' ') + 'L' + l.b.join(' ')).join('')
    chunks.push(
      '<path data-kind="contour-halo" stroke="' +
        (f.overlay.contourHalo ?? f.overlay.halo) +
        '" stroke-width="' +
        2.65 * f.contourWeight +
        '" d="' +
        d +
        '"/>',
    )
  }
  if (f.scalar)
    for (const l of f.scalar.lines)
      chunks.push(
        '<path data-kind="contour" data-level="' +
          l.level +
          '" stroke="' +
          f.overlay.contour +
          '" stroke-width="' +
          1.25 * f.contourWeight +
          '" d="M' +
          l.a.join(' ') +
          ' L' +
          l.b.join(' ') +
          '"/>',
      )
  endContours()
  const groups = new Map<string, { glyph: Glyph; d: string }[]>()
  for (const glyph of f.field.glyphs) {
    const group = groups.get(glyph.color) ?? []
    group.push({ glyph, d: path(glyph, f.scale, f.ox, f.oy) })
    groups.set(glyph.color, group)
  }
  for (const [color, group] of groups) {
    if (f.casings.length) {
      const d = group.map((g) => g.d).join(' ')
      for (const rim of f.casings)
        chunks.push(
          '<path data-kind="glyph-halo" d="' +
            d +
            '" stroke="' +
            rim.color +
            '" stroke-width="' +
            rim.width +
            '"/>',
        )
    }
    chunks.push('<g stroke="' + color + '" stroke-width="' + f.style.width + '">')
    for (const { glyph, d } of group)
      chunks.push('<path data-index="' + glyph.index + '" data-kind="' + glyph.kind + '" d="' + d + '"/>')
    chunks.push('</g>')
  }
  const endLines = repeat('periodic-streamlines', f.tile)
  for (const curve of f.curves) {
    if (f.overlay.halo) {
      const pen = f.lineWidth
      const rims = new Map<number, string[]>([[1, curve.marks.map((m) => path(m))]])
      for (const run of curve.runs) {
        if (!run.opacity) continue
        let parts = rims.get(run.opacity)
        if (!parts) rims.set(run.opacity, (parts = []))
        parts.push(run.points.map((p, i) => (i ? 'L' : 'M') + p.join(' ')).join(' '))
      }
      for (const [alpha, parts] of rims)
        if (parts.length)
          chunks.push(
            '<path data-kind="streamline-halo' +
              (alpha === 1 ? '' : '-fade') +
              '" d="' +
              parts.join(' ') +
              '" opacity="' +
              alpha +
              '" stroke="' +
              f.overlay.halo +
              '" stroke-width="' +
              (pen + f.rimWidth) +
              '"/>',
          )
    }
    for (const run of curve.runs) {
      if (!run.opacity) continue
      const d = run.points.map(([x, y], i) => (i ? 'L' : 'M') + x + ' ' + y).join(' ')
      chunks.push(
        '<path data-kind="streamline' +
          (run.opacity === 1 ? '' : '-fade') +
          '" d="' +
          d +
          '" stroke="' +
          run.color +
          '" opacity="' +
          run.opacity +
          '" stroke-width="' +
          f.lineWidth +
          '"/>',
      )
    }
    for (const mark of curve.marks)
      chunks.push(
        '<path data-kind="direction" d="' +
          path(mark) +
          '" stroke="' +
          mark.color +
          '" stroke-width="' +
          f.lineWidth +
          '"/>',
      )
  }
  endLines()
  if (lightMarkup) chunks.push(lightMarkup)
  for (const trail of f.particles) {
    chunks.push(
      '<path data-kind="pathline" stroke="' +
        particleColor +
        '" stroke-width="2.7" d="' +
        trail.map((p, i) => (i ? 'L' : 'M') + p.join(' ')).join(' ') +
        '"/>',
    )
    const [x, y] = trail[trail.length - 1]
    chunks.push(
      '<circle data-kind="particle" fill="' + particleColor + '" cx="' + x + '" cy="' + y + '" r="4"/>',
    )
  }
  chunks.push('</g>')
  chunks.push('<g shape-rendering="crispEdges" data-kind="scales">')
  for (const s of f.swatches)
    chunks.push(
      '<rect x="' +
        s.x +
        '" y="' +
        s.y +
        '" width="' +
        s.width +
        '" height="' +
        s.height +
        '" fill="' +
        s.color +
        '"/>',
    )
  chunks.push('</g>')
  for (const g of f.key)
    chunks.push(
      '<path d="' + path(g) + '" fill="none" stroke="' + g.color + '" stroke-width="' + f.style.width + '"/>',
    )
  chunks.push(
    '<g font-family="system-ui,sans-serif" font-size="' + f.fontSize + '" fill="' + f.theme.ink + '">',
  )
  for (const l of f.labels)
    chunks.push(
      '<text ' +
        (l.tick ? 'data-kind="tick" ' : '') +
        'x="' +
        l.x +
        '" y="' +
        l.y +
        '" text-anchor="' +
        l.anchor +
        '">' +
        escape(l.text) +
        '</text>',
    )
  chunks.push('</g></g></svg>')
  return chunks.join('\n')
}
