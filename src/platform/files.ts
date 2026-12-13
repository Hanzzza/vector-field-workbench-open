export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob),
    link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 30000)
}
export function encodePng(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG 编码失败'))), 'image/png'),
  )
}
export async function readFile(file: File, limit: number) {
  if (file.size > limit) throw new Error('$ · 文件超过 1 MiB')
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
  } catch {
    throw new Error('$ · 需要 UTF-8 文本文件')
  }
}

// Keep final geometry exact and bound the intermediate supersampled canvas.
// At 4K there is usually room for fractional rather than full 2x oversampling.
export function sampleScale(w: number, h: number) {
  return Math.max(1, Math.min(2, Math.sqrt((16 * 1024 * 1024) / (w * h)), 8192 / Math.max(w, h)))
}
export async function rasterPng(
  w: number,
  h: number,
  refined: boolean,
  draw: (width: number, height: number) => HTMLCanvasElement,
) {
  const scale = refined ? sampleScale(w, h) : 1
  const source = draw(Math.floor(w * scale), Math.floor(h * scale))
  if (scale === 1) return encodePng(source)
  const output = document.createElement('canvas')
  output.width = w
  output.height = h
  const ctx = output.getContext('2d')!
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, 0, 0, w, h)
  source.width = source.height = 1
  return encodePng(output)
}

export function vectorFile(body: string, time?: number) {
  const markup = time === undefined ? body : body.replace('<svg ', '<svg data-field-time="' + time + '" ')
  return new Blob([markup], { type: 'image/svg+xml' })
}
