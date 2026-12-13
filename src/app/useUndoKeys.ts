import { useEffect } from 'react'
import type { DocumentHistory } from './history'
export function useUndoKeys(history: DocumentHistory) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if(document.querySelector('dialog[open]'))return
      if ((!event.metaKey && !event.ctrlKey) || event.altKey || event.isComposing) return
      if (
        event
          .composedPath()
          .some(
            (target) =>
              target instanceof HTMLInputElement ||
              target instanceof HTMLTextAreaElement ||
              (target instanceof HTMLElement &&
                target.localName === 'math-field' &&
                (target as HTMLElement & { readOnly: boolean }).readOnly === false),
          )
      )
        return
      const key = event.key.toLowerCase()
      if (key !== 'z' && !(event.ctrlKey && key === 'y')) return
      event.preventDefault()
      event.stopPropagation()
      if (key === 'y' || event.shiftKey) history.redo()
      else history.undo()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [history])
}
