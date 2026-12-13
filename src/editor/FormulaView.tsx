import { ui } from '../platform/messages'
import { useLayoutEffect, useRef, useState } from 'react'
import { MathfieldElement } from 'mathlive'

MathfieldElement.fontsDirectory = new URL('vendor/mathlive/', document.baseURI).href
MathfieldElement.soundsDirectory = null

interface Props {
  onResumed: () => void
  resume?: { text: string; stale: boolean }
  label: string
  latex?: string
  revision: number
  apply: (latex: string, revision: number) => boolean
}

export function FormulaView({ label, latex, revision, apply, resume, onResumed }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const field = useRef<MathfieldElement | null>(null)
  const suspendedCopy = useRef<string | undefined>(undefined)
  const [baseline, setBaseline] = useState<number | null>(null)
  useLayoutEffect(() => {
    const mathfield = new MathfieldElement()
    mathfield.mathVirtualKeyboardPolicy = 'manual'
    mathfield.addEventListener(
      'mount',
      () => {
        mathfield.menuItems = []
      },
      { once: true },
    )
    mathfield.readOnly = true
    host.current!.append(mathfield)
    field.current = mathfield
    // React Activity detaches layout effects when the cover is visible.
    // Preserve the uncommitted MathLive copy separately from the source.
    if (suspendedCopy.current !== undefined)
      mathfield.setValue(suspendedCopy.current, { silenceNotifications: true })
    return () => {
      suspendedCopy.current = mathfield.readOnly ? undefined : mathfield.value
      mathfield.remove()
      field.current = null
    }
  }, [])
  const accessibleName = label + ui(' 公式')
  useLayoutEffect(() => {
    field.current!.setAttribute('aria-label', accessibleName)
  }, [accessibleName])
  useLayoutEffect(() => {
    const mathfield = field.current!
    mathfield.readOnly = baseline === null
    if (baseline === null) mathfield.setValue(latex ?? '', { silenceNotifications: true })
    else mathfield.focus()
  }, [latex, baseline])
  // Fit the rendered math, not the length of its LaTeX source. Only the
  // read-only preview adapts. Observe the equation's outer width so changes
  // to the preview itself cannot trigger a layout feedback loop.
  useLayoutEffect(() => {
    const element = field.current!
    const row = host.current!.closest<HTMLElement>('.formula')!
    const section = row.closest('section')!
    if (baseline !== null || !latex) return
    let width = -1,
      job = 0
    function fit() {
      const content = element.shadowRoot?.querySelector<HTMLElement>('[part=content]')
      if (!content || !content.clientWidth) return
      delete row.dataset.fit
      // Reclaim the label gutter and compact the pencil first. Reserve a
      // smaller type size for the few previews that still need extra space.
      if (content.scrollWidth > content.clientWidth + 1) {
        row.dataset.fit = 'wide'
        if (content.scrollWidth > content.clientWidth + 1) row.dataset.fit = 'compact'
        if (content.scrollWidth > content.clientWidth + 1) row.dataset.fit = 'scroll'
      }
    }
    function schedule() {
      cancelAnimationFrame(job)
      job = requestAnimationFrame(fit)
    }
    const observer = new ResizeObserver(([entry]) => {
      if (width !== entry.contentRect.width) {
        width = entry.contentRect.width
        schedule()
      }
    })
    observer.observe(section)
    element.addEventListener('mount', schedule)
    document.fonts.addEventListener('loadingdone', schedule)
    schedule()
    return () => {
      cancelAnimationFrame(job)
      observer.disconnect()
      document.fonts.removeEventListener('loadingdone', schedule)
      element.removeEventListener('mount', schedule)
      delete row.dataset.fit
    }
  }, [latex, baseline, accessibleName])
  const consumed = useRef<typeof resume>(undefined)
  useLayoutEffect(() => {
    if (!resume || consumed.current === resume) return
    consumed.current = resume
    setBaseline(resume.stale ? -1 : revision)
    field.current!.setValue(resume.text, { silenceNotifications: true })
    onResumed()
  }, [resume, revision, onResumed])
  const stale = baseline !== null && baseline !== revision
  return (
    <div className="formula" data-editing={baseline !== null} data-stale-copy={stale}>
      <div className="formula-label">
        <span className="sr-only">{ui('公式预览')}</span>
        {baseline === null ? (
          <button
            disabled={!latex}
            aria-label={ui('编辑公式')}
            title={ui('编辑公式')}
            onClick={() => setBaseline(revision)}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="m10 4 2-2 2 2-2 2m-2-2L3 11l-1 3 3-1 7-7z" />
            </svg>
            <span>{ui('编辑公式')}</span>
          </button>
        ) : (
          <>
            <button
              disabled={stale}
              onClick={() => {
                if (apply(field.current!.value, baseline)) setBaseline(null)
              }}
            >
              {ui('应用')}
            </button>
            <button onClick={() => setBaseline(null)}>{ui('取消')}</button>
          </>
        )}
      </div>
      <div ref={host} className="math-slot" title={baseline === null ? latex : undefined} />
      {stale && <small role="status">{ui('源码已变更。取消后可重新载入当前公式。')}</small>}
    </div>
  )
}
