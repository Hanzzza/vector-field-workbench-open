// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { Glyph } from '../editor/Glyph'
import { volumeBudget, relativeLines } from '../field/volume-budget'
import { useLanguage } from '../platform/locale'
import { diagnostic } from '../platform/diagnostics'
import { ui, displayName } from '../platform/messages'
import { TacticalSelect } from './TacticalSelect'
import { CommandButton } from './CommandButton'
import { useViewCommands } from './WorkbenchNavigation'
import { CoordinateEntry, ProbeReadout } from './ProbeReadout'
import { InstrumentSlider, NumberEntry } from './InstrumentSlider'
import { RailTools } from './ControlRail'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type {
  Axes,
  Program,
  VolumeAxes,
  SampleBatch,
  SceneSettings,
  Environment,
  ColorDomain,
  XYZ,
  Slice,
  Stop,
  Orbit,
} from '../contracts'
import { coordinate, planeIndices, normalIndex } from '../field/space'
import { Particles, ProbeStatus } from './AnalysisControls'
import { exactVelocity } from '../field/velocity'
import { probeReader } from '../field/probe'
import { depthProfile } from '../render/depth'
import { continuePaths } from './continuePaths'
import { volumeFigure } from '../render/volume-figure'
import { VolumeView } from '../render/volume-view'
import { alignedTarget, alignedView } from '../render/orientation'
import { ViewCompass, type CompassHandle } from './ViewCompass'
import { DisplayModes, GridDensity, RelativeDensity } from './DisplayModes'
import { VolumeDensityControls } from './VolumeDensityControls'
import { defaultOrbit, defaultVolumeDensity } from '../scene/defaults'
import type { DocumentHistory } from './history'
import { VolumeExport } from './VolumeExport'
import { AnimationControls, LightControls } from './AnimationControls'
import { FlowControls } from './FlowControls'
import { viewport } from '../render/geometry'
import { SliceMap } from './SliceMap'
const stopName: Record<Stop, string> = {
  boundary: '域边界',
  zero: '零场',
  invalid: '无效值',
  closed: '闭合',
  budget: '步数上限',
  'min-step': '最小步长',
  discontinuity: '疑似间断',
  spacing: '间距',
}
import { shortNumber as format } from './probeFormat'
function sameView(a: Orbit, b: Orbit) {
  return (
    !a.orthoHeight &&
    !b.orthoHeight &&
    a.eye.every((v, i) => Math.abs(v - b.eye[i]) < 1e-7 && Math.abs(a.target[i] - b.target[i]) < 1e-7)
  )
}

interface Props {
  cached: boolean
  interacting: boolean
  batch: SampleBatch
  axes: VolumeAxes
  programs: Axes<Program>
  environment: Environment
  colors: ColorDomain
  settings: SceneSettings
  history: DocumentHistory
  stale: boolean
  vector: boolean
}
export function VolumePanel({
  batch,
  axes,
  programs,
  environment,
  colors,
  settings,
  history,
  stale,
  vector,
  interacting,
  cached,
}: Props) {
  const gl = useRef<HTMLCanvasElement>(null),
    overlay = useRef<HTMLCanvasElement>(null),
    engine = useRef<VolumeView | null>(null)
  const compass = useRef<CompassHandle>(null)
  const [cameraTarget, setCameraTarget] = useState(() => alignedTarget(settings.orbit))
  const [aligned, setAligned] = useState(() => alignedView(settings.orbit))
  const [error, setError] = useState(''),
    [retry, setRetry] = useState(0),
    [sliceRequested, setFallback] = useState(false)
  const volume = settings.volume,
    slice = volume.slice
  const planeOn = slice.axis !== 'off'
  // A pending reply must never resurrect an old plane, including its hit test.
  const selected = batch.slice?.plane
  const sliceData =
    planeOn && selected?.axis === slice.axis && selected.value === slice.value && selected.mode === slice.mode
      ? batch.slice
      : undefined
  const active = sliceData?.plane
  const fallback = sliceRequested && !!sliceData
  const temporarySlice = useRef(false)
  useLayoutEffect(() => {
    if (!planeOn) {
      setFallback(false)
      temporarySlice.current = false
    }
  }, [planeOn])
  const [plant, setPlant] = useState(false),
    [point, setPoint] = useState<XYZ>([1, 0, 0]),
    [origin, setOrigin] = useState('精确坐标'),
    [hint, setHint] = useState('')
  const [raw, setRaw] = useState(['1', '0', '0']),
    start = useRef<[number, number] | null>(null),
    moved = useRef(false)
  const orbit = useRef<Orbit | null>(null)
  // Only an explicit mode change from the untouched overview may frame the
  // two poles. Loading a scene, changing theme or editing a field never can.
  const frameRequest = useRef<number | null>(null)
  const framedView = useRef<Orbit | null>(null)
  const velocity = useMemo(
    () => (settings.animation.volume ? exactVelocity(programs, environment) : undefined),
    [programs, environment.model, environment.definitions, settings.animation.volume],
  )
  const luminous = !!settings.volume.globalLines && !!settings.animation.light3 && !settings.animation.volume
  // The overlay is a view preference, independent of sampling and of the
  // separately controlled 3D reference grid. Each new plane starts clean.
  const overlayKey = [slice.axis, slice.mode, luminous].join('/')
  const [overlayChoice, setOverlayChoice] = useState<{ key: string; visible: boolean }>()
  const showSliceField = overlayChoice?.key === overlayKey ? overlayChoice.visible : !luminous
  useLayoutEffect(() => setOverlayChoice(undefined), [overlayKey])
  const language = useLanguage()
  const style = settings.style
  const profile = depthProfile(style, luminous)
  const geometryStyle = useMemo(
    () => ({
      mode: style.mode,
      range: style.range,
      anchor: style.anchor,
      scale: style.scale,
      width: style.width,
      m0: style.m0,
      color: style.color,
      colorScale: style.colorScale,
      theme: style.theme,
      invalid: style.invalid,
      particlesOnly: style.particlesOnly,
      referenceArrows: style.referenceArrows,
    }),
    [
      style.mode,
      style.range,
      style.anchor,
      style.scale,
      style.width,
      style.m0,
      style.color,
      style.colorScale,
      style.theme,
      style.invalid,
      style.particlesOnly,
      style.referenceArrows,
    ],
  )
  const fig = useMemo(
    () =>
      volumeFigure(
        axes,
        sliceData === batch.slice ? batch : { ...batch, slice: sliceData },
        geometryStyle,
        colors,
        settings.animation.color,
        luminous,
        language,
        showSliceField,
      ),
    [
      axes,
      batch,
      sliceData,
      geometryStyle,
      colors,
      settings.animation.color,
      luminous,
      language,
      showSliceField,
    ],
  )
  useLayoutEffect(() => {
    try {
      const o = history.snapshot().settings.orbit
      orbit.current = o
      engine.current = new VolumeView(
        gl.current!,
        overlay.current!,
        o,
        (v) => {
          setAligned(alignedView(v))
          setCameraTarget(alignedTarget(v))
          orbit.current = v
          history.configure({ orbit: v })
        },
        setError,
        (tips) => compass.current?.place(tips),
      )
      setError('')
    } catch (err) {
      setError('WebGL 2 初始化失败，可使用二维切片。' + (err as Error).message)
    }
    return () => {
      engine.current?.dispose()
      engine.current = null
    }
  }, [history, retry])
  useLayoutEffect(() => {
    const o = history.snapshot().settings.orbit
    if (engine.current && orbit.current !== o) {
      orbit.current = o
      engine.current.setOrbit(o)
    }
  }, [settings.orbit, history])
  useLayoutEffect(() => {
    engine.current?.update({ ...fig, style }, batch.id)
  }, [fig, batch, retry])
  useLayoutEffect(() => {
    engine.current?.setDepth(style)
  }, [style, fig, retry])
  useLayoutEffect(() => {
    if (
      frameRequest.current === null ||
      frameRequest.current === batch.id ||
      batch.refinement?.stage === 'preview'
    )
      return
    frameRequest.current = null
    if (!luminous || fig.concentrations.length !== 2 || settings.volume.slice.axis !== 'off') return
    const current = history.snapshot().settings.orbit
    if (!sameView(current, defaultOrbit())) return
    const [{ p: a }, { p: b }] = fig.concentrations
    const target: XYZ = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]
    const length = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
    if (length < 0.04 || length > 0.85) return
    // Keep both ends apart in projection when the axis points at the camera.
    const axis = a.map((v, i) => (v - b[i]) / length)
    const component = axis.reduce((s, v, i) => s + v * current.eye[i], 0)
    // An exactly end-on pair needs a lateral offset to separate the poles.
    const view = current.eye.map((v, i) => v - 0.51 * component * axis[i])
    if (Math.abs(component) > 0.94 * Math.hypot(...current.eye)) {
      const normal = Math.abs(axis[2]) > 0.8 ? [0, -axis[2], axis[1]] : [-axis[1], axis[0], 0]
      for (let i = 0; i < 3; i++) view[i] += 3.5 * normal[i]
    }
    const distance = Math.max(1.85, 4.64 * length)
    const factor = distance / Math.hypot(...view)
    const eye: XYZ = [
      target[0] + view[0] * factor,
      target[1] + view[1] * factor,
      target[2] + view[2] * factor,
    ]
    framedView.current = { eye, target }
    engine.current?.setOrbit(framedView.current)
  }, [fig, batch, luminous, settings.volume.slice.axis, history])
  useLayoutEffect(() => {
    const view = engine.current
    view?.setLight(luminous && !fallback ? settings.animation : undefined)
    return () => view?.setLight(undefined)
  }, [luminous, settings.animation, retry, fallback])
  useLayoutEffect(() => {
    velocity?.setEnvironment(environment)
    engine.current?.setParticles(
      axes,
      batch,
      {
        ...settings.animation,
        volume: settings.animation.volume && !fallback,
      },
      velocity,
      colors,
    )
  }, [
    axes,
    batch,
    settings.animation,
    settings.style.theme,
    settings.style.colorScale,
    retry,
    fallback,
    velocity,
    environment,
    colors,
  ])
  const readPoint = useMemo(() => probeReader(programs, environment), [programs, environment])
  const result = useMemo(() => readPoint(point), [readPoint, point])
  function referencePixels(mode: Slice['mode'], plane = slice) {
    const map = gl.current?.closest('.volume-panel')?.querySelector('.slice-map')
    if (!map) return settings.flow.referencePixels
    const [i, j] = planeIndices(plane)
    const bounds = [volume.axes[i], volume.axes[j]] as const
    const scale = viewport(map.clientWidth, map.clientHeight, bounds, undefined, mode).scale
    return Math.max(1, Math.min(1048576, scale * Math.max(...bounds.map((a) => a.max - a.min))))
  }
  function updateSlice(s: Partial<Slice>) {
    const next = { ...slice, ...s },
      bound = volume.axes[normalIndex(next)]
    if (bound) next.value = Math.max(bound.min, Math.min(bound.max, next.value))
    history.configure({
      volume: { ...volume, slice: next },
      densityReference: null,
      ...(s.mode && s.mode !== 'grid'
        ? { flow: { ...settings.flow, referencePixels: referencePixels(s.mode, next) } }
        : {}),
    })
  }
  function togglePlane() {
    temporarySlice.current = false
    setFallback(false)
    updateSlice({ axis: planeOn ? 'off' : 'z' })
  }
  function toggleMap() {
    if (sliceRequested) {
      if (temporarySlice.current) updateSlice({ axis: 'off' })
      temporarySlice.current = false
    } else if (!planeOn) {
      temporarySlice.current = true
      updateSlice({ axis: 'z' })
    }
    setFallback(!sliceRequested)
  }
  const overlayText =
    slice.mode === 'densityB'
      ? showSliceField
        ? ui('隐藏切片流线')
        : ui('显示切片流线')
      : showSliceField
        ? ui('隐藏切片箭头')
        : ui('显示切片箭头')
  function seed(p: XYZ) {
    if (stale || volume.seeds.length >= 64) return
    history.configure({
      volume: { ...volume, seeds: [...volume.seeds, { point: p, time: environment.time }] },
    })
  }
  function pick(p: XYZ, source: string) {
    setPoint(p)
    setRaw(p.map(String))
    setOrigin(source)
    setHint('')
    if (plant) seed(p)
  }
  useViewCommands(
    () => engine.current?.setOrbit(defaultOrbit()),
    () => setPlant(false),
  )
  return (
    <div className="volume-panel">
      <RailTools area="view">
        <div className="view-tools">
          <div>
            {!fallback && (
              <>
                {(['iso', 'XY', 'XZ', 'YZ'] as const).map((v) => (
                  <button
                    key={v}
                    aria-pressed={aligned === v}
                    title={ui('平行投影视角')}
                    onClick={() => engine.current?.align(v)}
                  >
                    {v === 'iso' ? ui('等轴') : v}
                  </button>
                ))}
                <button
                  aria-label={ui('重置三维视角')}
                  title={ui('重置三维视角')}
                  onClick={() => engine.current?.setOrbit(defaultOrbit())}
                >
                  <span className="orbit-reset-text">{ui('重置')}</span>
                  <svg
                    className="orbit-reset-glyph"
                    aria-hidden="true"
                    width="14"
                    height="14"
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                  >
                    <path d="M2 2v5h5M2.2 7a6 6 0 1 1 .7 4" />
                  </svg>
                </button>
                <button
                  className="plane-toggle"
                  aria-pressed={planeOn}
                  aria-label={ui('三维切片开关')}
                  title={planeOn ? ui('关闭三维切片') : ui('添加三维切片')}
                  onClick={togglePlane}
                >
                  <svg
                    width="13"
                    height="13"
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.35"
                    aria-hidden="true"
                  >
                    <path d="M1 8 8 4.5 15 8 8 11.5Z" fill="currentColor" fillOpacity=".2" />
                    <path d="M4 4V2h8v2M4 12v2h8v-2" />
                  </svg>
                  {ui('3D 切片')}
                </button>
              </>
            )}
            <button
              aria-label={sliceRequested ? ui('返回三维视图') : ui('打开二维切片视图')}
              title={sliceRequested ? ui('返回三维视图') : ui('打开二维切片视图')}
              aria-pressed={sliceRequested}
              onClick={toggleMap}
            >
              {sliceRequested ? ui('返回 3D') : ui('二维切片图')}
            </button>
          </div>
        </div>
      </RailTools>
      {error && (
        <div role="status">
          {diagnostic(error)} <button onClick={() => setRetry((n) => n + 1)}>{ui('重试 WebGL')}</button>
        </div>
      )}
      <RailTools area="display">
        <div className="volume-controls">
          <DisplayModes
            label={ui('三维显示模式')}
            choices={
              [
                ['grid', ui('箭头网格')],
                ['density', ui('变密度')],
                ['lines', ui('全局流线')],
                ['particles', ui('流动粒子')],
                ['light', ui('光迹')],
              ] as const
            }
            value={
              luminous
                ? 'light'
                : settings.animation.volume
                  ? 'particles'
                  : volume.densityEnabled
                    ? 'density'
                    : volume.globalLines
                      ? 'lines'
                      : 'grid'
            }
            choose={(mode) => {
              frameRequest.current =
                mode === 'light' && !luminous && sameView(settings.orbit, defaultOrbit()) ? batch.id : null
              const restore =
                luminous &&
                mode !== 'light' &&
                framedView.current &&
                sameView(settings.orbit, framedView.current)
              if (mode !== 'light') framedView.current = null
              history.configure({
                ...(restore ? { orbit: defaultOrbit() } : {}),
                volume: {
                  ...volume,
                  densityEnabled: mode === 'density',
                  referenceM: undefined,
                  ...(mode === 'density' && !volume.density ? { density: defaultVolumeDensity() } : {}),
                  globalLines:
                    mode === 'light' || mode === 'lines' ? volumeBudget(volume.axes, mode === 'light') : 0,
                },
                style: { ...settings.style, particlesOnly: mode === 'particles', referenceArrows: false },
                animation: {
                  ...settings.animation,
                  volume: mode === 'particles',
                  light3: mode === 'light',
                  ...(mode === 'light' ? { playing: true } : {}),
                },
              })
            }}
          />
          {!settings.animation.volume && !volume.globalLines && !volume.densityEnabled && (
            <GridDensity
              axes={volume.axes}
              change={(count) =>
                history.configure({
                  volume: {
                    ...volume,
                    axes: [
                      { ...volume.axes[0], count },
                      { ...volume.axes[1], count },
                      { ...volume.axes[2], count },
                    ],
                  },
                  reference: null,
                })
              }
            />
          )}
          {volume.densityEnabled && volume.density && (
            <RelativeDensity
              value={volume.density.densityFactor}
              change={(densityFactor) =>
                history.configure({
                  volume: {
                    ...volume,
                    density: { ...volume.density!, densityFactor },
                    referenceM: undefined,
                  },
                })
              }
            />
          )}
          {volume.densityEnabled && volume.density && (
            <VolumeDensityControls
              config={volume.density}
              result={batch.density3}
              interacting={interacting}
              cached={cached}
              change={(density) =>
                history.configure({ volume: { ...volume, density, referenceM: undefined } })
              }
            />
          )}
          {luminous && (
            <LightControls
              volume
              value={settings.animation}
              count={batch.global3?.length}
              change={(patch) => history.configure({ animation: { ...settings.animation, ...patch } })}
            />
          )}
          {settings.animation.volume && (
            <AnimationControls
              volume
              value={settings.animation}
              change={(patch) => history.configure({ animation: { ...settings.animation, ...patch } })}
            />
          )}
          {!!volume.globalLines && (
            <label className="quick-density" title={ui('按体域与采样分辨率自动布线。相邻曲线太近时会合并。')}>
              {luminous ? ui('光迹密度') : ui('流线密度')}
              <InstrumentSlider
                min={Math.min(0.25, relativeLines(volume.axes, luminous, volume.globalLines))}
                max={Math.max(1.5, relativeLines(volume.axes, luminous, volume.globalLines))}
                step={0.05}
                aria-label={luminous ? ui('光迹密度') : ui('流线密度')}
                value={relativeLines(volume.axes, luminous, volume.globalLines)}
                onChange={(e) =>
                  history.configure({
                    volume: { ...volume, globalLines: volumeBudget(volume.axes, luminous, +e.target.value) },
                  })
                }
              />
              <output className="reading">
                {relativeLines(volume.axes, luminous, volume.globalLines).toFixed(2)}×
              </output>
            </label>
          )}
          {(!!volume.globalLines || settings.style.particlesOnly) && (
            <label>
              <input
                className="tac-switch"
                type="checkbox"
                checked={!!settings.style.referenceArrows}
                onChange={(e) =>
                  history.configure({ style: { ...settings.style, referenceArrows: e.target.checked } })
                }
              />
              {ui('叠加参考箭头')}
            </label>
          )}
          <details>
            <summary>{ui('深度与透明度')}</summary>
            <label>
              {ui('景深模式')}{' '}
              <TacticalSelect
                value={profile.mode}
                onValueChange={(value) =>
                  history.configure({
                    style: { ...style, depthMode: value as typeof style.depthMode },
                  })
                }
              >
                <option value="focus-core">{ui('前淡中清')}</option>
                <option value="front-solid">{ui('前实后淡')}</option>
              </TacticalSelect>
            </label>
            {(
              [
                ['opacity', ui('整体透明度'), 0.1, 1, 0.82],
                ['frontFade', ui('前景透视'), 0, 0.95, 0.75],
                ['nearClip', ui('前景剖切'), 0, 0.8, 0],
                ['falloff', ui('后景衰减'), 0, 0.95, profile.falloff],
              ] as const
            ).map(([key, label, min, max, initial]) => (
              <label
                key={key}
                title={
                  key === 'frontFade' && profile.mode === 'front-solid'
                    ? ui('前景透视仅在前淡中清模式下生效')
                    : undefined
                }
              >
                {label}{' '}
                <InstrumentSlider
                  min={min}
                  max={max}
                  step=".01"
                  disabled={key === 'frontFade' && profile.mode === 'front-solid'}
                  value={style[key] ?? initial}
                  onChange={(e) => history.configure({ style: { ...style, [key]: Number(e.target.value) } })}
                />
                <span className="reading">{Math.round(100 * (style[key] ?? initial))}%</span>
              </label>
            ))}
          </details>
          {slice.axis !== 'off' && (
            <label>
              <input
                className="tac-switch"
                type="checkbox"
                checked={!!settings.style.hideFront}
                onChange={(e) =>
                  history.configure({ style: { ...settings.style, hideFront: e.target.checked } })
                }
              />
              {ui('隐藏切片前方箭头')}
            </label>
          )}
        </div>
      </RailTools>
      <div className="volume-plot" hidden={fallback}>
        <canvas
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setPlant(false)
          }}
          title={plant ? ui('单击采样点或切片添加种子，Esc 结束') : ui('拖动旋转，滚轮缩放，单击查询')}
          key={retry}
          ref={gl}
          aria-label={ui('三维轨道视图')}
          data-field-time={environment.time}
          onPointerDown={(e) => {
            moved.current = false
            if (e.button === 0) start.current = [e.clientX, e.clientY]
          }}
          onPointerMove={(e) => {
            if (start.current && Math.hypot(e.clientX - start.current[0], e.clientY - start.current[1]) > 4)
              moved.current = true
          }}
          onPointerCancel={() => {
            start.current = null
          }}
          onPointerUp={(e) => {
            const p = start.current
            start.current = null
            if (!p || moved.current || Math.hypot(e.clientX - p[0], e.clientY - p[1]) > 4) return
            const r = e.currentTarget.getBoundingClientRect(),
              hit = engine.current?.pick(
                e.clientX - r.left,
                e.clientY - r.top,
                active ?? { axis: 'off', mode: 'grid', value: 0 },
              )
            if (hit?.densityPoint) pick(hit.densityPoint, '命中体密度箭头采样点')
            else if (hit?.point) pick(hit.point, '射线与切片交点')
            else if (hit?.index !== undefined)
              pick(coordinate(axes, hit.index), '命中箭头采样格点 #' + hit.index)
            else setHint(active ? '射线未命中切片范围' : '请点击箭杆、箭锥或零向量标记')
          }}
        />
        <canvas ref={overlay} className="volume-overlay" aria-hidden />
        <ViewCompass
          ref={compass}
          hidden={!!error}
          aligned={cameraTarget}
          turn={(target) => engine.current?.align(target)}
        />
        {planeOn && (
          <div className="slice-chip" role="group" aria-label={ui('当前切片')}>
            <strong>
              {ui('切片')} {slice.axis} = {format(slice.value)}
            </strong>
            <button
              aria-pressed={showSliceField}
              onClick={() => setOverlayChoice({ key: overlayKey, visible: !showSliceField })}
            >
              {overlayText}
            </button>
            <button
              className="plane-close"
              aria-label={ui('关闭三维切片')}
              title={ui('关闭三维切片')}
              onClick={togglePlane}
            >
              <Glyph name="close" size={15} />
            </button>
          </div>
        )}
      </div>
      <RailTools area="slice">
        <div className="prop-grid toolbar">
          <label>
            {ui('切片平面')}{' '}
            <TacticalSelect
              aria-label={ui('切片平面')}
              value={slice.axis}
              onValueChange={(value) => {
                temporarySlice.current = false
                updateSlice({ axis: value as Slice['axis'] })
                if (value === 'off') setFallback(false)
              }}
            >
              {['off', 'x', 'y', 'z'].map((a) => (
                <option key={a} value={a}>
                  {a === 'off' ? ui('关闭') : a + ' = c'}
                </option>
              ))}
            </TacticalSelect>
          </label>
          {slice.axis !== 'off' && (
            <>
              <label>
                c{' '}
                <NumberEntry
                  aria-label={ui('切片位置')}
                  key={slice.axis + slice.value}
                  step="any"
                  defaultValue={slice.value}
                  onBlur={(e) => {
                    if (Number.isFinite(e.target.valueAsNumber))
                      updateSlice({ value: e.target.valueAsNumber })
                  }}
                />
              </label>
              <label>
                {ui('切片分布')}{' '}
                <TacticalSelect
                  aria-label={ui('切片分布')}
                  value={slice.mode}
                  onValueChange={(value) => updateSlice({ mode: value as Slice['mode'] })}
                >
                  <option value="grid">{ui('投影箭头')}</option>
                  <option value="densityA">{ui('A · 变间距短箭头')}</option>
                  <option value="densityB">{ui('B · 切片投影流线')}</option>
                </TacticalSelect>
              </label>
            </>
          )}
        </div>
        {active && active.mode !== 'grid' && batch.slice && (
          <FlowControls
            fixedMode
            config={{ ...settings.flow, mode: active.mode, seeds: [] }}
            result={batch.slice.batch.flow}
            planting={false}
            toggle={() => {}}
            interacting={interacting}
            cached={cached}
            referencePixels={referencePixels}
            configure={(patch) =>
              history.configure({ flow: { ...settings.flow, ...patch }, densityReference: null })
            }
          />
        )}
      </RailTools>
      {fallback && sliceData && (
        <SliceMap expanded slice={sliceData} style={settings.style} pick={(p) => pick(p, '二维切片位置')} />
      )}
      <section className="probe probe-space">
        <div className="section-heading">
          <h3>{ui('三维点探针')}</h3>
          <small data-testid="probe3-origin">
            {origin.startsWith('命中箭头采样格点 #')
              ? origin.replace('命中箭头采样格点 #', ui('命中箭头采样格点 #'))
              : displayName(origin)}
          </small>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const xyz = raw.map((s) => (s.trim() ? Number(s) : NaN))
            if (xyz.every(Number.isFinite)) pick(xyz as [number, number, number], '精确坐标')
            else setHint('请输入三个有限坐标')
          }}
        >
          {raw.map((s, i) => (
            <CoordinateEntry
              key={i}
              axis={'xyz'[i]}
              spatial
              value={s}
              change={(text) => setRaw(raw.map((v, j) => (j === i ? text : v)))}
            />
          ))}
          <CommandButton>{ui('查询三维点')}</CommandButton>
        </form>
        <ProbeReadout point={point} values={result.values} magnitude={result.magnitude} />
        {active && (
          <small data-testid="probe3-parts" title={result.values.join(', ')}>
            {ui('切向 (')}
            {planeIndices(active)
              .map((i) => format(result.values[i]))
              .join(', ')}
            {ui(') · 法向 +')}
            {active.axis}
            {ui(' 分量 ')}
            {format(result.values[normalIndex(active)])}
          </small>
        )}
        <ProbeStatus reading={result} environment={environment} vector={vector} />
        <small role="status">{displayName(hint)}</small>
      </section>
      {!fallback && sliceData && showSliceField && (
        <SliceMap slice={sliceData} style={settings.style} pick={(p) => pick(p, '二维切片位置')} />
      )}
      <RailTools area="analysis">
        <div className="prop-grid toolbar">
          <CommandButton
            primary={plant}
            aria-pressed={plant}
            onClick={() => {
              setPlant((v) => !v)
              gl.current?.focus({ preventScroll: true })
            }}
          >
            {plant ? ui('结束三维放种') : ui('点击放置三维种子')}
          </CommandButton>
          <button disabled={stale || volume.seeds.length >= 64} onClick={() => seed(point)}>
            {ui('在探针处放种')}
          </button>
          {volume.seeds.length > 0 && (
            <button onClick={() => history.configure({ volume: { ...volume, seeds: [] } })}>
              {ui('清空三维种子')}
            </button>
          )}
        </div>
        {volume.seeds.map((s, i) => (
          <div key={i}>
            <small>
              {ui('种子 ')}
              {i + 1} · ({s.point.map(format).join(', ')}) · t = {format(s.time)} ·{' '}
              {batch.lines3?.[i]?.stops.map((s) => displayName(stopName[s])).join(' / ')}
            </small>{' '}
            <button
              className="danger-action"
              onClick={() =>
                history.configure({ volume: { ...volume, seeds: volume.seeds.filter((_, k) => k !== i) } })
              }
            >
              {ui('移除三维种子 ')}
              {i + 1}
            </button>
          </div>
        ))}
        <Particles
          point={point}
          time={environment.time}
          history={history}
          trails={batch.paths}
          stale={stale}
        />
        <VolumeExport
          extend={
            batch.global3?.length || batch.lines3?.length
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
                      spatial: volume.seeds,
                    },
                    signal,
                  )
                  const figure = volumeFigure(
                    axes,
                    { ...updated, slice: sliceData },
                    style,
                    colors,
                    settings.animation.color,
                    luminous,
                    language,
                    showSliceField,
                  )
                  return { figure, extended, unresolved }
                }
              : undefined
          }
          luminous={luminous}
          live={settings.playing}
          particles={settings.animation.volume && settings.animation.playing}
          lightSpeed={settings.animation.playing ? settings.animation.speed : 0}
          time={environment.time}
          previewLines={batch.refinement?.stage === 'preview'}
          view={() => engine.current}
          id={batch.id}
          stale={stale}
        />
      </RailTools>
    </div>
  )
}
