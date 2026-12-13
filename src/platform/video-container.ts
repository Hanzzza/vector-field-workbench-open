// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
/** Video-only writers. A single, constant-rate visual track, no B pictures,
 * no edit lists. Compressed frames remain Blob parts, never one giant array. */
type Bytes = Uint8Array<ArrayBuffer>
export interface VideoPacket {
  data: Bytes
  key: boolean
  timestamp: number
}
export type VideoSize = { width: number; height: number; fps: number }
const u8 = (...values: number[]) => new Uint8Array(values)
const u16 = (n: number) => u8(n >>> 8, n)
const u24 = (n: number) => u8(n >>> 16, n >>> 8, n)
const u32 = (n: number) => u8(n >>> 24, n >>> 16, n >>> 8, n)
const str = (s: string) => new TextEncoder().encode(s)
function join(...items: Bytes[]) {
  const a = new Uint8Array(items.reduce((n, p) => n + p.length, 0))
  let i = 0
  for (const p of items) {
    a.set(p, i)
    i += p.length
  }
  return a
}
function box(name: string, ...parts: Bytes[]) {
  const n = parts.reduce((sum, p) => sum + p.length, 8)
  return join(u32(n), str(name), ...parts)
}
const full = (name: string, flags: number, ...parts: Bytes[]) => box(name, u32(flags), ...parts)
const zeros = (size: number) => new Uint8Array(size)

export function mp4(packets: VideoPacket[], config: Bytes, size: VideoSize) {
  const { width: w, height: h, fps } = size
  const n = packets.length,
    clock = u32(fps * 1000),
    duration = u32(1000 * n)
  const ftyp = box('ftyp', str('isom'), u32(0x200), str('isomiso2avc1mp41'))
  const unity = u32(65536),
    identity = join(unity, zeros(12), unity, zeros(12), u32(1 << 30))
  const mvhd = full(
    'mvhd',
    0,
    zeros(8),
    clock,
    duration,
    unity,
    u16(256),
    zeros(10),
    identity,
    zeros(24),
    u32(2),
  )
  const tkhd = full(
    'tkhd',
    7,
    zeros(8),
    u32(1),
    zeros(4),
    duration,
    zeros(16),
    identity,
    u32(w * 65536),
    u32(h * 65536),
  )
  const mdhd = full('mdhd', 0, zeros(8), clock, duration, u16(0x55c4), zeros(2))
  const hdlr = full('hdlr', 0, zeros(4), str('vide'), zeros(12), str('Vector Field'), u8(0))
  const avc1 = box(
    'avc1',
    zeros(6),
    u16(1),
    zeros(16),
    u16(w),
    u16(h),
    u32(72 * 65536),
    u32(72 * 65536),
    zeros(4),
    u16(1),
    zeros(32),
    u16(24),
    u16(65535),
    box('avcC', config),
  )
  const dinf = box('dinf', full('dref', 0, u32(1), full('url ', 1)))
  const keys = packets.flatMap((p, i) => (p.key ? [u32(i + 1)] : []))
  // One contiguous media chunk. Compute its absolute offset with moov
  // ahead of mdat, so the file is seekable even before a download finishes.
  function moov(offset: number) {
    const stbl = box(
      'stbl',
      full('stsd', 0, u32(1), avc1),
      full('stts', 0, u32(1), u32(n), u32(1000)),
      full('stss', 0, u32(keys.length), ...keys),
      full('stsc', 0, u32(1), u32(1), u32(n), u32(1)),
      full('stsz', 0, u32(0), u32(n), ...packets.map((p) => u32(p.data.byteLength))),
      full('stco', 0, u32(1), u32(offset)),
    )
    const minf = box('minf', full('vmhd', 1, zeros(8)), dinf, stbl)
    return box('moov', mvhd, box('trak', tkhd, box('mdia', mdhd, hdlr, minf)))
  }
  const length = packets.reduce((a, p) => a + p.data.byteLength, 8)
  if (length >= 2 ** 32) throw Error('MP4 · 4 GiB')
  const meta = moov(ftyp.length + moov(0).length + 8)
  return new Blob([ftyp, meta, u32(length), str('mdat'), ...packets.map((p) => p.data)], {
    type: 'video/mp4',
  })
}

// EBML lengths use a leading size bit. All-ones is reserved for unknown size.
function lengthTag(n: number) {
  if (n < 127) return u8(0x80 + n)
  if (n < 16383) return u16(0x4000 + n)
  if (n < 2097151) return u24(0x200000 + n)
  if (n < 268435455) return u32(0x10000000 + n)
  return join(u8(8 + Math.floor(n / 2 ** 32)), u32(n))
}
const uint = (n: number) => (n < 256 ? u8(n) : n < 65536 ? u16(n) : n < 16777216 ? u24(n) : u32(n))
const tag = (id: number, size: number) => join(uint(id), lengthTag(size))
function element(id: number, ...parts: Bytes[]) {
  return join(
    tag(
      id,
      parts.reduce((n, b) => n + b.length, 0),
    ),
    ...parts,
  )
}
function float64(value: number) {
  const bytes = zeros(8)
  new DataView(bytes.buffer).setFloat64(0, value)
  return bytes
}
const integer = (id: number, n: number) => element(id, uint(n))

export function webm(packets: VideoPacket[], codec: 'V_VP8' | 'V_VP9', size: VideoSize) {
  const { width, height, fps } = size
  const header = element(
    0x1a45dfa3,
    integer(0x4286, 1),
    integer(0x42f7, 1),
    integer(0x42f2, 4),
    integer(0x42f3, 8),
    element(0x4282, str('webm')),
    integer(0x4287, 4),
    integer(0x4285, 2),
  )
  const id = str('Vector Field')
  const info = element(
    0x1549a966,
    integer(0x2ad7b1, 1000000),
    element(0x4d80, id),
    element(0x5741, id),
    element(0x4489, float64((packets.length * 1000) / fps)),
  )
  const tracks = element(
    0x1654ae6b,
    element(
      0xae,
      integer(0xd7, 1),
      integer(0x73c5, 1),
      integer(0x83, 1),
      element(0x86, str(codec)),
      integer(0x23e383, Math.round(1e9 / fps)),
      element(0xe0, integer(0xb0, width), integer(0xba, height)),
    ),
  )
  const clusters: Blob[] = [],
    cues: Bytes[] = []
  let offset = info.length + tracks.length
  for (let k = 0; k < packets.length; ) {
    const base = Math.round(packets[k].timestamp / 1000)
    const blocks: Bytes[] = [integer(0xe7, base)]
    cues.push(element(0xbb, integer(0xb3, base), element(0xb7, integer(0xf7, 1), integer(0xf1, offset))))
    do {
      const { timestamp, data, key } = packets[k++]
      blocks.push(
        join(
          tag(0xa3, data.length + 4),
          u8(0x81),
          u16(Math.round(timestamp / 1000) - base),
          u8(key ? 128 : 0),
        ),
        data,
      )
    } while (k < packets.length && !packets[k].key)
    const cluster = new Blob([
      tag(
        0x1f43b675,
        blocks.reduce((n, b) => n + b.length, 0),
      ),
      ...blocks,
    ])
    clusters.push(cluster)
    offset += cluster.size
  }
  const index = element(0x1c53bb6b, ...cues)
  return new Blob([header, tag(0x18538067, offset + index.length), info, tracks, ...clusters, index], {
    type: 'video/webm',
  })
}
