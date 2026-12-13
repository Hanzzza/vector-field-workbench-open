import { diagnostic } from '../platform/diagnostics'
import { ui } from '../platform/messages'
import { ExportStudio } from './ExportStudio'
import { NumberEntry } from './InstrumentSlider'
import { useState, useEffect } from 'react'
import type { VolumeView } from '../render/volume-view'
import { download, rasterPng, vectorFile } from '../platform/files'
export function VolumeExport({
  time,
  view,
  id,
  stale,
  previewLines,
  luminous,
  particles,
  lightSpeed,
  live,
}: {
  luminous: boolean
  particles: boolean
  lightSpeed: number
  live: boolean
  time?: number
  view: () => VolumeView | null
  id: number
  previewLines: boolean
  stale: boolean
}) {
  const [size, setSize] = useState(['3840', '2160']),
    [preview, setPreview] = useState(''),
    [message, setMessage] = useState('')
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview)
    },
    [preview],
  )
  function engine() {
    const v = view()
    if (!v) throw Error(ui('三维视图尚未就绪'))
    return v
  }
  const action = live ? 'live' : particles ? 'particles' : luminous ? 'light' : 'orbit'
  function movie(clean: boolean, fixedPhase?: number) {
    const v = engine()
    const start = v.lightPhase
    return (canvas: HTMLCanvasElement, p: number) =>
      v.capture(
        canvas,
        action === 'light' ? start + p : fixedPhase,
        action === 'orbit' ? 2 * Math.PI * p : 0,
        clean,
      )
  }
  function freezeVector() {
    const project = engine().freezeProjection()
    return (w: number, h: number) => vectorFile(project(w, h), time)
  }
  function raster(w: number, h: number, clean = false, refined = false) {
    const v = engine()
    return rasterPng(w, h, refined, (width, height) => v.png(width, height, clean))
  }
  async function save(kind: 'PNG' | 'SVG' | 'preview') {
    try {
      const [w, h] = size.map(Number)
      if (![w, h].every((n) => Number.isInteger(n) && n >= 64 && n <= 8192) || w * h > 32 * 1024 * 1024)
        throw Error(ui('尺寸须为 64–8192，最多 32 Mi 像素'))
      const blob = kind === 'PNG' ? await raster(w, h) : freezeVector()(w, h)
      if (kind === 'preview') setPreview(URL.createObjectURL(blob))
      else download(blob, 'vector-field-3d-' + id + '.' + kind.toLowerCase())
      setMessage(kind === 'preview' ? '当前投影预览已生成' : '已导出 ' + kind + ' · 快照 #' + id)
    } catch (err) {
      setMessage((err as Error).message)
    }
  }
  return (
    <>
      <ExportStudio
        spatial
        ratio={() => view()?.aspect || 1.5}
        action={action}
        clock={particles ? () => engine().particleClock : undefined}
        lightClock={luminous ? () => ({ start: engine().lightPhase, speed: lightSpeed }) : undefined}
        pending={previewLines}
        id={id}
        stale={stale}
        raster={raster}
        freezeVector={freezeVector}
        clean
        beginMovie={(w, h) => engine().beginMovie(w, h)}
        preview={(out, _phase, clean) => engine().capture(out, undefined, 0, clean)}
        movie={movie}
      />
      <details>
        <summary>{ui('三维图像导出')}</summary>
        <p>
          {stale ? ui('保留的有效快照') : ui('当前有效快照')} #{id}
          {ui('。SVG 为当前相机投影的可编辑技术线图，按深度排序。精确遮挡与着色请使用 PNG。')}
        </p>
        {previewLines && (
          <small>
            {stale
              ? ui('保留了初算帧，恢复有效公式并完成精化后可导出。')
              : ui('暂停播放或停止操作后自动精化，完成即可导出。')}
          </small>
        )}
        <div className="toolbar prop-pair">
          {[ui('宽'), ui('高')].map((v, i) => (
            <label key={v}>
              {v}{' '}
              <NumberEntry
                aria-label={ui('三维导出') + v}
                value={size[i]}
                onChange={(e) => setSize(size.map((s, k) => (k === i ? e.target.value : s)))}
              />
            </label>
          ))}
          <button disabled={previewLines} onClick={() => save('preview')}>
            {ui('预览投影线图')}
          </button>
          <button disabled={previewLines} onClick={() => save('PNG')}>
            {ui('导出 3D PNG')}
          </button>
          <button disabled={previewLines} onClick={() => save('SVG')}>
            {ui('导出投影 SVG')}
          </button>
        </div>
        {preview && <img alt={ui('当前相机投影预览')} src={preview} style={{ maxWidth: '100%' }} />}
        <small role="status">{diagnostic(message)}</small>
      </details>
    </>
  )
}
