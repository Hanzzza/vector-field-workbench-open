// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import type {
  LoadPlan,
  LayerRequest,
  LayerReply,
  SampleMessage,
  SampleRequest,
  WorkerReply,
  RefineControl,
  RefinedReply,
  LineGeometryUpdate,
} from '../contracts'
import { makeLightSampler } from '../field/light-paths'
import { beginLinePlacement, lineProgress } from '../field/line-refinement'
import { lineCache } from '../field/line-cache'
import { sample } from '../field/sample'

import { background } from '../field/background'
import { pathSampler } from '../field/pathline'
import { computeLayers } from './analysis-layers'
const paths = pathSampler()
const retained = lineCache()
// Yield to slot messages without paying a clamped nested timeout for
// every few hundred occupancy checks. Only one continuation can be live.
const channel = new MessageChannel()
let continuation: (() => void) | undefined
channel.port1.onmessage = () => {
  const fn = continuation
  continuation = undefined
  fn?.()
}
const lightSampler = makeLightSampler()
let base: SampleRequest | undefined
let resident: LoadPlan | undefined
type Placement = NonNullable<ReturnType<typeof beginLinePlacement>>
let work:
  | {
      id: number
      placement: Placement
      axes: SampleRequest['axes']
      cache?: ReturnType<typeof retained>
      ms: number
      ticket: number
      error?: string
    }
  | undefined
function handleControl(msg: RefineControl) {
  const task = work
  if (!task || task.id !== msg.id || msg.ticket < task.ticket) return
  continuation = undefined
  task.ticket = msg.ticket
  if (msg.control === 'discard') {
    work = undefined
    return
  }
  if (msg.control === 'pause') return
  const chunk = () => {
    if (work !== task || task.ticket !== msg.ticket) return
    const start = performance.now(),
      job = task.placement
    try {
      if (task.error) throw Error(task.error)
      for (let i = 0; i < 2048 && !job.step.done; i++) {
        job.step = job.advance()
        if (performance.now() - start >= 6) break
      }
      task.ms += performance.now() - start
      if (!job.step.done) {
        continuation = chunk
        channel.port2.postMessage(0)
        return
      }
      const update: LineGeometryUpdate = job.step.update
      if ('flow' in update) task.cache?.remember(update.flow)
      const reply: RefinedReply = {
        id: msg.id,
        ticket: msg.ticket,
        update,
        refinement: lineProgress(update, 'refined', task.ms, task.axes),
      }
      self.postMessage(reply)
      // Keep the immutable completed patch until receipt or replacement: a camera
      // pause can invalidate its ticket while the final message is in flight.
    } catch (error) {
      task.error = error instanceof Error ? error.message : '流线精化失败'
      self.postMessage({ id: msg.id, ticket: msg.ticket, error: task.error })
    }
  }
  chunk()
}
self.onmessage = ({ data }: MessageEvent<SampleMessage | RefineControl | LayerRequest>) => {
  if ('kind' in data) {
    if (!base || base.id !== data.id) return
    const reply: LayerReply = { kind: 'layers', id: data.id, revision: data.revision }
    try {
      const patch = computeLayers(base, data, paths)
      reply.patch = patch
      self.postMessage(reply, { transfer: patch.background ? [patch.background.values.buffer] : [] })
    } catch (error) {
      self.postMessage({ ...reply, error: error instanceof Error ? error.message : '图层计算失败' })
    }
    return
  }
  if ('control' in data) {
    handleControl(data)
    return
  }
  continuation = undefined
  work = undefined
  try {
    let request: SampleRequest
    if ('programs' in data) {
      resident = data
      request = data
    } else {
      if (!resident || data.planId !== resident.planId) throw new Error('采样计划编号不匹配。')
      request = {
        ...resident,
        id: data.id,
        axes: data.axes,
        visibleAxes: data.visibleAxes,
        scalarPreview: data.scalarPreview,
        flow: data.flow,
        volume: data.volume,
        analysisSettings: data.analysisSettings,
        frozenVolumeM: data.frozenVolumeM,
        frozenM: data.frozenM,
        environment: {
          model: resident.environment?.model,
          definitions: resident.environment?.definitions ?? [],
          values: data.values,
          time: data.time,
        },
      }
    }
    base = request
    const start = performance.now()
    const batch = sample(request)
    if (request.flow?.light && request.axes.length === 2) Object.assign(batch, lightSampler(request))
    const cache = retained(request, data.planId)
    if (cache?.hit) {
      const flow = cache.hit
      batch.flow = { ...flow, reused: flow.lines.length }
      batch.refinement = lineProgress({ flow }, 'refined', performance.now() - start, request.axes)
    }
    const placement =
      batch.lightPaths || cache?.hit ? undefined : beginLinePlacement(request, batch, cache?.previous)
    batch.background = background(request)
    batch.paths = paths(request)
    if (placement) {
      const ms = performance.now() - start
      batch.refinement = lineProgress(
        placement.step.update,
        placement.step.done ? 'refined' : 'preview',
        ms,
        request.axes,
      )
      if (!placement.step.done) work = { id: data.id, ticket: 0, placement, ms, axes: request.axes, cache }
      else if (batch.flow) cache?.remember(batch.flow)
    }
    const reply: WorkerReply = { id: data.id, batch }
    self.postMessage(reply, {
      transfer: [
        ...batch.components.map((a) => a.buffer),
        batch.magnitudes.buffer,
        ...(batch.lightPaths ? [batch.lightPaths.buffer] : []),
        ...(batch.lightSeeds ? [batch.lightSeeds.buffer] : []),
        ...(batch.flow?.arrowMagnitudes ? [batch.flow.arrowMagnitudes.buffer] : []),
        ...(batch.slice?.batch.flow?.arrowMagnitudes ? [batch.slice.batch.flow.arrowMagnitudes.buffer] : []),
        ...(batch.density3 ? [batch.density3.samples.buffer, batch.density3.referenceMagnitudes.buffer] : []),
        batch.status.buffer,
        ...(work ? [] : (batch.global3 ?? [])).map((line) => line.magnitudes.buffer),
        ...(batch.lines3 ?? []).flatMap((line) => (line.magnitudes ? [line.magnitudes.buffer] : [])),
        ...(batch.background ? [batch.background.values.buffer] : []),
      ],
    })
  } catch (error) {
    const reply: WorkerReply = {
      id: data.id,
      error: error instanceof Error ? error.message : '采样失败。',
    }
    self.postMessage(reply)
  }
}
