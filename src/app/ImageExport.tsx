import type { ParticleClock } from '../render/particle-clock'
import { diagnostic } from '../platform/diagnostics'
import { ui } from '../platform/messages'
import { ExportStudio } from './ExportStudio'
import type { LightScene } from '../render/light'
import type { AnimationSettings } from '../contracts'
import { NumberEntry } from './InstrumentSlider'
import { useState } from 'react'
import { paint } from '../render/canvas'
import { svg } from '../render/svg'
import type { Figure } from '../render/figure'
import { download, rasterPng, vectorFile } from '../platform/files'

export function ImageExport({
  particleClock,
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
  const [size, setSize] = useState(['3840', '2160']),
    [message, setMessage] = useState('')
  const action = playing
    ? 'live'
    : light?.count
      ? 'light'
      : overlay && !animation.light && animation.playing
        ? 'particles'
        : 'still'
  function movie(clean: boolean, fixedPhase?: number) {
    const start = phase.current
    let base: HTMLCanvasElement | undefined
    return (canvas: HTMLCanvasElement, progress: number) => {
      const fig = currentFigure?.() ?? displayed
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
      if (!base) {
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
  }
  function freezeVector(moving: boolean) {
    const fig = currentFigure?.() ?? displayed
    const rays = light?.vector(phase.current, animation, moving)
    return (w: number, h: number) => vectorFile(svg(fig, w, h, rays), time)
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
  async function save(format: 'PNG' | 'SVG') {
    const [w, h] = size.map(Number)
    if (![w, h].every((n) => Number.isInteger(n) && n >= 64 && n <= 8192) || w * h > 32 * 1024 * 1024) {
      setMessage('尺寸需为 64–8192 的整数，最多 32 Mi 像素。')
      return
    }
    try {
      const blob = format === 'PNG' ? await raster(w, h) : freezeVector(false)(w, h)
      download(blob, 'vector-field-' + id + '.' + format.toLowerCase())
      setMessage('已导出 ' + format + ' · ' + w + ' × ' + h + ' · 快照 #' + id)
    } catch (err) {
      setMessage((err as Error).message)
    }
  }
  return (
    <>
      <ExportStudio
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
        movie={movie}
        raster={raster}
        freezeVector={freezeVector}
      />
      <details className="image-export">
        <summary>{ui('导出图像')}</summary>
        <small>
          {stale ? ui('导出对象为保留的有效快照') : ui('当前有效快照')} #{id}
          {ui(' · 保持视图比例')}
          {overlay && !light && ui(' · PNG 保存当前粒子尾迹，SVG 保存静态矢量层')}
        </small>
        {previewLines && (
          <small>
            {stale
              ? ui('保留了初算帧，恢复有效公式并完成精化后可导出。')
              : ui('暂停播放或停止操作后自动精化，完成即可导出。')}
          </small>
        )}
        <div className="toolbar prop-pair">
          {[ui('宽'), ui('高')].map((label, i) => (
            <label key={label}>
              {label}{' '}
              <NumberEntry
                aria-label={ui('导出') + label}
                value={size[i]}
                onChange={(e) => setSize(size.map((v, j) => (i === j ? e.target.value : v)))}
              />
            </label>
          ))}
          <button disabled={previewLines} onClick={() => save('PNG')}>
            {ui('导出 PNG')}
          </button>
          <button disabled={previewLines} onClick={() => save('SVG')}>
            {ui('导出 SVG')}
          </button>
        </div>
        {message && <small role="status">{diagnostic(message)}</small>}
      </details>
    </>
  )
}
