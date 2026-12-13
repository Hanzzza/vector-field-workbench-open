// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { ui } from '../platform/messages'
import { useLayoutEffect, useRef, type RefObject } from 'react'
import type { AnimationSettings } from '../contracts'
import type { Figure } from '../render/figure'
import { sourceClip, type LightScene } from '../render/light'
import { betweenViews, easeLayer } from '../render/reproject'

interface Transition {
  image: HTMLCanvasElement
  fig: Figure
  start: number
  camera: boolean
}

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
  fieldKey,
  source,
  region,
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
  source: Figure
  region: Figure['clip']
  fieldKey: string
}) {
  const buffer = useRef<HTMLCanvasElement | null>(null)
  const lastTick = useRef(0)
  const previous = useRef<{ time?: number; fieldKey: string; fig: Figure; scene: LightScene } | null>(null)
  const blend = useRef<Transition | null>(null)
  const w = Math.round(fig.w * dpr),
    h = Math.round(fig.h * dpr)
  const left = region.x - Math.max(0, scene.sweep),
    top = region.y
  const width = Math.max(1, region.width + Math.abs(scene.sweep)),
    height = Math.max(1, region.height)
  // Rasterize the full sheet once. Drawing the visible crop is independent
  // of path count and leaves real data just beyond all four plot edges.
  const ratio = Math.min(dpr, Math.sqrt(5_000_000 / (width * height)), 8192 / Math.max(width, height))
  useLayoutEffect(() => {
    const base = (buffer.current ??= document.createElement('canvas'))
    const c = base.getContext('2d')!
    if (base.width !== Math.ceil(width * ratio) || base.height !== Math.ceil(height * ratio)) {
      base.width = Math.ceil(width * ratio)
      base.height = Math.ceil(height * ratio)
    } else {
      c.resetTransform()
      c.clearRect(0, 0, base.width, base.height)
    }
    c.setTransform(ratio, 0, 0, ratio, -left * ratio, -top * ratio)
    scene.background(c, playing && !scene.sweep)
  }, [scene, ratio, left, top, width, height, playing])

  const pose = betweenViews(source, fig)
  const crop = sourceClip(fig.clip, pose)
  useLayoutEffect(() => {
    const target = canvas.current!,
      c = target.getContext('2d')!,
      base = buffer.current!,
      r = fig.clip
    let handle = 0
    const old = previous.current
    previous.current = { time, fig, scene, fieldKey }
    const delta = time !== undefined && old?.time !== undefined ? time - old.time : 0
    const change =
      old &&
      old.scene !== scene &&
      old.fieldKey === fieldKey &&
      old.fig.style.theme === fig.style.theme &&
      old.fig.scalar?.grid.heat === fig.scalar?.grid.heat
    const evolving = playing && delta && ((!scene.sweep && Math.abs(delta) < 0.5) || delta < -0.5)
    if (target.width !== w || target.height !== h) {
      target.width = w
      target.height = h
      blend.current = null
    } else if (old && (change || evolving) && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      // Only the last painted frame is needed, even on a second interruption.
      const image = blend.current?.image ?? document.createElement('canvas')
      if (image.width !== w || image.height !== h) {
        image.width = w
        image.height = h
      }
      const copy = image.getContext('2d')!
      copy.clearRect(0, 0, w, h)
      copy.drawImage(target, 0, 0)
      blend.current = { image, fig: old.fig, start: performance.now(), camera: !!change }
    } else if (old?.fieldKey !== fieldKey || old?.scene !== scene || (!playing && !blend.current?.camera)) {
      blend.current = null
    }
    function draw(now: number) {
      const dt = Math.max(0, now - (lastTick.current || now))
      if (options.playing) phase.current = (phase.current + (Math.min(36, dt) * options.speed) / 4000) % 1
      lastTick.current = options.playing ? Math.max(now, lastTick.current) : 0
      c.clearRect(0, 0, w, h)
      c.save()
      c.scale(dpr, dpr)
      c.beginPath()
      c.rect(r.x, r.y, r.width, r.height)
      c.clip()
      c.translate(pose.x + dx * pose.k, pose.y)
      c.scale(pose.k, pose.k)
      c.drawImage(base, left, top, base.width / ratio, base.height / ratio)
      scene.sparks(c, phase.current, options.trail, dx, crop)
      c.restore()
      const transition = blend.current
      if (transition) {
        const elapsed = Math.max(0, now - transition.start)
        const alpha = transition.camera
          ? 0.12 + 0.88 * easeLayer(elapsed / 175)
          : Math.min(1, 0.35 + elapsed / 85)
        if (alpha < 1) {
          const prior = betweenViews(transition.fig, fig)
          c.save()
          c.beginPath()
          c.rect(r.x * dpr, r.y * dpr, r.width * dpr, r.height * dpr)
          c.clip()
          c.globalCompositeOperation = 'destination-in'
          c.globalAlpha = alpha
          c.fillRect(0, 0, w, h)
          c.globalCompositeOperation = 'lighter'
          c.globalAlpha = 1 - alpha
          c.drawImage(transition.image, prior.x * dpr, prior.y * dpr, w * prior.k, h * prior.k)
          c.restore()
        } else {
          transition.image.width = 1
          blend.current = null
        }
      }
      target.dataset.phase = String(phase.current)
      if ((options.playing && (scene.count || scene.sweep)) || blend.current)
        handle = requestAnimationFrame(draw)
    }
    draw(performance.now())
    return () => cancelAnimationFrame(handle)
  }, [options, scene, fig, dpr, phase, canvas, time, w, h, left, top, ratio, dx, playing, fieldKey, source])
  return (
    <canvas
      className="tracer-layer"
      ref={canvas}
      aria-label={ui('二维场线光迹')}
      data-rays={scene.countAt(dx, crop)}
    />
  )
}
