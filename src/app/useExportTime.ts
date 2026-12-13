import { createContext, useLayoutEffect, useRef } from 'react'
import type { SequenceSpec } from '../contracts'
import { frameTime, nearestFrame } from '../field/sequence'
import type { DocumentHistory } from './history'

export type CaptureTime = {
  ready: (seconds: number) => boolean
  release: () => void
}
export const ExportTime = createContext<(() => CaptureTime) | null>(null)

// Hand off the timeline, not the scene. All the usual samplers, caches
// and tracer bindings still run. Never read an old canvas after a seek.
export function useExportTime(
  history: DocumentHistory,
  spec: SequenceSpec | undefined,
  time: number,
  current: boolean,
  failure: string,
) {
  const held = useRef(false)
  const observed = useRef({ time, current, failure })
  useLayoutEffect(() => {
    observed.current = { time, current, failure }
  }, [time, current, failure])
  function acquire(): CaptureTime {
    const initial = history.snapshot().settings
    const [min, max] = initial.timeWindow ?? [0, 10]
    let target = initial.time
    let last = -1
    held.current = true
    return {
      ready(elapsed) {
        if (elapsed !== last) {
          const t =
            elapsed === 0
              ? initial.time
              : min + ((initial.time - min + elapsed * (initial.timeSpeed ?? 1)) % (max - min))
          target = spec ? frameTime(spec.interval, spec.count, nearestFrame(spec.interval, spec.count, t)) : t
          const s = history.snapshot().settings
          if (s.time !== target)
            history.configure(
              spec ? { time: target, densityReference: s.densityReference } : { time: target },
            )
          last = elapsed
        }
        const seen = observed.current
        if (seen.failure) throw Error(seen.failure)
        return seen.current && seen.time === target
      },
      release() {
        held.current = false
      },
    }
  }
  return { held, acquire }
}
