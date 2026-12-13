import type { FieldDocument } from '../contracts'
import { parseScene, serializeScene, type Scene } from '../scene/exchange'

const key = 'vector-field:update:1'
export type WorkingFormulas = Record<string, { text: string; stale: boolean; line?: number; name?: string }>
export function saveRecovery(
  storage: Storage,
  url: string,
  scene: Scene,
  draft: FieldDocument,
  formulas: WorkingFormulas = {},
) {
  const base = serializeScene(scene)
  parseScene(base)
  storage.setItem(key, JSON.stringify({ url, base, draft, formulas }))
}
export function takeRecovery(storage: Storage, url: string) {
  const raw = storage.getItem(key)
  if (!raw) return
  const data = JSON.parse(raw)
  if (data.url !== url) return
  const scene = parseScene(data.base)
  const d = data.draft as FieldDocument
  if (
    !d ||
    !(['P', 'Q', 'R', 'vector', 'potential', 'definitions'] as const).every(
      (k) => typeof d[k]?.text === 'string' && ['text', 'latex'].includes(d[k].dialect),
    ) ||
    ![undefined, 'cartesian', 'polar', 'cylindrical', 'spherical'].includes(d.coordinates) ||
    ![undefined, 'auto', '2d', '3d'].includes(d.lock) ||
    ![undefined, 'potential', 'vector'].includes(d.kind) ||
    !['vector', 'components'].includes(d.mode) ||
    ![d.declared, d.autoParameters].every((a) => Array.isArray(a) && a.every((n) => typeof n === 'string'))
  ) {
    throw Error('更新草稿格式无效')
  }
  const formulas: WorkingFormulas = Object.create(null)
  for (const [id, value] of Object.entries(data.formulas ?? {})) {
    if (
      !['P', 'Q', 'R', 'vector', 'potential', 'definitions'].includes(id) ||
      !value ||
      typeof value !== 'object' ||
      !('text' in value) ||
      typeof value.text !== 'string' ||
      !('stale' in value) ||
      typeof value.stale !== 'boolean'
    )
      throw Error('公式工作副本格式无效')
    const copy = { text: value.text, stale: value.stale }
    if (id === 'definitions') {
      if (
        !('line' in value) ||
        typeof value.line !== 'number' ||
        !Number.isInteger(value.line) ||
        !(value.line === -1 || (value.line >= 1 && value.line <= 16385)) ||
        !('name' in value) ||
        typeof value.name !== 'string'
      )
        throw Error('公式工作副本格式无效')
      formulas[id] = { ...copy, line: value.line, name: value.name }
    } else formulas[id] = copy
  }
  return { scene, formulas, draft: { ...d, memory: scene.draft.memory } }
}
export function clearRecovery(storage: Storage) {
  storage.removeItem(key)
}
