import { publicSite } from './distribution'
// Only a fragment travels in the link. Both encoded and expanded payloads are bounded.
const linkLimit = 8192
const byteLimit = 1024 * 1024
export async function shareUrl(json: string, address: string) {
  const target = new URL(address)
  const base = target.protocol === 'file:' ? new URL(publicSite) : target
  base.hash = ''
  const bytes = new Uint8Array(
    await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer(),
  )
  const token = btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
  base.hash = 'scene=' + token
  if (base.href.length > linkLimit) throw new Error('场景超出分享链接长度，请使用「导出 JSON」。')
  return base.href
}
export async function sharedText(hash: string) {
  const token = hash.slice(7)
  if (!hash.startsWith('#scene=') || hash.length > linkLimit || !/^[\w-]+$/.test(token))
    throw new Error('场景链接格式或长度无效。')
  try {
    const compressed = Uint8Array.from(atob(token.replaceAll('-', '+').replaceAll('_', '/')), (c) =>
      c.charCodeAt(0),
    )
    const reader = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let size = 0,
      result = ''
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) return result + decoder.decode()
      size += chunk.value.byteLength
      if (size > byteLimit) {
        await reader.cancel()
        throw new Error('size')
      }
      result += decoder.decode(chunk.value, { stream: true })
    }
  } catch {
    throw new Error('场景链接损坏或解压后超过 1 MiB。')
  }
}
