import { ui } from '../platform/messages'
import {
  Children,
  Fragment,
  isValidElement,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { createPortal, flushSync } from 'react-dom'

interface Choice {
  value: string
  label: string
  group?: string
  disabled: boolean
}
interface Props {
  children: ReactNode
  value?: string | number
  defaultValue?: string | number
  name?: string
  disabled?: boolean
  title?: string
  caption?: string
  preview?: (value: string) => ReactNode
  'aria-label'?: string
  onValueChange?: (value: string) => void
  /** Close the portal before a consumer captures the page. */
  onDismissedChange?: (value: string, trigger: HTMLButtonElement) => void
}
// JSX options are declarations only. The popup renders ARIA options in the theme portal.
function choices(children: ReactNode, group?: string): Choice[] {
  return Children.toArray(children).flatMap((node) => {
    if (
      !isValidElement<{ children: ReactNode; value?: string | number; label?: string; disabled?: boolean }>(
        node,
      )
    )
      return []
    const p = node.props
    if (node.type === Fragment || node.type === 'optgroup') return choices(p.children, p.label ?? group)
    if (node.type !== 'option') return []
    const label = Children.toArray(p.children).join('')
    return [{ value: String(p.value ?? label), label, group, disabled: !!p.disabled }]
  })
}
export function TacticalSelect(props: Props) {
  const items = choices(props.children),
    enabled = items.filter((o) => !o.disabled)
  const [local, setLocal] = useState(String(props.defaultValue ?? enabled[0]?.value ?? ''))
  const value = String(props.value ?? local),
    selected = items.find((o) => o.value === value)
  const [open, setOpen] = useState(false),
    [cursor, setCursor] = useState(value)
  const button = useRef<HTMLButtonElement>(null),
    popup = useRef<HTMLDivElement>(null)
  const rail = useRef<HTMLDivElement>(null),
    keyboard = useRef(false),
    search = useRef({ text: '', last: 0 })
  const id = useId(),
    optionId = (v: string) => id + '-' + v
  const host = button.current?.closest('main')
  function begin() {
    keyboard.current = true
    setCursor((selected && !selected.disabled ? selected : enabled[0])?.value ?? '')
    setOpen(true)
  }
  function commit(v: string) {
    if (!enabled.some((o) => o.value === v)) return
    const dismiss = () => {
      setLocal(v)
      setOpen(false)
    }
    if (props.onDismissedChange && button.current) {
      flushSync(dismiss)
      props.onDismissedChange(v, button.current)
    } else {
      dismiss()
      props.onValueChange?.(v)
    }
  }
  useLayoutEffect(() => {
    if (!open || !button.current || !popup.current) return
    const trigger = button.current,
      menu = popup.current
    const place = () => {
      const box = trigger.getBoundingClientRect(),
        gap = 5,
        margin = 8
      const railBounds = trigger.closest('aside')?.getBoundingClientRect()
      if (
        box.bottom < 0 ||
        box.top > innerHeight ||
        (railBounds && (box.bottom < railBounds.top || box.top > railBounds.bottom))
      ) {
        setOpen(false)
        return
      }
      menu.style.minWidth = Math.min(box.width, innerWidth - 2 * margin) + 'px'
      const below = innerHeight - box.bottom - margin - gap,
        above = box.top - margin - gap
      const cap = props.preview ? 520 : 370
      const up = below < Math.min(cap, menu.scrollHeight + 5) && above > below
      menu.dataset.side = up ? 'up' : 'down'
      menu.style.maxHeight = Math.max(30, Math.min(cap, up ? above : below)) + 'px'
      menu.style.left = Math.max(margin, Math.min(box.left, innerWidth - menu.offsetWidth - margin)) + 'px'
      menu.style.top = (up ? box.top - gap - menu.offsetHeight : box.bottom + gap) + 'px'
    }
    place()
    const outside = (e: PointerEvent) => {
      if (!e.composedPath().includes(menu) && !e.composedPath().includes(trigger)) setOpen(false)
    }
    const scroll = (e: Event) => {
      if (e.target !== menu && !(e.target instanceof Node && menu.contains(e.target))) place()
    }
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', scroll, true)
    return () => {
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', scroll, true)
    }
  }, [open])
  useLayoutEffect(() => {
    if (!open || !popup.current || !rail.current) return
    const row = document.getElementById(optionId(cursor))
    if (!row) return
    const slide = rail.current
    const update = () => {
      slide.style.transform = 'translate3d(' + row.offsetLeft + 'px,' + row.offsetTop + 'px,0)'
      slide.style.width = row.offsetWidth + 'px'
      slide.style.height = row.offsetHeight + 'px'
    }
    update()
    const resize = new ResizeObserver(update)
    resize.observe(row)
    if (keyboard.current) {
      const menu = popup.current,
        top = row.offsetTop,
        bottom = top + row.offsetHeight
      if (top < menu.scrollTop) menu.scrollTop = top
      else if (bottom > menu.scrollTop + menu.clientHeight) menu.scrollTop = bottom - menu.clientHeight
    }
    return () => resize.disconnect()
  }, [open, cursor, id])
  function key(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
    keyboard.current = true
    const at = enabled.findIndex((o) => o.value === cursor)
    if (e.key === 'Tab') {
      if (open) commit(cursor)
      return
    }
    if (e.key === 'Escape') {
      if (!open) return
      setOpen(false)
    } else if (e.key === 'Enter' || e.key === ' ') {
      if (open) commit(cursor)
      else begin()
    } else if (props.preview && open && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      const row = document.getElementById(optionId(cursor))!
      const direction = e.key === 'ArrowLeft' ? -1 : 1
      let nearest = Infinity
      for (const entry of enabled) {
        const next = document.getElementById(optionId(entry.value))!
        const gap = Math.abs(next.offsetTop - row.offsetTop)
        if (direction * (next.offsetLeft - row.offsetLeft) > 1 && gap < nearest) {
          nearest = gap
          setCursor(entry.value)
        }
      }
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
      if (!open) begin()
      if (open || e.key === 'Home' || e.key === 'End') {
        const i =
          e.key === 'Home' ? 0 : e.key === 'End' ? enabled.length - 1 : at + (e.key === 'ArrowDown' ? 1 : -1)
        setCursor(enabled[Math.max(0, Math.min(enabled.length - 1, i))]?.value ?? '')
      }
    } else if (e.key.length === 1) {
      const now = performance.now(),
        term = e.key.toLocaleLowerCase()
      const prefix =
        now - search.current.last > 650 || search.current.text === term ? term : search.current.text + term
      search.current = { text: prefix, last: now }
      const list = prefix.length === 1 ? [...enabled.slice(at + 1), ...enabled.slice(0, at + 1)] : enabled
      const hit = list.find((o) => o.label.toLocaleLowerCase().startsWith(prefix))
      if (!hit) return
      if (!open) begin()
      setCursor(hit.value)
    } else return
    e.preventDefault()
    e.stopPropagation()
  }
  const groups = [...new Set(items.map((o) => o.group))]
  function row(o: Choice) {
    return (
      <div
        key={o.value}
        id={optionId(o.value)}
        role="option"
        aria-selected={o.value === value}
        aria-disabled={o.disabled || undefined}
        data-value={o.value}
        data-active={o.value === cursor}
        onPointerMove={() => {
          if (!o.disabled) {
            keyboard.current = false
            setCursor(o.value)
          }
        }}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          if (!o.disabled) {
            button.current?.focus({ preventScroll: true })
            commit(o.value)
          }
        }}
      >
        {o.label}
      </div>
    )
  }
  const group = (g: string) => (
    <div key={g} role="group" aria-label={g}>
      <div className="menu-heading" aria-hidden="true">
        {g}
      </div>
      {items.filter((o) => o.group === g).map(row)}
    </div>
  )
  const named = groups.filter((g): g is string => g !== undefined)
  const split = Math.ceil(named.length / 2)
  return (
    <>
      <button
        type="button"
        ref={button}
        className="tactical-select"
        role="combobox"
        aria-haspopup="listbox"
        aria-label={props['aria-label']}
        aria-controls={open ? id : undefined}
        aria-expanded={open}
        aria-activedescendant={open ? optionId(cursor) : undefined}
        data-value={value}
        disabled={props.disabled}
        title={props.title ?? selected?.label}
        onKeyDown={key}
        onBlur={() => setOpen(false)}
        onClick={() => {
          button.current?.focus({ preventScroll: true })
          if (open) setOpen(false)
          else begin()
        }}
      >
        <span className="caption">{props.caption ?? selected?.label}</span>
      </button>
      {props.name && <input type="hidden" name={props.name} value={value} disabled={props.disabled} />}
      {open &&
        host &&
        createPortal(
          <div
            ref={popup}
            id={id}
            role="listbox"
            aria-label={ui('可选项')}
            className={'tactical-menu' + (props.preview ? ' preset-menu' : '')}
          >
            <div className="menu-body">
              <div ref={rail} className="menu-rail" aria-hidden="true" />
              {props.preview ? (
                <>
                  <div className="menu-column">{named.slice(0, split).map(group)}</div>
                  <div className="menu-column">{named.slice(split).map(group)}</div>
                </>
              ) : (
                groups.map((g) => (g === undefined ? items.filter((o) => !o.group).map(row) : group(g)))
              )}
            </div>
            {props.preview?.(cursor)}
          </div>,
          host,
        )}
    </>
  )
}
