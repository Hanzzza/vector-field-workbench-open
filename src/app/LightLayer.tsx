import { ui } from '../platform/messages'
import { useLayoutEffect, useRef, type RefObject } from 'react'
import type { AnimationSettings } from '../contracts'
import type { Figure } from '../render/figure'
import type { LightScene } from '../render/light'

export function LightLayer({
  scene,
  time,
  dx,
  playing,
  fig,
  options,
  canvas,
  dpr,
  phase,
}: {
  scene: LightScene
  time?: number
  dx: number
  playing: boolean
  fig: Figure
  options: AnimationSettings
  canvas: RefObject<HTMLCanvasElement | null>
  dpr: number
  phase: RefObject<number>
}) {
  const buffer = useRef<HTMLCanvasElement | null>(null)
  const lastTick = useRef(0)
  const lastTime = useRef(time)
  const oldFrame = useRef<HTMLCanvasElement | null>(null)
  const blendSince = useRef(0)
  const w = Math.round(fig.w * dpr),
    h = Math.round(fig.h * dpr)
  const left = Math.ceil(Math.max(0, scene.sweep) * dpr)
  useLayoutEffect(() => {
    const base = (buffer.current ??= document.createElement('canvas'))
    // Rasterize the full sweep once, even when many time samples arrive.
    const c = base.getContext('2d')!
    const width = w + Math.ceil(Math.abs(scene.sweep) * dpr)
    if (base.width !== width || base.height !== h) {
      base.width = width
      base.height = h
    } else {
      c.resetTransform()
      c.clearRect(0, 0, width, h)
    }
    c.setTransform(dpr, 0, 0, dpr, left, 0)
    scene.background(c, playing && !scene.sweep)
  }, [scene, dpr, left, w, h, playing])
  useLayoutEffect(() => {
    const target = canvas.current!,
      c = target.getContext('2d')!,
      base = buffer.current!,
      r = fig.clip
    let handle = 0
    const delta = time !== undefined && lastTime.current !== undefined ? time - lastTime.current : 0
    lastTime.current = time
    if (target.width !== w || target.height !== h) {
      target.width = w
      target.height = h
      blendSince.current = 0
    } else if (playing && delta && ((!scene.sweep && Math.abs(delta) < 0.5) || delta < -0.5)) {
      // An evolving field can change topology. Blend only consecutive
      // snapshots and the wraparound, never a camera or formula change.
      const old = (oldFrame.current ??= document.createElement('canvas'))
      if (old.width !== w || old.height !== h) {
        old.width = w
        old.height = h
      }
      const copy = old.getContext('2d')!
      copy.clearRect(0, 0, w, h)
      copy.drawImage(target, 0, 0)
      blendSince.current = performance.now()
    } else if (!delta) blendSince.current = 0
    if (!playing && oldFrame.current) {
      oldFrame.current.width = 1
      oldFrame.current = null
      blendSince.current = 0
    }
    function draw(now: number) {
      // A worker reply and the previous RAF may land in the same paint.
      // Advance once and avoid a large jump when a tab becomes visible.
      const dt = Math.max(0, now - (lastTick.current || now))
      if (options.playing) phase.current = (phase.current + (Math.min(36, dt) * options.speed) / 4000) % 1
      lastTick.current = options.playing ? Math.max(now, lastTick.current) : 0
      c.clearRect(0, 0, w, h)
      c.save()
      c.scale(dpr, dpr)
      c.beginPath()
      c.rect(r.x, r.y, r.width, r.height)
      c.clip()
      c.translate(dx, 0)
      c.drawImage(base, -left / dpr, 0, base.width / dpr, h / dpr)
      scene.sparks(c, phase.current, options.trail, dx)
      c.restore()
      // Give the new frame nonzero weight even on devices where successive
      // samples arrive without an intervening animation frame.
      const fade = blendSince.current ? Math.min(1, 0.35 + Math.max(0, now - blendSince.current) / 85) : 1
      if (fade < 1 && oldFrame.current) {
        c.save()
        c.globalCompositeOperation = 'destination-in'
        c.globalAlpha = fade
        c.fillRect(0, 0, w, h)
        c.globalCompositeOperation = 'lighter'
        c.globalAlpha = 1 - fade
        c.drawImage(oldFrame.current, 0, 0)
        c.restore()
      }
      target.dataset.phase = String(phase.current)
      if ((options.playing && (scene.count || scene.sweep)) || fade < 1) handle = requestAnimationFrame(draw)
    }
    draw(performance.now())
    return () => cancelAnimationFrame(handle)
  }, [options, scene, fig, dpr, phase, canvas, time, w, h, left, dx, playing])
  return (
    <canvas className="tracer-layer" ref={canvas} aria-label={ui('二维场线光迹')} data-rays={scene.countAt(dx)} />
  )
}
