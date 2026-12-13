import { describe, expect, it } from 'vitest'
import { OrthographicCamera, PerspectiveCamera, Matrix4 } from 'three'
import type { SequenceSpec, PlotStyle, VolumeAxes, XYZ } from '../../src/contracts'
import { committedFormula } from '../../src/editor/StageFormula'
import { analyze } from '../../src/math/binding/document'
import { compileField } from '../../src/math/evaluate/program'
import { sequenceEvaluator, sequenceScale } from '../../src/field/sequence'
import { sample } from '../../src/field/sample'
import { fieldGeometry } from '../../src/render/field'
import { figure } from '../../src/render/figure'
import { colorAt, colorFraction, domain, themes } from '../../src/render/scales'
import { svg } from '../../src/render/svg'
import { depthFraction, distanceFade, radialGain, ribbonWidth } from '../../src/render/depth'
import { projectedSvg } from '../../src/render/volume-export'
import { volumeFigure } from '../../src/render/volume-figure'
import { packFrame, frameTransfer, openFrame } from '../../src/workers/frame-storage'
import { defaultSettings, fieldDocument } from '../../src/scene/defaults'
import { presets } from '../../src/scene/presets'

const s = defaultSettings()
function density(heat = false) {
  const field = compileField(analyze(fieldDocument('x+t', '-2*y')))
  const spec: SequenceSpec = {
    mode: 'densityA',
    count: 60,
    interval: [0, 10],
    manualColor: null,
    style: s.style,
    request: {
      programs: field.programs,
      planId: 1,
      id: 7,
      axes: s.axes,
      environment: { definitions: [], time: 0, values: {} },
      flow: { ...s.flow, mode: 'densityA', referencePixels: 380 },
      ...(heat
        ? { analysisSettings: { ...s.analysis, source: 'magnitude', heat: true, contours: false } }
        : {}),
    },
    view: { width: 1058, height: 698, dpr: 1, fill: true, axes: s.axes, camera: s.camera },
  }
  const scale = sequenceScale(spec)
  return { data: sequenceEvaluator(spec)(0, scale), colors: scale.colors }
}
describe('等长密度箭头的强度通道', () => {
  it('保持五列几何接口，方向归一化前的模长逐点无损传输', () => {
    const { data } = density()
    const original = structuredClone(data)
    const frame = packFrame(data, 0)
    const transfer = frameTransfer(frame)
    expect(transfer).toContain(data.flow!.arrowMagnitudes!.buffer)
    const restored = openFrame(structuredClone(frame, { transfer }))
    expect(restored).toEqual(original)
    const flow = restored.flow!
    expect(flow.arrowMagnitudes).toHaveLength(flow.arrows.length)
    expect(flow.arrows.length).toBeGreaterThan(60)
    flow.arrows.forEach(({ point: [x, y], direction }, i) => {
      expect(flow.arrowMagnitudes![i]).toBe(Math.hypot(x, -2 * y))
      expect(Math.hypot(...direction)).toBeCloseTo(1, 14)
    })
  })
  it.each(['linear', 'log'] as const)(
    '逐点与低中高样本共用 %s 配色，单色不受上一次单位化设置影响',
    (colorScale) => {
      const { data, colors } = density()
      const flow = data.flow!
      const style: PlotStyle = { ...s.style, colorScale, theme: 'dark' }
      const field = fieldGeometry(s.axes, data, style, colors)
      const arrows = field.glyphs.filter((g) => g.kind === 'arrow')
      expect(arrows.length).toBe(flow.arrows.length)
      arrows.forEach((g, i) => {
        const [x, y] = flow.arrows[i].point
        expect(g.color).toBe(colorAt(colorFraction(Math.hypot(x, -2 * y), colors, colorScale), 'dark'))
        expect(Math.hypot(g.dx, g.dy) * field.unit).toBeCloseTo(flow.arrowLength, 13)
      })
      const f = figure(1058, 698, s.axes, field, s.camera, style, colors)
      const distinct = new Set(f.key.filter((q) => q.kind === 'arrow').map((q) => q.color))
      expect(distinct).toEqual(
        new Set([0.05, 0.5, 1].map((t) => colorAt(colorFraction(t * flow.M!, colors, colorScale), 'dark'))),
      )
      const flat = { ...style, mode: 'unit' as const, color: 'solid' as const }
      const mono = fieldGeometry(s.axes, data, flat, colors)
      expect(new Set(mono.glyphs.filter((g) => g.kind === 'arrow').map((g) => g.color))).toEqual(
        new Set([themes.dark.arrow]),
      )
      expect(figure(1058, 698, s.axes, mono, s.camera, flat, colors).swatches).toHaveLength(0)
    },
  )
  it.each([1058, 712, 540, 460])(
    '模长底图与箭头共享一条色带，叠绘双护套，图例在 %i px 下不进入绘图区',
    (w) => {
      const { data, colors } = density(true)
      const geom = fieldGeometry(s.axes, data, s.style, colors)
      const f = figure(w, 698, s.axes, geom, s.camera, s.style, colors)
      expect(f.swatches).toHaveLength(32)
      expect(f.casings).toHaveLength(2)
      expect(f.labels.filter((t) => t.text.includes('高对比叠绘'))).toHaveLength(1)
      expect(f.swatches.every((r) => r.y + r.height < f.clip.y)).toBe(true)
      const text = svg(f, 3840, 2160)
      expect(text).toContain('data-kind="glyph-halo"')
      expect(text).not.toMatch(/<image\b|data:image|foreignObject|NaN|Infinity/i)
    },
  )
})

it('抬头只取有效语法树，覆盖整式、势函数、维度补零、定义和物理坐标分量', () => {
  const get = (name: string) => committedFormula(presets.find((p) => p.name === name)!.draft)
  const dip = get('电偶极子（三维截面）')
  expect(dip.latex.match(/\\frac/g)).toHaveLength(4)
  expect(dip.definitions.map((t) => t.name)).toEqual(['u', 'v'])
  expect(dip.definitions[0].latex).toBe('u=\\sqrt{\\left(x-0.5\\right)^{2}+y^{2}}')
  expect(get('抛物势与等势线').latex).toContain('\\nabla\\Phi')
  expect(get('极坐标旋涡').latex).toContain('0,\\,r')
  expect(committedFormula({ ...fieldDocument('x', 'y'), lock: '3d' }).latex).toContain('x,\\,y,\\,0')
  const whole = fieldDocument('x', 'y')
  whole.mode = 'vector'
  whole.vector = { text: '(sin(t),x/(1+y^2))', dialect: 'text' }
  expect(committedFormula(whole).latex).toContain('\\frac{x}{1+y^{2}}')
})

const axes: VolumeAxes = s.volume.axes
function space() {
  const d = fieldDocument('1', '0')
  d.R.text = '0'
  const v = sample({ axes, id: 4, ...compileField(analyze(d)) })
  const points: XYZ[] = [
    [-1, 0, -2],
    [-0.5, 0, -1],
    [0, 0, 0],
    [0.5, 0, 1],
    [1, 0, 2],
  ]
  const line = { points, magnitudes: Float64Array.of(0.1, 0.2, 0.4, 0.8, 1), closed: false, stops: [] }
  v.global3 = [line]
  v.lines3 = [line]
  return v
}
describe('三维透视和正交的测量约定', () => {
  it.each(['adaptive', 'log', 'true', 'unit'] as const)('%s 模式的极大倍率仍不改变箭长物理上限', (mode) => {
    const data = space()
    data.global3 = undefined
    const fig = volumeFigure(axes, data, { ...s.style, mode, scale: 10, width: 6 }, domain(data.magnitudes))
    const ratio = fig.arrows
      .filter((a) => a.index >= 0)
      .map((a) => Math.hypot(...a.a.map((x, i) => x - a.b[i])) / fig.spacing)
    expect(Math.max(...ratio)).toBeLessThanOrEqual(0.85)
    expect(Math.max(...ratio)).toBeCloseTo(0.85, 12)
  })
  it('两类流线均支持单色、模长色与方向锥，关闭参考箭头时单位模式不强迫显示色标', () => {
    for (const color of ['solid', 'viridis'] as const) {
      const fig = volumeFigure(
        axes,
        space(),
        { ...s.style, mode: 'unit', color },
        { min: 0, max: 1, positiveMin: 0.1 },
      )
      expect(fig.colored).toBe(color === 'viridis')
      for (const kind of ['global', 'streamline']) {
        const parts = fig.strokes.filter((k) => k.kind === kind)
        expect(new Set(parts.map((t) => t.color)).size).toBe(color === 'solid' ? 1 : 4)
      }
      expect(fig.arrows.length).toBeGreaterThan(2)
      expect(fig.arrows.every((a) => a.cone)).toBe(true)
    }
  })
  it('按体域支撑面平滑变宽，轴向投影视角没有额外增益，投影路径由远及近排列', () => {
    const fig = volumeFigure(axes, space(), s.style, { min: 0, max: 1, positiveMin: 0.1 })
    const eye: XYZ = [0, 0, 5],
      dir: XYZ = [0, 0, 1]
    for (const parallel of [false, true]) {
      const camera = parallel
        ? new OrthographicCamera(-2, 2, 2, -2, 0.01, 1000)
        : new PerspectiveCamera(38, 1, 0.01, 1000)
      camera.position.fromArray(eye)
      camera.lookAt(0, 0, 0)
      camera.updateMatrixWorld()
      const m = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      const text = projectedSvg(fig, m, 740, 740, 1, eye, dir)
      const strokes = [
        ...text.matchAll(/data-kind="global" [^>]*?stroke-width="([\d.]+)" data-depth="([\d.]+)"/g),
      ]
      expect(strokes).toHaveLength(4)
      const depths = strokes.map((q) => +q[2])
      expect(depths).toEqual([0.125, 0.375, 0.625, 0.875])
      expect(strokes.map((q) => +q[1])).toEqual(depths.map((q) => ribbonWidth(q, 1.25, !parallel)))
      if (parallel) expect(strokes.every((q) => +q[1] === 1.65)).toBe(true)
      else {
        expect(+strokes[0][1]).toBeCloseTo(0.95, 10)
        expect(+strokes[3][1]).toBeCloseTo(3.65, 10)
      }
      expect(text).not.toMatch(/<image\b|data:image|foreignObject|NaN|Infinity/i)
    }
    expect(depthFraction([0, 0, -1], dir, fig.depth)).toBe(0)
    expect(depthFraction([0, 0, 1], dir, fig.depth)).toBe(1)
    expect(radialGain(0, true)).toBeLessThan(radialGain(1, true))
    for (const depth of [0, 0.5, 1]) {
      expect(radialGain(depth, false)).toBe(1)
      expect(distanceFade(depth, false)).toBe(1)
    }
  })
})
