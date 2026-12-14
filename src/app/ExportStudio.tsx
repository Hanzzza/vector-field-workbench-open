// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { encodeVideo, type VideoFormat } from '../platform/video'
import type { CameraPath } from '../render/camera-motion'
import { CameraModes, ShotEditor, useShotEditor } from './ShotEditor'
import { Glyph } from '../editor/Glyph'
import { diagnostic } from '../platform/diagnostics'
import { ui, displayName } from '../platform/messages'
import { ExportTime, type CaptureTime } from './useExportTime'
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { RailTools } from './ControlRail'
import { CommandButton } from './CommandButton'
import { NumberEntry } from './InstrumentSlider'
import type { ParticleClock } from '../render/particle-clock'
import { movieLimits, movieWarning, renderMovie } from './motion'
import { download, sampleScale } from '../platform/files'

type Format = 'PNG' | 'SVG' | 'GIF' | 'APNG' | VideoFormat
type Action = 'particles' | 'light' | 'orbit' | 'live' | 'still'
type Draw = (canvas: HTMLCanvasElement, phase: number) => void
type Extension = Pick<Studio, 'id' | 'preview' | 'freezeVector' | 'raster' | 'movie'> & {
  extended: number
  unresolved: number
}
interface Studio {
  prepare?: (signal: AbortSignal) => Promise<Extension>
  releasePrint?: () => void
  beginMovie?: (w: number, h: number) => (() => void) | undefined
  clock?: () => ParticleClock | undefined | null
  spatial?: boolean
  ratio: number | (() => number)
  action: Action
  id: number
  stale: boolean
  pending: boolean
  freezeVector: (moving: boolean) => (w: number, h: number) => Blob
  raster: (w: number, h: number, clean: boolean, refined: boolean) => Promise<Blob>
  preview: (out: HTMLCanvasElement, phase: number, clean?: boolean) => void
  lightClock?: () => { start: number; speed: number }
  movie: (clean: boolean, fixedPhase?: number, path?: CameraPath) => Draw
  clean?: boolean
  activate?: () => void
}
const options: [Format, string][] = [
  ['PNG', '高清静图'],
  ['SVG', '矢量图'],
  ['GIF', '通用动图'],
  ['APNG', '无损动图'],
  ['MP4', '视频 · H.264'],
  ['WebM', '网页视频'],
]
const caption: Record<Action, string> = {
  particles: '逐帧渲染',
  live: '时间轴逐帧渲染',
  light: '沿场线循环',
  orbit: '镜头环绕',
  still: '当前画面',
}
export function ExportStudio(props: Studio) {
  const [open, setOpen] = useState(false)
  const launch = () => setOpen(true)
  return (
    <>
      <RailTools area="output">
        <button
          className="export-top"
          onClick={launch}
          aria-label={ui('导出')}
          title={ui('导出中心')}
          aria-haspopup="dialog"
        >
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
            <path d="M10 2v10m-4-4 4 4 4-4M3 12v5h14v-5" />
          </svg>
          <span>{ui('导出')}</span>
        </button>
      </RailTools>
      <button onClick={launch} aria-haspopup="dialog" className="open-studio" data-pending={props.pending}>
        <Glyph name="download" size={19} />
        <span>{ui('导出中心')}</span>
        <small>{ui('静图 · 动图 · 视频')}</small>
        <Glyph name="out" size={14} />
      </button>
      {open &&
        createPortal(
          <StudioPanel source={props} dismiss={() => setOpen(false)} />,
          document.querySelector('main')!,
        )}
    </>
  )
}

function StudioPanel({ source, dismiss }: { source: Studio; dismiss: () => void }) {
  const acquireTime = useContext(ExportTime)
  const dialog = useRef<HTMLDialogElement>(null)
  const preview = useRef<HTMLCanvasElement>(null)
  const task = useRef<AbortController | null>(null)
  const latest = useRef(source)
  useLayoutEffect(() => {
    latest.current = source
  })
  const [format, setFormat] = useState<Format>(source.action === 'light' ? 'GIF' : 'PNG')
  const [width, setWidth] = useState(format === 'PNG' ? 3840 : 960)
  const [height, setHeight] = useState<number>()
  const editor = useShotEditor(source.action === 'orbit')
  const route: CameraPath = { move: editor.move, keys: editor.keys }
  const [extra, setExtra] = useState<Extension>()
  const [preparing, setPreparing] = useState(false)
  const extendTask = useRef<AbortController | null>(null)
  const [seconds, setSeconds] = useState(4),
    [fps, setFps] = useState(24)
  const [vectorMotion, setVectorMotion] = useState(true)
  const [vectorURL, setVectorURL] = useState('')
  const [vectorCapture, setVectorCapture] = useState<{
    id: number
    draw: ReturnType<Studio['freezeVector']>
  }>()
  const [clean, setClean] = useState(false)
  const [refine, setRefine] = useState(false)
  const caution = useRef<HTMLDialogElement>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState(''),
    [saved, setSaved] = useState('')
  const video = format === 'MP4' || format === 'WebM'
  const movie = format === 'GIF' || format === 'APNG' || video,
    camera = source.spatial && movie,
    custom = camera && editor.move === 'custom',
    busy = progress !== null
  const ratio = (typeof source.ratio === 'function' ? source.ratio() : source.ratio) || 1.6
  const fitHeight = (w: number) => (video ? 2 * Math.round(w / ratio / 2) : Math.round(w / ratio))
  const h = height ?? Math.max(0, fitHeight(width))
  const current = extra ?? source
  const blocked = movie && source.action === 'still'
  const frames = fps * seconds
  const issue =
    video && (width % 2 || h % 2)
      ? ui('视频按偶数像素输出。')
      : movie
        ? movieLimits({ format, width, height: h, frames, seconds })
        : ![width, h].every((n) => Number.isInteger(n) && n >= 64 && n <= 8192) ||
            width * h > 32 * 1024 * 1024
          ? ui('请使用 64–8192 px 的整数尺寸，总像素最多 32 Mi。')
          : ''
  const scale = format === 'PNG' && !issue ? sampleScale(width, h) : 1
  const scratch =
    movie && !issue
      ? movieWarning(
          { format, width, height: h, seconds, frames },
          (navigator as Navigator & { deviceMemory?: number }).deviceMemory,
        )
      : undefined
  const cleanAllowed = source.clean && format !== 'SVG'
  const uncluttered = !!(cleanAllowed && clean)
  const guidance =
    format === 'SVG'
      ? source.spatial
        ? ui('保留可编辑投影线条和文字。精确遮挡、粒子与着色请用 PNG。')
        : source.action === 'light'
          ? ui('曲线和文字均可编辑。动态版本请在浏览器中打开。')
          : ui('保留可编辑的路径和文字。实时粒子尾迹请用 PNG。')
      : format === 'PNG'
        ? ui('按当前视角导出一张高清图，尺寸随画布比例联动。')
        : format === 'MP4'
          ? ui('逐帧生成 H.264 视频，无声。适合演示与分享。')
          : format === 'WebM'
            ? ui('逐帧生成无声 WebM 视频，适合嵌入网页。')
            : format === 'APNG'
              ? ui('保留完整色彩与细线，文件较大。请用浏览器查看动态效果。')
              : ui('适合聊天和网页。GIF 最多保留 256 色，精细渐变建议选择 APNG。')
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    const onEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return
      e.preventDefault()
      e.stopPropagation()
      if (caution.current?.open) caution.current.close()
      else requestClose()
    }
    window.addEventListener('keydown', onEscape, true)
    return () => {
      window.removeEventListener('keydown', onEscape, true)
      task.current?.abort()
      extendTask.current?.abort()
      latest.current.releasePrint?.()
      el.close()
    }
  }, [])
  const previewRatio = !issue && width && h && height !== undefined ? width / h : ratio
  // Freeze once per change of geometry, never once per resize. Publish only the
  // corresponding preview, then release the old blob after React detaches it.
  useLayoutEffect(() => {
    if (format !== 'SVG' || source.pending || preparing) {
      setVectorCapture(undefined)
      return
    }
    const frame = extra ?? latest.current
    try {
      setVectorCapture({ id: frame.id, draw: frame.freezeVector(vectorMotion) })
    } catch (e) {
      setVectorCapture(undefined)
      setError((e as Error).message)
    }
  }, [format, source.pending, vectorMotion, extra, preparing])
  useLayoutEffect(() => {
    if (!vectorCapture) {
      setVectorURL('')
      return
    }
    try {
      const w = Math.max(1, Math.min(1280, Math.round(1440 * previewRatio))),
        h = Math.max(1, Math.round(w / previewRatio))
      setVectorURL(URL.createObjectURL(vectorCapture.draw(w, h)))
    } catch (e) {
      setVectorURL('')
      setError((e as Error).message)
    }
  }, [vectorCapture, previewRatio])
  useEffect(
    () => () => {
      if (vectorURL) URL.revokeObjectURL(vectorURL)
    },
    [vectorURL],
  )
  useEffect(() => {
    if (format === 'SVG' && !source.pending) return
    if (busy) return
    const canvas = preview.current!
    const fit = Math.min(1.6, window.devicePixelRatio || 1)
    const pw = Math.max(1, Math.min(Math.round(610 * fit), Math.round(880 * previewRatio)))
    const ph = Math.max(1, Math.min(880, Math.round(pw / previewRatio)))
    if (canvas.width !== pw) canvas.width = pw
    if (canvas.height !== ph) canvas.height = ph
    const start = performance.now()
    let id = 0,
      last = -Infinity
    const path = { move: editor.move, keys: editor.keys }
    const moving = !!camera && path.move !== 'fixed'
    const extendedMovie = !!extra && movie
    const take =
      (moving || extendedMovie) && source.action !== 'live'
        ? (extra ?? latest.current).movie(uncluttered, undefined, path)
        : undefined
    const controller = new AbortController()
    const previewing = moving && editor.playing
    const padded = !moving && Math.abs(previewRatio / ratio - 1) > 1e-4
    const stage = padded ? document.createElement('canvas') : canvas
    if (padded) {
      const scale = Math.min(canvas.width / ratio, canvas.height)
      stage.width = Math.max(1, Math.round(scale * ratio))
      stage.height = Math.max(1, Math.round(scale))
    }
    const draw = async (now: number) => {
      if (now - last >= 1000 / 24 - 3) {
        try {
          const loop = extendedMovie && !moving && source.action === 'light'
          const t =
            previewing || loop ? (editor.cursor + (now - start) / (seconds * 1000)) % 1 : editor.cursor
          if (camera) editor.showTime(t, seconds)
          if (take) take(stage, t)
          else if (moving || extendedMovie) {
            // A changing time field needs a new set of paths for each
            // displayed sample. Never queue work behind the preview.
            const frame = latest.current
            const updated = extendedMovie && frame.prepare ? await frame.prepare(controller.signal) : frame
            if (controller.signal.aborted) return
            updated.movie(uncluttered, undefined, path)(stage, t)
          } else (extra ?? latest.current).preview(stage, 0, uncluttered)
          if (padded && !busy) {
            const c = canvas.getContext('2d')!
            c.fillStyle = getComputedStyle(canvas).getPropertyValue('--canvas').trim()
            c.fillRect(0, 0, canvas.width, canvas.height)
            c.drawImage(stage, (canvas.width - stage.width) / 2, (canvas.height - stage.height) / 2)
          }
        } catch (e) {
          if (!controller.signal.aborted) setError((e as Error).message)
          return
        }
        last = now
      }
      if (
        !busy &&
        (!extra || movie) &&
        (previewing || (!moving && source.action !== 'still' && source.action !== 'orbit'))
      )
        id = requestAnimationFrame(draw)
    }
    void draw(start)
    return () => {
      controller.abort()
      cancelAnimationFrame(id)
    }
  }, [
    ratio,
    previewRatio,
    busy,
    uncluttered,
    source.action,
    source.pending,
    format,
    movie,
    seconds,
    extra,
    camera,
    editor.move,
    editor.keys,
    editor.cursor,
    editor.playing,
  ])
  async function prepare(enable: boolean) {
    extendTask.current?.abort()
    setError('')
    setSaved('')
    if (!enable || !source.prepare) {
      source.releasePrint?.()
      setExtra(undefined)
      setPreparing(false)
      return
    }
    const task = new AbortController()
    extendTask.current = task
    setPreparing(true)
    try {
      const geometry = await source.prepare(task.signal)
      if (!task.signal.aborted) setExtra(geometry)
    } catch (e) {
      if (!task.signal.aborted) setError((e as Error).message)
    } finally {
      if (!task.signal.aborted) setPreparing(false)
    }
  }
  function requestClose() {
    task.current?.abort()
    dismiss()
  }
  async function save() {
    if (busy || preparing || issue || blocked || source.pending) return
    const controller = new AbortController()
    task.current = controller
    setSaved('')
    setError('')
    setProgress(0)
    let timeline: CaptureTime | undefined
    let restore: (() => void) | undefined
    let recording: ReturnType<ParticleClock['record']> | undefined
    try {
      if (movie) restore = source.beginMovie?.(width, h)
      if (movie && source.action === 'live') timeline = acquireTime?.()
      if (movie && (source.action === 'particles' || timeline)) {
        recording = source.clock?.()?.record()
        if (!recording && source.action === 'particles') throw Error('粒子播放已中断，请重新导出。')
      }
      const light = timeline && source.lightClock?.()
      const draw =
        movie && source.action !== 'live' ? current.movie(uncluttered, undefined, route) : undefined
      const capture = async (c: HTMLCanvasElement, p: number) => {
        // Both encoders have already waited for this exact timeline sample.
        // Complete only this frame, then release it before advancing time.
        const frame = latest.current
        const geometry = !draw && extra && frame.prepare ? await frame.prepare(controller.signal) : frame
        controller.signal.throwIfAborted()
        if (p > 0) recording?.advance(1 / fps)
        const phase = light ? (light.start + (p * seconds * light.speed) / 4) % 1 : undefined
        const render = draw ?? geometry.movie(uncluttered, phase, route)
        render(c, p)
        if (camera) editor.showTime(p, seconds)
        const proof = preview.current
        if (proof && Math.round(p * frames) % 4 === 0)
          proof.getContext('2d')?.drawImage(c, 0, 0, proof.width, proof.height)
      }
      const file = video
        ? await encodeVideo(
            { format, width, height: h, seconds, fps },
            capture,
            timeline?.ready,
            controller.signal,
            setProgress,
          )
        : movie
          ? await renderMovie(
              { format, width, height: h, seconds, frames },
              capture,
              timeline?.ready,
              controller.signal,
              setProgress,
            )
          : format === 'SVG'
            ? vectorCapture!.draw(width, h)
            : await current.raster(width, h, uncluttered, refine && scale > 1)
      controller.signal.throwIfAborted()
      const snapshotId = format === 'SVG' ? vectorCapture!.id : current.id
      const name =
        'vector-field-' + (source.spatial ? '3d-' : '2d-') + snapshotId + '.' + format.toLowerCase()
      download(file, name)
      setSaved(ui('已导出 ') + format + ' · ' + (file.size / 1048576).toFixed(2) + ' MB')
    } catch (e) {
      if (!controller.signal.aborted) setError((e as Error).message)
    } finally {
      timeline?.release()
      recording?.release()
      restore?.()
      task.current = null
      setProgress(null)
    }
  }
  return (
    <dialog
      className="studio"
      data-custom={!!custom}
      data-format={format}
      data-snapshot={current.id}
      aria-labelledby="studio-title"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault()
        requestClose()
      }}
      onClick={(e) => {
        if (e.target === dialog.current && !busy) requestClose()
      }}
    >
      <div>
        <header>
          <div>
            <small>EXPORT　/　{source.spatial ? '3D' : '2D'}</small>
            <h2 id="studio-title">{ui('导出中心')}</h2>
          </div>
          <button
            className="studio-close"
            title={ui('关闭')}
            aria-label={ui('关闭导出')}
            onClick={requestClose}
          >
            <Glyph name="close" />
          </button>
        </header>
        <div className="studio-body">
          <section className="studio-preview">
            <div>
              <span>{busy ? ui('正在生成') : source.stale ? ui('上次有效画面') : ui('画面预览')}</span>
              <span>
                {source.spatial ? '3D' : '2D'}　/　
                {movie
                  ? camera && editor.move !== 'fixed'
                    ? ui(
                        ({ orbit: '镜头环绕', custom: '自定义运镜', push: '镜头推进' } as const)[editor.move],
                      )
                    : displayName(caption[source.action])
                  : format === 'SVG' && vectorMotion && source.action === 'light' && !source.spatial
                    ? ui('循环矢量图')
                    : ui('当前画面')}
              </span>
            </div>
            <div className="proof">
              <canvas
                ref={preview}
                hidden={!!vectorURL}
                aria-label={ui('导出预览')}
                {...(custom && !busy ? editor.canvas : {})}
              />
              {vectorURL && <img src={vectorURL} alt={ui('SVG 实际导出效果')} />}
            </div>
            <div>
              <span>{issue ? ui('检查尺寸') : width + ' × ' + h + ' px'}</span>
              <span>{movie && !blocked ? seconds + ui(' 秒 · ') + frames + ui(' 帧') : format}</span>
            </div>
            {camera && !blocked && <ShotEditor editor={editor} seconds={seconds} disabled={busy} />}
          </section>
          <section className="studio-settings">
            <fieldset
              disabled={busy}
              onChange={() => {
                setError('')
                setSaved('')
              }}
            >
              <legend>{ui('文件格式')}</legend>
              <div className="formats">
                {options.map(([kind, desc]) => (
                  <button
                    key={kind}
                    aria-pressed={format === kind}
                    onClick={() => {
                      if ((kind !== 'PNG' && kind !== 'SVG') !== movie) {
                        setWidth(movie ? 3840 : 960)
                        setHeight(undefined)
                      }
                      setFormat(kind)
                      setSaved('')
                      setError('')
                    }}
                  >
                    <b>{kind}</b>
                    <small>{displayName(desc)}</small>
                  </button>
                ))}
              </div>
              <p>{guidance}</p>
              <div className="studio-size">
                <label htmlFor="file-width">{ui('输出尺寸')}</label>
                <NumberEntry
                  id="file-width"
                  prefix="W"
                  aria-label={ui('输出宽度')}
                  value={width || ''}
                  step="1"
                  min={64}
                  max={8192}
                  onChange={(e) => setWidth(+e.target.value)}
                />
                <button
                  aria-label={ui('锁定宽高比')}
                  title={ui('锁定宽高比')}
                  aria-pressed={height === undefined}
                  onClick={() => setHeight(height === undefined ? h : undefined)}
                >
                  <Glyph name={height === undefined ? 'link' : 'unlink'} size={15} />
                </button>
                <NumberEntry
                  prefix="H"
                  aria-label={ui('输出高度')}
                  step="1"
                  min={64}
                  max={8192}
                  value={h || ''}
                  onChange={(e) => {
                    const n = +e.target.value
                    if (height === undefined)
                      setWidth(video ? 2 * Math.round((n * ratio) / 2) : Math.round(n * ratio))
                    else setHeight(n)
                  }}
                />
                <span>px</span>
              </div>
              <div className="studio-choice">
                {(movie ? [640, 960, 1280, 1920, 3840] : [1280, 1920, 3840]).map((n) => (
                  <button
                    key={n}
                    title={n + ' px'}
                    aria-pressed={width === n && height === undefined}
                    onClick={() => {
                      setWidth(n)
                      setHeight(undefined)
                      setSaved('')
                    }}
                  >
                    {n === 3840 && movie ? '4K' : n}
                  </button>
                ))}
                {!movie && (
                  <button
                    type="button"
                    title="3840 × 2160 px"
                    aria-pressed={width === 3840 && height === 2160}
                    onClick={() => {
                      setWidth(3840)
                      setHeight(2160)
                      setSaved('')
                    }}
                  >
                    4K UHD
                  </button>
                )}
              </div>
              {movie && !blocked && (
                <>
                  <div className="studio-row">
                    {ui('时长')}
                    <div className="studio-choice">
                      {(video ? [2, 4, 6, 10, 15] : [2, 4, 6]).map((v) => (
                        <button
                          key={v}
                          aria-pressed={seconds === v}
                          onClick={() => {
                            setSeconds(v)
                            setSaved('')
                          }}
                        >
                          {v}
                          {ui(' 秒')}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="studio-row">
                    {ui('帧率')}
                    <div className="studio-choice">
                      {[12, 24, 30, 60].map((v) => (
                        <button
                          key={v}
                          aria-pressed={fps === v}
                          onClick={() => {
                            setFps(v)
                            setSaved('')
                          }}
                        >
                          {v} fps
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}
              {camera && <CameraModes editor={editor} still={source.action === 'orbit'} />}
              {(source.prepare || extra || preparing) && !blocked && (
                <>
                  <label>
                    <input
                      type="checkbox"
                      className="tac-switch"
                      checked={!!extra || preparing}
                      disabled={source.pending}
                      onChange={(e) => void prepare(e.target.checked)}
                    />
                    {ui('补全流线与光迹')}
                  </label>
                  <p className="extension-note">
                    {movie && source.action === 'live'
                      ? ui('按各帧的方程延伸场线，导出耗时会增加。')
                      : ui('按原方程向采样框外延伸，遇奇点停止。')}
                    {extra && !(movie && source.action === 'live') && (
                      <span data-extended={extra.extended}>
                        {' '}
                        {ui('已延展')} {extra.extended}
                        {extra.unresolved > 0 && ' · ' + ui('达到步数上限') + ' ' + extra.unresolved}
                      </span>
                    )}
                  </p>
                </>
              )}
              {format === 'SVG' && source.action === 'light' && !source.spatial && (
                <label>
                  <input
                    type="checkbox"
                    className="tac-switch"
                    checked={vectorMotion}
                    onChange={(e) => setVectorMotion(e.target.checked)}
                  />
                  {ui('光迹循环播放')}
                </label>
              )}
              {format === 'PNG' && (
                <label>
                  <input
                    type="checkbox"
                    className="tac-switch"
                    checked={refine && scale > 1}
                    disabled={scale <= 1}
                    onChange={(e) => setRefine(e.target.checked)}
                  />
                  {ui('精细抗锯齿')}
                  {scale > 1 ? ' · ' + scale.toFixed(2) + '×' : ui(' · 已达原生高分辨率')}
                </label>
              )}
              {refine && scale > 1 && (
                <p>
                  {Math.floor(width * scale)} × {Math.floor(h * scale)} → {width} × {h} px
                </p>
              )}
              {movie && !blocked && fps === 60 && format === 'GIF' && (
                <p>{ui('部分播放器会减慢 60 fps GIF。需要精确帧时请选 APNG。')}</p>
              )}
              {cleanAllowed && (
                <label>
                  <input
                    type="checkbox"
                    className="tac-switch"
                    checked={clean}
                    onChange={(e) => setClean(e.target.checked)}
                  />
                  {source.spatial ? ui('纯画面 · 隐藏边框、坐标和图例') : ui('纯画面 · 隐藏网格、坐标和图例')}
                </label>
              )}
            </fieldset>
            {blocked && (
              <p className="export-help">
                {ui('当前画面静止。')}
                {source.activate
                  ? ui('切换到光迹后即可导出循环动图。')
                  : ui('请先播放粒子或时间轴，再打开导出。')}
              </p>
            )}
            {(source.pending || preparing) && <p>{ui('正在准备完整场线，请稍候…')}</p>}
            {movie && !blocked && source.action === 'live' && (
              <p>{ui('逐帧等待采样完成。缓存场使用最近的采样时刻。')}</p>
            )}
            {movie && source.action === 'light' && <p>{ui('选定时长内走完一个光迹循环，首尾平滑衔接。')}</p>}
            {movie && source.action === 'particles' && (
              <p>{ui('逐帧计算粒子位置。编码耗时不影响播放速度。')}</p>
            )}
            {movie && editor.move === 'orbit' && camera && (
              <p>{ui('相机绕目标旋转一周，不改变工作台视角。')}</p>
            )}
          </section>
        </div>
        <footer>
          <div role="status">
            {busy && movie ? (
              <>
                <progress max={frames} value={progress} /> {progress} / {frames}
                {ui(' 帧')}
              </>
            ) : busy ? (
              ui('正在生成…')
            ) : error || issue ? (
              <span className="export-warning">{diagnostic(error || issue || '')}</span>
            ) : (
              saved || (source.stale ? ui('将导出上次有效画面') : ui('在本机处理，不上传数据'))
            )}
          </div>
          {busy ? (
            <button className="danger-action" onClick={() => task.current?.abort()}>
              {ui('取消生成')}
            </button>
          ) : blocked && source.activate ? (
            <CommandButton onClick={() => source.activate?.()}>{ui('切换到光迹')}</CommandButton>
          ) : (
            <CommandButton
              disabled={!!issue || blocked || preparing || source.pending || (format === 'SVG' && !vectorURL)}
              onClick={() => (scratch ? caution.current?.showModal() : save())}
            >
              {ui('导出 ') + format}
            </CommandButton>
          )}
        </footer>
      </div>
      <dialog
        className="studio-caution"
        ref={caution}
        aria-labelledby="size-title"
        onCancel={(e) => {
          e.stopPropagation()
        }}
      >
        <h3 id="size-title">{ui('导出任务较大')}</h3>
        <strong>
          {format} · {width} × {h} · {fps} fps · {frames}
          {ui(' 帧')}
        </strong>
        <p>
          {ui('逐帧处理预计需要约 ')}
          {scratch}
          {ui(' MiB 临时内存，另需保存压缩后的文件。')}
        </p>
        <p>{ui('浏览器无法读取剩余内存。资源不足时标签页可能关闭，建议先保存场景。')}</p>
        <div>
          <button onClick={() => caution.current?.close()}>{ui('返回调整')}</button>
          <CommandButton
            onClick={() => {
              caution.current?.close()
              void save()
            }}
          >
            {ui('仍然导出')}
          </CommandButton>
        </div>
      </dialog>
    </dialog>
  )
}
