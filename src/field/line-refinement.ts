// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import type { LineGeometryUpdate, LineProgress, SampleBatch, SampleRequest, FlowLine } from '../contracts'
import { flowGeometry } from './flow'
import { addVolume } from './volume'
import { linePlacement } from './line-density'
import { volumeLinePlacement } from './streamline3'

/** Placement yields between seeds and inside long integrations. Accepted lines, the RNG,
 * neighbour queue and spatial index survive until the next advance. */
type Cursor = () => { done: boolean; update: LineGeometryUpdate }
export function beginLinePlacement(req: SampleRequest, batch: SampleBatch, previous?: readonly FlowLine[]) {
  let advance: Cursor | undefined
  batch.flow = flowGeometry(req, (axes, at, config, M, visible) => {
    const job = linePlacement(axes, at, config, M, visible, [], 256, false, previous)
    const first = job.next().value
    advance = () => {
      const step = job.next()
      return { done: !!step.done, update: { flow: { ...batch.flow!, ...step.value } } }
    }
    return first
  })
  addVolume(req, batch, (at, axes, count, inherited, luminous, lattice) => {
    const job = volumeLinePlacement(at, axes, count, inherited, luminous, lattice)
    const first = job.next().value
    advance = () => {
      const step = job.next()
      return { done: !!step.done, update: { global3: step.value } }
    }
    return first
  })
  if (batch.flow?.tile) advance = () => ({ done: true, update: { flow: batch.flow! } })
  if (!advance) return
  // A deterministic coarse frame. Dispersed seeds retain production integration
  // tolerances so every displayed curve remains a prefix of the final figure.
  let step: ReturnType<Cursor>
  for (let i = 0; ; i++) {
    step = advance()
    const lines = 'flow' in step.update ? step.update.flow.lines : step.update.global3
    if (
      step.done ||
      lines.length >= 5 ||
      i >= 159 ||
      ('flow' in step.update && step.update.flow.attempts >= 24)
    )
      break
  }
  Object.assign(batch, step.update)
  return { step, advance }
}
export function lineProgress(
  update: LineGeometryUpdate,
  stage: LineProgress['stage'],
  computeMs: number,
  axes: SampleRequest['axes'],
): LineProgress {
  const lines = 'flow' in update ? update.flow.lines : update.global3
  const bins = axes.length === 2 ? 12 : 8,
    occupied = new Uint8Array(bins ** axes.length)
  const widths = axes.map((a) => a.max - a.min)
  let coverageCells = 0,
    segments = 0
  for (const line of lines) {
    segments += line.points.length - 1
    for (const point of line.points) {
      let cell = 0
      for (let i = 0; i < axes.length; i++) {
        const k = Math.floor(((point[i]! - axes[i].min) / widths[i]) * bins)
        cell = cell * bins + Math.max(0, Math.min(bins - 1, k))
      }
      if (!occupied[cell]) {
        occupied[cell] = 1
        coverageCells++
      }
    }
  }
  const repeated = 'flow' in update && update.flow.tile
  return { stage, computeMs, coverageCells, lines: repeated ? repeated.instances : lines.length, segments }
}
