// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { useLayoutEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import type { PlotStyle } from '../contracts'
import { WAVE_DURATION, waveTracks } from '../render/theme-wave'
import type { DocumentHistory } from './history'
import './theme-wave.css'

type Theme = PlotStyle['theme']

export function useThemeSwitch(history: DocumentHistory) {
  const active = useRef<(() => void) | null>(null)
  useLayoutEffect(() => () => active.current?.(), [])
  return (value: string, trigger: HTMLButtonElement) => {
    active.current?.()
    const theme = value as Theme
    if (history.snapshot().settings.style.theme === theme) return
    const commit = () => {
      // Both drawing panels paint in layout effects, before the browser takes the new snapshot.
      flushSync(() => history.configure({ style: { ...history.snapshot().settings.style, theme } }))
    }
    const quiet = matchMedia('(prefers-reduced-motion: reduce)')
    if (
      quiet.matches ||
      document.hidden ||
      typeof document.startViewTransition !== 'function' ||
      typeof KeyframeEffect === 'undefined' ||
      !('pseudoElement' in KeyframeEffect.prototype) ||
      !CSS.supports('clip-path', 'polygon(evenodd, 0 0, 1px 1px, 0 0)')
    )
      return commit()

    const root = document.documentElement
    const box = trigger.getBoundingClientRect()
    const ox = box.left + box.width / 2,
      oy = box.top + box.height / 2
    const layer = document.createElement('div')
    layer.className = 'vf-wave-crest'
    layer.setAttribute('aria-hidden', 'true')
    const events = new AbortController()
    const options = { signal: events.signal, capture: true }
    const animations: Animation[] = []
    let transition: ViewTransition | undefined
    let applied = false
    function apply() {
      if (applied || active.current !== interrupt) return
      applied = true
      commit()
    }
    function clean() {
      if (active.current !== interrupt) return
      active.current = null
      events.abort()
      for (const animation of animations) animation.cancel()
      layer.remove()
      delete root.dataset.themeWave
    }
    function interrupt() {
      if (active.current !== interrupt) return
      transition?.skipTransition()
      apply()
      clean()
    }
    active.current = interrupt
    root.dataset.themeWave = theme
    try {
      transition = document.startViewTransition(() => {
        if (active.current !== interrupt) return
        document.body.append(layer)
        apply()
      })
    } catch {
      interrupt()
      return
    }

    // During a root snapshot both engines may retarget pointer input to <html>.
    // A real second press on the trigger must open its menu on that very press.
    window.addEventListener(
      'pointerdown',
      (e) => {
        // The toolbar may reflow between taps. The wave origin is frozen, the
        // control's hit box is not. Only proxy snapshot hits, never real clicks.
        const bounds = trigger.getBoundingClientRect()
        const reopen =
          (e.target === root || e.target === document.body || e.target === layer) &&
          e.button === 0 &&
          e.isPrimary &&
          e.clientX >= bounds.left &&
          e.clientX <= bounds.right &&
          e.clientY >= bounds.top &&
          e.clientY <= bounds.bottom
        // Suppress compatibility mousedown before tearing down the transition:
        // otherwise the snapshot's default focus action can close the new menu.
        if (reopen) e.preventDefault()
        interrupt()
        if (reopen && trigger.isConnected) trigger.click()
      },
      options,
    )
    window.addEventListener('keydown', interrupt, options)
    window.addEventListener('resize', interrupt, options)
    document.addEventListener('visibilitychange', interrupt, options)
    quiet.addEventListener('change', interrupt, options)

    const { reveal, halo, crest } = waveTracks(ox, oy, innerWidth, innerHeight, theme === 'paper')
    function animate(pseudoElement: string, clipPath: string[]) {
      animations.push(root.animate({ clipPath }, { pseudoElement, duration: WAVE_DURATION, fill: 'both' }))
    }
    // Superseded or hidden transitions reject ready with AbortError. A skipped
    // update still commits the user's choice once, never over a newer choice.
    void transition.ready
      .then(() => {
        if (active.current !== interrupt) return
        animate('::view-transition-new(root)', reveal)
        animate('::view-transition-group(vf-crest)', halo)
        animate('::view-transition-new(vf-crest)', crest)
      })
      .catch(interrupt)
    void transition.updateCallbackDone.catch(interrupt)
    void transition.finished.then(clean, interrupt)
  }
}
