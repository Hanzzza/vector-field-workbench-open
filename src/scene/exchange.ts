// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { maxLightTrails, maxVolumeLines } from '../contracts'
import type { GridAxis, FieldDocument, Source } from '../contracts'
import type {
  Camera,
  Orbit,
  VolumeSettings,
  VolumeAxes,
  XYZ,
  ColorDomain,
  ParameterRange,
  PlaneAxes,
  PlotStyle,
  SceneSettings,
} from '../contracts'
import { analyze, parameterName } from '../math/binding/document'
import { compileField } from '../math/evaluate/program'
import { toLatex } from '../math/language/latex'
import {
  defaultAnimation,
  defaultAnalysis,
  defaultFlow,
  defaultOrbit,
  defaultVolume,
  defaultRange,
} from './defaults'

export const byteLimit = 1024 * 1024
export interface Scene {
  draft: FieldDocument
  settings: SceneSettings
}
function invalid(path: string, reason: string): never {
  throw new Error(path + ' · ' + reason)
}
function object(v: unknown, path: string): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) invalid(path, '需要对象')
  return v as Record<string, unknown>
}
function number(v: unknown, path: string, min = -Infinity, max = Infinity) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) invalid(path, '数值超出有效范围')
  return v
}
function choice<const T extends string>(v: unknown, path: string, allowed: readonly T[]): T {
  if (!allowed.includes(v as T)) invalid(path, '支持 ' + allowed.join(' / '))
  return v as T
}
function bool(v: unknown, path: string) {
  if (typeof v !== 'boolean') invalid(path, '需要布尔值')
  return v
}
function source(v: unknown, path: string, limit: number): Source {
  const row = object(v, path)
  if (typeof row.text !== 'string' || row.text.length > limit) invalid(path + '.text', '源码无效或超长')
  return { text: row.text, dialect: choice(row.dialect, path + '.dialect', ['text', 'latex']) }
}
function checkAxes(v: unknown, dim: 2 | 3): GridAxis[] {
  const prefix = dim === 3 ? 'volume.axes' : 'axes'
  if (!Array.isArray(v) || v.length !== dim) invalid(prefix, '坐标轴数量不一致')
  const input = v
  function axis(i: number) {
    const path = prefix + '[' + i + ']',
      a = object(input[i], path)
    const min = number(a.min, path + '.min'),
      max = number(a.max, path + '.max'),
      count = number(a.count, path + '.count', 2, dim === 3 ? 33 : 129)
    if (!Number.isInteger(count)) invalid(path + '.count', '需要整数')
    const span = max - min,
      step = span / (count - 1)
    if (
      !(
        max > min &&
        Number.isFinite(span) &&
        Number.isFinite(1 / span) &&
        min + step > min &&
        max - step < max
      )
    )
      invalid(path + '.max', '端点必须递增且网格在双精度下可分辨')
    return { min, max, count }
  }
  const axes = input.map((_, i) => axis(i))
  const span = Math.max(...axes.map((a) => a.max - a.min))
  if (!Number.isFinite((8192 * 128) / span)) invalid(prefix, '数值范围过小，无法在支持的缩放范围内投影')
  return axes
}
export function readAxes(v: unknown): PlaneAxes {
  const [x, y] = checkAxes(v, 2)
  return [x, y]
}
export function readVolumeAxes(v: unknown): VolumeAxes {
  const [x, y, z] = checkAxes(v, 3)
  return [x, y, z]
}
function triple(v: unknown, path: string): XYZ {
  if (!Array.isArray(v) || v.length !== 3) invalid(path, '需要三个有限坐标')
  return [number(v[0], path + '[0]'), number(v[1], path + '[1]'), number(v[2], path + '[2]')]
}
function readOrbit(raw: unknown): Orbit {
  const o = object(raw, 'orbit'),
    eye = triple(o.eye, 'orbit.eye'),
    target = triple(o.target, 'orbit.target')
  const distance = Math.hypot(...eye.map((v, i) => v - target[i]))
  if (distance < 0.02 || distance > 500 || target.some((x) => Math.abs(x) > 1e5))
    invalid('orbit', '相机位置或距离超限')
  if (o.orthoHeight === undefined) return { eye, target }
  return {
    eye,
    target,
    orthoHeight: number(o.orthoHeight, 'orbit.orthoHeight', 0.001, 1000),
    upAxis: o.upAxis === undefined ? undefined : choice(o.upAxis, 'orbit.upAxis', ['y', 'z']),
  }
}
function readVolumeDensity(raw: unknown): NonNullable<VolumeSettings['density']> {
  const path = 'volume.density.',
    d = object(raw, 'volume.density')
  const minPercent = number(d.minPercent, path + 'minPercent', 1, 40)
  const randomSeed = number(d.randomSeed, path + 'randomSeed', 0, 0xffffffff)
  if (!Number.isInteger(randomSeed)) invalid(path + 'randomSeed', '需要整数')
  return {
    ...(d.densityFactor === undefined
      ? {}
      : { densityFactor: number(d.densityFactor, path + 'densityFactor', 0.5, 2) }),
    minPercent,
    maxPercent: number(d.maxPercent, path + 'maxPercent', minPercent, 40),
    randomSeed,
    weight: choice(d.weight, path + 'weight', ['linear', 'log', 'power']),
    gamma: number(d.gamma, path + 'gamma', 0.25, 4),
    lockedM: d.lockedM === null ? null : positive(d.lockedM, path + 'lockedM'),
  }
}
function readVolume(raw: unknown, light: boolean): VolumeSettings {
  const v = object(raw, 'volume'),
    axes = readVolumeAxes(v.axes),
    s = object(v.slice, 'volume.slice')
  const axis = choice(s.axis, 'volume.slice.axis', ['x', 'y', 'z', 'off']),
    bound = axes['xyz'.indexOf(axis)]
  const value = number(s.value, 'volume.slice.value', bound?.min, bound?.max)
  if (!Array.isArray(v.seeds) || v.seeds.length > 64) invalid('volume.seeds', '最多 64 颗种子')
  const seeds = v.seeds.map((raw, i) => {
    const path = 'volume.seeds[' + i + ']',
      s = object(raw, path)
    return { point: triple(s.point, path + '.point'), time: number(s.time, path + '.time', 0, 10) }
  })
  const globalLines =
    v.globalLines === undefined
      ? undefined
      : number(v.globalLines, 'volume.globalLines', 0, light ? maxLightTrails : maxVolumeLines)
  if (v.densityEnabled === true && (!v.density || globalLines))
    invalid('volume.densityEnabled', '变密度箭头需要独立参数，且不能同时使用全局流线主模式')
  if (globalLines !== undefined && !Number.isInteger(globalLines)) invalid('volume.globalLines', '需要整数')
  return {
    ...(v.densityEnabled === undefined
      ? {}
      : { densityEnabled: bool(v.densityEnabled, 'volume.densityEnabled') }),
    ...(v.density === undefined ? {} : { density: readVolumeDensity(v.density) }),
    ...(v.referenceM === undefined ? {} : { referenceM: positive(v.referenceM, 'volume.referenceM') }),
    ...(globalLines !== undefined ? { globalLines } : {}),
    axes,
    seeds,
    slice: { axis, value, mode: choice(s.mode, 'volume.slice.mode', ['grid', 'densityA', 'densityB']) },
  }
}
function readStyle(v: unknown): PlotStyle {
  const s = object(v, 'style')
  return {
    anchor: s.anchor === undefined ? 'midpoint' : choice(s.anchor, 'style.anchor', ['midpoint', 'tail']),
    mode: choice(s.mode, 'style.mode', ['true', 'log', 'unit', 'adaptive']),
    range: s.range === undefined ? undefined : choice(s.range, 'style.range', ['percentile', 'full']),
    depthMode:
      s.depthMode === undefined
        ? undefined
        : choice(s.depthMode, 'style.depthMode', ['focus-core', 'front-solid']),
    frontFade: s.frontFade === undefined ? undefined : number(s.frontFade, 'style.frontFade', 0, 0.95),
    nearClip: s.nearClip === undefined ? undefined : number(s.nearClip, 'style.nearClip', 0, 0.8),
    opacity: s.opacity === undefined ? undefined : number(s.opacity, 'style.opacity', 0, 1),
    falloff: s.falloff === undefined ? undefined : number(s.falloff, 'style.falloff', 0, 1),
    hideFront: s.hideFront === undefined ? undefined : bool(s.hideFront, 'style.hideFront'),
    referenceArrows:
      s.referenceArrows === undefined ? undefined : bool(s.referenceArrows, 'style.referenceArrows'),
    particlesOnly: s.particlesOnly === undefined ? undefined : bool(s.particlesOnly, 'style.particlesOnly'),
    scale: number(s.scale, 'style.scale', 0.05, 10),
    m0: positive(s.m0, 'style.m0'),
    width: number(s.width, 'style.width', 0.25, 6),
    color: choice(s.color, 'style.color', ['solid', 'viridis']),
    colorScale: choice(s.colorScale, 'style.colorScale', ['linear', 'log']),
    invalid: bool(s.invalid, 'style.invalid'),
    theme: choice(s.theme, 'style.theme', ['default', 'paper', 'dark']),
  }
}
function positive(v: unknown, path: string) {
  const n = number(v, path)
  if (n <= 0) invalid(path, '需要正数')
  return n
}
function readReference(v: unknown): ColorDomain | null {
  if (v === null) return null
  const c = object(v, 'reference'),
    min = number(c.min, 'reference.min', 0),
    max = number(c.max, 'reference.max', min)
  const positiveMin = c.positiveMin === null ? null : positive(c.positiveMin, 'reference.positiveMin')
  if (
    (positiveMin === null && max !== 0) ||
    (positiveMin !== null && (positiveMin < min || positiveMin > max || (min > 0 && min !== positiveMin)))
  )
    invalid('reference.positiveMin', '与色标端点不一致')
  const bounds =
    c.bounds === undefined ? undefined : choice(c.bounds, 'reference.bounds', ['percentile', 'full'])
  const r = c.scalar === undefined ? null : object(c.scalar, 'reference.scalar')
  const lo = r ? number(r.min, 'reference.scalar.min') : 0
  const scalar = r
    ? {
        source: choice(r.source, 'reference.scalar.source', ['magnitude', 'divergence', 'curl', 'potential']),
        min: lo,
        max: number(r.max, 'reference.scalar.max', lo),
        inner:
          r.inner === undefined
            ? undefined
            : number(r.inner, 'reference.scalar.inner', 0, Math.max(0, Number(r.max))),
      }
    : undefined
  return { min, max, positiveMin, bounds, scalar }
}
function readCamera(v: unknown, axes: PlaneAxes): Camera {
  const c = object(v, 'camera'),
    cx = number(c.cx, 'camera.cx'),
    cy = number(c.cy, 'camera.cy'),
    zoom = number(c.zoom, 'camera.zoom', 0.05, 128)
  if (!axes.every((a, i) => Number.isFinite((((i ? cy : cx) - a.min) / (a.max - a.min)) * zoom * 8192)))
    invalid('camera', '视窗中心在坐标范围内无法投影')
  return { cx, cy, zoom }
}
function readFlow(raw: unknown): SceneSettings['flow'] {
  const f = object(raw, 'flow')
  const n = (key: string, min: number, max: number) => number(f[key], 'flow.' + key, min, max)
  const dmin = n('dmin', 10, 96),
    lineMin = n('lineMin', 4, 96)
  const randomSeed = n('randomSeed', 0, 0xffffffff)
  if (!Number.isInteger(randomSeed)) invalid('flow.randomSeed', '需要整数')
  if (!Array.isArray(f.seeds) || f.seeds.length > 64) invalid('flow.seeds', '最多 64 个种子')
  const seeds = f.seeds.map((v, i) => {
    const path = 'flow.seeds[' + i + ']',
      seed = object(v, path)
    return {
      x: number(seed.x, path + '.x'),
      y: number(seed.y, path + '.y'),
      time: number(seed.time, path + '.time', 0, 10),
    }
  })
  return {
    ...(f.densityFactor === undefined ? {} : { densityFactor: n('densityFactor', 0.5, 2) }),
    mode: choice(f.mode, 'flow.mode', ['grid', 'densityA', 'densityB']),
    seeds,
    randomSeed,
    referencePixels: n('referencePixels', 1, 1048576),
    weight: choice(f.weight, 'flow.weight', ['linear', 'log', 'power']),
    gamma: n('gamma', 0.25, 4),
    lockedM: f.lockedM === null ? null : positive(f.lockedM, 'flow.lockedM'),
    dmin,
    dmax: n('dmax', dmin, 96),
    lineMin,
    lineMax: n('lineMax', lineMin, 96),
  }
}
function readMeasure(raw: unknown): NonNullable<SceneSettings['measure']> {
  const s = object(raw, 'measure')
  function pair(v: unknown, name: string): [number, number] {
    if (!Array.isArray(v) || v.length !== 2) invalid('measure.' + name, '需要二维坐标')
    return [number(v[0], 'measure.' + name), number(v[1], 'measure.' + name)]
  }
  if (typeof s.x !== 'string' || typeof s.y !== 'string' || Math.max(s.x.length, s.y.length) > 384)
    invalid('measure', '源码无效或超长')
  return {
    kind: choice(s.kind, 'measure.kind', ['circle', 'box', 'segment', 'custom']),
    a: pair(s.a, 'a'),
    b: pair(s.b, 'b'),
    x: s.x,
    y: s.y,
    start: number(s.start, 'measure.start'),
    end: number(s.end, 'measure.end'),
    reverse: bool(s.reverse, 'measure.reverse'),
  }
}
function readAnalysis(v: unknown): SceneSettings['analysis'] {
  const s = object(v, 'analysis'),
    level = number(s.levels, 'analysis.levels', 1, 24)
  if (!Number.isInteger(level)) invalid('analysis.levels', '需要整数')
  if (!Array.isArray(s.particles) || s.particles.length > 32) invalid('analysis.particles', '最多 32 颗粒子')
  const particles = s.particles.map((raw, i) => {
    const p = 'analysis.particles[' + i + ']',
      seed = object(raw, p),
      v = seed.point
    if (!Array.isArray(v) || ![2, 3].includes(v.length)) invalid(p + '.point', '需要二维或三维点')
    const point =
      v.length === 3
        ? triple(v, p + '.point')
        : ([number(v[0], p + '.point[0]'), number(v[1], p + '.point[1]')] as const)
    const time = number(seed.time, p + '.time', 0, 10),
      duration = number(seed.duration, p + '.duration', 0.001, 10)
    if (time + duration > 10 + 1e-12) invalid(p + '.duration', '轨迹超出 0–10 秒时间轴')
    return { point, time, duration }
  })
  return {
    source: choice(s.source, 'analysis.source', ['none', 'potential', 'magnitude', 'curl', 'divergence']),
    heat: bool(s.heat, 'analysis.heat'),
    contours: bool(s.contours, 'analysis.contours'),
    levels: level,
    particles,
  }
}
function readAnimation(raw: unknown): SceneSettings['animation'] {
  const a = object(raw, 'animation')
  const count = number(a.count, 'animation.count', 1500, 3000)
  if (!Number.isInteger(count)) invalid('animation.count', '需要整数')
  return {
    ...(a.light === undefined ? {} : { light: bool(a.light, 'animation.light') }),
    ...(a.light3 === undefined ? {} : { light3: bool(a.light3, 'animation.light3') }),
    plane: bool(a.plane, 'animation.plane'),
    volume: bool(a.volume, 'animation.volume'),
    playing: bool(a.playing, 'animation.playing'),
    count,
    speed: number(a.speed, 'animation.speed', 0.1, 5),
    trail: number(a.trail, 'animation.trail', 0.05, 1.5),
    motion: choice(a.motion, 'animation.motion', ['compressed', 'physical']),
    color: choice(a.color, 'animation.color', ['viridis', 'solid']),
  }
}
export function serializeScene({ draft, settings: s }: Scene): string {
  const a = analyze(draft)
  if (a.issues.length) invalid('document', '需要有效的场快照')
  const spatial = a.dimension === 3 || (!!draft.lock && draft.lock !== 'auto') || !!draft.R.text
  // Keep legacy exports readable by earlier workbenches. The reproducible
  // time resolution is the only new field, never the transient frame cache.
  const v5 = s.sequenceFrames !== undefined
  const usesAnalysis =
    v5 ||
    draft.kind === 'potential' ||
    (draft.coordinates !== undefined && draft.coordinates !== 'cartesian') ||
    draft.potential.text !== 'x^2+y^2' ||
    draft.potential.dialect !== 'text' ||
    s.analysis.source !== 'none' ||
    s.analysis.particles.length > 0 ||
    s.analysis.levels !== defaultAnalysis().levels ||
    !s.analysis.heat ||
    !s.analysis.contours
  const { P, Q, vector, definitions, mode, declared } = draft
  const parameters = Object.fromEntries(
    [...new Set([...a.parameters, ...declared])].map((n) => [
      n,
      {
        value: Object.hasOwn(s.values, n) ? s.values[n] : 1,
        range: Object.hasOwn(s.ranges, n) ? s.ranges[n] : defaultRange,
      },
    ]),
  )
  return JSON.stringify(
    {
      schemaVersion: v5 ? 5 : usesAnalysis ? 4 : spatial ? 3 : 2,
      ...(usesAnalysis ? { analysis: s.analysis } : {}),
      ...(spatial || usesAnalysis ? { volume: s.volume, orbit: s.orbit } : {}),
      ...(s.measure ? { measure: s.measure } : {}),
      ...(s.equilibria ? { equilibria: true } : {}),
      viewportMode: s.viewportMode,
      animation: s.animation,
      flow: s.flow,
      densityReference: s.densityReference,
      dimension: a.dimension,
      coordinates: draft.coordinates ?? 'cartesian',
      document: {
        P,
        Q,
        vector,
        definitions,
        mode,
        declared,
        ...(usesAnalysis ? { kind: draft.kind ?? 'vector', potential: draft.potential } : {}),
        ...(spatial || usesAnalysis ? { R: draft.R, lock: draft.lock ?? 'auto' } : {}),
      },
      parameters,
      time: {
        value: s.time,
        playing: s.playing,
        min: s.timeWindow?.[0] ?? 0,
        max: s.timeWindow?.[1] ?? 10,
        speed: s.timeSpeed ?? 1,
        ...(v5 ? { frames: s.sequenceFrames } : {}),
      },
      axes: s.axes,
      camera: s.camera,
      style: s.style,
      reference: s.reference,
    },
    null,
    2,
  )
}
export function parseScene(text: string, memory: Record<string, string> = {}): Scene {
  if (new TextEncoder().encode(text).length > byteLimit) invalid('$', '文件超过 1 MiB')
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    invalid('$', 'JSON 语法错误')
  }
  const s = object(raw, '$')
  const version = s.schemaVersion
  if (version !== 1 && version !== 2 && version !== 3 && version !== 4 && version !== 5)
    invalid('schemaVersion', '支持版本 1–5')
  const v5 = version === 5
  if (s.dimension !== 2 && !(s.dimension === 3 && version >= 3))
    invalid('dimension', '与文件版本或维度不一致')
  const d = object(s.document, 'document')
  // V5 also accepts the compact Cartesian payloads of earlier versions.
  // Once a section is present its original checks apply in full.
  const modern =
    version === 4 || (v5 && (s.analysis !== undefined || d.kind !== undefined || d.potential !== undefined))
  const spatial =
    modern ||
    version === 3 ||
    (v5 &&
      (s.dimension === 3 ||
        s.orbit !== undefined ||
        s.volume !== undefined ||
        d.R !== undefined ||
        d.lock !== undefined))
  const coordinates = choice(
    s.coordinates,
    'coordinates',
    modern ? ['cartesian', 'polar', 'cylindrical', 'spherical'] : ['cartesian'],
  )
  const settings = modern ? readAnalysis(s.analysis) : defaultAnalysis()
  if (
    !Array.isArray(d.declared) ||
    !d.declared.every((n) => typeof n === 'string' && parameterName(n)) ||
    new Set(d.declared).size !== d.declared.length
  )
    invalid('document.declared', '声明名称重复或非法')
  const draft: FieldDocument = {
    kind: modern ? choice(d.kind, 'document.kind', ['vector', 'potential']) : undefined,
    coordinates: coordinates === 'cartesian' ? undefined : coordinates,
    potential: modern
      ? source(d.potential, 'document.potential', 8192)
      : { text: 'x^2+y^2', dialect: 'text' },
    R: spatial ? source(d.R, 'document.R', 8192) : { text: '', dialect: 'text' },
    lock: spatial ? choice(d.lock, 'document.lock', ['auto', '2d', '3d']) : undefined,
    P: source(d.P, 'document.P', 8192),
    Q: source(d.Q, 'document.Q', 8192),
    vector: source(d.vector, 'document.vector', 8192),
    definitions: source(d.definitions, 'document.definitions', 16384),
    mode: choice(d.mode, 'document.mode', ['components', 'vector']),
    declared: d.declared,
    autoParameters: [],
    memory,
  }
  if (settings.source === 'potential' && draft.kind !== 'potential')
    invalid('analysis.source', '需要标量势函数模式')
  const a = analyze(draft)
  if (a.issues.length) {
    const i = a.issues[0]
    invalid('document.' + i.field + '.text', '[' + i.start + ', ' + i.end + ') ' + i.message)
  }
  if (a.dimension !== s.dimension) invalid('dimension', '与整式维度不一致')
  compileField(a)
  const autoParameters = a.parameters.filter((n) => !draft.declared.includes(n))
  const parameters = object(s.parameters, 'parameters'),
    names = new Set([...a.parameters, ...draft.declared])
  const values: Record<string, number> = Object.create(null),
    ranges: Record<string, ParameterRange> = Object.create(null)
  for (const n of Object.keys(parameters)) if (!names.has(n)) invalid('parameters.' + n, '未绑定的参数')
  for (const n of names) {
    const path = 'parameters.' + n
    if (!Object.hasOwn(parameters, n)) invalid(path, '缺少参数')
    const p = object(parameters[n], path),
      r = object(p.range, path + '.range')
    const min = number(r.min, path + '.range.min'),
      max = number(r.max, path + '.range.max'),
      step = positive(r.step, path + '.range.step')
    if (!(max > min && Number.isFinite(max - min))) invalid(path + '.range.max', '需要有限递增区间')
    ranges[n] = { min, max, step }
    values[n] = number(p.value, path + '.value', min, max)
  }
  const t = object(s.time, 'time')
  const frames = v5 && t.frames !== undefined ? t.frames : 60
  if (
    frames !== 36 &&
    frames !== 60 &&
    frames !== 96 &&
    frames !== 120 &&
    frames !== 240 &&
    frames !== 300 &&
    frames !== 600
  )
    invalid('time.frames', '预计算帧数无效')
  const min = number(t.min, 'time.min', 0, 10),
    max = number(t.max, 'time.max', 0, 10)
  if (max <= min) invalid('time.max', '结束时刻必须大于起点')
  const speed = number(t.speed, 'time.speed')
  if (speed !== 0.5 && speed !== 1 && speed !== 2) invalid('time.speed', '倍速支持 0.5、1、2')
  const time = number(t.value, 'time.value', min, max),
    playing = bool(t.playing, 'time.playing')
  if (playing && !a.timed && !settings.particles.length) invalid('time.playing', '该场未使用 t')
  const axes = readAxes(s.axes)
  const animation = s.animation === undefined ? defaultAnimation() : readAnimation(s.animation)
  const volume = spatial ? readVolume(s.volume, !!animation.light3 && !animation.volume) : defaultVolume()
  const style = readStyle(s.style)
  if (volume.densityEnabled && style.particlesOnly)
    invalid('volume.densityEnabled', '体密度箭头和粒子不能同时作为主模式')
  if (s.dimension === 3 && animation.volume && !style.particlesOnly) {
    style.particlesOnly = true
    style.referenceArrows = true
    volume.densityEnabled = false
    volume.globalLines = 0
  }
  return {
    draft: { ...draft, autoParameters },
    settings: {
      viewportMode:
        s.viewportMode === undefined ? 'fixed' : choice(s.viewportMode, 'viewportMode', ['fixed', 'fill']),
      animation,
      ...(v5 ? { sequenceFrames: frames } : {}),
      ...(speed === 1 ? {} : { timeSpeed: speed as 0.5 | 2 }),
      ...(min === 0 && max === 10 ? {} : { timeWindow: [min, max] as const }),
      axes,
      analysis: settings,
      ...(s.measure === undefined ? {} : { measure: readMeasure(s.measure) }),
      ...(s.equilibria === undefined ? {} : { equilibria: bool(s.equilibria, 'equilibria') }),
      volume,
      orbit: spatial ? readOrbit(s.orbit) : defaultOrbit(),
      camera: readCamera(s.camera, axes),
      densityReference:
        s.schemaVersion === 1 || s.densityReference == null
          ? null
          : positive(s.densityReference, 'densityReference'),
      flow: version === 1 || (v5 && s.flow === undefined) ? defaultFlow() : readFlow(s.flow),
      style,
      reference: readReference(s.reference),
      values,
      ranges,
      time,
      playing,
    },
  }
}
export function canonicalLatex(draft: FieldDocument, includeDefinitions = true) {
  const a = analyze(draft)
  if (a.issues.length) invalid('document', '需要已消歧的数学快照')
  const vector =
    draft.kind === 'potential'
      ? 'f=' + toLatex(a.potential!)
      : '\\vec{F}(' +
        (a.coordinates === 'spherical'
          ? 'r,\\theta ,\\phi '
          : a.coordinates === 'cylindrical'
            ? 'r,\\theta ,z'
            : a.polar
              ? 'r,\\theta '
              : a.dimension === 3
                ? 'x,y,z'
                : 'x,y') +
        ')=\\langle ' +
        a.components.map(toLatex).join(', ') +
        ' \\rangle'
  const lines = includeDefinitions ? a.allDefinitions.map((d) => d.name + ' = ' + toLatex(d.node)) : []
  return [...lines, vector].join('\n')
}
