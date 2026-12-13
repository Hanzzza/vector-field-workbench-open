// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { HeavyMode, SceneSettings, SequenceSpec } from '../contracts'
import { playbackRate, sequenceLength, rates, type SequenceRate } from '../field/rate'
import { frameTime, nearestFrame } from '../field/sequence'
import { disposeFrames, launchPool, poolSize, type FrameCache, type Port } from '../workers/pool'
import { openFrame } from '../workers/frame-storage'
import type { DocumentHistory } from './history'

export function heavyMode(s: SceneSettings, dim: number, timed: boolean): HeavyMode | undefined {
  if (!timed || (dim === 3 ? s.animation.volume : s.animation.plane)) return
  if (dim === 3) return s.volume.densityEnabled ? 'densityA3' : s.volume.globalLines ? 'global3' : undefined
  return s.flow.mode === 'grid' ? undefined : s.flow.mode
}
function paletteOnly(a: SceneSettings['style'], b: SceneSettings['style']) {
  if (a.theme === b.theme) return false
  const keys = Object.keys({ ...a, ...b }) as (keyof typeof a)[]
  return keys.every((key) => key === 'theme' || Object.is(a[key], b[key]))
}

export function sequenceChanged(a: SceneSettings, b: SceneSettings, worldSpace = false) {
  return (
    a.axes !== b.axes ||
    a.flow !== b.flow ||
    a.volume !== b.volume ||
    (a.style !== b.style && !paletteOnly(a.style, b.style)) ||
    a.analysis !== b.analysis ||
    a.values !== b.values ||
    a.camera !== b.camera ||
    // A 3D sequence stores world coordinates. A camera turn only reprojects it.
    (!worldSpace && a.orbit !== b.orbit) ||
    a.densityReference !== b.densityReference ||
    a.timeWindow !== b.timeWindow ||
    a.sequenceFrames !== b.sequenceFrames ||
    a.viewportMode !== b.viewportMode ||
    a.reference !== b.reference ||
    a.animation.plane !== b.animation.plane ||
    a.animation.volume !== b.animation.volume ||
    a.animation.light3 !== b.animation.light3
  )
}
type Active = { key: object; cancel: () => void; cache?: FrameCache; spec: SequenceSpec }
export function useSequence(
  history: DocumentHistory,
  key: object,
  mode: HeavyMode | undefined,
  make: (count: number) => SequenceSpec | null,
) {
  const settings = history.snapshot().settings
  const [lo, hi] = settings.timeWindow ?? [0, 10]
  const target = settings.sequenceFrames ?? 240
  const rate = playbackRate(target, hi - lo)
  const requested = sequenceLength(rate, hi - lo)
  const [error, setError] = useState('')
  const [progress, setProgress] = useState<{
    done: number
    total: number
    threads: number
    started: number
  } | null>(null)
  const [ready, setReady] = useState<Active | null>(null)
  const active = useRef<Active | null>(null)
  function clear(pause = true) {
    const job = active.current
    active.current = null
    if (job) {
      job.cancel()
      if (job.cache) disposeFrames(job.cache.frames)
    }
    setReady(null)
    setProgress(null)
    setError('')
    if (pause && history.snapshot().settings.playing) history.configure({ playing: false })
  }
  useLayoutEffect(() => {
    if (active.current && active.current.key !== key) clear()
  }, [key, mode])
  useEffect(() => {
    let previous = history.snapshot()
    const unsubscribe = history.subscribe(() => {
      const live = history.snapshot(),
        old = previous
      previous = live
      if (
        active.current &&
        (old.draft !== live.draft ||
          sequenceChanged(old.settings, live.settings, active.current.spec.request.axes.length === 3))
      )
        clear()
    })
    return () => {
      unsubscribe()
      const job = active.current
      active.current = null
      job?.cancel()
      if (job?.cache) disposeFrames(job.cache.frames)
    }
  }, [history])
  const watching = !!progress || !!ready
  useLayoutEffect(() => {
    const job = active.current
    const el = document.querySelector<HTMLCanvasElement>(
      job?.spec.request.axes.length === 3 ? '.volume-plot canvas:first-of-type' : '.plot canvas',
    )
    if (!watching || !job || !el) return
    const view = job.spec.view
    const invalidate = () => {
      if (
        active.current === job &&
        (el.clientWidth !== view.width ||
          el.clientHeight !== view.height ||
          (window.devicePixelRatio || 1) !== view.dpr)
      )
        clear()
    }
    const observer = new ResizeObserver(invalidate)
    observer.observe(el)
    const media = matchMedia('(resolution: ' + view.dpr + 'dppx)')
    media.addEventListener('change', invalidate)
    return () => {
      observer.disconnect()
      media.removeEventListener('change', invalidate)
    }
  }, [watching, key, progress?.total])
  const cache = ready?.key === key ? ready.cache : undefined
  const spec = ready?.spec
  const count = cache && spec ? spec.count : requested
  const index = cache && spec ? nearestFrame(spec.interval, spec.count, history.snapshot().settings.time) : -1
  const frame = cache?.frames[index]
  const batch = useMemo(() => (frame ? openFrame(frame) : undefined), [frame])
  function start(count = requested) {
    if (!mode) return false
    if (cache) {
      history.configure({ playing: true, densityReference: history.snapshot().settings.densityReference })
      return true
    }
    if (active.current) return true
    const spec = make(count)
    if (!spec) return false
    const threads = poolSize(navigator.hardwareConcurrency)
    const started = performance.now()
    const job: Active = { key, spec, cancel: () => {} }
    active.current = job
    setError('')
    setProgress({ done: 0, total: count, threads, started })
    let latest = 0,
      refresh = 0
    const updateProgress = () => {
      refresh = 0
      if (active.current === job && !job.cache) setProgress({ done: latest, total: count, threads, started })
    }
    const cancel = launchPool(
      spec,
      threads,
      () => new Worker(new URL('./sequence.worker.ts', import.meta.url), { type: 'module' }) as Port,
      {
        progress(done) {
          latest = done
          if (!refresh) refresh = requestAnimationFrame(updateProgress)
        },
        ready(data) {
          if (active.current !== job) {
            disposeFrames(data.frames)
            return
          }
          cancelAnimationFrame(refresh)
          job.cache = data
          setProgress(null)
          setReady(job)
          const s = history.snapshot().settings
          history.configure({
            playing: true,
            time: frameTime(spec.interval, count, nearestFrame(spec.interval, count, s.time)),
            densityReference: s.densityReference,
          })
        },
        error(message, retryCount) {
          if (active.current === job) {
            clear()
            if (retryCount !== undefined) start(retryCount)
            else setError(message)
          }
        },
      },
    )
    job.cancel = () => {
      cancelAnimationFrame(refresh)
      cancel()
    }
    return true
  }
  return {
    mode,
    count,
    requested,
    progress,
    error,
    cache,
    spec: cache ? spec : undefined,
    frame,
    batch,
    start,
    clear,
    rate,
    selectRate(fps: number) {
      if (rates.includes(fps as SequenceRate) && fps * 10 !== target) {
        clear()
        history.configure({
          sequenceFrames: fps === 24 ? undefined : fps === 12 ? 120 : fps === 30 ? 300 : 600,
        })
      }
    },
    seek(t: number) {
      return cache && spec ? frameTime(spec.interval, count, nearestFrame(spec.interval, count, t)) : t
    },
  }
}
