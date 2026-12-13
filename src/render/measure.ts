// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import type { XY } from '../contracts'
import type { Equilibrium } from '../field/equilibria'
import type { Measurement } from '../field/measure'
import type { Figure } from './figure'

export interface Ink {
  d: string
  color: string
  width: number
  fill: string
  opacity: number
}
export interface Annotations {
  path: string
  strokes: Ink[]
}
const dec = (x: number) => Math.round(x * 100) / 100
const pt = (x: number, y: number) => dec(x) + ' ' + dec(y)
const valid = (p: XY) => Math.max(Math.abs(p[0]), Math.abs(p[1])) < 1e7

/** One geometry stream for interactive SVG, PNG, video and editable SVG.
 * No user expression is ever inserted into the exported markup. */
export function annotations(
  f: Figure,
  measurement: Measurement | undefined,
  roots: Equilibrium[],
): Annotations {
  const scale = f.scale / f.field.unit
  const project = ([x, y]: XY): XY => [f.ox + (x - f.field.cx) * scale, f.oy - (y - f.field.cy) * scale]
  const dark = f.style.theme === 'dark',
    paper = f.style.theme === 'paper'
  const paperInk = paper ? '#151515' : '#003a68'
  const rim = dark ? '#07141e' : '#ffffff'
  const primary = dark ? '#70f7ff' : paperInk
  const accent = dark ? '#ffbe49' : paper ? '#545454' : '#a23e00'
  const strokes: Ink[] = []
  function add(d: string, color: string, width: number, fill = 'none', opacity = 1) {
    strokes.push({ d, color, width, fill, opacity })
  }
  const points = measurement?.points.map(project) ?? []
  let path = ''
  if (points.length && points.every(valid)) {
    path = 'M' + points.map((p) => pt(...p)).join('L') + (measurement!.closed ? 'Z' : '')
    const error = 'fault' in measurement!.result
    const ink = error ? (dark ? '#ff9c8b' : '#a31b28') : primary
    if (!paper) add(path, ink, 9, 'none', 0.16)
    add(path, rim, 4.5)
    add(path, ink, 2.35)
    function arrow(x: number, y: number, ux: number, uy: number, col: string, normal = false) {
      const at = (along: number, side: number) => pt(x + along * ux - side * uy, y + along * uy + side * ux)
      const mark = 'M' + at(7, 0) + 'L' + at(-5, 5) + 'L' + at(-2, 0) + 'L' + at(-5, -5) + 'Z'
      if (normal) {
        const stem = 'M' + at(-17, 0) + 'L' + at(0, 0)
        add(stem, rim, 4)
        add(stem, col, 2)
      }
      add(mark, rim, 3.5, rim)
      add(mark, col, 1, col)
    }
    for (const t of measurement!.closed ? [0.115, 0.365, 0.615, 0.865] : [0.29, 0.78]) {
      const i = Math.floor(t * (points.length - 1)),
        [x, y] = points[i]
      const dx = points[i + 1][0] - points[i - 1][0],
        dy = points[i + 1][1] - points[i - 1][1]
      const norm = Math.hypot(dx, dy)
      if (norm < 0.01) continue
      const u = dx / norm,
        v = dy / norm
      arrow(x, y, u, v, ink)
      // In canvas coordinates the positive y direction points down.
      if (t < 0.36) arrow(x - 17 * v, y + 17 * u, -v, u, accent, true)
    }
  }
  for (const root of roots) {
    const p = project(root.p)
    if (!valid(p)) continue
    const [x, y] = p
    const ring = 'M' + pt(x - 7, y) + 'a7 7 0 1 0 14 0a7 7 0 1 0 -14 0'
    const id = root.type
    const shape =
      id === 'saddle'
        ? 'M' + pt(x - 3, y - 3) + 'l6 6m0 -6l-6 6'
        : id === 'center'
          ? 'M' + pt(x - 2, y) + 'a2 2 0 1 0 4 0a2 2 0 1 0 -4 0'
          : id === 'spiralSource' || id === 'spiralSink'
            ? 'M' + pt(x, y) + 'a2 2 0 1 1 2 2a3.5 3.5 0 1 1 -1 -6'
            : id === 'sink'
              ? 'M' + pt(x - 3.5, y) + 'h7'
              : 'M' + pt(x - 3.5, y) + 'h7m-3.5 -3.5v7'
    add(ring, rim, 4, rim)
    add(ring, accent, 1.6)
    add(shape, accent, 1.8)
  }
  return { path, strokes }
}

export function vectorNotes(notes?: Annotations) {
  if (!notes?.strokes.length) return ''
  return (
    '<g data-kind="measurement">' +
    notes.strokes
      .map(
        (s) =>
          '<path fill="' +
          s.fill +
          '" stroke="' +
          s.color +
          '" stroke-width="' +
          s.width +
          '" opacity="' +
          s.opacity +
          '" d="' +
          s.d +
          '"/>',
      )
      .join('') +
    '</g>'
  )
}

export function paintNotes(ctx: CanvasRenderingContext2D, notes?: Annotations) {
  if (!notes?.strokes.length) return
  ctx.save()
  ctx.lineJoin = ctx.lineCap = 'round'
  for (const s of notes.strokes) {
    const path = new Path2D(s.d)
    ctx.lineWidth = s.width
    ctx.strokeStyle = s.color
    ctx.globalAlpha = s.opacity
    if (s.fill !== 'none') {
      ctx.fillStyle = s.fill
      ctx.fill(path)
    }
    ctx.stroke(path)
  }
  ctx.restore()
}
