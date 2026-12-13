import type { FieldDocument, SceneSettings } from '../../contracts'
import { analyze } from './document'
const fields = ['P', 'Q', 'R', 'potential', 'vector', 'definitions'] as const
export function polarTransition(
  doc: FieldDocument,
  settings: SceneSettings,
  chart: 'polar' | 'spherical' | 'cylindrical' = 'polar',
) {
  const all = fields.map((f) => doc[f].text).join('\n')
  const bound = new Set([
    ...doc.declared,
    ...analyze(doc).parameters,
    ...doc.autoParameters,
    ...Array.from(doc.definitions.text.matchAll(/^\s*([a-zA-Z][\w]*)\s*=/gm), (m) => m[1]),
  ])
  const occupied = new Set([...bound, ...(all.match(/[A-Za-z][A-Za-z0-9_]*/g) ?? [])])
  const names = new Map<string, string>()
  for (const [old, base] of [
    ['r', 'rho'],
    ['theta', 'angle'],
    ...(chart === 'spherical' ? [['phi', 'azimuth']] : []),
  ]) {
    if (!bound.has(old)) continue
    let name = base,
      serial = 2
    while (occupied.has(name)) name = base + serial++
    names.set(old, name)
    occupied.add(name)
  }
  const mapped = (name: string) => names.get(name) ?? name
  const next = {
    ...doc,
    coordinates: chart,
    declared: [
      ...new Set([
        ...doc.declared.map(mapped),
        ...doc.autoParameters.filter((n) => names.has(n)).map(mapped),
        ...analyze(doc)
          .parameters.filter((n) => names.has(n))
          .map(mapped),
      ]),
    ],
    autoParameters: doc.autoParameters.filter((n) => !names.has(n)),
  }
  for (const field of fields) {
    const source = doc[field]
    const text = source.text.replace(/\\[A-Za-z]+|[A-Za-z][A-Za-z0-9_]*|[θφϕ]/g, (word) => {
      const symbol = word === 'θ' ? 'theta' : word === 'φ' || word === 'ϕ' ? 'phi' : word.replace(/^\\/, '')
      return names.get(symbol) ?? word
    })
    next[field] = { ...source, text }
  }
  const renameKeys = <T>(values: Record<string, T>) =>
    Object.fromEntries(Object.entries(values).map(([k, v]) => [mapped(k), v]))
  return {
    draft: next,
    settings: { ...settings, values: renameKeys(settings.values), ranges: renameKeys(settings.ranges) },
    names,
  }
}
