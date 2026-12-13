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

type Format = 'PNG' | 'SVG' | 'GIF' | 'APNG'
type Action = 'particles' | 'light' | 'orbit' | 'live' | 'still'
type Draw = (canvas: HTMLCanvasElement, phase: number) => void
interface Studio {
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
  movie: (clean: boolean, fixedPhase?: number) => Draw
  clean?: boolean
  activate?: () => void
}
const options: [Format, string][] = [
  ['PNG', '高清静图'],
  ['SVG', '矢量图'],
  ['GIF', '通用动图'],
  ['APNG', '无损动图'],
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
          title={ui('导出图像与动图')}
          aria-haspopup="dialog"
        >
          <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
            <path d="M10 2v10m-4-4 4 4 4-4M3 12v5h14v-5" />
          </svg>
          <span>{ui('导出')}</span>
        </button>
      </RailTools>
      <button onClick={launch} aria-haspopup="dialog" className="open-studio">
        {ui('导出图像与动图')}
        <span>PNG · SVG · GIF · APNG ↗</span>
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
  const [seconds, setSeconds] = useState(4),
    [fps, setFps] = useState(24)
  const [vectorMotion, setVectorMotion] = useState(true)
  const [vectorURL, setVectorURL] = useState('')
  const vectorCapture = useRef<{ id: number; draw: ReturnType<Studio['freezeVector']> } | null>(null)
  const [clean, setClean] = useState(false)
  const [refine, setRefine] = useState(false)
  const caution = useRef<HTMLDialogElement>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState(''),
    [saved, setSaved] = useState('')
  const movie = format === 'GIF' || format === 'APNG',
    busy = progress !== null
  const ratio = (typeof source.ratio === 'function' ? source.ratio() : source.ratio) || 1.6
  const h = Math.max(1, Math.round((width || 0) / ratio))
  const blocked = movie && source.action === 'still'
  const frames = fps * seconds
  const issue = movie
    ? movieLimits({ format, width, height: h, frames, seconds })
    : ![width, h].every((n) => Number.isInteger(n) && n >= 64 && n <= 8192) || width * h > 32 * 1024 * 1024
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
      el.close()
    }
  }, [])
  useEffect(() => {
    if (format !== 'SVG' || source.pending) return
    // A download at another size still represents exactly the previewed instant.
    // Starting a save must not retake the snapshot while the time bar advances.
    const frame = latest.current
    try {
      const draw = frame.freezeVector(vectorMotion)
      const url = URL.createObjectURL(draw(1280, Math.round(1280 / ratio)))
      vectorCapture.current = { id: frame.id, draw }
      setVectorURL(url)
      return () => {
        vectorCapture.current = null
        URL.revokeObjectURL(url)
        setVectorURL('')
      }
    } catch (e) {
      setError((e as Error).message)
    }
  }, [format, source.pending, vectorMotion, ratio])
  useEffect(() => {
    if (format === 'SVG' && !source.pending) return
    const canvas = preview.current!
    const fit = Math.min(1.6, window.devicePixelRatio || 1)
    canvas.width = Math.round(610 * fit)
    canvas.height = Math.min(880, Math.round(canvas.width / ratio))
    let id = 0,
      last = -Infinity
    const start = performance.now()
    let orbit: Draw | undefined
    const draw = (now: number) => {
      if (now - last >= 65) {
        try {
          if (!busy && movie && source.action === 'orbit') orbit ??= source.movie(uncluttered)
          if (orbit) orbit(canvas, (now - start) / (seconds * 1000))
          else latest.current.preview(canvas, 0, uncluttered)
        } catch (e) {
          setError((e as Error).message)
          return
        }
        last = now
      }
      if (!busy && latest.current.action !== 'still' && (source.action !== 'orbit' || !!orbit))
        id = requestAnimationFrame(draw)
    }
    draw(performance.now())
    return () => cancelAnimationFrame(id)
  }, [ratio, busy, uncluttered, source.action, source.pending, format, seconds, vectorMotion])
  function requestClose() {
    task.current?.abort()
    dismiss()
  }
  async function save() {
    if (busy || issue || blocked || source.pending) return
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
      const draw = movie && source.action !== 'live' ? source.movie(uncluttered) : undefined
      const file = movie
        ? await renderMovie(
            { format, width, height: h, seconds, frames },
            (c, p) => {
              if (p > 0) recording?.advance(1 / fps)
              const phase = light ? (light.start + (p * seconds * light.speed) / 4) % 1 : undefined
              const render = draw ?? latest.current.movie(uncluttered, phase)
              render(c, p)
              const proof = preview.current
              if (proof && Math.round(p * frames) % 4 === 0)
                proof.getContext('2d')?.drawImage(c, 0, 0, proof.width, proof.height)
            },
            timeline?.ready,
            controller.signal,
            setProgress,
          )
        : format === 'SVG'
          ? vectorCapture.current!.draw(width, h)
          : await source.raster(width, h, uncluttered, refine && scale > 1)
      controller.signal.throwIfAborted()
      const snapshotId = format === 'SVG' ? vectorCapture.current!.id : source.id
      const name = 'vector-field-' + (source.spatial ? '3d-' : '2d-') + snapshotId + '.' + format.toLowerCase()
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
            <h2 id="studio-title">{ui('导出图像与动图')}</h2>
          </div>
          <button
            className="studio-close"
            title={ui('关闭')}
            aria-label={ui('关闭导出')}
            onClick={requestClose}
          >
            ×
          </button>
        </header>
        <div className="studio-body">
          <section className="studio-preview">
            <div>
              <span>{busy ? ui('正在生成') : source.stale ? ui('上次有效画面') : ui('画面预览')}</span>
              <span>
                {source.spatial ? '3D' : '2D'}　/　
                {movie
                  ? displayName(caption[source.action])
                  : format === 'SVG' && vectorMotion && source.action === 'light' && !source.spatial
                    ? ui('循环矢量图')
                    : ui('当前画面')}
              </span>
            </div>
            <div className="proof">
              <canvas ref={preview} hidden={!!vectorURL} aria-label={ui('导出预览')} />
              {vectorURL && <img src={vectorURL} alt={ui('SVG 实际导出效果')} />}
            </div>
            <div>
              <span>{issue ? ui('检查尺寸') : width + ' × ' + h + ' px'}</span>
              <span>{movie && !blocked ? seconds + ui(' 秒 · ') + frames + ui(' 帧') : format}</span>
            </div>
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
                      if ((kind === 'GIF' || kind === 'APNG') !== movie) setWidth(movie ? 3840 : 960)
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
                <label htmlFor="file-width">{ui('输出宽度')}</label>
                <NumberEntry
                  id="file-width"
                  aria-label={ui('输出宽度')}
                  value={width || ''}
                  step="1"
                  min={64}
                  max={8192}
                  onChange={(e) => setWidth(+e.target.value)}
                />
                <span>px</span>
              </div>
              <div className="studio-choice">
                {(movie ? [640, 960, 1280, 1920, 3840] : [1280, 1920, 3840]).map((n) => (
                  <button
                    key={n}
                    title={n + ' px'}
                    aria-pressed={width === n}
                    onClick={() => {
                      setWidth(n)
                      setSaved('')
                    }}
                  >
                    {n === 3840 ? (movie ? '4K' : '4K · 3840') : n}
                  </button>
                ))}
              </div>
              {movie && !blocked && (
                <>
                  <div className="studio-row">
                    {ui('时长')}
                    <div className="studio-choice">
                      {[2, 4, 6].map((v) => (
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
            {source.pending && <p>{ui('正在准备完整场线，请稍候…')}</p>}
            {movie && !blocked && source.action === 'live' && (
              <p>{ui('逐帧等待采样完成。缓存场使用最近的采样时刻。')}</p>
            )}
            {movie && source.action === 'light' && <p>{ui('选定时长内走完一个光迹循环，首尾平滑衔接。')}</p>}
            {movie && source.action === 'particles' && (
              <p>{ui('逐帧计算粒子位置。编码耗时不影响播放速度。')}</p>
            )}
            {movie && source.action === 'orbit' && <p>{ui('相机绕目标旋转一周，不改变工作台视角。')}</p>}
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
              disabled={!!issue || blocked || source.pending || (format === 'SVG' && !vectorURL)}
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
