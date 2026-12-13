import { ParticleClock } from '../render/particle-clock'
import { ui } from '../platform/messages'
import { exactVelocity } from '../field/velocity'
import { useMemo, useLayoutEffect, useRef } from 'react'
import type { RefObject } from 'react'
import type {
  AnimationSettings,
  PlaneAxes,
  SampleBatch,
  Program,
  Axes,
  Environment,
  ColorDomain,
} from '../contracts'
import type { Figure } from '../render/figure'
import { colorAt } from '../render/scales'
import { Tracers } from '../render/advection'

const darkPalette = Array.from({ length: 24 }, (_, i) => colorAt(i / 23, 'dark'))
const palette = Array.from({ length: 24 }, (_, i) => colorAt(i / 23))
export function TracerLayer({
  fig,
  programs,
  environment,
  colors,
  axes,
  batch,
  options,
  particleClock,
  canvas,
  dpr,
}: {
  programs: Axes<Program>
  environment?: Environment
  colors: ColorDomain
  fig: Figure
  axes: PlaneAxes
  batch: SampleBatch
  options: AnimationSettings
  particleClock: RefObject<ParticleClock | null>
  canvas: RefObject<HTMLCanvasElement | null>
  dpr: number
}) {
  const query = useMemo(
    () => exactVelocity(programs, environment),
    [programs, environment?.model, environment?.definitions],
  )
  const latest = useRef({ fig, options })
  const tracers = useRef<Tracers | null>(null)
  useLayoutEffect(() => {
    latest.current = { fig, options }
  }, [fig, options])
  useLayoutEffect(() => {
    query.setEnvironment(environment)
    if (tracers.current?.count === options.count) tracers.current.bind(axes, batch, query)
    else tracers.current = new Tracers(options.count, axes, batch, query)
  }, [axes, batch, options.count, query, environment])
  useLayoutEffect(() => {
    tracers.current?.setColors(colors, fig.style.colorScale)
  }, [colors, fig.style.colorScale, options.count])
  const scale = fig.scale / fig.field.unit
  const originX = fig.ox - scale * fig.field.cx,
    originY = fig.oy + scale * fig.field.cy
  const atlas = useRef<{
    image: HTMLCanvasElement
    left: number
    top: number
    w: number
    h: number
    density: number
    theme: string
  } | null>(null)
  function present(view: Figure, output?: CanvasRenderingContext2D) {
    const target = canvas.current,
      trail = atlas.current
    if (!target || !trail) return
    const ctx = output ?? target.getContext('2d')!,
      r = view.clip,
      scale = view.scale / view.field.unit
    const ox = view.ox - scale * view.field.cx,
      oy = view.oy + scale * view.field.cy
    ctx.save()
    if (!output) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, view.w, view.h)
    } else ctx.imageSmoothingQuality = 'high'
    ctx.beginPath()
    ctx.rect(r.x, r.y, r.width, r.height)
    ctx.clip()
    const x = ox + scale * trail.left,
      y = oy - scale * trail.top
    const width = trail.w * scale,
      height = trail.h * scale
    // At native resolution the atlas already contains antialiased strokes. Align its
    // blit to device pixels to avoid convolving those thin lines a second time.
    const native =
      !output &&
      Math.abs(width * dpr - trail.image.width) <= 0.5 &&
      Math.abs(height * dpr - trail.image.height) <= 0.5
    if (native)
      ctx.drawImage(
        trail.image,
        Math.round(x * dpr) / dpr,
        Math.round(y * dpr) / dpr,
        trail.image.width / dpr,
        trail.image.height / dpr,
      )
    else ctx.drawImage(trail.image, x, y, width, height)
    // Highlight only the live tips. Baking white into the history would
    // desaturate the speed ramp and leave flashes when a tracer respawns.
    const cloud = tracers.current
    if (cloud && view.style.theme === 'dark') {
      const heads = Array.from({ length: 6 }, () => new Path2D())
      for (let i = 0; i < cloud.count; i++) {
        if (cloud.strength[i] < 0 || cloud.opacity[i] < 0.04) continue
        const px = ox + scale * cloud.positions[3 * i],
          py = oy - scale * cloud.positions[3 * i + 1]
        const path = heads[Math.min(5, Math.floor(cloud.opacity[i] * 6))]
        path.moveTo(px + 1.14, py)
        path.arc(px, py, 1.14, 0, Math.PI * 2)
      }
      ctx.fillStyle = '#effcff'
      heads.forEach((path, i) => {
        ctx.globalAlpha = (i + 0.8) / 6
        ctx.fill(path)
      })
    }
    ctx.restore()
  }
  useLayoutEffect(() => {
    const target = canvas.current!
    const sw = Math.max(1, Math.round(fig.w * dpr)),
      sh = Math.max(1, Math.round(fig.h * dpr))
    if (target.width !== sw) target.width = sw
    if (target.height !== sh) target.height = sh
    const clip = fig.clip,
      fill = !!batch.visibleMagnitudes
    const left = fill ? axes[0].min : Math.max(axes[0].min, (clip.x - originX) / scale)
    const right = fill ? axes[0].max : Math.min(axes[0].max, (clip.x + clip.width - originX) / scale)
    const bottom = fill ? axes[1].min : Math.max(axes[1].min, (originY - clip.y - clip.height) / scale)
    const top = fill ? axes[1].max : Math.min(axes[1].max, (originY - clip.y) / scale)
    const w = right - left,
      h = top - bottom
    if (w <= 0 || h <= 0) {
      atlas.current = null
      target.getContext('2d')!.clearRect(0, 0, sw, sh)
      return
    }
    tracers.current?.setVisible(left, right, bottom, top)
    // Cache world-aligned trails beyond the clip. A paused animation can also reveal them.
    const density = Math.min(scale * dpr, 4096 / Math.max(w, h), Math.sqrt((navigator.hardwareConcurrency <= 4 ? 2_500_000 : 5_000_000) / (w * h)))
    const old = atlas.current
    if (
      !old ||
      old.left !== left ||
      old.top !== top ||
      old.w !== w ||
      old.h !== h ||
      old.theme !== fig.style.theme ||
      density / old.density < 0.66 ||
      density / old.density > 1.5
    ) {
      const image = document.createElement('canvas')
      image.width = Math.max(1, Math.round(w * density))
      image.height = Math.max(1, Math.round(h * density))
      if (old && old.theme === fig.style.theme)
        image
          .getContext('2d')!
          .drawImage(
            old.image,
            ((old.left - left) * image.width) / w,
            ((top - old.top) * image.height) / h,
            (old.w * image.width) / w,
            (old.h * image.height) / h,
          )
      atlas.current = { image, left, top, w, h, density, theme: fig.style.theme }
    }
    present(fig)
  }, [axes, batch.visibleMagnitudes, canvas, dpr, fig, originX, originY, scale, options.count])
  useLayoutEffect(() => {
    const target = canvas.current!
    function paint(dt: number) {
      const { fig, options } = latest.current,
        cloud = tracers.current!
      const started = performance.now()
      const trail = atlas.current
      if (!trail) return
      const ctx = trail.image.getContext('2d')!,
        width = trail.image.width,
        height = trail.image.height
      const sx = width / trail.w,
        sy = height / trail.h,
        ox = -trail.left * sx,
        oy = trail.top * sy
      const scale = fig.scale / fig.field.unit
      ctx.save()
      ctx.globalCompositeOperation = 'destination-out'
      ctx.fillStyle = 'rgba(0,0,0,' + (1 - Math.exp(-dt / options.trail)) + ')'
      ctx.fillRect(0, 0, width, height)
      ctx.globalCompositeOperation = 'source-over'
      cloud.setPixelScale(scale)
      cloud.step(dt, options)
      const bands = options.color === 'solid' ? 1 : palette.length
      const paths = Array.from({ length: bands * 6 }, () => new Path2D())
      for (let i = 0; i < cloud.count; i++) {
        if (cloud.strength[i] < 0) continue
        const n = 3 * i,
          path =
            paths[
              Math.min(5, Math.floor(cloud.opacity[i] * 6)) * bands +
                Math.round(cloud.strength[i] * (bands - 1))
            ]
        path.moveTo(ox + sx * cloud.previous[n], oy - sy * cloud.previous[n + 1])
        for (let j = 0; j < cloud.steps[i]; j++) {
          const v = i * 12 + j * 3
          path.lineTo(ox + sx * cloud.vertices[v], oy - sy * cloud.vertices[v + 1])
        }
      }
      ctx.lineWidth = (1.15 * trail.density) / scale
      ctx.lineCap = 'round'
      paths.forEach((path, i) => {
        ctx.globalAlpha = (Math.floor(i / bands) + 1) / 6
        ctx.strokeStyle =
          options.color === 'solid'
            ? fig.theme.arrow
            : (fig.style.theme === 'dark' ? darkPalette : palette)[i % bands]
        ctx.stroke(path)
      })
      ctx.restore()
      present(fig)
      target.dataset.paintMs = String(performance.now() - started)
      target.dataset.frame = String(1 + Number(target.dataset.frame ?? 0))
    }
    const clock = new ParticleClock(paint, options.playing, (ctx) => present(latest.current.fig, ctx))
    particleClock.current = clock
    if (options.playing || !target.dataset.frame) clock.start()
    return () => {
      clock.stop()
      particleClock.current = null
    }
  }, [canvas, particleClock, options.playing, dpr])
  return (
    <canvas
      ref={canvas}
      className="tracer-layer"
      aria-label={ui('二维流动粒子尾迹')}
      data-count={options.count}
      data-field-time={environment?.time}
    />
  )
}
