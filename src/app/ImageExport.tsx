// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { paintNotes, vectorNotes, type Annotations } from '../render/measure'
import type { ParticleClock } from '../render/particle-clock'
import { ExportStudio } from './ExportStudio'
import type { LightScene } from '../render/light'
import type { AnimationSettings } from '../contracts'
import { paint } from '../render/canvas'
import { svg } from '../render/svg'
import type { Figure } from '../render/figure'
import { rasterPng, vectorFile } from '../platform/files'

export function ImageExport({
  particleClock,
  extend,
  notes,
  fig: displayed,
  currentFigure,
  time,
  id,
  stale,
  previewLines,
  overlay,
  surface,
  animation,
  playing,
  phase,
  light,
  activate,
}: {
  extend?: (
    signal: AbortSignal,
  ) => Promise<{ figure: Figure; light?: LightScene; extended: number; unresolved: number }>
  notes?: Annotations
  particleClock: React.RefObject<ParticleClock | null>
  surface: React.RefObject<HTMLCanvasElement | null>
  animation: AnimationSettings
  playing: boolean
  phase: React.RefObject<number>
  light?: LightScene
  activate?: () => void
  overlay?: React.RefObject<HTMLCanvasElement | null>
  currentFigure?: () => Figure
  time?: number
  fig: Figure
  id: number
  previewLines: boolean
  stale: boolean
}) {
  const action = playing
    ? 'live'
    : light?.count
      ? 'light'
      : overlay && !animation.light && animation.playing
        ? 'particles'
        : 'still'
  function movie(clean: boolean, fixedPhase?: number, snapshot?: Figure, traced?: LightScene) {
    return frames(clean, fixedPhase, snapshot, snapshot ? traced : light)
  }
  function frames(
    clean: boolean,
    fixedPhase: number | undefined,
    snapshot: Figure | undefined,
    light: LightScene | undefined,
  ) {
    const start = phase.current
    let base: HTMLCanvasElement | undefined
    return (canvas: HTMLCanvasElement, progress: number) => {
      const fig = snapshot ?? currentFigure?.() ?? displayed
      const { width: w, height: h } = canvas,
        ctx = canvas.getContext('2d')!,
        fit = Math.min(w / fig.w, h / fig.h)
      const layer = (target: CanvasRenderingContext2D, draw: () => void) => {
        target.save()
        target.setTransform(fit, 0, 0, fit, (w - fit * fig.w) / 2, (h - fit * fig.h) / 2)
        const r = fig.clip
        target.beginPath()
        target.rect(r.x, r.y, r.width, r.height)
        target.clip()
        draw()
        target.restore()
      }
      if (!base || base.width !== w || base.height !== h) {
        base = document.createElement('canvas')
        paint(base, clean ? { ...fig, lines: [], labels: [], key: [], swatches: [] } : fig, w, h)
        if (light) {
          const background = base.getContext('2d')!
          layer(background, () => light.background(background))
        }
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.drawImage(base, 0, 0)
      layer(ctx, () => {
        if (light) light.sparks(ctx, fixedPhase ?? start + progress, animation.trail)
        else if (particleClock.current?.composite) particleClock.current.composite(ctx)
        else if (overlay?.current) ctx.drawImage(overlay.current, 0, 0, fig.w, fig.h)
        if (!clean) paintNotes(ctx, notes)
      })
    }
  }
  function preview(out: HTMLCanvasElement, _phase: number, clean = false) {
    const ctx = out.getContext('2d')!
    ctx.fillStyle = displayed.theme.background
    ctx.fillRect(0, 0, out.width, out.height)
    if (surface.current && !clean) ctx.drawImage(surface.current, 0, 0, out.width, out.height)
    if (clean && (!overlay || displayed.scalar || displayed.particles.length || displayed.curves.length))
      paint(out, { ...displayed, lines: [], labels: [], key: [], swatches: [] }, out.width, out.height)
    if (overlay?.current) ctx.drawImage(overlay.current, 0, 0, out.width, out.height)
    if (!clean && notes?.strokes.length) {
      const r = displayed.clip
      ctx.save()
      ctx.scale(out.width / displayed.w, out.height / displayed.h)
      ctx.beginPath()
      ctx.rect(r.x, r.y, r.width, r.height)
      ctx.clip()
      paintNotes(ctx, notes)
      ctx.restore()
    }
  }
  function freezeVector(moving: boolean) {
    const fig = currentFigure?.() ?? displayed
    const rays = light?.vector(phase.current, animation, moving)
    return (w: number, h: number) => vectorFile(svg(fig, w, h, (rays ?? '') + vectorNotes(notes)), time)
  }
  function raster(w: number, h: number, clean = false, refined = false) {
    return rasterPng(w, h, refined, (width, height) => {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      movie(clean)(canvas, 0)
      return canvas
    })
  }
  const prepare =
    extend &&
    (async (signal: AbortSignal) => {
      const frozenPhase = phase.current
      const { figure, light: glow, extended, unresolved } = await extend(signal)
      const draw = movie(false, frozenPhase, figure, glow)
      return {
        id,
        extended,
        unresolved,
        movie: (clean: boolean, phase?: number) => movie(clean, phase, figure, glow),
        preview: (canvas: HTMLCanvasElement, _phase: number, clean = false) =>
          (clean ? movie(true, frozenPhase, figure, glow) : draw)(canvas, 0),
        freezeVector: (moving: boolean) => {
          const rays = glow?.vector(frozenPhase, animation, moving)
          return (w: number, h: number) =>
            vectorFile(svg(figure, w, h, (rays ?? '') + vectorNotes(notes)), time)
        },
        raster: (w: number, h: number, clean: boolean, refine: boolean) =>
          rasterPng(w, h, refine, (width, height) => {
            const canvas = document.createElement('canvas')
            canvas.width = width
            canvas.height = height
            movie(clean, frozenPhase, figure, glow)(canvas, 0)
            return canvas
          }),
      }
    })
  return (
    <ExportStudio
      prepare={prepare}
      id={id}
      stale={stale}
      pending={previewLines || !!(animation.light && animation.plane && !light)}
      action={action}
      clock={
        animation.plane && !animation.light && animation.playing ? () => particleClock.current : undefined
      }
      lightClock={
        light ? () => ({ start: phase.current, speed: animation.playing ? animation.speed : 0 }) : undefined
      }
      clean
      ratio={displayed.w / displayed.h}
      activate={activate}
      preview={preview}
      movie={(clean, phase) => movie(clean, phase)}
      raster={raster}
      freezeVector={freezeVector}
    />
  )
}
