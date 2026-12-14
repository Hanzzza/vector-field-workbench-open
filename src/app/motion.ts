// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import type { MovieInput, MovieReply, MovieSpec } from '../contracts/movie'
// Codec validity and per-canvas geometry are independent of run length.
// The worker stores compressed Blob parts; at no point do we allocate N raw frames.
export function movieLimits({ width: w, height: h, frames, seconds }: SizeCheck) {
  if (![w, h].every((n) => Number.isInteger(n) && n >= 64 && n <= 8192) || w * h > 32 * 1024 * 1024)
    return '请使用 64–8192 px 的整数尺寸，总像素最多 32 Mi。'
  if (
    !Number.isFinite(seconds) ||
    seconds <= 0 ||
    !Number.isInteger(frames) ||
    frames < 2 ||
    frames > 60 * seconds
  )
    return '请输入有效时长和帧数，帧率最高为 60 fps。'
}

type SizeCheck=Omit<MovieSpec,'format'> & { format: MovieSpec['format'] | 'MP4' | 'WebM' }
export function movieWarning(spec: SizeCheck, deviceGiB?: number) {
  const pixels = spec.width * spec.height
  // Canvas + readback + encoder scratch. Encoded part sizes are content
  // dependent. This is a caution heuristic, never a free-RAM measurement.
  const scratchMiB = Math.ceil((pixels * 28) / 1048576)
  const video = spec.format === 'MP4' || spec.format === 'WebM'
  const estimatedMiB = scratchMiB + (pixels * spec.frames * (video ? 0.05 : spec.format === 'GIF' ? 0.45 : 1.25)) / 1048576
  const threshold = deviceGiB && deviceGiB > 0 ? Math.min(480, deviceGiB * 80) : 320
  return estimatedMiB >= threshold || pixels * spec.frames >= 600_000_000 ? scratchMiB : undefined
}

export async function renderMovie(
  spec: MovieSpec,
  draw: (out: HTMLCanvasElement, phase: number) => void | Promise<void>,
  ready: ((elapsed: number) => boolean) | undefined,
  signal: AbortSignal,
  report: (number: number) => void,
) {
  const issue = movieLimits(spec)
  if (issue) throw Error(issue)
  signal.throwIfAborted()
  const canvas = document.createElement('canvas')
  canvas.width = spec.width
  canvas.height = spec.height
  const ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false })
  if (!ctx) throw Error('浏览器无法创建导出画布')
  const worker = new Worker(new URL('../workers/motion.worker.ts', import.meta.url), { type: 'module' })
  return new Promise<Blob>((resolve, reject) => {
    let frame = 0,
      closed = false
    const finish = (error?: unknown, file?: Blob) => {
      if (closed) return
      closed = true
      cancelAnimationFrame(frame)
      worker.terminate()
      signal.removeEventListener('abort', abort)
      canvas.width = canvas.height = 1
      if (file) resolve(file)
      else reject(error)
    }
    const abort = () => finish(new DOMException('已取消', 'AbortError'))
    signal.addEventListener('abort', abort, { once: true })
    worker.onerror = (e) => finish(Error(e.message || '动图编码器未能启动'))
    worker.onmessageerror = () => finish(Error('无法读取编码结果'))
    // Backpressure keeps at most one raw frame in flight. Wait for the
    // requested sample to commit before advancing particle time or drawing.
    async function send(index: number, deadline = performance.now() + 30000) {
      if (closed) return
      try {
        if (ready && !ready((index * spec.seconds) / spec.frames)) {
          if (performance.now() > deadline) throw Error('等待采样超时，请重试。')
          frame = requestAnimationFrame(() => send(index, deadline))
          return
        }
        await draw(canvas, index / spec.frames)
        if (closed) return
        const pixels = ctx!.getImageData(0, 0, spec.width, spec.height).data.buffer as ArrayBuffer
        const next = index + 1
        worker.postMessage({ ...spec, index, next, pixels } satisfies MovieInput, [pixels])
      } catch (error) {
        finish(error)
      }
    }
    worker.onmessage = ({ data }: MessageEvent<MovieReply>) => {
      if (closed) return
      if (data.error) {
        finish(Error(data.error))
        return
      }
      report(data.done)
      if (data.file) finish(undefined, data.file)
      else send(data.done)
    }
    send(0)
  })
}
