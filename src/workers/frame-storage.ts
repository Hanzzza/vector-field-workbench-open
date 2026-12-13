import type { SampleBatch, SequenceFrame, PackedLines, XY, XYZ } from '../contracts'

export function packFrame(batch: SampleBatch, time: number): SequenceFrame {
  const frame: SequenceFrame = { batch, time, bytes: 0 }
  // Contour cells used to dominate the entire archive: three JS objects per
  // segment. Store five doubles losslessly, expand only the presented frame.
  const bg = batch.background
  if (bg?.lines.length) {
    const data = new Float64Array(5 * bg.lines.length)
    let i = 0
    for (const { level, a, b } of bg.lines) {
      data[i++] = level
      data[i++] = a[0]
      data[i++] = a[1]
      data[i++] = b[0]
      data[i++] = b[1]
    }
    frame.contours = data
    batch.background = { ...bg, lines: [] }
  }
  const lines = batch.global3 ?? batch.flow?.lines
  if (lines?.length) {
    const dim = batch.global3 ? 3 : 2,
      stride = dim + 1
    const ends = new Uint32Array(lines.length)
    let total = 0
    lines.forEach((l, i) => {
      total += l.points.length
      ends[i] = total
    })
    const vertices = new Float64Array(total * stride)
    let at = 0
    for (const line of lines) {
      for (let i = 0; i < line.points.length; i++) {
        const p = line.points[i]
        vertices[at++] = p[0]
        vertices[at++] = p[1]
        if (dim === 3) vertices[at++] = p[2]!
        vertices[at++] = line.magnitudes?.[i] ?? 0
      }
      line.points = []
      line.magnitudes = undefined
    }
    frame.curves = { dimension: dim, vertices, ends }
  }
  if (batch.flow?.arrows.length) {
    const arrows = new Float64Array(5 * batch.flow.arrows.length)
    batch.flow.arrows.forEach((a, i) => {
      const o = i * 5
      arrows[o] = a.point[0]
      arrows[o + 1] = a.point[1]
      arrows[o + 2] = a.direction[0]
      arrows[o + 3] = a.direction[1]
      arrows[o + 4] = a.spacing
    })
    frame.arrows = arrows
    batch.flow.arrows = []
  }
  return frame
}
function points(buf: PackedLines, start: number, end: number) {
  const list: (XY | XYZ)[] = [],
    strength = new Float64Array(end - start)
  const v = buf.vertices,
    dim = buf.dimension
  for (let i = start; i < end; i++) {
    const n = i * (dim + 1)
    list.push(dim === 2 ? [v[n], v[n + 1]] : [v[n], v[n + 1], v[n + 2]])
    strength[i - start] = v[n + dim]
  }
  return { list, strength }
}
/** Only the selected frame acquires JS tuples. The archive keeps flat buffers. */
export function openFrame(frame: SequenceFrame): SampleBatch {
  const batch = { ...frame.batch },
    buf = frame.curves
  const c = frame.contours
  if (batch.background) {
    // The tile cache is keyed by grid identity. Even a frame with no
    // contours must not pin its raster tiles for the lifetime of the archive.
    const bg = { ...batch.background }
    batch.background = bg
    if (c) {
      bg.lines = new Array(c.length / 5)
      for (let i = 0; i < c.length; i += 5)
        bg.lines[i / 5] = { level: c[i], a: [c[i + 1], c[i + 2]], b: [c[i + 3], c[i + 4]] }
    }
  }
  if (batch.flow) {
    const flow = { ...batch.flow }
    if (frame.arrows) {
      const a = frame.arrows
      flow.arrows = Array.from({ length: a.length / 5 }, (_, i) => ({
        point: [a[i * 5], a[i * 5 + 1]],
        direction: [a[i * 5 + 2], a[i * 5 + 3]],
        spacing: a[i * 5 + 4],
      }))
    }
    if (buf)
      flow.lines = flow.lines.map((line, i) => {
        const { list, strength } = points(buf, buf.ends[i - 1] ?? 0, buf.ends[i])
        return { ...line, points: list as XY[], magnitudes: Array.from(strength) }
      })
    batch.flow = flow
  }
  if (batch.global3 && buf)
    batch.global3 = batch.global3.map((line, i) => {
      const { list, strength } = points(buf, buf.ends[i - 1] ?? 0, buf.ends[i])
      return { ...line, points: list as XYZ[], magnitudes: strength }
    })
  return batch
}
export function frameTransfer(frame: SequenceFrame) {
  const buffers = new Set<ArrayBuffer>(),
    seen = new Set<object>()
  function size(v: unknown): number {
    if (v === null || typeof v !== 'object') return typeof v === 'string' ? 2 * v.length : 8
    if (seen.has(v)) return 8
    seen.add(v)
    if (ArrayBuffer.isView(v)) {
      const buffer = v.buffer as ArrayBuffer
      if (buffers.has(buffer)) return 48
      buffers.add(buffer)
      return buffer.byteLength + 48
    }
    if (v instanceof Map) {
      let bytes = 48
      for (const e of v.values()) bytes += 48 + size(e)
      return bytes
    }
    let bytes = 48
    for (const item of Object.values(v)) bytes += 8 + size(item)
    return bytes
  }
  frame.bytes = size(frame)
  const transfer: Transferable[] = [...buffers]
  return transfer
}
