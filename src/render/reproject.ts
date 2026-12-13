// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import type { Figure } from './figure'

/** World → screen is a similarity in the plane. Reuse both axes and
 * optical phase when the camera moves. The field's own origin may also move. */
export function betweenViews(old: Figure, current: Figure) {
  const px = current.scale / current.field.unit
  const k = px / (old.scale / old.field.unit)
  return {
    k,
    x: current.ox - k * old.ox + (old.field.cx - current.field.cx) * px,
    y: current.oy - k * old.oy - (old.field.cy - current.field.cy) * px,
  }
}

/** A short, monotone optical handover only for successive views of
 * the same field. Never blend two formulas or two physical time samples. */
export function easeLayer(u: number) {
  const t = Math.min(1, Math.max(0, u))
  return t * t * (3 - 2 * t)
}

export function handover(canvas: HTMLCanvasElement, prior: HTMLCanvasElement) {
  const scene = document.createElement('canvas')
  scene.width = canvas.width
  scene.height = canvas.height
  scene.getContext('2d')!.drawImage(canvas, 0, 0)
  const ctx = canvas.getContext('2d')!
  let handle = 0
  const start = performance.now()
  function draw(now: number) {
    const alpha = easeLayer((now - start) / 175)
    ctx.save()
    ctx.resetTransform()
    ctx.drawImage(prior, 0, 0)
    ctx.globalAlpha = alpha
    ctx.drawImage(scene, 0, 0)
    ctx.restore()
    if (alpha < 1) handle = requestAnimationFrame(draw)
    else release()
  }
  function release() {
    prior.width = scene.width = 1
    cancelAnimationFrame(handle)
  }
  draw(start)
  return release
}
