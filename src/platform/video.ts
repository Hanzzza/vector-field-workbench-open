// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { mp4, webm, type VideoPacket, type VideoSize } from './video-container'

export type VideoFormat = 'MP4' | 'WebM'
type Settings = VideoSize & { format: VideoFormat; seconds: number }
function unavailable() {
  return Error('此浏览器不支持该视频编码或尺寸。请试试另一种格式或降低分辨率。')
}

async function configuration({ width, height, fps, format }: Settings) {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') throw unavailable()
  const rate = width * height * fps
  const bitrate = Math.min(100_000_000, Math.max(2_000_000, Math.round(width * height * (4 + fps * 0.16))))
  const macroblocks = Math.ceil(width / 16) * Math.ceil(height / 16)
  const level =
    macroblocks <= 3600 && macroblocks * fps <= 108000
      ? '1f'
      : macroblocks <= 8704 && macroblocks * fps <= 522240
        ? '2a'
        : '34'
  const codecs =
    format === 'MP4'
      ? ['avc1.4200' + level, 'avc1.4d00' + level, 'avc1.6400' + level]
      : // Some VP9 encoders silently omit frames following a high-detail keyframe,
        // even in quality mode. Prefer VP8 for constant-rate scientific footage.
        ['vp8', 'vp09.00.' + (rate > 130000000 ? '51' : rate > 62000000 ? '41' : '40') + '.08']
  for (const codec of codecs) {
    const config: VideoEncoderConfig = {
      codec,
      width,
      height,
      framerate: fps,
      bitrate,
      latencyMode: format === 'WebM' ? 'quality' : 'realtime',
      ...(format === 'MP4' ? { avc: { format: 'avc' } } : {}),
    }
    try {
      if ((await VideoEncoder.isConfigSupported(config)).supported) return config
    } catch {
      /* next profile */
    }
  }
  throw unavailable()
}

/** The field clock advances by 1/fps, never by wall time. Queue depth
 * bounds the number of raw surfaces retained by the platform codec. */
export async function encodeVideo(
  settings: Settings,
  draw: (canvas: HTMLCanvasElement, progress: number) => void | Promise<void>,
  ready: ((elapsed: number) => boolean) | undefined,
  signal: AbortSignal,
  report: (n: number) => void,
) {
  const { width, height, fps, seconds, format } = settings
  const frames = fps * seconds
  if (
    !Number.isInteger(frames) ||
    frames <= 0 ||
    fps < 1 ||
    fps > 60 ||
    seconds > 60 ||
    ![width, height].every((n) => Number.isInteger(n) && n >= 64 && n <= 8192 && n % 2 === 0) ||
    width * height > 32 * 1024 * 1024
  )
    throw unavailable()
  const config = await configuration(settings)
  signal.throwIfAborted()
  const surface = document.createElement('canvas')
  surface.width = width
  surface.height = height
  if (!surface.getContext('2d', { alpha: false })) throw Error('浏览器无法创建导出画布')
  const packets: VideoPacket[] = []
  let description: Uint8Array<ArrayBuffer> | undefined
  let error: Error | undefined
  const encoder = new VideoEncoder({
    output(chunk, meta) {
      if (signal.aborted) return
      const d = meta?.decoderConfig?.description
      if (d) {
        const next = new Uint8Array(
          ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d),
        )
        if (
          description &&
          (next.length !== description.length || description.some((x, i) => next[i] !== x))
        ) {
          error = unavailable()
          return
        }
        description = next
      }
      const data = new Uint8Array(chunk.byteLength)
      chunk.copyTo(data)
      packets.push({ key: chunk.type === 'key', timestamp: chunk.timestamp, data })
    },
    error: () => {
      error = unavailable()
    },
  })
  const close = () => {
    if (encoder.state !== 'closed') encoder.close()
  }
  signal.addEventListener('abort', close, { once: true })
  const time = (i: number) => Math.round((i * 1e6) / fps)
  const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 4))
  let yieldAt = performance.now() + 26
  try {
    encoder.configure(config)
    for (let i = 0; i < frames; i++) {
      const deadline = performance.now() + 30000
      for (;;) {
        signal.throwIfAborted()
        if (error) throw error
        if (performance.now() > deadline) throw Error('等待采样超时，请重试。')
        if (encoder.encodeQueueSize < 4 && (!ready || ready(i / fps))) break
        await tick()
      }
      await draw(surface, i / frames)
      signal.throwIfAborted()
      const frame = new VideoFrame(surface, { timestamp: time(i), duration: time(i + 1) - time(i) })
      try {
        encoder.encode(frame, { keyFrame: i % (fps * 2) === 0 })
      } finally {
        frame.close()
      }
      if (performance.now() >= yieldAt || !i || i === frames - 1) {
        report(i + 1)
        await tick()
        yieldAt = performance.now() + 26
      }
    }
    signal.throwIfAborted()
    await encoder.flush()
    if (error) throw error
    if (
      packets.length !== frames ||
      !packets[0]?.key ||
      packets.some((packet, i) => Math.abs(packet.timestamp - time(i)) > 5)
    )
      throw unavailable()
    if (format === 'MP4') {
      if (!description?.length || description[0] !== 1) throw unavailable()
      return mp4(packets, description, settings)
    }
    return webm(packets, config.codec === 'vp8' ? 'V_VP8' : 'V_VP9', settings)
  } catch (e) {
    if (error) throw error
    if (e instanceof DOMException && !signal.aborted) throw unavailable()
    throw e
  } finally {
    close()
    signal.removeEventListener('abort', close)
    surface.width = surface.height = 1
  }
}
