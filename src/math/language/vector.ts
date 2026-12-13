import type { Diagnostic, Source } from '../../contracts'

export interface Part {
  text: string
  offset: number
  synthetic?: boolean
}
export type VectorParts = { parts: Part[]; dimension: 2 | 3; signature?: number } | { diagnostic: Diagnostic }
export function splitVector(
  source: Source,
  chart: import('../../contracts').Chart | boolean = 'cartesian',
): VectorParts {
  const raw = source.text
  const header =
    chart === 'spherical' || chart === 'cylindrical'
      ? /^\s*(?:(?:F|\\(?:vec|mathbf)\s*\{\s*F\s*\})\s*\(\s*r\s*,\s*(?:\\?theta|θ)\s*(,\s*(?:\\?phi|φ|ϕ|z))\s*\)\s*=\s*)?/.exec(
          raw,
        )!
      : chart === true || chart === 'polar'
        ? /^\s*(?:(?:F|\\(?:vec|mathbf)\s*\{\s*F\s*\})\s*\(\s*(?:r\s*,\s*(?:\\?theta|θ)|x\s*,\s*y)\s*\)\s*=\s*)?/.exec(
            raw,
          )!
        : /^\s*(?:(?:F|\\(?:vec|mathbf)\s*\{\s*F\s*\})\s*\(\s*x\s*,\s*y\s*(,\s*z\s*)?\)\s*=\s*)?/.exec(raw)!
  const start = header[0].length,
    body = raw.slice(start).trimEnd()
  const signature = header[0].includes('=') ? (header[1] ? 3 : 2) : undefined
  function error(message: string, code: Diagnostic['code'] = 'syntax'): VectorParts {
    return { diagnostic: { code, message, start, end: raw.length } }
  }
  if (
    (chart === 'spherical' || chart === 'cylindrical') &&
    signature &&
    /phi|φ|ϕ/.test(header[1]) !== (chart === 'spherical')
  )
    return error('函数签名与当前坐标系不一致。', 'dimension')
  function finish(parts: Part[]): VectorParts {
    if (parts.length !== 2 && parts.length !== 3)
      return error('向量需要 2 或 3 个分量，当前有 ' + parts.length + ' 个。', 'dimension')
    if (signature && signature !== parts.length)
      return error('函数签名与分量数不一致，请检查坐标列表。', 'dimension')
    return { parts, dimension: parts.length as 2 | 3, signature }
  }
  if (/\\hat\s*\{/.test(body)) {
    const parts: Part[] = [
      { text: '0', offset: start, synthetic: true },
      { text: '0', offset: start, synthetic: true },
    ]
    const seen = new Set<number>()
    let cursor = 0
    for (const m of body.matchAll(/\\hat\s*\{\s*([ijk])\s*\}/g)) {
      const axis = 'ijk'.indexOf(m[1])
      if (seen.has(axis)) return error('每个基向量只写一次，请先合并同向分量。')
      seen.add(axis)
      let text = body.slice(cursor, m.index).trim(),
        offset = start + cursor + body.slice(cursor, m.index).indexOf(text)
      if (cursor && !/^[+-]/.test(text)) return error('基向量项之间需要加号或减号。')
      if (text.startsWith('+')) {
        text = text.slice(1)
        offset++
      }
      text = text.replace(/(?:\\cdot|\*)\s*$/, '')
      const synthetic = !text.trim() || text.trim() === '-'
      parts[axis] = { text: synthetic ? (text.includes('-') ? '-1' : '1') : text, offset, synthetic }
      cursor = m.index! + m[0].length
    }
    if (!seen.size || body.slice(cursor).trim()) return error('基向量写法需要使用 i、j 或 k。')
    return finish(parts)
  }
  const bracket = [
    ['\\left\\langle', '\\right\\rangle'],
    ['\\left(', '\\right)'],
    ['\\left[', '\\right]'],
    ['\\langle', '\\rangle'],
    ['(', ')'],
    ['[', ']'],
  ].find(([open]) => body.startsWith(open))
  if (!bracket) return error('请输入 (P, Q)、[P, Q]、尖括号向量或基向量之和。')
  const [open, close] = bracket
  if (!body.endsWith(close)) {
    const end = start + body.length,
      fix = { start: end, end, insert: close, label: '补全 ' + close }
    return {
      diagnostic: { start: end, end, code: 'syntax', message: '向量末尾缺少 ' + close, choices: [fix] },
    }
  }
  const content = body.slice(open.length, -close.length),
    parts: Part[] = []
  let from = 0,
    depth = 0
  for (let i = 0; i <= content.length; i++) {
    const c = content[i]
    if (i === content.length || (c === ',' && depth === 0)) {
      parts.push({ text: content.slice(from, i), offset: start + open.length + from })
      from = i + 1
    } else if ('({['.includes(c)) depth++
    else if (')}]'.includes(c)) depth--
  }
  if (parts.length > 3) {
    const choices = [2, 3]
      .filter((n) => !signature || n === signature)
      .map((n) => ({
        start: parts[n].offset - 1,
        end: start + body.length - close.length,
        insert: '',
        label: '仅保留前 ' + n + ' 个分量',
      }))
    return {
      diagnostic: {
        start: parts[3].offset - 1,
        end: start + body.length - close.length,
        code: 'dimension',
        message: '当前有 ' + parts.length + ' 个分量。请选择二维或三维，或自行编辑。',
        choices,
      },
    }
  }
  return finish(parts)
}
