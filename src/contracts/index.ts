// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
export type Dimension = 2 | 3
export type Axes<T> = readonly [T, T] | readonly [T, T, T]
export type Coordinates = Axes<number>
export type FieldId = 'P' | 'Q' | 'R'
export type EditorId = FieldId | 'potential' | 'vector' | 'definitions'
export type Dialect = 'text' | 'latex'
export interface Source {
  text: string
  dialect: Dialect
}
export interface Span {
  start: number
  end: number
}
export interface Suggestion extends Span {
  insert: string
  label: string
  declare?: string
}
export interface Diagnostic extends Span {
  code: 'unsupported' | 'syntax' | 'limit' | 'ambiguous' | 'dimension' | 'binding' | 'cycle'
  message: string
  fix?: Suggestion
  choices?: Suggestion[]
  memoryKey?: string
}
export type Binary = '+' | '-' | '*' | '/' | '^'
export type Node = { span: Span } & (
  | { kind: 'number'; value: number }
  | { kind: 'constant'; name: 'pi' | 'e' }
  | { kind: 'axis'; axis: 0 | 1 | 2; label?: 'r' | 'theta' | 'phi' }
  | { kind: 'symbol'; name: string }
  | { kind: 'call'; name: string; child: Node }
  | { kind: 'negate'; child: Node }
  | { kind: 'binary'; op: Binary; left: Node; right: Node }
)
export type Parsed =
  | { ok: true; node: Node; hints?: Suggestion[] }
  | { ok: false; diagnostic: Diagnostic; others?: Diagnostic[] }
export type Instruction =
  | { op: 'literal'; value: number; pi?: true }
  | { op: 'axis'; axis: number }
  | { op: 'symbol'; name: string }
  | { op: 'call'; name: string; source: Span; references?: string[] }
  | { op: 'negate' }
  | { op: Binary; source: Span; references?: string[] }
export type Program = readonly Instruction[]
export interface DefinitionProgram {
  name: string
  program: Program
  span: Span
}
export type Chart = 'cartesian' | 'polar' | 'cylindrical' | 'spherical'
export interface Model {
  coordinates?: Chart
  polar?: boolean
  potential?: Program
}
export interface Environment {
  model?: Model
  definitions: DefinitionProgram[]
  values: Record<string, number>
  time: number
}
export type Reason =
  | 'division-by-zero'
  | 'negative-root'
  | 'nonpositive-log'
  | 'inverse-trig-domain'
  | 'inverse-hyperbolic-domain'
  | 'nonfinite'
  | 'power-domain'
  | 'tangent-pole'
  | 'nondifferentiable'
  | 'coordinate-singularity'
export interface Fault {
  singularity?: 'axis' | 'origin'
  reason: Reason
  span: Span
  definition?: string
  trace?: string[]
}
export type PointError = Fault & { component: number }
export interface GridAxis {
  min: number
  max: number
  count: number
}
export interface SampleRequest {
  visibleAxes?: PlaneAxes
  scalarPreview?: boolean
  analysisSettings?: AnalysisSettings
  volume?: VolumeSettings
  flow?: FlowConfig
  frozenVolumeM?: number | null
  frozenM?: number | null
  id: number
  axes: Axes<GridAxis>
  programs: Axes<Program>
  environment?: Environment
}
export interface LineProgress {
  stage: 'preview' | 'refined'
  lines: number
  segments: number
  coverageCells: number
  computeMs: number
}
export interface SampleBatch {
  /** Packed 2D field lines: [point count, x0, y0, |F0|, ...] per line. */
  lightPaths?: Float64Array
  /** Stable seed id and its arc length from the start of each optical path. */
  lightSeeds?: Float64Array
  /** For a proven translating field, lightPaths is in the moving frame. */
  lightDrift?: { id: number; offset: number; span: number }
  refinement?: LineProgress
  visibleMagnitudes?: Float64Array
  visibleErrors?: number
  background?: ScalarGrid
  paths?: ParticleTrail[]
  slice?: { axes: PlaneAxes; batch: SampleBatch; plane: Slice }
  density3?: VolumeDensityResult
  global3?: (Line3 & { magnitudes: Float64Array })[]
  lines3?: Line3[]
  flow?: FlowGeometry
  id: number
  components: Axes<Float64Array>
  magnitudes: Float64Array
  status: Uint8Array
  errors: Map<number, PointError>
  anomalies?: { error: PointError; count: number }[]
}
export type WorkerReply = { id: number; batch: SampleBatch } | { id: number; error: string }

export interface FieldDocument {
  kind?: 'vector' | 'potential'
  coordinates?: Chart
  potential: Source
  R: Source
  lock?: 'auto' | '2d' | '3d'
  P: Source
  Q: Source
  vector: Source
  definitions: Source
  mode: 'components' | 'vector'
  declared: string[]
  autoParameters: string[]
  memory: Record<string, string>
}

export type LoadPlan = SampleRequest & { planId: number }
export type UpdateSlots = {
  visibleAxes?: PlaneAxes
  scalarPreview?: boolean
  analysisSettings?: AnalysisSettings
  volume?: VolumeSettings
  flow?: FlowConfig
  frozenVolumeM?: number | null
  frozenM?: number | null
  axes: Axes<GridAxis>
  id: number
  planId: number
  values: Record<string, number>
  time: number
}
export type SampleMessage = LoadPlan | UpdateSlots
export interface RefineControl {
  control: 'resume' | 'pause' | 'discard'
  id: number
  ticket: number
}
export type LineGeometryUpdate = { flow: FlowGeometry } | { global3: NonNullable<SampleBatch['global3']> }
export interface RefinedReply {
  id: number
  ticket: number
  update: LineGeometryUpdate
  refinement: LineProgress
}

export type PlaneAxes = readonly [GridAxis, GridAxis]
export interface Camera {
  cx: number
  cy: number
  zoom: number
}
export interface ColorDomain {
  bounds?: 'percentile' | 'full'
  scalar?: { source: ScalarSource; min: number; max: number; inner?: number }
  min: number
  max: number
  positiveMin: number | null
}
export interface PlotStyle {
  anchor?: 'midpoint' | 'tail'
  mode: 'adaptive' | 'true' | 'log' | 'unit'
  range?: 'percentile' | 'full'
  depthMode?: 'focus-core' | 'front-solid'
  frontFade?: number
  nearClip?: number
  opacity?: number
  falloff?: number
  hideFront?: boolean
  referenceArrows?: boolean
  particlesOnly?: boolean
  scale: number
  m0: number
  width: number
  color: 'solid' | 'viridis'
  colorScale: 'linear' | 'log'
  invalid: boolean
  theme: 'default' | 'paper' | 'dark'
}
export interface ParameterRange {
  min: number
  max: number
  step: number
}
export type XY = readonly [number, number]
export interface FlowSeed {
  x: number
  y: number
  time: number
}
export interface FlowConfig {
  /** Sampling-only flag. Keep volume trail paths continuous through converging bundles. */
  light3?: boolean
  lightInterval?: readonly [number, number]
  light?: boolean
  densityFactor?: number
  mode: 'grid' | 'densityA' | 'densityB'
  seeds: FlowSeed[]
  randomSeed: number
  referencePixels: number
  weight: 'linear' | 'log' | 'power'
  gamma: number
  lockedM: number | null
  dmin: number
  dmax: number
  lineMin: number
  lineMax: number
}
export type Stop =
  | 'zero'
  | 'invalid'
  | 'boundary'
  | 'min-step'
  | 'discontinuity'
  | 'closed'
  | 'budget'
  | 'spacing'
export interface FlowLine {
  anchor?: XY
  magnitudes?: number[]
  points: XY[]
  stops: Stop[]
  closed: boolean
}
export interface DensityArrow {
  point: XY
  direction: XY
  spacing: number
}
export interface FlowGeometry {
  /** One proven fundamental rectangle, in world coordinates. Only closed curves. */
  reused?: number
  tile?: {x:number; y:number; width:number; height:number; instances:number}
  mode: FlowConfig['mode']
  referenceUnit: number
  arrowLength: number
  arrows: DensityArrow[]
  /** Unnormalized strengths at the Poisson seeds, in the same order as arrows. */
  arrowMagnitudes?: Float64Array
  lines: FlowLine[]
  M: number | null
  attempts: number
  capped: boolean
  legendSpacing: number[]
  legendSamples?: XY[][]
  times?: number[]
}
export type XYZ = readonly [number, number, number]
export type VolumeAxes = readonly [GridAxis, GridAxis, GridAxis]
export interface Orbit {
  /** World-space height of the parallel projection frame. */
  orthoHeight?: number
  upAxis?: 'y' | 'z'
  eye: XYZ
  target: XYZ
}
export interface Slice {
  axis: 'x' | 'y' | 'z' | 'off'
  value: number
  mode: FlowConfig['mode']
}
export interface VolumeDensityConfig {
  densityFactor?: number
  minPercent: number
  maxPercent: number
  weight: FlowConfig['weight']
  gamma: number
  randomSeed: number
  lockedM: number | null
}
export interface VolumeDensityResult {
  /** Uniform reference samples for the color scale, independent of the biased arrow locations. */
  referenceMagnitudes: Float64Array
  /** Interleaved world position, Cartesian unit direction, magnitude and exclusion distance (8 doubles). */
  samples: Float64Array
  length: number
  M: number | null
  attempts: number
  limit: 'arrows' | 'attempts' | null
}
export const maxVolumeLines = 96
export const maxLightTrails = 384

export interface VolumeSettings {
  densityEnabled?: boolean
  density?: VolumeDensityConfig
  referenceM?: number
  globalLines?: number
  axes: VolumeAxes
  slice: Slice
  seeds: { point: XYZ; time: number }[]
}
export interface Line3 {
  anchor?: XYZ
  magnitudes?: Float64Array
  points: XYZ[]
  stops: Stop[]
}
export interface CoordinateAdapter<P extends Coordinates> {
  name: 'cartesian' | 'polar' | 'cylindrical' | 'spherical'
  singularityAt: (p: P) => 'origin' | 'axis' | null
  fromWorld: (p: P) => P | null
  toWorld: (q: P) => P
  physicalToWorld: (q: P, v: P) => P
}
export type ScalarSource = 'none' | 'magnitude' | 'divergence' | 'curl' | 'potential'
export interface ParticleSeed {
  point: Coordinates
  time: number
  duration: number
}
export interface AnalysisSettings {
  source: ScalarSource
  heat: boolean
  contours: boolean
  levels: number
  particles: ParticleSeed[]
}
export interface ScalarGrid {
  periodic?: boolean
  axes: PlaneAxes
  visibleValues?: Float64Array
  computeMs?: number
  source: ScalarSource
  heat: boolean
  values: Float64Array
  min: number
  max: number
  valid: number
  lines: { level: number; a: XY; b: XY }[]
}
export type ParticleStop = 'duration' | 'budget' | 'boundary' | 'invalid' | 'min-step'
export interface ParticleTrail {
  stop: ParticleStop
  endTime: number | null
  visible: Coordinates[]
}
export interface AnimationSettings {
  light?: boolean
  light3?: boolean
  plane: boolean
  volume: boolean
  playing: boolean
  count: number
  speed: number
  trail: number
  motion: 'compressed' | 'physical'
  color: 'viridis' | 'solid'
}
/** A measurement is independent of the vector sampler and its caches.
 * Circle: centre & rim. Box: opposite corners. Segment: endpoints.
 * Parametric curves are evaluated in Cartesian world coordinates. */
export interface MeasurePath {
  kind: 'circle' | 'box' | 'segment' | 'custom'
  a: XY
  b: XY
  x: string
  y: string
  start: number
  end: number
  reverse: boolean
}
export interface SceneSettings {
  measure?: MeasurePath
  equilibria?: boolean
  sequenceFrames?: 36 | 60 | 96 | 120 | 240 | 300 | 600
  timeSpeed?: 0.5 | 1 | 2
  timeWindow?: readonly [number, number]
  viewportMode: 'fill' | 'fixed'
  animation: AnimationSettings
  analysis: AnalysisSettings
  volume: VolumeSettings
  orbit: Orbit
  densityReference: number | null
  flow: FlowConfig
  axes: PlaneAxes
  camera: Camera
  style: PlotStyle
  reference: ColorDomain | null
  values: Record<string, number>
  ranges: Record<string, ParameterRange>
  time: number
  playing: boolean
}

export type HeavyMode = 'densityA' | 'densityB' | 'densityA3' | 'global3'
export interface SequenceSpec {
  request: LoadPlan
  mode: HeavyMode
  count: number
  interval: readonly [number, number]
  style: PlotStyle
  manualColor: ColorDomain | null
  view: { axes: PlaneAxes; camera: Camera; fill: boolean; width: number; height: number; dpr: number }
}
export interface SequenceScale {
  anchors2?: XY[]
  anchors3?: XYZ[]
  drift?: number
  chunk?: number
  M: number | null
  colors: ColorDomain
}
export type PackedLines = { vertices: Float64Array; ends: Uint32Array; dimension: 2 | 3 }
export interface SequenceFrame {
  batch: SampleBatch
  time: number
  contours?: Float64Array
  curves?: PackedLines
  arrows?: Float64Array
  bytes: number
}
export type PoolCommand =
  | { kind: 'init'; spec: SequenceSpec; calibrate: boolean }
  | { kind: 'frame'; index: number; scale?: SequenceScale }
export type PoolReply =
  | { kind: 'scale'; scale: SequenceScale }
  | { kind: 'frame'; index: number; frame: SequenceFrame }
  | { kind: 'error'; message: string }

export interface LayerRequest {
  kind: 'layers'
  id: number
  revision: number
  settings: AnalysisSettings
  scalar: boolean
  trails: boolean
}
export interface LayerReply {
  kind: 'layers'
  id: number
  revision: number
  patch?: Pick<Partial<SampleBatch>, 'background' | 'paths'>
  error?: string
}
