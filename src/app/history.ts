import type { FieldDocument, Suggestion } from '../contracts'
import { analyze, patchSource, type InputId } from '../math/binding/document'

import type { SceneSettings } from '../contracts'
import { defaultSettings } from '../scene/defaults'
interface Entry {
  draft: FieldDocument
  settings?: SceneSettings
}
export type Draft = FieldDocument
export const initialDraft: Draft = {
  potential: { text: 'x^2+y^2', dialect: 'text' },
  R: { text: '', dialect: 'text' },
  P: { text: '-y', dialect: 'text' },
  Q: { text: 'x', dialect: 'text' },
  vector: { text: '(-y, x)', dialect: 'text' },
  definitions: { text: '', dialect: 'latex' },
  mode: 'components',
  declared: [],
  autoParameters: [],
  memory: {},
}

export class DocumentHistory {
  private past: Entry[] = []
  private future: Entry[] = []
  private listeners = new Set<() => void>()
  private state = { revision: 0, draft: initialDraft, settings: defaultSettings() }

  // Camera-only changes notify the plot. Editors keep their previous immutable
  // snapshot while the canonical scene retains the precise camera for export.
  private editorState = this.state
  editorSnapshot = () => this.editorState
  cameraSnapshot = () => this.state.settings.camera

  constructor(memory: Record<string, string> = {}, scene?: { draft: Draft; settings: SceneSettings }) {
    this.state = {
      revision: 0,
      draft: { ...(scene?.draft ?? initialDraft), memory },
      settings: scene?.settings ?? defaultSettings(),
    }
    this.editorState = this.state
  }

  snapshot = () => this.state
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  get canUndo() {
    return this.past.length > 0
  }
  get canRedo() {
    return this.future.length > 0
  }

  commit(revision: number, changes: Partial<Draft>) {
    if (revision !== this.state.revision) return false
    const previous = this.state.draft
    let next = { ...previous, ...changes }
    if (Object.keys(changes).every((k) => previous[k as keyof Draft] === next[k as keyof Draft])) return true
    let analysis = analyze(next)
    // Only an earlier explicit choice can rewrite another edit. Undo restores the exact draft.
    for (let i = 0; i < 32; i++) {
      const issue = analysis.issues.find(
        (d) =>
          d.memoryKey &&
          next.memory[d.memoryKey] &&
          d.choices?.some((c) => c.label === next.memory[d.memoryKey!]),
      )
      if (!issue) break
      const choice = issue.choices!.find((c) => c.label === next.memory[issue.memoryKey!])!
      next = patchSource(next, issue.field, choice)
      analysis = analyze(next)
    }
    if (!analysis.issues.length) {
      const names = analysis.parameters.filter((n) => !next.declared.includes(n))
      if (names.join(',') !== next.autoParameters.join(',')) next = { ...next, autoParameters: names }
    }
    this.past.push({ draft: previous })
    if (this.past.length > 256) this.past.shift()
    this.future = []
    const mathChanged = (
      [
        'P',
        'Q',
        'R',
        'kind',
        'potential',
        'coordinates',
        'lock',
        'vector',
        'definitions',
        'declared',
        'mode',
      ] as const
    ).some((key) => next[key] !== previous[key])
    this.publish(
      next,
      (this.state.settings.reference || this.state.settings.densityReference) &&
        mathChanged &&
        !analysis.issues.length
        ? { ...this.state.settings, reference: null, densityReference: null }
        : this.state.settings,
    )
    return true
  }

  repair(field: InputId, revision: number, fix: Suggestion, memoryKey?: string) {
    const draft = this.state.draft,
      source = draft[field]
    if (
      revision !== this.state.revision ||
      fix.start < 0 ||
      fix.start > fix.end ||
      fix.end > source.text.length
    )
      return false
    const next = patchSource(draft, field, fix)
    if (memoryKey) next.memory = { ...draft.memory, [memoryKey]: fix.label }
    return this.commit(revision, next)
  }

  configure(changes: Partial<SceneSettings>) {
    const resetDensity = ['values', 'time', 'axes', 'flow', 'playing'].some((key) =>
      Object.hasOwn(changes, key),
    )
    this.state = {
      ...this.state,
      settings: { ...this.state.settings, ...(resetDensity ? { densityReference: null } : {}), ...changes },
    }
    if (Object.keys(changes).some((k) => k !== 'camera' && k !== 'orbit')) this.editorState = this.state
    for (const listener of this.listeners) listener()
  }
  replaceScene(draft: Draft, settings: SceneSettings) {
    this.past.push({ draft: this.state.draft, settings: this.state.settings })
    if (this.past.length > 256) this.past.shift()
    this.future = []
    this.publish(
      {
        ...draft,
        autoParameters: analyze(draft).parameters.filter((n) => !draft.declared.includes(n)),
        memory: this.state.draft.memory,
      },
      settings,
    )
  }

  undo = () => this.navigate(this.past, this.future)
  redo = () => this.navigate(this.future, this.past)
  private navigate(from: Entry[], to: Entry[]) {
    const next = from.pop()
    if (!next) return false
    to.push({ draft: this.state.draft, settings: next.settings ? this.state.settings : undefined })
    this.publish(next.draft, next.settings)
    return true
  }
  private publish(draft: Draft, settings = this.state.settings) {
    this.state = { draft, settings, revision: this.state.revision + 1 }
    this.editorState = this.state
    for (const listener of this.listeners) listener()
  }
}
