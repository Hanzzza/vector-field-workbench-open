// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { Glyph } from '../editor/Glyph'
import { legalURL } from '../platform/distribution'
import { useLanguage } from '../platform/locale'
import { ui } from '../platform/messages'
import { useEffect, useEffectEvent, useRef, useState } from 'react'

function quiet(el: HTMLElement) {
  return !!el.closest('main[data-theme=paper]') || matchMedia('(prefers-reduced-motion: reduce)').matches
}

// One listener also covers controls mounted through portals. Keep native
// details, keyboard activation, find-in-page and summary semantics. Measure
// both intrinsic heights synchronously so a rapid reversal starts where the
// previous animation was interrupted, even for a nested disclosure.
function disclosures(rail: HTMLElement) {
  const motions = new Map<HTMLDetailsElement, Animation>()
  function toggle(e: MouseEvent) {
    if (e.defaultPrevented || !(e.target instanceof Element) || e.target.closest('a,button,input')) return
    const heading = e.target.closest('summary')
    const panel = heading?.parentElement
    if (!(panel instanceof HTMLDetailsElement) || quiet(rail)) return
    e.preventDefault()
    const open = !panel.open || panel.dataset.slide === 'close'
    const from = panel.getBoundingClientRect().height
    motions.get(panel)?.cancel()
    panel.open = open
    const to = panel.getBoundingClientRect().height
    panel.open = true
    panel.dataset.slide = open ? 'open' : 'close'
    const motion = panel.animate([{ height: from + 'px' }, { height: to + 'px' }], {
      duration: 180,
      easing: 'cubic-bezier(.22,1,.36,1)',
    })
    motions.set(panel, motion)
    // An open drawer at the bottom edge should reveal the fields it contains.
    // Do not hide its own summary under the fixed section navigation.
    if (open && getComputedStyle(rail).overflowY !== 'visible') {
      const { bottom } = rail.getBoundingClientRect()
      const y = panel.getBoundingClientRect().top
      const upper = rail.querySelector('nav')!.getBoundingClientRect().bottom
      const delta = Math.min(y - upper, y + to - bottom + 12)
      if (delta > 4) rail.scrollBy({ top: delta, behavior: 'smooth' })
    }
    motion.onfinish = () => {
      if (motions.get(panel) !== motion) return
      motions.delete(panel)
      delete panel.dataset.slide
      panel.open = open
    }
  }
  rail.addEventListener('click', toggle)
  return () => {
    rail.removeEventListener('click', toggle)
    for (const [panel, motion] of motions) {
      motion.cancel()
      panel.open = panel.dataset.slide === 'open'
      delete panel.dataset.slide
    }
  }
}

export type RailMode = 'collapsed' | 'standard' | 'focus'
export function RailNavigation({ mode, change }: { mode: RailMode; change: (mode: RailMode) => void }) {
  const nav = useRef<HTMLElement>(null)
  const [section, setSection] = useState(0)
  const navigating = useRef(0)
  function jump(index: number) {
    const rail = nav.current?.closest('aside')
    const target = document.getElementById('rail-' + index)
    if (!nav.current || !rail || !target) return
    if (getComputedStyle(rail).overflowY === 'visible') {
      target.scrollIntoView({ block: 'start', behavior: quiet(rail) ? 'instant' : 'smooth' })
      return
    }
    cancelAnimationFrame(navigating.current)
    setSection(index)
    const from = rail.scrollTop
    const y = from + target.getBoundingClientRect().top - nav.current.getBoundingClientRect().bottom
    const to = Math.max(0, Math.min(y, rail.scrollHeight - rail.clientHeight))
    if (quiet(rail) || Math.abs(to - from) < 1) {
      navigating.current = 0
      rail.scrollTop = to
      return
    }
    const begin = performance.now()
    let previous = from
    function advance(now: number) {
      if (!rail || Math.abs(rail.scrollTop - previous) > 1) {
        navigating.current = 0
        rail?.dispatchEvent(new Event('scroll'))
        return
      }
      const phase = Math.min(1, Math.max(0, (now - begin) / 230))
      rail.scrollTop = from + (to - from) * (1 - (1 - phase) ** 4)
      previous = rail.scrollTop
      navigating.current = phase < 1 ? requestAnimationFrame(advance) : 0
    }
    navigating.current = requestAnimationFrame(advance)
  }
  useEffect(() => {
    const rail = nav.current?.closest('aside')
    if (!rail || !nav.current) return
    const dispose = disclosures(rail)
    const groups = Array.from(rail.querySelectorAll<HTMLElement>('.rail-group'))
    function update() {
      if (!rail || !nav.current || !rail.clientHeight || navigating.current) return
      const top = nav.current.getBoundingClientRect().bottom + 16
      const last = groups.filter((g) => g.getBoundingClientRect().top <= top).length - 1
      const bottom = rail.scrollTop + rail.clientHeight >= rail.scrollHeight - 2
      setSection(bottom ? groups.length - 1 : Math.max(0, last))
    }
    update()
    const observer = new ResizeObserver(update)
    groups.forEach((g) => observer.observe(g))
    rail.addEventListener('scroll', update, { passive: true })
    return () => {
      rail.removeEventListener('scroll', update)
      observer.disconnect()
      cancelAnimationFrame(navigating.current)
      dispose()
    }
  }, [])
  return (
    <nav className="rail-nav" ref={nav} aria-label={ui('控制栏分区')}>
      <div className="rail-tabs" data-section={section}>
        {[ui('表达式'), ui('显示'), ui('分析')].map((title, i) => (
          <button key={title} aria-current={section === i ? 'location' : undefined} onClick={() => jump(i)}>
            {title}
          </button>
        ))}
      </div>
      {mode === 'focus' && <small className="rail-focus-label">{ui('专注输入')}</small>}
      <div className="rail-stepper">
        <button
          type="button"
          aria-label={mode === 'focus' ? ui('退出专注输入') : ui('收起控制栏')}
          title={mode === 'focus' ? ui('退出专注输入') : ui('收起控制栏')}
          onClick={() => change(mode === 'focus' ? 'standard' : 'collapsed')}
        >
          <Glyph name="left" size={13}/>
        </button>
        <span className="rail-dots" aria-hidden="true">
          {(['collapsed', 'standard', 'focus'] as const).map((v) => (
            <i key={v} data-on={mode === v} />
          ))}
        </span>
        <button
          type="button"
          aria-label={ui('进入专注输入')}
          title={mode === 'focus' ? ui('已在专注输入模式') : ui('进入专注输入')}
          disabled={mode === 'focus'}
          onClick={() => change('focus')}
        >
          <Glyph name="right" size={13}/>
        </button>
      </div>
    </nav>
  )
}

export function useWorkbenchKeys(help: boolean, setHelp: (open: boolean) => void, playback: () => boolean) {
  const key = useEffectEvent((e: KeyboardEvent) => {
    if (e.isComposing || e.defaultPrevented || e.altKey || e.metaKey || e.ctrlKey || e.repeat) return
    const path = e.composedPath().filter((n): n is HTMLElement => n instanceof HTMLElement)
    if (
      path.some(
        (n) =>
          n.matches(
            'input, textarea, [role="combobox"], [role="listbox"], math-field, .cm-editor, dialog[open]',
          ) || n.isContentEditable,
      )
    )
      return
    if (e.key === 'Escape' && document.querySelector('.formula-sheet:popover-open')) return
    const shortcuts = e.key === '?' || e.key === '/'
    if (document.querySelector('dialog[open]') || (shortcuts && document.querySelector('main[data-presenting]'))) return
    if (shortcuts) setHelp(!help)
    else if (e.key === 'Escape') {
      setHelp(false)
      window.dispatchEvent(new Event('vf-close'))
    } else if (e.key.toLowerCase() === 'r') window.dispatchEvent(new Event('vf-reset'))
    else if (e.key === ' ') {
      if (help || path.some((n) => n.matches('button, a, summary')) || !playback()) return
    } else return
    e.preventDefault()
  })
  useEffect(() => {
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
}

export function useViewCommands(reset: () => void, close: () => void) {
  const resetView = useEffectEvent(reset)
  const exitSeed = useEffectEvent(close)
  useEffect(() => {
    window.addEventListener('vf-reset', resetView)
    window.addEventListener('vf-close', exitSeed)
    return () => {
      window.removeEventListener('vf-reset', resetView)
      window.removeEventListener('vf-close', exitSeed)
    }
  }, [])
}

export function ShortcutCard({ open, toggle }: { open: boolean; toggle: () => void }) {
  const zh = useLanguage() === 'zh'
  return (
    <div className="help-control">
      <button
        aria-label={ui('快捷键帮助')}
        aria-expanded={open}
        aria-controls="shortcuts"
        title={ui('快捷键 (/)')} aria-keyshortcuts="/ ?"
        onClick={toggle}
      >
        <Glyph name="help" size={18}/>
      </button>
      {open && (
        <div className="shortcut-card" role="dialog" aria-label={ui('快捷键速查')} id="shortcuts">
          <header>
            <h2>{ui('快捷键速查')}</h2>
            <button aria-label={ui('关闭快捷键')} onClick={toggle}>
              <Glyph name="close"/>
            </button>
          </header>
          <dl>
            {[
              ['R', ui('重置当前视角')],
              ['Space', ui('播放或暂停光迹、粒子或时间轴')],
              ['Esc', ui('结束放种，关闭浮层')],
              ['/   ?', ui('打开或收起快捷键')],
            ].map(([key, act]) => (
              <div key={key}>
                <dt>
                  <kbd>{key}</kbd>
                </dt>
                <dd>{act}</dd>
              </div>
            ))}
          </dl>
          <p>{ui('二维 · 拖动平移，滚轮以指针为中心缩放，双击复位。单击可锁定探针。')}</p>
          <p>{ui('三维 · 拖动旋转，右键平移，滚轮缩放。单击箭头或切片查询坐标。')}</p>
          <small>{ui('编辑公式或输入数值时，按键留给输入框。')}</small>
          <a className="source-link" href={legalURL} target="_blank" rel="noopener noreferrer">
            {zh ? '源码与许可' : 'Source & license'} · GPLv3 <Glyph name="out" size={13}/>
          </a>
        </div>
      )}
    </div>
  )
}
