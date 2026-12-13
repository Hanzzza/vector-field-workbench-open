import { useLayoutEffect, useRef } from 'react'
import { Annotation, Compartment, EditorState } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, drawSelection } from '@codemirror/view'
import type { Diagnostic } from '../contracts'

class MissingToken extends WidgetType {
  toDOM() {
    const mark = document.createElement('span')
    mark.className = 'missing-token'
    return mark
  }
}
const external = Annotation.define<boolean>()

interface Props {
  label: string
  value: string
  diagnostics: readonly Diagnostic[]
  onChange: (value: string) => void
  focusLine?: number
  onLineChange?: (line: number) => void
}

export function SourceEditor({ label, value, diagnostics, onChange, focusLine, onLineChange }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const report = useRef(onChange)
  const lineChange = useRef(onLineChange)
  const attributes = useRef(new Compartment())
  const initialLabel = useRef(label)
  const lastMarks = useRef<string | null>(null)
  const marks = useRef(new Compartment())
  useLayoutEffect(() => {
    report.current = onChange
    lineChange.current = onLineChange
  }, [onChange, onLineChange])
  useLayoutEffect(() => {
    const editor = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        extensions: [
          EditorView.lineWrapping,
          drawSelection(),
          marks.current.of([]),
          attributes.current.of(
            EditorView.contentAttributes.of({ 'aria-label': initialLabel.current, spellcheck: 'false' }),
          ),
          EditorView.updateListener.of((update) => {
            if (update.selectionSet || update.docChanged) {
              lineChange.current?.(update.state.doc.lineAt(update.state.selection.main.head).number)
            }
            if (update.docChanged && !update.transactions.some((t) => t.annotation(external))) {
              report.current(update.state.doc.toString())
            }
          }),
        ],
      }),
    })
    lastMarks.current = null
    view.current = editor
    return () => {
      view.current = null
      editor.destroy()
    }
  }, [])
  useLayoutEffect(() => {
    const editor = view.current!
    if (editor.contentDOM.getAttribute('aria-label') !== label)
      editor.dispatch({
        effects: attributes.current.reconfigure(
          EditorView.contentAttributes.of({ 'aria-label': label, spellcheck: 'false' }),
        ),
        annotations: external.of(true),
      })
  }, [label])
  useLayoutEffect(() => {
    const editor = view.current!
    const doc = editor.state.doc.toString()
    const signature = diagnostics.map((d) => [d.start, d.end, d.code].join(':')).join('|')
    if (doc === value && signature === lastMarks.current) return
    lastMarks.current = signature
    const ranges = diagnostics.map((diagnostic) =>
      diagnostic.start === diagnostic.end
        ? Decoration.widget({ widget: new MissingToken(), side: 1 }).range(diagnostic.start)
        : Decoration.mark({ class: 'invalid-token' }).range(diagnostic.start, diagnostic.end),
    )
    editor.dispatch({
      changes: doc === value ? undefined : { from: 0, to: doc.length, insert: value },
      effects: marks.current.reconfigure(EditorView.decorations.of(Decoration.set(ranges, true))),
      annotations: external.of(true),
    })
  }, [value, diagnostics])
  useLayoutEffect(() => {
    if (focusLine === undefined) return
    const el = view.current!
    const row = el.state.doc.line(Math.min(Math.max(1, focusLine), el.state.doc.lines))
    el.dispatch({ selection: {anchor:row.to} })
    el.focus()
  }, [focusLine])
  return <div ref={host} className="source-editor" />
}
