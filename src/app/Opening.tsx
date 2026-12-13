// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { Glyph } from '../editor/Glyph'
import { legalURL } from '../platform/distribution'
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { createFilm, dipoleEye, introSeconds } from '../render/field-film'
import { cueEnabled, playCue, rememberCue } from '../platform/intro-audio'
import { useLanguage } from '../platform/locale'
import { LanguageSwitch } from './LanguageSwitch'
import { FieldGuide } from './FieldGuide'
import type { Launch } from '../scene/exhibits'

const brandIcon =
  typeof document === 'undefined'
    ? ''
    : (document.querySelector<HTMLLinkElement>('link[rel="icon"][type="image/svg+xml"]')?.href ??
      './favicon.svg')

export function Arrow({ diagonal = false }: { diagonal?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
    >
      <path d={diagonal ? 'M4 16 16 4M4 4h12v12' : 'M1 10h17m-7-7 7 7-7 7'} />
    </svg>
  )
}

function Model({ resume, launch, skipIntro }: { resume: boolean; launch: Launch; skipIntro: boolean }) {
  const zh = useLanguage() === 'zh'
  const [reduced] = useState(() => matchMedia('(prefers-reduced-motion: reduce)'))
  const [playing, setPlaying] = useState(!reduced.matches)
  const [intro, setIntro] = useState(!skipIntro && !reduced.matches)
  const [audio, setAudio] = useState<'silent' | 'arming' | 'playing' | 'blocked'>('silent')
  const audible = audio === 'playing' || audio === 'arming'
  const audioWanted = useRef(cueEnabled())
  const [hasAudio] = useState(
    () => typeof AudioContext !== 'undefined' && typeof OfflineAudioContext !== 'undefined',
  )
  const silence = useRef<(() => void) | undefined>(undefined)
  const host = useRef<HTMLDivElement>(null)
  const pose = useRef({ time: 0, intro: intro ? 0 : 1, yaw: 0, roll: 0 })
  const refresh = useRef(() => {})
  const drag = useRef<{ id: number; x: number; y: number } | undefined>(undefined)
  const progress = useRef<HTMLSpanElement>(null)
  const copy = useRef<HTMLDivElement>(null),
    clock = useRef<HTMLSpanElement>(null),
    wash = useRef<HTMLDivElement>(null)
  const launchButton = useRef<HTMLButtonElement>(null)
  function mute() {
    silence.current?.()
    silence.current = undefined
    setAudio('silent')
  }
  function startAudio() {
    if (!hasAudio || !audioWanted.current || document.hidden || silence.current) return
    setAudio('arming')
    try {
      silence.current = playCue(
        introSeconds,
        () => pose.current.intro,
        () => setAudio('playing'),
        () => {
          silence.current = undefined
          setAudio('blocked')
        },
      )
    } catch {
      setAudio('blocked')
    }
  }
  function sound() {
    audioWanted.current = !audible
    rememberCue(!audible)
    if (audible) mute()
    else if (!intro || audio === 'blocked') replay()
    else startAudio()
  }
  function skip() {
    mute()
    pose.current.intro = 1
    setIntro(false)
    refresh.current()
  }
  function dismissIntro() {
    skip()
    requestAnimationFrame(() => launchButton.current?.focus({ preventScroll: true }))
  }
  function replay() {
    mute()
    pose.current = { time: 0, intro: 0, yaw: 0, roll: 0 }
    startAudio()
    setIntro(true)
    setPlaying(true)
    refresh.current()
  }
  const running = useRef(playing)
  useLayoutEffect(() => {
    running.current = playing
    refresh.current()
  }, [playing])
  useLayoutEffect(() => {
    const surface = host.current!
    // Let navigation and Skip paint before probing the driver or integrating the field.
    let scene: ReturnType<typeof createFilm> | undefined
    let audioFrame = 0
    if (copy.current && pose.current.intro === 0) {
      copy.current.inert = true
      copy.current.style.opacity = '0'
    }
    let frame = 0,
      previous = 0,
      visible = true,
      lastIntro = -1
    function tick(now: number) {
      frame = 0
      if (!visible || document.hidden) {
        previous = 0
        return
      }
      if (!scene) {
        scene = createFilm(surface)
        audioFrame = requestAnimationFrame(() => {
          if (visible && !document.hidden && pose.current.intro < 1 && !silence.current) startAudio()
        })
        now = performance.now()
      }
      const camera = pose.current
      const elapsed = previous && running.current ? now - previous : 0
      if (running.current) {
        const dt = previous ? Math.min(0.08, (now - previous) / 1000) : 0
        previous = now
        camera.time += dt
        if (camera.intro < 1) {
          camera.intro = Math.min(1, camera.intro + dt / introSeconds)
          if (camera.intro === 1) {
            mute()
            setIntro(false)
          }
        }
      } else previous = 0
      scene.render(camera, elapsed)
      if (running.current) frame = requestAnimationFrame(tick)
      if (lastIntro === camera.intro) return
      lastIntro = camera.intro
      const amount = Math.max(0, Math.min(1, (camera.intro - 0.485) / 0.25))
      if (wash.current) wash.current.style.opacity = String(0.26 + 0.74 * amount)
      if (clock.current) {
        const current = '0:0' + Math.floor(camera.intro * introSeconds) + ' / 0:06'
        if (clock.current.textContent !== current) clock.current.textContent = current
      }
      if (progress.current) progress.current.style.transform = 'scaleX(' + camera.intro + ')'
      if (copy.current) {
        copy.current.inert = amount < 0.45
        copy.current.style.opacity = String(amount)
        copy.current.style.transform = 'translateY(' + (1 - amount) * 20 + 'px)'
      }
    }
    function request() {
      if (!frame) frame = requestAnimationFrame(tick)
    }
    const size = new ResizeObserver(request)
    size.observe(surface)
    const activity = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      previous = 0
      if (visible) request()
    })
    activity.observe(surface)
    function motionPreference() {
      if (reduced.matches) {
        setPlaying(false)
        skip()
      }
    }
    function visibility() {
      if (document.hidden) mute()
      else if (pose.current.intro < 1) startAudio()
      previous = 0
      request()
    }
    reduced.addEventListener('change', motionPreference)
    document.addEventListener('visibilitychange', visibility)
    refresh.current = request
    frame = requestAnimationFrame(() => {
      frame = 0
      request()
    })
    return () => {
      cancelAnimationFrame(frame)
      silence.current?.()
      silence.current = undefined
      size.disconnect()
      activity.disconnect()
      document.removeEventListener('visibilitychange', visibility)
      reduced.removeEventListener('change', motionPreference)
      cancelAnimationFrame(audioFrame)
      scene?.dispose()
    }
  }, [reduced])
  useEffect(() => {
    if (!intro) return
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape') dismissIntro()
    }
    function onScroll() {
      if (window.scrollY > 95) skip()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScroll)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScroll)
    }
  }, [intro])
  function reset() {
    pose.current.yaw = pose.current.roll = 0
    refresh.current()
  }
  function turn(yaw: number, roll: number) {
    pose.current.yaw += yaw
    pose.current.roll += roll
    refresh.current()
  }
  function down(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return
    if (intro) skip()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const last = drag.current
    if (!last || last.id !== event.pointerId) return
    turn((event.clientX - last.x) * 0.006, (last.y - event.clientY) * 0.006)
    last.x = event.clientX
    last.y = event.clientY
  }
  function key(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Home') reset()
    else if (event.key === 'ArrowLeft') turn(-0.09, 0)
    else if (event.key === 'ArrowRight') turn(0.09, 0)
    else if (event.key === 'ArrowUp') turn(0, 0.09)
    else if (event.key === 'ArrowDown') turn(0, -0.09)
    else return
    event.preventDefault()
  }
  const soundName = !intro
    ? zh
      ? '带声音重播片头'
      : 'Replay intro with sound'
    : audio === 'blocked'
      ? zh
        ? '有声重播'
        : 'Play with sound'
      : audible
        ? zh
          ? '静音'
          : 'Mute intro'
        : zh
          ? '打开片头声音'
          : 'Unmute intro'
  const soundButton = hasAudio && (
    <button className="film-sound" onClick={sound} aria-label={soundName} data-playing={audible}>
      <svg
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 22 22"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.65"
        fill="none"
      >
        <path d="M2 8h4l5-4v14l-5-4H2Z" />
        <path d={intro && !audible ? 'M15 9l5 5m0-5-5 5' : 'M14.5 8q3 3 0 6M17.7 5.5q5.1 5.5 0 11'} />
      </svg>
      {intro && audio === 'blocked' ? (
        <strong>{soundName}</strong>
      ) : (
        <span aria-hidden="true">{soundName}</span>
      )}
    </button>
  )
  return (
    <section className="film" aria-labelledby="film-title" data-intro={intro}>
      <div ref={host} className="film-stage" aria-hidden="true" />
      <div ref={wash} className="film-wash" />
      <div
        className="film-orbit"
        role="group"
        aria-label={
          zh
            ? '三维电偶极子，用方向键旋转，按 Home 复位'
            : '3D electric dipole. Use arrow keys to orbit and Home to reset.'
        }
        tabIndex={intro ? -1 : 0}
        onPointerDown={down}
        onPointerMove={move}
        onLostPointerCapture={() => {
          drag.current = undefined
        }}
        onDoubleClick={reset}
        onKeyDown={key}
      />
      <div className="film-marks" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </div>
      <div className="film-copy" ref={copy}>
        <div className="site-eyebrow">
          <i />
          {zh ? '二维与三维场可视化' : '2D + 3D FIELD VISUALIZATION'}
        </div>
        <h1 id="film-title">
          {zh ? '让向量场' : 'Vector fields'}
          <br />
          {zh ? '动起来' : 'in motion'}
          <span>.</span>
        </h1>
        <p>
          {zh
            ? '写下方程，看见流动。沿着场线追踪方向，观察粒子如何运动，在任意一点测量散度与旋度。'
            : 'Plot an equation, follow a particle, and measure how a field spins or spreads. All in your browser.'}
        </p>
        <div className="film-actions">
          <button ref={launchButton} className="start-work" onClick={() => launch()}>
            {resume ? (zh ? '返回工作台' : 'Resume workbench') : zh ? '进入工作台' : 'Open workbench'}
            <Arrow />
          </button>
          <a href="#guide">
            {zh ? '先试一试' : 'Try a field'} <Glyph name="down" size={16} />
          </a>
        </div>
      </div>
      <div className="film-caption">
        <div className="film-index">
          <span className="live-signal" />
          {zh ? '实时渲染' : 'LIVE'} <b>/</b> 3D
        </div>
        <button className="film-example" onClick={() => launch('dipole', { eye: dipoleEye(pose.current) })}>
          {zh ? '电偶极子' : 'Electric dipole'} <Arrow diagonal />
        </button>
        <span className="film-instruction">
          {zh ? '拖动旋转 · 双击复位' : 'Drag to orbit · Double-click to reset'}
        </span>
      </div>
      {!intro && (
        <a className="film-scroll" href="#guide">
          <span>{zh ? '向下探索' : 'Scroll to explore'}</span>
          <svg
            aria-hidden="true"
            width="20"
            height="18"
            viewBox="0 0 20 18"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
          >
            <path d="m2 2 8 6 8-6" />
            <path d="m2 9 8 6 8-6" />
          </svg>
        </a>
      )}
      <div className="film-track">
        {intro ? (
          <>
            <span ref={clock} className="film-counter" aria-hidden="true">
              0:00 / 0:06
            </span>
            <div className="film-progress">
              <span ref={progress} />
            </div>
            {soundButton}
            <button className="skip-film" onClick={dismissIntro}>
              {zh ? '跳过片头' : 'Skip intro'}{' '}
              <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" aria-hidden="true">
                <path d="M1 1v12l9-6ZM11 1h2v12h-2z" />
              </svg>
            </button>
          </>
        ) : (
          <>
            <button onClick={replay} className="film-replay">
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                width="15"
                height="15"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
              >
                <path d="M3 8a7 7 0 1 1 1 6M3 2v6h6" />
              </svg>
              {zh ? '重播片头' : 'Replay intro'}
            </button>
            {soundButton}
            <button
              className="film-pause"
              aria-label={
                playing
                  ? zh
                    ? '暂停场线动画'
                    : 'Pause field animation'
                  : zh
                    ? '继续场线动画'
                    : 'Resume field animation'
              }
              onClick={() => setPlaying(!playing)}
            >
              <svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" fill="currentColor">
                <path d={playing ? 'M4 2h2.5v12H4zM9.5 2H12v12H9.5z' : 'M3 2v12l11-6Z'} />
              </svg>
            </button>
          </>
        )}
      </div>
    </section>
  )
}

export function Opening({
  launch,
  resume,
  skipIntro,
}: {
  launch: Launch
  resume: boolean
  skipIntro: boolean
}) {
  const zh = useLanguage() === 'zh'
  // Preserve deep links and Back. Only plain clicks inside this document
  // are animated. A gesture or navigation to the workbench cancels the flight.
  const scrollFrame = useRef(0)
  useEffect(() => {
    function stop() {
      cancelAnimationFrame(scrollFrame.current)
    }
    const events = ['wheel', 'touchstart', 'keydown', 'popstate', 'pointerdown'] as const
    events.forEach((name) => window.addEventListener(name, stop, { passive: true }))
    return () => {
      stop()
      events.forEach((name) => window.removeEventListener(name, stop))
    }
  }, [])
  function navigate(event: import('react').MouseEvent<HTMLDivElement>) {
    if (
      event.defaultPrevented ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.shiftKey ||
      event.button !== 0
    )
      return
    const link = (event.target as Element).closest<HTMLAnchorElement>('a[href^="#"]')
    if (!link) return
    const dest = document.getElementById(link.hash.slice(1))
    if (!dest) return
    event.preventDefault()
    cancelAnimationFrame(scrollFrame.current)
    if (link.hash === '#guide' || link.hash === '#examples') window.dispatchEvent(new Event('vf-approach'))
    if (location.hash !== link.hash) window.history.pushState(null, '', link.hash)
    const from = window.scrollY
    const delta = Math.min(
      dest.getBoundingClientRect().top,
      document.documentElement.scrollHeight - innerHeight - from,
    )
    const ms = matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 0
      : Math.min(850, 320 + Math.abs(delta) * 0.21)
    const start = performance.now()
    function step(now: number) {
      const u = ms ? Math.min(1, Math.max(0, (now - start) / ms)) : 1
      window.scrollTo({ top: from + delta * (u * u * (3 - 2 * u)), behavior: 'instant' })
      if (u < 1) scrollFrame.current = requestAnimationFrame(step)
      else {
        dest!.tabIndex = -1
        dest!.focus({ preventScroll: true })
      }
    }
    step(start)
  }
  return (
    <div className="opening" id="home" role="main" onClick={navigate}>
      <header className="opening-head">
        <a href="#home" className="opening-brand">
          <img width="38" height="38" src={brandIcon} alt="" />
          {zh ? '向量场工作台' : 'Vector Field Workbench'}
        </a>
        <nav aria-label={zh ? '了解网站' : 'Discover'}>
          <a href="#guide">{zh ? '使用介绍' : 'How it works'}</a>
          <a href="#examples">{zh ? '场景示例' : 'Examples'}</a>
        </nav>
        <LanguageSwitch />
        <button className="opening-launch" onClick={() => launch()}>
          {resume ? (zh ? '返回工作台' : 'Resume') : zh ? '进入工作台' : 'Launch'} <Arrow diagonal />
        </button>
      </header>
      <Model resume={resume} skipIntro={resume || skipIntro} launch={launch} />
      <FieldGuide launch={launch} />
      <footer className="opening-footer">
        <a href="#home" className="opening-brand">
          <img width="31" height="31" src={brandIcon} alt="" />
          {zh ? '向量场工作台' : 'Vector Field Workbench'}
        </a>
        <span>
          {zh ? '在浏览器本地计算，支持离线使用' : 'Computed locally in your browser. Works offline.'}
        </span>
        <a className="source-link" href={legalURL} target="_blank" rel="noopener noreferrer">
          {zh ? '源码与许可' : 'Source & license'}
        </a>
        <a href="#home">
          {zh ? '回到顶部' : 'Back to top'} <Glyph name="up" size={15} />
        </a>
      </footer>
    </div>
  )
}
