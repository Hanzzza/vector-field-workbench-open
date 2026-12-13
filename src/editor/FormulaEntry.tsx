// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { MathfieldElement } from 'mathlive'
import { useLayoutEffect, useRef, useState } from 'react'
import { ui } from '../platform/messages'
import { portable } from '../platform/distribution'

MathfieldElement.fontsDirectory = portable ? null : new URL('vendor/mathlive/', document.baseURI).href
MathfieldElement.soundsDirectory = null

export interface WorkingCopy {
  version: number
  line: number
  name?: string
  latex: string
  restored?: boolean
}

// Use the element's delegated DOM focus immediately. MathLive's programmatic
// focus alone schedules its keyboard target later and can miss the first key.
function focusMath(math: MathfieldElement) {
  HTMLElement.prototype.focus.call(math, { preventScroll: true })
  if (document.activeElement !== math) math.focus()
}

const shortcuts = [
  ['分式', 'a⁄b', '\\frac{#@}{#?}'],
  ['平方根', '√x', '\\sqrt{#@}'],
  ['幂次', 'xⁿ', '#@^{#?}'],
  ['乘号', '·', '\\cdot '],
  ['圆周率', 'π', '\\pi '],
  ['绝对值', '|x|', '\\left|#@\\right|'],
] as const

interface Props {
  copy: WorkingCopy
  revision: number
  label: string
  validateName: (name: string) => Parameters<typeof ui>[0] | undefined
  cancel: () => void
  commit: (name: string, value: string | undefined, code: boolean) => void
  pasteSource: (text: string, name: string) => void
}

export function FormulaEntry({ copy, revision, label, validateName, cancel, commit, pasteSource }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const field = useRef<MathfieldElement | null>(null)
  const initial = useRef<string | undefined>(undefined)
  const suspended = useRef<string | undefined>(undefined)
  const [name, setName] = useState(copy.name ?? '')
  const [nameError, setNameError] = useState<Parameters<typeof ui>[0]>()
  const nameField = useRef<HTMLInputElement>(null)
  const stale = copy.version !== revision
  const definition = copy.name !== undefined
  const accessibleName = (definition && name ? name : label) + ui(' 公式')

  useLayoutEffect(() => {
    const math = new MathfieldElement()
    math.mathVirtualKeyboardPolicy = 'manual'
    math.addEventListener(
      'mount',
      () => {
        math.menuItems = []
      },
      { once: true },
    )
    host.current!.append(math)
    field.current = math
    math.setValue(suspended.current ?? copy.latex, { silenceNotifications: true })
    // MathLive normalizes TeX when parsing it. Preserve the exact original
    // source if the user only changed the name or looked at the editor.
    if (!copy.restored) initial.current ??= math.value
    if (definition && !copy.name) nameField.current?.focus({ preventScroll: true })
    else focusMath(math)
    // Fit real glyphs once on entry and after a resize. Keep a stable font
    // while typing and let MathLive scroll very long formulas to the caret.
    let lastWidth = 0
    let frame = 0
    function fit() {
      const content = math.shadowRoot?.querySelector<HTMLElement>('[part=content]')
      if (!content?.clientWidth) return
      math.style.removeProperty('font-size')
      const width = content.clientWidth
      if (content.scrollWidth > width) {
        const normal = parseFloat(getComputedStyle(math).fontSize)
        math.style.fontSize = Math.max(15, (normal * (width - 5)) / content.scrollWidth) + 'px'
        if (content.scrollWidth <= width + 1) content.scrollLeft = 0
      }
    }
    function schedule() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(fit)
    }
    const ro = new ResizeObserver(([{ contentRect }]) => {
      if (lastWidth !== contentRect.width) {
        lastWidth = contentRect.width
        schedule()
      }
    })
    ro.observe(host.current!)
    document.fonts.addEventListener('loadingdone', schedule)
    schedule()
    return () => {
      cancelAnimationFrame(frame)
      ro.disconnect()
      document.fonts.removeEventListener('loadingdone', schedule)
      // React Activity suspends the workbench when opening the guide.
      suspended.current = math.value
      // WebKit can detach a focused custom element without blurring it.
      // Release MathLive's active field before its model is disposed.
      math.blur()
      math.remove()
      field.current = null
    }
  }, [copy, definition])
  useLayoutEffect(() => {
    field.current!.setAttribute('aria-label', accessibleName)
  }, [accessibleName])

  function submit(code: boolean) {
    if (stale) return
    const value = field.current!.value
    if (definition) {
      if (copy.line === -1 && !name && !value && code) return commit('', undefined, true)
      const issue = validateName(name)
      if (issue) {
        setNameError(issue)
        nameField.current?.focus()
        nameField.current?.select()
        return
      }
    }
    commit(name.trim(), initial.current === value && copy.line !== -1 ? undefined : value, code)
  }
  return (
    <div
      className="formula equation-entry"
      data-editing="true"
      data-stale-copy={stale}
      data-line={copy.line}
      onKeyDownCapture={(e) => {
        if (e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
        if (e.key === 'Escape') {
          if (window.mathVirtualKeyboard?.visible) return
          e.stopPropagation()
          e.preventDefault()
          cancel()
        }
        if (e.key !== 'Enter' || e.target instanceof HTMLButtonElement) return
        e.preventDefault()
        e.stopPropagation()
        if (e.target === nameField.current) focusMath(field.current!)
        else submit(false)
      }}
    >
      <div className="editor-tools">
        <div className="edit-tabs">
          <span aria-current="true">{ui('公式')}</span>
          <button type="button" data-open-source disabled={stale} onClick={() => submit(true)}>
            {ui('源码')}
          </button>
        </div>
        <button type="button" className="editor-cancel" onClick={cancel}>
          {ui('取消')}
        </button>
        <button type="button" className="editor-apply" disabled={stale} onClick={() => submit(false)}>
          {ui('应用')}
        </button>
      </div>
      <div className="math-workspace">
        {definition ? (
          <input
            className="definition-name"
            type="text"
            autoCapitalize="off"
            autoComplete="off"
            aria-label={ui('变量名')}
            placeholder={ui('名称')}
            spellCheck={false}
            ref={nameField}
            style={{ width: name ? Math.min(90, Math.max(30, name.length * 9 + 16)) : 64 }}
            aria-invalid={!!nameError}
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              setNameError(undefined)
            }}
          />
        ) : (
          <b className="math-letter">{label}</b>
        )}
        <span className="math-equals">=</span>
        <div
          ref={host}
          className="math-slot"
          onPasteCapture={(e) => {
            if (stale) return
            const text = e.clipboardData.getData('text/plain')
            // Never let a visual parser silently balance malformed input.
            // Preserve the clipboard verbatim for diagnostics and undo.
            let level = 0
            const broken =
              [...text].some((c) => {
                if (c === '{') level++
                if (c === '}') level--
                return level < 0
              }) || level > 0
            if (!broken && !text.includes('\n')) return
            e.preventDefault()
            e.stopPropagation()
            pasteSource(text, name)
          }}
        />
      </div>
      <div className="math-palette" role="group" aria-label={ui('公式工具')}>
        {shortcuts.map(([title, symbol, latex]) => (
          <button
            type="button"
            key={title}
            aria-label={ui(title)}
            title={ui(title)}
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => {
              const math = field.current!
              focusMath(math)
              math.insert(latex, { format: 'latex', selectionMode: 'placeholder' })
            }}
          >
            {symbol}
          </button>
        ))}
        <button
          type="button"
          aria-label={ui('数学键盘')}
          title={ui('数学键盘')}
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => {
            const math = field.current!
            math.focus()
            math.executeCommand('toggleVirtualKeyboard')
          }}
        >
          <svg
            viewBox="0 0 18 14"
            width="18"
            height="14"
            fill="none"
            stroke="currentColor"
            aria-hidden="true"
          >
            <rect x="1" y="1.5" width="16" height="11" rx="1" />
            <path d="M3 4.5h1.5m2 0H8m2 0h1.5m2 0H15M3 7h1.5m2 0H8m2 0h1.5m2 0H15M5 9.5h8" />
          </svg>
        </button>
      </div>
      {nameError && <small role="alert">{ui(nameError)}</small>}
      {stale && <small role="status">{ui('源码已变更。取消后可重新载入当前公式。')}</small>}
    </div>
  )
}
