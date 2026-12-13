// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import type { FlowGeometry, FlowLine, PlaneAxes, SampleRequest, XY } from '../contracts'
import { referenceUnit } from './density'

type Sheet = { signature: string; flow: FlowGeometry; size: number }
const valid = (a: PlaneAxes, p: XY) =>
  p[0] >= a[0].min && p[0] <= a[0].max && p[1] >= a[1].min && p[1] <= a[1].max

/** Small worker-local LRU. Never carry a path across a plan, slot, time or
 * sampling-policy change, and never transfer retained backing stores. */
export function lineCache() {
  let sheets: Sheet[] = []
  let key = ''
  return (req: SampleRequest, planId: number) => {
    const visible = req.visibleAxes,
      bounds = req.axes
    if (!visible || !req.flow || bounds.length !== 2 || req.flow.mode !== 'densityB' || req.scalarPreview) {
      sheets = []
      return
    }
    const { referencePixels, ...policy } = req.flow
    const source = JSON.stringify([
      planId,
      req.environment?.values,
      req.environment?.time,
      policy,
      req.frozenM,
    ])
    if (source !== key) {
      sheets = []
      key = source
    }
    const signature = JSON.stringify([bounds, visible, referencePixels])
    const unit = referenceUnit(bounds, req.flow)
    const found = sheets.find((s) => s.signature === signature)
    const prior = sheets.find(
      (s) => !s.flow.tile && unit >= 0.46 * s.flow.referenceUnit && unit <= 1.12 * s.flow.referenceUnit,
    )
    function remember(flow: FlowGeometry) {
      const size = flow.lines.reduce((s, l) => s + l.points.length, 0)
      sheets = [{ flow, size, signature }, ...sheets.filter((s) => s.signature !== signature)]
      let total = 0
      sheets = sheets.filter((sheet, i) => i < 3 && (total += sheet.size) <= 260000)
    }
    if (found) remember(found.flow)
    return { hit: found?.flow, previous: prior?.flow.lines, remember }
  }
}

/** Keep a single continuous interval about the seed. The new margin
 * must contain each cut: a branch ending at an old box face now in view
 * must be retraced. Do not sew disjoint pieces into a chord. */
export function inViewPart(line: FlowLine, bounds: PlaneAxes, focus: PlaneAxes): FlowLine | undefined {
  const { anchor, points, magnitudes } = line
  if (!anchor || !magnitudes || !valid(bounds, anchor)) return
  const start = points.indexOf(anchor)
  if (start < 0) return
  let l = start,
    h = start,
    visible = valid(focus, anchor)
  while (l > 0 && valid(bounds, points[l - 1])) {
    l--
    visible ||= valid(focus, points[l])
  }
  while (h + 1 < points.length && valid(bounds, points[h + 1])) {
    h++
    visible ||= valid(focus, points[h])
  }
  if (!visible || h - l < 4) return
  if (line.closed && (l || h + 1 < points.length)) return
  const stops = [...line.stops]
  if (l > 0) stops[0] = 'boundary'
  if (h + 1 < points.length) stops[1] = 'boundary'
  if (
    (stops[0] === 'boundary' && valid(focus, points[l])) ||
    (stops[1] === 'boundary' && valid(focus, points[h]))
  )
    return
  return !l && h === points.length - 1
    ? line
    : { ...line, points: points.slice(l, h + 1), magnitudes: magnitudes.slice(l, h + 1), stops }
}
