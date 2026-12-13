// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { Glyph } from '../editor/Glyph'
import { ui } from '../platform/messages'
import { useLanguage } from '../platform/locale'
import { memo, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { convertLatexToMarkup } from 'mathlive'
import type { FieldDocument, Node } from '../contracts'
import { analyze } from '../math/binding/document'
import { toLatex } from '../math/language/latex'
import { toText } from '../math/language/text'

// The display renderer receives only bound AST nodes. Keep multi-letter
// identifiers together, including literal underscores, without changing the
// round-trip LaTeX used for editing and file exchange.
const symbol = (s: string) => (s.length > 1 ? '\\mathrm{' + s.replaceAll('_', '\\_') + '}' : s)
function labels(node: Node): Node {
  if (node.kind === 'symbol') return { ...node, name: symbol(node.name) }
  if (node.kind === 'binary') return { ...node, left: labels(node.left), right: labels(node.right) }
  if (node.kind === 'negate' || node.kind === 'call') return { ...node, child: labels(node.child) }
  return node
}
export const notation = (node: Node) => toLatex(labels(node))
export function committedFormula(doc: FieldDocument) {
  const a = analyze(doc)
  const latex = a.potential
    ? '\\mathbf{F}=\\nabla\\Phi,\\quad\\Phi=' + notation(a.potential)
    : '\\mathbf{F}=\\left(' + a.components.map(notation).join(',\\,') + '\\right)'
  const plain = a.potential
    ? 'F = ∇Φ，Φ = ' + doc.potential.text
    : doc.mode === 'vector'
      ? doc.vector.text
      : 'F = (' + [doc.P.text, doc.Q.text, ...(a.dimension === 3 ? [doc.R.text || '0'] : [])].join(', ') + ')'
  const definitions = a.allDefinitions
    .slice()
    .sort((x, y) => x.line - y.line)
    .map(({ name, node }) => ({
      name,
      latex: symbol(name) + '=' + notation(node),
      plain: name + ' = ' + toText(node),
    }))
  return { latex, plain, definitions }
}

const Typeset = memo(function Typeset({ latex, full = false }: { latex: string; full?: boolean }) {
  const markup = convertLatexToMarkup(latex, { defaultMode: full ? 'math' : 'inline-math' })
  return (
    <span
      className="stage-math"
      aria-hidden="true"
      data-latex={latex}
      dangerouslySetInnerHTML={{ __html: markup }}
    />
  )
})

// Document identity changes with a committed edit. An in-flight sample,
// playback frame, orbit or slider value never enters this component.
export const StageFormula = memo(function StageFormula({ document: doc }: { document: FieldDocument }) {
  const { latex, plain, definitions } = useMemo(() => committedFormula(doc), [doc])
  // This component is memoized on the math document. Language changes must
  // remeasure the definitions badge without recomputing or re-typesetting TeX.
  const language = useLanguage()
  const countLabel = language === 'en' && definitions.length === 1 ? 'definition' : ui('定义')
  const id = useId()
  const rail = useRef<HTMLElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState(false)
  useLayoutEffect(() => {
    const el = rail.current!,
      math = el.querySelector<HTMLElement>('.stage-math')!
    const box = sheet.current!
    el.scrollLeft = 0
    box.hidePopover()
    // Measure the actual TeX boxes, including stacked fractions and radicals.
    // The rail always occupies the same height. The full-size view scrolls.
    math.style.removeProperty('font-size')
    const size = parseFloat(getComputedStyle(math).fontSize)
    const height = math.getBoundingClientRect().height
    el.dataset.compact = String(height > 36)
    if (height > 36) math.style.fontSize = (size * 36) / height + 'px'
    function edges() {
      const tail = el.scrollWidth - el.clientWidth - el.scrollLeft > 1
      const head = el.scrollLeft > 1
      const value = head ? (tail ? 'both' : 'head') : tail ? 'tail' : 'none'
      if (el.dataset.fade !== value) el.dataset.fade = value
    }
    function position() {
      const r = el.getBoundingClientRect()
      const w = Math.min(innerWidth - 24, Math.max(400, Math.min(690, r.width + 100)))
      box.style.width = w + 'px'
      box.style.left = Math.max(12, Math.min(innerWidth - w - 12, r.left - 10)) + 'px'
      box.style.top = Math.max(12, Math.min(innerHeight - 175, r.bottom + 5)) + 'px'
    }
    const observe = new ResizeObserver(() => {
      edges()
      if (box.matches(':popover-open')) position()
    })
    observe.observe(el)
    observe.observe(math)
    const placeOnOpen = () => {
      if (!box.matches(':popover-open')) position()
    }
    const onToggle = () => setExpanded(box.matches(':popover-open'))
    box.addEventListener('beforetoggle', placeOnOpen)
    box.addEventListener('toggle', onToggle)
    el.addEventListener('scroll', edges)
    window.addEventListener('resize', position)
    edges()
    return () => {
      observe.disconnect()
      box.removeEventListener('beforetoggle', placeOnOpen)
      box.removeEventListener('toggle', onToggle)
      el.removeEventListener('scroll', edges)
      window.removeEventListener('resize', position)
    }
  }, [latex, definitions, language])
  return (
    <div className="stage-formula">
      <code
        ref={rail}
        className="equation-rail"
        tabIndex={0}
        role="math"
        aria-label={plain}
        onWheel={(e) => {
          const el = e.currentTarget
          if (el.scrollWidth > el.clientWidth && !e.deltaX && !e.ctrlKey) el.scrollLeft += e.deltaY
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          // WebKit can retain a contenteditable selection even while the rail has focus.
          // Consume Enter here so it cannot also insert a line break into the source.
          e.preventDefault()
          sheet.current?.togglePopover()
        }}
      >
        <span className="sr-only">{plain}</span>
        <Typeset latex={latex} />
      </code>
      <button
        className="definition-count"
        type="button"
        popoverTarget={id}
        title={ui('查看完整公式与定义')}
        aria-label={
          definitions.length ? [definitions.length, ui('个') + countLabel].join(' ') : ui('查看完整公式')
        }
      >
        {definitions.length > 0 && (
          <span>
            {definitions.length} <span className="measure-word">{ui('个')}</span>
            <span className="definition-unit">{countLabel}</span>
          </span>
        )}
        <svg
          aria-hidden="true"
          viewBox="0 0 12 12"
          width="12"
          height="12"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
        >
          <path d={definitions.length ? 'M2 4l4 4 4-4' : 'M1 5V1h4m2 0h4v4M1 7v4h4m2 0h4V7'} />
        </svg>
      </button>
      <div
        ref={sheet}
        id={id}
        className="formula-sheet"
        popover="auto"
        role="region"
        aria-label={ui('完整公式与定义')}
      >
        <header>
          <strong>{ui('场方程')}</strong>
          <button type="button" popoverTarget={id} popoverTargetAction="hide" aria-label={ui('收起完整公式')}>
            <Glyph name="close"/>
          </button>
        </header>
        {expanded && (
          <>
            <div className="math-row" tabIndex={0} role="math" aria-label={plain}>
              <Typeset latex={latex} full />
            </div>
            {definitions.length > 0 && <h3>{ui('中间变量')}</h3>}
            {definitions.map((d) => (
              <div key={d.name} className="math-row" tabIndex={0} role="math" aria-label={d.plain}>
                <Typeset latex={d.latex} full />
              </div>
            ))}
          </>
        )}
      </div>
    </div>
  )
})
