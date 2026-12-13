// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Environment, SampleBatch, SampleMessage, SampleRequest, WorkerReply } from '../contracts'
import { analyze } from '../math/binding/document'
import { compileField } from '../math/evaluate/program'
import type { FlowConfig, Axes, GridAxis, VolumeSettings, SceneSettings } from '../contracts'
import { plotWindow, samplingWindow } from '../render/geometry'
import { heavyMode, useSequence } from './useSequence'
import { RefinementGate } from '../workers/refinement'
import type { RefinedReply } from '../contracts'
import { changedLayers } from '../workers/analysis-layers'
import type { LayerRequest, LayerReply } from '../contracts'
import { LatestSampler } from '../workers/latest'
import type { DocumentHistory, Draft } from './history'

type Compiled = ReturnType<typeof compileField>
interface Submission extends Compiled {
  axes: Axes<GridAxis>
  visibleAxes?: SampleRequest['visibleAxes']
  settings: SceneSettings
  id: number
  planId: number
  draft: Draft
  environment: Environment
  held: boolean
}
export function useSampling(
  history: DocumentHistory,
  draft: Draft,
  values: Record<string, number>,
  time: number,
  axes: Axes<GridAxis>,
  flow: FlowConfig,
  densityReference: number | null,
  interactive: boolean,
  volume?: VolumeSettings,
  analysisSettings?: SceneSettings['analysis'],
  referencePixels?: number,
  awaitingViewport = false,
  visibleAxes?: SampleRequest['visibleAxes'],
  scalarPreview = false,
) {
  const layerPort = useRef<Worker | null>(null)
  const layerRevision = useRef(0)
  const layerTarget = useRef<SceneSettings['analysis'] | undefined>(undefined)
  const analysis = useMemo(() => analyze(draft), [draft])
  const previousPlan = useRef<{ compiled: Compiled; id: number } | null>(null)
  const plan = useMemo(() => (analysis.issues.length ? undefined : compileField(analysis)), [analysis])
  const [sampled, setSampled] = useState<(Submission & { batch: SampleBatch }) | null>(null)
  const heldM = useRef<{ draft: Draft; flow: FlowConfig; value: number | null } | null>(null)
  const lastM = useRef<{ draft: Draft; flow: FlowConfig; value: number | null } | null>(null)
  const volumeScale = useRef<{ draft: Draft; volume: VolumeSettings; M: number } | null>(null)
  const [failure, setFailure] = useState('')
  const refinement = useRef<RefinementGate | null>(null)
  const scheduler = useRef<LatestSampler | null>(null),
    submitted = useRef<Submission | null>(null),
    seq = useRef(0)
  const s = history.snapshot().settings
  const mode = heavyMode(s, axes.length, analysis.timed && !!plan)
  const sequenceKey = useMemo(
    () => ({}),
    [draft, plan, axes, flow, volume, analysisSettings, values, visibleAxes, referencePixels, mode],
  )
  const sequence = useSequence(history, sequenceKey, mode, (count) => {
    if (!mode || !plan || awaitingViewport) return null
    const settings = history.snapshot().settings,
      el = document.querySelector<HTMLCanvasElement>(
        axes.length === 3 ? '.volume-plot canvas:first-of-type' : '.plot canvas',
      )
    if (!el) return null
    // The interactive overscan can still be centred on a previous camera. Archive
    // the actual visible window, keeping the same physical seed and sample spacing.
    let frameAxes = axes,
      frameVisible = visibleAxes,
      pixels = referencePixels
    if (axes.length === 2 && settings.viewportMode === 'fill') {
      const view = plotWindow(el.clientWidth, el.clientHeight, settings.axes, settings.camera, flow.mode)
      frameVisible = view.bounds
      frameAxes = samplingWindow(view.bounds, true)
      const span = (a: typeof view.bounds) => Math.max(...a.map((v) => v.max - v.min))
      pixels = (view.pixels * span(frameAxes)) / span(view.bounds)
    }
    const compiledId = previousPlan.current?.id ?? 0
    const id = seq.current
    seq.current += count + 1
    return {
      count,
      mode,
      interval: settings.timeWindow ?? [0, 10],
      style: settings.style,
      manualColor: settings.reference,
      view: {
        axes: settings.axes,
        camera: settings.camera,
        fill: settings.viewportMode === 'fill',
        width: el.clientWidth,
        height: el.clientHeight,
        dpr: window.devicePixelRatio || 1,
      },
      request: {
        id,
        planId: compiledId,
        axes: frameAxes,
        visibleAxes: frameVisible,
        volume,
        analysisSettings,
        programs: plan.programs,
        environment: {
          model: plan.model,
          definitions: plan.definitions,
          values: Object.fromEntries(analysis.parameters.map((n) => [n, values[n] ?? 1])),
          time,
        },
        flow: pixels && flow.mode !== 'grid' ? { ...flow, referencePixels: pixels } : flow,
        frozenM: densityReference,
      },
    }
  })
  useLayoutEffect(() => {
    const worker = new Worker(new URL('../workers/sample.worker.ts', import.meta.url), { type: 'module' })
    layerPort.current = worker
    const post = (message: SampleMessage) => worker.postMessage(message)
    const gate = new RefinementGate((msg) => worker.postMessage(msg))
    refinement.current = gate
    let last = history.snapshot().settings
    const unsubscribe = history.subscribe(() => {
      const next = history.snapshot().settings
      if (next.camera !== last.camera || next.orbit !== last.orbit) gate.activity()
      last = next
    })
    let resident = -1
    function send(req: SampleRequest) {
      const current = submitted.current!
      if (current.planId !== resident) {
        post({ ...req, planId: current.planId })
        resident = current.planId
      } else {
        post({
          id: req.id,
          planId: resident,
          axes: req.axes,
          visibleAxes: req.visibleAxes,
          scalarPreview: req.scalarPreview,
          flow: req.flow,
          volume: req.volume,
          analysisSettings: req.analysisSettings,
          frozenVolumeM: req.frozenVolumeM,
          frozenM: req.frozenM,
          values: current.environment.values,
          time: current.environment.time,
        })
      }
    }
    const sampler = new LatestSampler(send, (reply) => {
      const current = submitted.current
      if (current?.id !== reply.id || history.snapshot().draft !== current.draft) return
      if ('error' in reply) setFailure(reply.error)
      else {
        const M = reply.batch.density3?.M
        volumeScale.current = M ? { draft: current.draft, volume: current.settings.volume, M } : null
        lastM.current = {
          draft: current.draft,
          flow: current.settings.flow,
          value: (reply.batch.slice?.batch.flow ?? reply.batch.flow)?.M ?? null,
        }
        if (reply.batch.refinement?.stage === 'preview') gate.begin(reply.id, current.held)
        setSampled({ ...current, batch: reply.batch })
      }
    })
    scheduler.current = sampler
    worker.onmessage = ({
      data,
    }: MessageEvent<
      WorkerReply | RefinedReply | LayerReply | { id: number; ticket: number; error: string }
    >) => {
      if ('kind' in data) {
        const target = layerTarget.current
        if (
          !target ||
          data.id !== submitted.current?.id ||
          data.revision !== layerRevision.current ||
          history.snapshot().settings.analysis !== target
        )
          return
        if (data.error) {
          setFailure(data.error)
          return
        }
        setSampled((prev) =>
          prev?.id === data.id
            ? {
                ...prev,
                settings: { ...prev.settings, analysis: target },
                batch: { ...prev.batch, ...data.patch },
              }
            : prev,
        )
        return
      }
      if (!('ticket' in data)) {
        if (
          'batch' in data &&
          data.batch.refinement?.stage === 'preview' &&
          submitted.current?.id !== data.id
        )
          worker.postMessage({ control: 'discard', id: data.id, ticket: 0 })
        sampler.receive(data)
        return
      }
      const active = submitted.current
      if (
        active?.id !== data.id ||
        active.draft !== history.snapshot().draft ||
        !gate.finish(data.id, data.ticket)
      )
        return
      if ('error' in data) {
        setFailure(data.error)
        submitted.current = null
        return
      }
      setSampled((previous) =>
        previous?.id === data.id
          ? { ...previous, batch: { ...previous.batch, ...data.update, refinement: data.refinement } }
          : previous,
      )
    }
    worker.onerror = () => {
      scheduler.current = null
      setFailure('采样进程中断。请重新载入页面。')
    }
    return () => {
      gate.discard()
      refinement.current = null
      unsubscribe()
      scheduler.current = null
      layerPort.current = null
      worker.terminate()
    }
  }, [history])
  useLayoutEffect(() => {
    const sampler = scheduler.current
    if (!sampler || awaitingViewport) return
    const id = seq.current++
    refinement.current?.discard()
    sampler.invalidate(id)
    submitted.current = null
    setFailure('')
    if (!plan || sequence.cache || sequence.progress) return
    const environment = {
      model: plan.model,
      definitions: plan.definitions,
      values: Object.fromEntries(
        analysis.parameters.map((n) => [n, Object.hasOwn(values, n) ? values[n] : 1]),
      ),
      time,
    }
    if (previousPlan.current?.compiled !== plan)
      previousPlan.current = { compiled: plan, id: (previousPlan.current?.id ?? -1) + 1 }
    submitted.current = {
      ...plan,
      id,
      draft,
      environment,
      held: interactive || scalarPreview,
      axes,
      visibleAxes,
      settings: history.snapshot().settings,
      planId: previousPlan.current.id,
    }
    if (!interactive) heldM.current = null
    else if (heldM.current?.draft !== draft || heldM.current.flow !== flow || heldM.current.value === null) {
      const last = lastM.current
      heldM.current = {
        draft,
        flow,
        value: densityReference ?? (last?.draft === draft && last.flow === flow ? last.value : null),
      }
    }
    const lastVolume = volumeScale.current
    const sameVolume =
      lastVolume &&
      lastVolume.draft === draft &&
      lastVolume.volume.axes === volume?.axes &&
      lastVolume.volume.density === volume?.density
    sampler.submit({
      frozenVolumeM:
        interactive && volume?.densityEnabled ? (sameVolume ? lastVolume.M : volume.referenceM) : null,
      id,
      axes,
      visibleAxes,
      scalarPreview,
      programs: plan.programs,
      environment,
      flow: referencePixels && (flow.mode !== 'grid' || flow.light) ? { ...flow, referencePixels } : flow,
      volume,
      analysisSettings,
      frozenM: heldM.current?.value ?? densityReference,
    })
  }, [
    analysis,
    draft,
    plan,
    values,
    time,
    axes,
    history,
    flow,
    densityReference,
    interactive,
    volume,
    referencePixels,
    awaitingViewport,
    visibleAxes,
    scalarPreview,
    !!sequence.cache || !!sequence.progress,
  ])
  useLayoutEffect(() => {
    const revision = ++layerRevision.current
    layerTarget.current = analysisSettings
    if (
      !sampled ||
      sampled.id !== submitted.current?.id ||
      !analysisSettings ||
      analysisSettings === sampled.settings.analysis ||
      sequence.cache ||
      sequence.progress
    )
      return
    const edit: LayerRequest = {
      kind: 'layers',
      id: sampled.id,
      revision,
      settings: analysisSettings,
      ...changedLayers(sampled.settings.analysis, analysisSettings),
    }
    layerPort.current?.postMessage(edit)
  }, [sampled?.id, sampled?.settings.analysis, analysisSettings, !!sequence.cache, !!sequence.progress])
  const cached = useMemo(() => {
    if (!sequence.batch || !sequence.frame || !sequence.spec || !plan) return null
    return {
      ...plan,
      settings: history.snapshot().settings,
      draft,
      axes: sequence.spec.request.axes,
      visibleAxes: sequence.spec.request.visibleAxes,
      held: false,
      id: sequence.batch.id,
      batch: sequence.batch,
      planId: sequence.spec.request.planId,
      environment: { ...sequence.spec.request.environment!, time: sequence.frame.time },
    }
  }, [sequence.batch, sequence.frame, sequence.spec, plan, axes, visibleAxes, draft, history])
  const lastValid = useRef<NonNullable<typeof sampled> | null>(null)
  const ordinaryCurrent =
    (sampled?.id === submitted.current?.id || !!sequence.progress) &&
    sampled?.draft === draft &&
    sampled.axes === axes &&
    sampled.settings.flow === s.flow &&
    !!sampled.batch.lightPaths === !!flow.light &&
    (!analysisSettings || sampled.settings.analysis === analysisSettings) &&
    (!volume || sampled.settings.volume === volume) &&
    (!(analysis.timed || analysisSettings?.particles.length) || sampled.environment.time === time) &&
    analysis.parameters.every(
      (n) => sampled.environment.values[n] === (Object.hasOwn(values, n) ? values[n] : 1),
    )
  // During a camera refill, the complete previous sheet is a much better
  // preview than five new curves. Keep its domain too (the camera clamps to
  // the covered area). Never composite across formula, slots or time steps.
  const held = useMemo(() => {
    const old = lastValid.current
    if (
      !old ||
      !sampled ||
      !ordinaryCurrent ||
      sampled.held ||
      sampled.batch.refinement?.stage !== 'preview' ||
      old.batch.refinement?.stage !== 'refined' ||
      old.batch.flow?.mode !== 'densityB' ||
      sampled.batch.flow?.mode !== 'densityB' ||
      old.planId !== sampled.planId ||
      old.draft !== sampled.draft ||
      old.settings.flow !== sampled.settings.flow ||
      old.settings.analysis !== sampled.settings.analysis ||
      !sampled.visibleAxes ||
      !old.visibleAxes ||
      old.axes === sampled.axes ||
      old.environment.time !== sampled.environment.time ||
      old.settings.values !== sampled.settings.values ||
      old.settings.densityReference !== sampled.settings.densityReference
    )
      return
    return {
      ...old,
      batch: { ...old.batch, refinement: { ...old.batch.refinement, stage: 'preview' as const } },
    }
  }, [sampled, ordinaryCurrent])
  useLayoutEffect(() => {
    if (cached) lastValid.current = cached
    else if (ordinaryCurrent && !held) lastValid.current = sampled
  }, [cached, ordinaryCurrent, sampled, held])
  return {
    analysis,
    sequence,
    sampled: cached ?? held ?? (ordinaryCurrent ? sampled : (lastValid.current ?? sampled)),
    current: !!cached || !!ordinaryCurrent,
    failure,
  }
}
