import type { PoolCommand, PoolReply, SequenceFrame, SequenceScale, SequenceSpec } from '../contracts'
// deviceMemory is approximate and absent in WebKit. Keep a finite guard
// even on desktops, leaving space for the worker lanes and canvas backing.
export function memoryBudget(gib?: number, mobile = false) {
  const mib = gib && gib <= 2 ? 160 : mobile || (gib && gib <= 4) ? 320 : gib && gib >= 8 ? 1024 : 768
  return mib * 1024 ** 2
}
const device =
  typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { deviceMemory?: number })
export const cacheBudget = memoryBudget(device?.deviceMemory, (device?.maxTouchPoints ?? 0) > 1)
export function poolSize(cores: number) {
  return Math.min(8, Math.max(2, (cores || 4) - 1))
}
export interface Port {
  postMessage(message: PoolCommand): void
  terminate(): void
  onmessage: ((event: MessageEvent<PoolReply>) => void) | null
  onerror: ((event: ErrorEvent) => unknown) | null
  onmessageerror: ((event: MessageEvent) => unknown) | null
}
export interface FrameCache {
  frames: SequenceFrame[]
  scale: SequenceScale
  bytes: number
}
export function disposeFrames(frames: SequenceFrame[]) {
  frames.length = 0
}
/** A single pending index per worker. Whichever lane finishes next claims the next
 * frame; completion order cannot change the sequence or its reference scales. */
export function launchPool(
  spec: SequenceSpec,
  threads: number,
  create: () => Port,
  events: {
    progress: (completed: number) => void
    ready: (cache: FrameCache) => void
    error: (message: string, retryCount?: number) => void
  },
  budget = cacheBudget,
) {
  const lanes: Port[] = [],
    assigned = new Map<Port, number>(),
    frames: SequenceFrame[] = []
  let scale: SequenceScale | undefined,
    next = 0,
    completed = 0,
    bytes = 0,
    ended = false
  function stop() {
    ended = true
    for (const lane of lanes) {
      lane.onmessage = lane.onerror = lane.onmessageerror = null
      lane.terminate()
    }
    lanes.length = 0
    assigned.clear()
  }
  function fail(message: string, retryCount?: number) {
    if (!ended) {
      stop()
      disposeFrames(frames)
      events.error(message, retryCount)
    }
  }
  function assign(lane: Port, initial = false) {
    if (!ended && scale) {
      // Keep a short contiguous run on one lane for seed inheritance.
      const chunk = scale.chunk ?? 1,
        prior = assigned.get(lane)
      const resume = prior !== undefined && (prior + 1) % chunk !== 0
      const index = resume ? prior + 1 : next
      if (index >= spec.count) return
      if (!resume) next += chunk
      assigned.set(lane, index)
      lane.postMessage(initial ? { kind: 'frame', index, scale } : { kind: 'frame', index })
    }
  }
  try {
    for (let i = 0; i < Math.min(spec.count, threads); i++) {
      const lane = create()
      lanes.push(lane)
      lane.onerror = (e) => fail(e.message || '预计算线程中断')
      lane.onmessageerror = () => fail('无法读取预计算帧')
      lane.onmessage = ({ data }) => {
        if (ended) {
          return
        }
        try {
          if (data.kind === 'error') return fail(data.message)
          if (data.kind === 'scale') {
            if (scale || lane !== lanes[0]) return fail('参考标尺响应不匹配')
            scale = data.scale
            for (const worker of lanes) assign(worker, true)
          } else {
            if (data.index !== assigned.get(lane) || !scale) {
              return fail('预计算帧编号不匹配')
            }
            frames[data.index] = data.frame
            if (!Number.isSafeInteger(data.frame.bytes) || data.frame.bytes < 0)
              return fail('无效的帧内存计量。')
            bytes += data.frame.bytes
            // Bail out early for large runs. Rebuild a smaller *uniform* time
            // grid with both endpoints, rather than dropping arbitrary frames.
            const n = completed + 1
            if (bytes > budget || (n === 16 && bytes * spec.count > 1.15 * n * budget)) {
              const fit = Math.floor((0.85 * budget * n) / bytes)
              return fail(
                '单帧数据过大，请降低网格密度或等高线级数以节省内存。',
                spec.count > 2 ? Math.max(2, Math.min(fit, Math.floor(spec.count * 0.8))) : undefined,
              )
            }
            events.progress(++completed)
            if (completed === spec.count) {
              stop()
              events.ready({ frames, scale, bytes })
            } else assign(lane)
          }
        } catch (e) {
          fail(e instanceof Error ? e.message : '帧传输失败')
        }
      }
      lane.postMessage({ kind: 'init', spec, calibrate: i === 0 })
    }
  } catch (e) {
    fail(e instanceof Error ? e.message : '无法启动预计算线程')
  }
  return () => {
    if (!ended) {
      stop()
      disposeFrames(frames)
    }
  }
}
