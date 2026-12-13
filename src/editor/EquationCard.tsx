// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { convertLatexToMarkup } from 'mathlive'
import { useLayoutEffect, useMemo, useRef } from 'react'
import { ui } from '../platform/messages'

export interface Equation {
  line: number
  name: string
  latex: string
  display: string
}

export function SourceButton({ open }: { open: () => void }) {
  return (
    <button
      type="button"
      data-open-source
      className="equation-action"
      title={ui('编辑源码')}
      aria-label={ui('编辑源码')}
      onClick={open}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 18 16"
        width="16"
        height="15"
        stroke="currentColor"
        fill="none"
        strokeWidth="1.45"
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <path d="m5 4-3.5 4L5 12m8-8 3.5 4-3.5 4m-3-10L8 14" />
      </svg>
    </button>
  )
}

export function EquationCard({
  equation,
  title,
  edit,
  source,
  remove,
  paste,
  busy,
}: {
  equation: Equation
  title: string
  edit: () => void
  source?: () => void
  remove?: () => void
  paste: (text: string) => void
  busy?: boolean
}) {
  const { line, name, display } = equation
  // Only the AST serializer can supply display. User TeX never enters HTML.
  const markup = useMemo(() => convertLatexToMarkup(display, { defaultMode: 'math' }), [display])
  const host = useRef<HTMLDivElement>(null)
  const tap = useRef<{ x: number; y: number } | null>(null)
  useLayoutEffect(() => {
    const body = host.current!
    const ink = body.firstElementChild as HTMLElement
    const card = body.closest<HTMLElement>('.eq-card')!
    function fit() {
      // Keep a readable floor and move the label above a wide formula before
      // resorting to horizontal scrolling. Observe the card, not its children.
      delete card.dataset.stacked
      ink.style.removeProperty('font-size')
      let available = body.clientWidth - 5
      const actual = ink.getBoundingClientRect().width
      const size = parseFloat(getComputedStyle(ink).fontSize)
      if (available > 0 && actual * 15 > available * size) {
        card.dataset.stacked = 'true'
        available = body.clientWidth - 5
      }
      if (available > 0 && actual > available)
        ink.style.fontSize = Math.max(15, (size * available) / actual) + 'px'
      body.dataset.scroll = String(body.scrollWidth > body.clientWidth + 1)
    }
    let last = 0
    const ro = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width !== last) {
        last = entry.contentRect.width
        fit()
      }
    })
    ro.observe(card)
    document.fonts.addEventListener('loadingdone', fit)
    fit()
    return () => {
      ro.disconnect()
      document.fonts.removeEventListener('loadingdone', fit)
    }
  }, [display, name])
  return (
    <div className="eq-card" data-line={line} data-name={name} inert={busy}>
      <div
        className="eq-read"
        role="button"
        tabIndex={0}
        aria-label={name + ui(' 公式')}
        aria-description={title + ' · ' + ui('双击编辑') + ' · ' + display}
        title={title + ' · ' + ui('双击编辑')}
        onDoubleClick={edit}
        onClick={(e) => {
          if (!e.detail) edit()
        }}
        onPointerDown={(e) => {
          tap.current = e.pointerType === 'touch' ? { x: e.clientX, y: e.clientY } : null
        }}
        onPointerUp={(e) => {
          const start = tap.current
          tap.current = null
          if (start && Math.hypot(start.x - e.clientX, start.y - e.clientY) < 6) edit()
        }}
        onPaste={(e) => {
          const text = e.clipboardData.getData('text/plain')
          if (text) {
            e.preventDefault()
            paste(text)
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            e.stopPropagation()
            edit()
          }
        }}
      >
        <span className="math-letter" data-long={name.length > 1}>
          {name}
        </span>
        <span className="math-equals">=</span>
        <div className="eq-body" ref={host}>
          <span
            className="eq-math"
            data-latex={display}
            aria-hidden="true"
            dangerouslySetInnerHTML={{ __html: markup }}
          />
        </div>
      </div>
      <div className="equation-actions">
        <button
          type="button"
          className="equation-action"
          aria-label={ui('编辑公式')}
          title={ui('编辑公式')}
          onClick={edit}
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.45"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m10 4 2-2 2 2-2 2m-2-2L3 11l-1 3 3-1 7-7z" />
          </svg>
        </button>
        {source && <SourceButton open={source} />}
        {remove && (
          <button
            type="button"
            className="equation-action danger-action"
            title={ui('删除定义 ') + name}
            aria-label={ui('删除定义 ') + name}
            onClick={remove}
          >
            <svg
              viewBox="0 0 16 16"
              width="14"
              height="14"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.45"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M2 4h12m-8 0V2h4v2M4 4l.8 10h6.4L12 4M7 7v4m2-4v4" />
            </svg>
          </button>
        )}
      </div>
    </div>
  )
}
