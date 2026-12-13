// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { continuePaths } from './continuePaths'
import { measurePath } from '../field/measure'
import { equilibria } from '../field/equilibria'
import { annotations } from '../render/measure'
import { MeasurementPanel, MeasurementOverlay } from './Measurements'
import { Glyph } from '../editor/Glyph'
import { screenRatio } from '../render/screen-budget'
import type { ParticleClock } from '../render/particle-clock'
import { useLanguage } from '../platform/locale'
import { ui, displayName } from '../platform/messages'
import { CommandButton } from './CommandButton'
import { useViewCommands } from './WorkbenchNavigation'
import { CoordinateEntry, ProbeReadout, ProbeVector } from './ProbeReadout'
import { RailTools } from './ControlRail'
import { useLayoutEffect, useMemo, useSyncExternalStore, useRef, useState } from 'react'
import type { Axes, Environment, Program, SampleBatch } from '../contracts'
import { probeReader } from '../field/probe'
import { betweenViews, handover } from '../render/reproject'
import { paint } from '../render/canvas'
import { fieldGeometry } from '../render/field'
import { figure } from '../render/figure'
import type { Camera, ColorDomain, PlotStyle } from '../contracts'
import { home } from '../scene/defaults'
import type { DocumentHistory } from './history'
import { LightLayer } from './LightLayer'
import { lightScene, shiftedLight } from '../render/light'
import { LightControls } from './AnimationControls'
import { TracerLayer } from './TracerLayer'
import { AnimationControls } from './AnimationControls'
import { GridDensity } from './DisplayModes'
import { FlowControls } from './FlowControls'
import type { FlowConfig } from '../contracts'
import { ImageExport } from './ImageExport'
import { viewport, zoomAbout, plotWindow, coveredCamera, bufferState } from '../render/geometry'
import type { Plane, Point } from '../render/geometry'

import { ProbeStatus, BackgroundControls, Particles } from './AnalysisControls'
interface Props {
  guideProbe?: Point
  consumeProbe: (v: undefined) => void
  cachedFrame?: import('../contracts').SequenceFrame
  planId: number
  baseAxes: Plane
  fill: boolean
  reportBounds: (bounds: { bounds: Plane; pixels: number }) => void
  animation: import('../contracts').AnimationSettings
  flow: FlowConfig
  interacting: boolean
  batch: SampleBatch
  programs: Axes<Program>
  environment?: Environment
  vector?: boolean
  axes: Plane
  style: PlotStyle
  colors: ColorDomain
  history: DocumentHistory
  stale: boolean
}
import { shortNumber as format } from './probeFormat'
export function FieldPanel({
  guideProbe,
  consumeProbe,
  cachedFrame,
  batch: snapshot,
  flow,
  planId,
  baseAxes,
  fill,
  reportBounds,
  animation,
  interacting,
  programs,
  axes,
  environment,
  vector,
  style,
  colors,
  history,
  stale,
}: Props) {
  const language = useLanguage()
  const batch = snapshot
  const [planting, setPlanting] = useState(false)
  const [drawing, setDrawing] = useState(false)
  function drawPath(enabled: boolean) {
    setDrawing(enabled)
    if (!enabled) return
    setPlanting(false)
    setHover(null)
    canvas.current?.focus({ preventScroll: true })
    canvas.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  const configureFlow = (patch: Partial<FlowConfig>) =>
    history.configure({ flow: { ...history.snapshot().settings.flow, ...patch } })
  const requestedCamera = useSyncExternalStore(history.subscribe, history.cameraSnapshot)
  const setCamera = (camera: Camera) => history.configure({ camera })
  const luminous = animation.plane && !!animation.light
  const phase = useRef(0)
  const particleClock = useRef<ParticleClock | null>(null)
  const tracerCanvas = useRef<HTMLCanvasElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [pinned, setPinned] = useState<Point>([1, 2])
  const [tracking, setTracking] = useState(false)
  const [hover, setHover] = useState<Point | null>(null)
  const [locked, setLocked] = useState(false)
  const [editing, setEditing] = useState(false)
  const [inputs, setInputs] = useState(['1', '2'])
  const [message, setMessage] = useState('')
  const [size, setSize] = useState({ width: 0, height: 0 })
  const geometry = useMemo(
    () => fieldGeometry(axes, batch, style, colors, animation.plane ? animation.color : undefined),
    [axes, batch, style, colors, animation.plane, animation.color],
  )
  const desired = useMemo(
    () =>
      plotWindow(
        size.width,
        size.height,
        baseAxes,
        requestedCamera,
        batch.flow?.mode,
        batch.flow?.mode === 'grid',
      ),
    [size, baseAxes, requestedCamera, batch.flow?.mode],
  )
  const coverage = bufferState(desired.bounds, axes)
  const camera = useMemo(
    () =>
      fill && coverage === 'exhausted' && size.width
        ? coveredCamera(requestedCamera, desired.bounds, axes)
        : requestedCamera,
    [fill, coverage, size.width, requestedCamera, desired, axes],
  )
  const fig = useMemo(
    () =>
      figure(
        size.width,
        size.height,
        baseAxes,
        geometry,
        camera,
        style,
        colors,
        !fill,
        !!cachedFrame,
        language,
      ),
    [size, baseAxes, geometry, camera, style, colors, fill, cachedFrame, language],
  )
  // Worker frame buffers are transferred afresh. A shared sheet id certifies
  // identical geometry, but the projection and colour scale may still change.
  const drift = batch.lightDrift
  // Project once per world sheet. During a drag the origin changes, not
  // the paths, the brightness phase or the spacing of their light pulses.
  const sheet = useMemo(() => {
    const data = batch.lightPaths
    if (!luminous || !data || !size.width) return
    const px = fig.scale / fig.field.unit
    const width = (axes[0].max - axes[0].min) * px
    const height = (axes[1].max - axes[1].min) * px
    const sheetClip = fill ? { x: fig.ox - width / 2, y: fig.oy - height / 2, width, height } : fig.clip
    const source = lightScene(
      data,
      { ...fig, clip: sheetClip },
      colors,
      animation.color === 'solid',
      batch.lightSeeds,
      (drift?.span ?? 0) * px,
    )
    return { source, base: fig, region: sheetClip, px }
  }, [
    luminous,
    drift?.id ?? batch.lightPaths,
    planId,
    animation.color,
    fill,
    fig.field.cx,
    fig.field.cy,
    fig.scalar?.grid.heat,
    style.theme,
    style.colorScale,
    colors.min,
    colors.max,
    colors.positiveMin,
    size.width,
    size.height,
  ])
  const dx = (drift?.offset ?? 0) * (sheet?.px ?? 1)
  const light = useMemo(
    () => sheet && shiftedLight(sheet.source, dx, betweenViews(sheet.base, fig), fig.clip),
    [sheet, dx, fig],
  )
  const [deviceRatio, setDpr] = useState(window.devicePixelRatio || 1)
  const dpr = screenRatio(size.width, size.height, deviceRatio, 4_600_000)
  const layerRatio = screenRatio(
    size.width,
    size.height,
    deviceRatio,
    navigator.hardwareConcurrency <= 4 ? 1_300_000 : 2_600_000,
  )
  useLayoutEffect(() => {
    const target = canvas.current!
    function resize() {
      const width = target.clientWidth,
        height = target.clientHeight
      setSize((old) => (old.width === width && old.height === height ? old : { width, height }))
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(target)
    const media = matchMedia('(resolution: ' + deviceRatio + 'dppx)')
    const resolution = () => setDpr(window.devicePixelRatio || 1)
    media.addEventListener('change', resolution)
    return () => {
      observer.disconnect()
      media.removeEventListener('change', resolution)
    }
  }, [deviceRatio])
  const fieldKey = JSON.stringify([planId, environment?.time, environment?.values])
  const lastFrame = useRef<{ field: typeof geometry; camera: Camera; axes: Plane; key: string } | null>(null)
  useLayoutEffect(() => {
    const target = canvas.current!
    if (!size.width || !size.height) return
    const moving = lastFrame.current?.field === geometry && lastFrame.current.camera !== camera
    const prev = lastFrame.current
    lastFrame.current = { field: geometry, camera, axes, key: fieldKey }
    const w = Math.round(size.width * dpr),
      h = Math.round(size.height * dpr)
    const start = performance.now()
    let prior: HTMLCanvasElement | undefined
    if (
      prev &&
      fill &&
      !cachedFrame &&
      prev.key === fieldKey &&
      Math.abs(Math.log(camera.zoom / prev.camera.zoom)) < 1.1 &&
      axes !== prev.axes &&
      geometry.flow?.mode === 'densityB' &&
      prev.field.flow?.mode === 'densityB' &&
      prev.field.flow.lines.length > 5 &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      const prevFig = figure(
        size.width,
        size.height,
        baseAxes,
        prev.field,
        camera,
        style,
        colors,
        false,
        false,
        language,
      )
      prior = document.createElement('canvas')
      // Labels and scalar values stay current during the transition.
      paint(prior, { ...fig, curves: prevFig.curves, tile: prevFig.tile }, w, h)
    }
    paint(target, fig, w, h, moving)
    const cancel = prior ? handover(target, prior) : undefined
    target.dataset.paintMs = String(performance.now() - start)
    const settle = !cachedFrame && moving ? window.setTimeout(() => paint(target, fig, w, h), 100) : undefined
    target.dataset.drawnRevision = String(batch.id)
    target.dataset.frame = String(Number(target.dataset.frame ?? 0) + 1)
    return () => {
      clearTimeout(settle)
      cancel?.()
    }
  }, [fig, size, dpr, batch, geometry, camera, cachedFrame])
  const view = viewport(
    size.width,
    size.height,
    baseAxes,
    camera,
    batch.flow?.mode,
    batch.flow?.mode === 'grid',
  )
  const lastZoomOut = useRef(-Infinity)
  const continuousZoomOut = useRef(false)
  const latest = useRef({ size, baseAxes, mode: batch.flow?.mode })
  useLayoutEffect(() => {
    latest.current = { size, baseAxes, mode: batch.flow?.mode }
  })
  useLayoutEffect(() => {
    const target = canvas.current!
    function wheel(e: WheelEvent) {
      e.preventDefault()
      const { size, baseAxes, mode } = latest.current
      const camera = history.cameraSnapshot()
      const view = viewport(size.width, size.height, baseAxes, camera, mode, mode === 'grid')
      const r = target.getBoundingClientRect()
      const anchor = view.world([e.clientX - r.left, e.clientY - r.top])
      const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? target.clientHeight : 1)
      const next = zoomAbout(camera, anchor, Math.exp(-Math.max(-500, Math.min(500, delta)) * 0.002))
      const now = performance.now()
      continuousZoomOut.current = delta > 0 && now - lastZoomOut.current < 135
      lastZoomOut.current = delta > 0 ? now : -Infinity
      history.configure({ camera: next })
    }
    target.addEventListener('wheel', wheel, { passive: false })
    return () => target.removeEventListener('wheel', wheel)
  }, [history])
  const drag = useRef<{
    id: number
    x: number
    y: number
    camera: Camera
    scale: number
    moved: boolean
  } | null>(null)
  const settleTimer = useRef(0)
  const lastBounds = useRef('')
  const lastUrgent = useRef(-Infinity)
  function scheduleBounds(delay = 135) {
    clearTimeout(settleTimer.current)
    if (!fill || !size.width || !size.height) return
    const approachingEdge =
      !drag.current &&
      continuousZoomOut.current &&
      performance.now() - lastZoomOut.current < 135 &&
      desired.bounds.some((a, i) => (a.max - a.min) / (axes[i].max - axes[i].min) > 0.9)
    const urgent = coverage === 'exhausted' || approachingEdge
    if (coverage === 'covered' && !urgent) return
    if (drag.current && !urgent) return
    const signature = desired.bounds.map((a) => [a.min, a.max]).join('/') + '/' + desired.pixels
    if (lastBounds.current === signature) return
    const submit = () => {
      lastBounds.current = signature
      lastUrgent.current = performance.now()
      reportBounds({ bounds: desired.bounds, pixels: desired.pixels })
    }
    const wait = urgent ? Math.max(0, 95 - (performance.now() - lastUrgent.current)) : delay
    if (!wait) submit()
    else settleTimer.current = window.setTimeout(submit, wait)
  }
  useLayoutEffect(() => {
    if (!fill || coverage === 'covered') lastBounds.current = ''
    scheduleBounds()
    return () => clearTimeout(settleTimer.current)
  }, [size, desired, fill, coverage, axes])
  function chooseMode(mode: FlowConfig['mode'] | 'particles' | 'light') {
    if (mode !== 'grid') setPlanting(false)
    const distribution = mode === 'particles' || mode === 'light' ? 'grid' : mode
    const next = plotWindow(
      size.width,
      size.height,
      baseAxes,
      camera,
      distribution,
      distribution === 'grid' && flow.seeds.length > 0,
    )
    const pixels = fill ? next.pixels : next.view.scale * Math.max(...baseAxes.map((a) => a.max - a.min))
    if (fill) reportBounds({ bounds: next.bounds, pixels: next.pixels })
    history.configure({
      animation: {
        ...animation,
        plane: mode === 'particles' || mode === 'light',
        light: mode === 'light',
        ...(mode === 'light' ? { playing: true } : {}),
      },
      flow: {
        ...flow,
        mode: distribution,
        referencePixels: Math.max(1, Math.min(1048576, pixels)),
      },
    })
  }
  function world(e: React.PointerEvent<HTMLCanvasElement>): Point | null {
    const b = e.currentTarget.getBoundingClientRect(),
      pixel: Point = [e.clientX - b.left, e.clientY - b.top],
      p = view.world(pixel)
    const clip = fig.clip
    if (
      pixel[0] < clip.x ||
      pixel[0] > clip.x + clip.width ||
      pixel[1] < clip.y ||
      pixel[1] > clip.y + clip.height
    )
      return null
    return axes.every((a, i) => p[i] >= a.min && p[i] <= a.max) ? p : null
  }
  function pin(p: Point) {
    setLocked(true)
    setPinned(p)
    setHover(null)
    setInputs(p.map(String))
    setMessage('')
  }
  // Carry the lab's measurement once. Returning home must never reset a later
  // probe selection, and there is no extra field in the saved scene format.
  useLayoutEffect(() => {
    if (!guideProbe) return
    pin(guideProbe)
    consumeProbe(undefined)
  }, [guideProbe, consumeProbe])
  const p = (!locked && hover) || pinned
  const lower = view.world([fig.clip.x, fig.clip.y + fig.clip.height]),
    upper = view.world([fig.clip.x + fig.clip.width, fig.clip.y])
  const { measure, equilibria: showRoots } = history.snapshot().settings
  const measurement = useMemo(
    () => measure && measurePath(measure, programs, environment),
    [measure, programs, environment],
  )
  const roots = useMemo(
    () =>
      showRoots && size.width
        ? equilibria(programs, environment, [
            { min: lower[0], max: upper[0], count: 18 },
            { min: lower[1], max: upper[1], count: 18 },
          ])
        : [],
    [showRoots, programs, environment, fig],
  )
  const notes = useMemo(() => annotations(fig, measurement, roots), [fig, measurement, roots])
  const setMeasure = (path?: import('../contracts').MeasurePath) => history.configure({ measure: path })
  const readPoint = useMemo(() => probeReader(programs, environment), [programs, environment])
  const result = useMemo(() => readPoint(p), [readPoint, p])
  const [left, top] = view.pixel(p)
  const inside = axes.every((axis, i) => p[i] >= axis.min && p[i] <= axis.max)
  useViewCommands(
    () => setCamera(home(baseAxes)),
    () => {
      setPlanting(false)
      setDrawing(false)
    },
  )
  return (
    <div className="field-panel">
      <RailTools area="bounds">
        <output aria-label={ui('实际可见范围')}>
          <span>{ui('当前视口')}</span>
          <span>
            x [{format(lower[0])}, {format(upper[0])}]
          </span>
          <span>
            y [{format(lower[1])}, {format(upper[1])}]
          </span>
        </output>
      </RailTools>
      <RailTools area="display">
        <FlowControls
          light={luminous}
          particles={animation.plane}
          chooseMode={chooseMode}
          gridDensity={
            <GridDensity
              axes={baseAxes}
              change={(count) =>
                history.configure({
                  axes: [
                    { ...baseAxes[0], count },
                    { ...baseAxes[1], count },
                  ],
                  reference: null,
                })
              }
            />
          }
          config={flow}
          result={batch.flow}
          packedArrows={cachedFrame?.arrows?.length ? cachedFrame.arrows.length / 5 : undefined}
          configure={configureFlow}
          planting={planting}
          interacting={interacting}
          cached={!!cachedFrame}
          toggle={() => {
            setDrawing(false)
            setPlanting((v) => !v)
            canvas.current?.focus({ preventScroll: true })
          }}
          referencePixels={(mode) =>
            Math.max(
              1,
              Math.min(
                1048576,
                viewport(size.width, size.height, baseAxes, camera, mode).scale *
                  Math.max(...axes.map((a) => a.max - a.min)),
              ),
            )
          }
        />
        {luminous && (
          <LightControls
            value={animation}
            count={light?.count}
            change={(patch) => history.configure({ animation: { ...animation, ...patch } })}
          />
        )}
        {animation.plane && !luminous && (
          <AnimationControls
            value={animation}
            change={(patch) => history.configure({ animation: { ...animation, ...patch } })}
          />
        )}
      </RailTools>
      <RailTools area="view">
        <div className="view-tools">
          <div className="view-context">
            <span>
              <b className="zoom-caption">{ui('视图 ')}</b>
              {Number((camera.zoom * 100).toFixed(1))}%
            </span>
          </div>
          <div>
            <button
              aria-label={ui('缩小视图')}
              onClick={() => setCamera(zoomAbout(camera, [camera.cx, camera.cy], 1 / 1.25))}
            >
              <Glyph name="minus" size={15} />
            </button>
            <button
              aria-label={ui('放大视图')}
              onClick={() => setCamera(zoomAbout(camera, [camera.cx, camera.cy], 1.25))}
            >
              <Glyph name="plus" size={15} />
            </button>
            <button onClick={() => setCamera(home(baseAxes))}>{ui('重置视图')}</button>
          </div>
        </div>
      </RailTools>
      <div className="plot">
        <canvas
          tabIndex={0}
          style={planting ? { cursor: 'crosshair' } : undefined}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setPlanting(false)
          }}
          onDoubleClick={() => {
            if (!planting) setCamera(home(baseAxes))
          }}
          title={
            planting ? ui('单击放置种子，Esc 结束') : ui('滚轮以指针为中心缩放，双击重置视图，单击锁定探针')
          }
          aria-label={ui('二维向量场，滚轮缩放、拖动平移、单击查询')}
          ref={canvas}
          data-visible-bounds={JSON.stringify([
            [lower[0], upper[0]],
            [lower[1], upper[1]],
          ])}
          data-buffer-state={coverage}
          data-sample-bounds={JSON.stringify(axes.map((a) => [a.min, a.max]))}
          data-color-min={colors.min}
          data-color-max={colors.max}
          data-color-positive-min={colors.positiveMin}
          data-color-scale={style.colorScale}
          data-plot-clip={JSON.stringify(fig.clip)}
          data-mode={style.mode}
          data-distribution={
            luminous ? 'light' : animation.plane ? 'particles' : (batch.flow?.mode ?? 'grid')
          }
          data-scalar-grid={batch.background?.axes.map((a) => a.count).join('x')}
          data-scalar-ms={batch.background?.computeMs}
          data-contours={batch.background?.lines.length}
          data-background={batch.background?.source}
          data-particles={fig.particles.length}
          data-field-time={environment?.time}
          data-lines={
            batch.flow?.tile?.instances ?? (cachedFrame ? batch.flow?.lines.length : fig.curves.length)
          }
          data-tile={batch.flow?.tile ? batch.flow.lines.length : undefined}
          data-reused={batch.flow?.reused}
          data-markers={fig.curves.reduce((n, l) => n + l.marks.length, 0)}
          data-density-m={batch.flow?.M}
          aria-description={fig.labels.map((l) => l.text).join(' · ')}
          onPointerLeave={() => setTracking(false)}
          onPointerDown={(e) => {
            setTracking(false)
            if (e.button !== 0) return
            clearTimeout(settleTimer.current)
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = {
              id: e.pointerId,
              x: e.clientX,
              y: e.clientY,
              camera,
              scale: view.scale,
              moved: false,
            }
          }}
          onPointerMove={(e) => {
            const start = drag.current
            if (!start) {
              const at = world(e)
              if (!locked) {
                setTracking(!!at)
                if (at) setHover(at)
              }
              return
            }
            if (e.pointerId !== start.id) return
            const dx = e.clientX - start.x,
              dy = e.clientY - start.y
            if (Math.hypot(dx, dy) < 3 && !start.moved) return
            start.moved = true
            setCamera({
              ...start.camera,
              cx: start.camera.cx - dx / start.scale,
              cy: start.camera.cy + dy / start.scale,
            })
          }}
          onPointerCancel={() => {
            drag.current = null
            scheduleBounds()
          }}
          onLostPointerCapture={() => {
            drag.current = null
            scheduleBounds()
          }}
          onPointerUp={(e) => {
            if (drag.current?.id !== e.pointerId) return
            if (!drag.current.moved) {
              const at = world(e)
              if (at) {
                pin(at)
                if (planting && flow.mode === 'grid' && flow.seeds.length < 64 && !stale)
                  configureFlow({
                    seeds: [...flow.seeds, { x: at[0], y: at[1], time: environment?.time ?? 0 }],
                  })
              }
            }
            drag.current = null
            scheduleBounds()
          }}
        />
        {sheet && (
          <LightLayer
            playing={history.snapshot().settings.playing}
            time={environment?.time}
            dx={dx}
            fig={fig}
            canvas={tracerCanvas}
            options={animation}
            phase={phase}
            scene={sheet.source}
            fieldKey={fieldKey}
            source={sheet.base}
            region={sheet.region}
            dpr={layerRatio}
          />
        )}
        {animation.plane && !luminous && size.width > 0 && (
          <TracerLayer
            particleClock={particleClock}
            key={planId}
            programs={programs}
            environment={environment}
            colors={colors}
            fig={fig}
            axes={axes}
            batch={batch}
            options={animation}
            canvas={tracerCanvas}
            dpr={layerRatio}
          />
        )}
        {(measure || roots.length > 0) && (
          <MeasurementOverlay
            path={measure}
            fig={fig}
            change={setMeasure}
            notes={notes}
            drawing={drawing}
            stop={() => setDrawing(false)}
          />
        )}
        {size.width > 0 &&
          (locked || tracking) &&
          inside &&
          left >= fig.clip.x &&
          left <= fig.clip.x + fig.clip.width &&
          top >= fig.clip.y &&
          top <= fig.clip.y + fig.clip.height && (
            <ProbeVector
              x={left}
              y={top}
              clip={fig.clip}
              locked={locked}
              values={result.values}
              magnitude={result.magnitude}
              invalid={!!result.error}
              reference={colors.max}
            />
          )}
      </div>
      <div className="probe" data-revision={batch.id}>
        <div className="section-heading">
          <h3>{ui('点探针')}</h3>
          {!locked && <small>{ui('实时悬停')}</small>}
          {locked && (
            <button
              className="unpin"
              title={ui('已锁定坐标，点击恢复悬停')}
              onClick={() => {
                setLocked(false)
                setEditing(false)
              }}
            >
              {ui('恢复悬停')}
            </button>
          )}
        </div>
        <form
          onFocus={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node) && !locked) {
              setInputs(p.map(String))
              setEditing(true)
            }
          }}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setEditing(false)
          }}
          onSubmit={(event) => {
            event.preventDefault()
            const xy = inputs.map((v) => (v.trim() ? Number(v) : NaN))
            if (!xy.every(Number.isFinite)) {
              setMessage('请输入两个有限坐标。')
              return
            }
            pin([xy[0], xy[1]])
          }}
        >
          {['x', 'y'].map((axis, i) => (
            <CoordinateEntry
              key={axis}
              axis={axis}
              value={!editing && !locked && hover ? String(hover[i]) : inputs[i]}
              change={(text) => setInputs(inputs.map((v, j) => (j === i ? text : v)))}
            />
          ))}
          <CommandButton>{ui('查询')}</CommandButton>
        </form>
        {message && <p role="alert">{displayName(message)}</p>}
        <ProbeReadout point={p} values={result.values} magnitude={result.magnitude} />
        <ProbeStatus reading={result} environment={environment} vector={vector} />
      </div>
      <RailTools area="analysis">
        <BackgroundControls
          config={history.snapshot().settings.analysis}
          potential={!!environment?.model?.potential}
          update={(s) => history.configure({ analysis: { ...history.snapshot().settings.analysis, ...s } })}
        />
        <MeasurementPanel
          time={environment?.time ?? 0}
          path={measure}
          change={setMeasure}
          measurement={measurement}
          drawing={drawing}
          draw={drawPath}
          roots={roots}
          showRoots={!!showRoots}
          onRoots={(equilibria) => history.configure({ equilibria })}
          pin={pin}
          center={[camera.cx, camera.cy]}
          radius={Number((Math.min(upper[0] - lower[0], upper[1] - lower[1]) / 4).toPrecision(2))}
        />
        <Particles
          point={pinned}
          time={environment?.time ?? 0}
          history={history}
          trails={batch.paths}
          stale={stale}
        />
        {size.width > 0 && (
          <ImageExport
            extend={
              !batch.flow?.tile && (light || batch.flow?.lines.length)
                ? async (signal) => {
                    const {
                      batch: updated,
                      extended,
                      unresolved,
                    } = await continuePaths(
                      {
                        batch,
                        axes,
                        programs,
                        env: environment,
                        seeds: flow.seeds,
                      },
                      signal,
                    )
                    const field = { ...geometry, flow: updated.flow }
                    const figureForPrint = figure(
                      size.width,
                      size.height,
                      baseAxes,
                      field,
                      camera,
                      style,
                      colors,
                      !fill,
                      false,
                      language,
                    )
                    const glow =
                      updated.lightPaths &&
                      lightScene(
                        updated.lightPaths,
                        figureForPrint,
                        colors,
                        animation.color === 'solid',
                        updated.lightSeeds,
                      )
                    return { figure: figureForPrint, light: glow, extended, unresolved }
                  }
                : undefined
            }
            notes={notes}
            particleClock={particleClock}
            surface={canvas}
            currentFigure={
              cachedFrame?.curves
                ? () =>
                    figure(
                      size.width,
                      size.height,
                      baseAxes,
                      geometry,
                      camera,
                      style,
                      colors,
                      !fill,
                      false,
                      language,
                    )
                : undefined
            }
            time={cachedFrame?.time ?? environment?.time}
            light={light}
            phase={phase}
            animation={animation}
            playing={history.snapshot().settings.playing}
            activate={!luminous ? () => chooseMode('light') : undefined}
            previewLines={batch.refinement?.stage === 'preview'}
            overlay={animation.plane ? tracerCanvas : undefined}
            fig={fig}
            id={batch.id}
            stale={stale}
          />
        )}
      </RailTools>
    </div>
  )
}
