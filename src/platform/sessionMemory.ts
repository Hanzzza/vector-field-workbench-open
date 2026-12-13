const key = 'vector-field:ambiguity:v2'
export function readMemory(): Record<string, string> {
  try {
    const entries: unknown = JSON.parse(sessionStorage.getItem(key) ?? '[]')
    if (!Array.isArray(entries)) return {}
    return Object.fromEntries(
      entries.filter(
        (row) => Array.isArray(row) && row.length === 2 && row.every((s) => typeof s === 'string'),
      ),
    )
  } catch {
    return {}
  }
}
export function writeMemory(memory: Record<string, string>) {
  try {
    if (Object.keys(memory).length) sessionStorage.setItem(key, JSON.stringify(Object.entries(memory)))
    else sessionStorage.removeItem(key)
  } catch {
    /* The document still carries its choices if browser storage is unavailable. */
  }
}
