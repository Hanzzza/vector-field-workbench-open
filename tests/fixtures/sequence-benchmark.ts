import { launchPool, disposeFrames, type Port } from '../../src/workers/pool'
import type { SequenceSpec } from '../../src/contracts'
/** Reference run uses the production worker, identical geometry,
 * camera, memory budget and time nodes. Only the number of lanes changes. */
export function serial(url: string, spec: SequenceSpec) {
  const started = performance.now()
  return new Promise<{ ms: number; bytes: number; lines: number[] }>((resolve, reject) =>
    launchPool(spec, 1, () => new Worker(url, { type: 'module' }) as Port, {
      progress() {},
      error: reject,
      ready(c) {
        const ms = performance.now() - started,
          lines = c.frames.map(
            (f) =>
              f.batch.refinement?.segments ??
              (f.batch.density3 ? f.batch.density3.samples.length / 8 : (f.arrows?.length ?? 0) / 5),
          )
        disposeFrames(c.frames)
        resolve({ ms, bytes: c.bytes, lines })
      },
    }),
  )
}
