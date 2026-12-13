// Full, opaque, 8-bit RGB frames. APNG decoders also see the first frame as
// a normal PNG. Each zlib stream belongs to one frame, never the entire movie.
const table = new Uint32Array(256)
for (let n = 0; n < 256; n++) {
  let c = n
  for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  table[n] = c
}
function words(...nums: number[]) {
  const a = new Uint8Array(nums.length * 4),
    v = new DataView(a.buffer)
  nums.forEach((x, i) => v.setUint32(i * 4, x))
  return a
}
function chunk(kind: string, ...parts: Uint8Array[]) {
  const length = parts.reduce((sum, b) => sum + b.length, 0),
    a = new Uint8Array(12 + length)
  a.set(words(length))
  a.set(new TextEncoder().encode(kind), 4)
  let p = 8
  for (const part of parts) {
    a.set(part, p)
    p += part.length
  }
  let crc = 0xffffffff
  for (let i = 4; i < p; i++) crc = table[(crc ^ a[i]) & 255] ^ (crc >>> 8)
  a.set(words(~crc), p)
  return a
}
export class AnimatedPNG {
  private sequence = 0
  private written = 0
  private blocks: BlobPart[]
  size = 0
  constructor(
    private w: number,
    private h: number,
    frames: number,
  ) {
    this.blocks = [
      new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', words(w, h), new Uint8Array([8, 2, 0, 0, 0])),
      chunk('acTL', words(frames, 0)),
    ]
  }
  async append(pixels: Uint8Array, ticks: number, units = 1000) {
    this.written++
    const first = !this.sequence
    const delay = new Uint8Array(6)
    new DataView(delay.buffer).setUint16(0, ticks)
    new DataView(delay.buffer).setUint16(2, units)
    this.blocks.push(chunk('fcTL', words(this.sequence++, this.w, this.h, 0, 0), delay))
    const scan = new Uint8Array((this.w * 3 + 1) * this.h)
    let o = 0,
      p = 0
    for (let y = 0; y < this.h; y++) {
      scan[o++] = 1
      for (let x = 0; x < this.w; x++, p += 4)
        for (let c = 0; c < 3; c++) scan[o++] = pixels[p + c] - (x ? pixels[p + c - 4] : 0)
    }
    const stream = new Blob([scan]).stream().pipeThrough(new CompressionStream('deflate'))
    const compressed = new Uint8Array(await new Response(stream).arrayBuffer())
    const block = first ? chunk('IDAT', compressed) : chunk('fdAT', words(this.sequence++), compressed)
    this.size += block.length
    this.blocks.push(new Blob([block]))
  }
  finish() {
    this.blocks[2] = chunk('acTL', words(this.written, 0))
    return new Blob([...this.blocks, chunk('IEND')], { type: 'image/apng' })
  }
}
