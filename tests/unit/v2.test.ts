import { describe, expect, it } from 'vitest'
import type {
  Coordinates,
  FieldDocument,
  PlaneAxes,
  SampleRequest,
  ScalarSource,
} from '../../src/contracts'
import { fieldDocument, defaultSettings } from '../../src/scene/defaults'
import { volumePresets, calculusPresets } from '../../src/scene/presets'
import { analyze } from '../../src/math/binding/document'
import { polarTransition } from '../../src/math/binding/rename'
import { compileField } from '../../src/math/evaluate/program'
import { fieldEvaluator } from '../../src/field/calculus'
import { background, marchingSquares } from '../../src/field/background'
import { cartesian, polar, cylindrical, spherical } from '../../src/field/coordinates'
import { integratePath, pathSampler, prefix } from '../../src/field/pathline'
import { flowGeometry } from '../../src/field/flow'
import { sample } from '../../src/field/sample'
import { addVolume } from '../../src/field/volume'
import { canonicalLatex, parseScene, serializeScene } from '../../src/scene/exchange'
import { DocumentHistory } from '../../src/app/history'
function request(d: FieldDocument, source: ScalarSource = 'none'): SampleRequest {
  const a = analyze(d)
  expect(a.issues).toEqual([])
  const compiled = compileField(a),
    s = defaultSettings()
  return {
    id: 1,
    axes: a.dimension === 3 ? s.volume.axes : s.axes,
    programs: compiled.programs,
    flow: s.flow,
    volume: s.volume,
    environment: {
      definitions: compiled.definitions,
      model: compiled.model,
      values: { a: 1.7 },
      time: 0.4,
    },
    analysisSettings: { ...s.analysis, source },
  }
}
function potential(text: string, definitions = '') {
  const d = fieldDocument('0', '0', definitions)
  d.kind = 'potential'
  d.potential.text = text
  return d
}
const tol = (v: number, ref: number) =>
  expect(Math.abs(v - ref)).toBeLessThanOrEqual(1e-9 + Math.abs(ref) * 1e-8)
function calc(d: FieldDocument) {
  const r = request(d)
  return fieldEvaluator(r.programs, r.environment)
}
describe('白名单前向 AD 与 Hessian', () => {
  const smooth: [string, number, (x: number) => number][] = [
    ['sin', 0.7, Math.cos],
    ['cos', 0.7, (x) => -Math.sin(x)],
    ['tan', 0.7, (x) => 1 / Math.cos(x) ** 2],
    ['asin', 0.4, (x) => 1 / Math.sqrt(1 - x * x)],
    ['acos', -0.4, (x) => -1 / Math.sqrt(1 - x * x)],
    ['atan', -0.7, (x) => 1 / (1 + x * x)],
    ['sinh', 0.7, Math.cosh],
    ['cosh', -0.7, Math.sinh],
    ['tanh', 0.8, (x) => 1 / Math.cosh(x) ** 2],
    ['asinh', -0.7, (x) => 1 / Math.sqrt(1 + x * x)],
    ['acosh', 2, (x) => 1 / Math.sqrt(x * x - 1)],
    ['atanh', 0.4, (x) => 1 / (1 - x * x)],
    ['exp', 0.5, Math.exp],
    ['ln', 1.6, (x) => 1 / x],
    ['log', 1.6, (x) => 1 / x],
    ['log10', 1.6, (x) => 1 / (Math.LN10 * x)],
    ['sqrt', 1.6, (x) => 0.5 / Math.sqrt(x)],
    ['abs', -3, Math.sign],
  ]
  it.each(smooth)('%s 梯度与交叉偏导', (name, x, ref) => {
    const at = calc(potential(name + '(x)*y'))
    const f = at.value([x, 0.8])
    tol(f.values[0], ref(x) * 0.8)
    const j = at.differential([x, 0.8])
    if ('error' in j) throw Error(JSON.stringify(j))
    tol(j.jacobian[1][0], ref(x))
    tol(j.jacobian[0][1], ref(x))
    tol(j.curl as number, 0)
  })
  it('自由参数、时间、前向定义复用、变指数、三维 Hessian', () => {
    const d = potential('w+a*t*z', 'w=u^2\nu=x*y+z'),
      at = calc(d)
    for (let i = 1; i <= 80; i++) {
      const x = i / 31,
        y = Math.sin(i),
        z = i / 11 - 2,
        u = x * y + z
      const f = at.value([x, y, z])
      ;[2 * u * y, 2 * u * x, 2 * u + 0.68].forEach((v, k) => tol(f.values[k], v))
      const j = at.differential([x, y, z])
      if ('error' in j) throw Error()
      tol(j.div, 2 * (x * x + y * y + 1))
      expect(j.curl).toEqual([0, 0, 0])
    }
    const v = calc(potential('x^y')).value([2, 3]).values
    tol(v[0], 12)
    tol(v[1], 8 * Math.log(2))
  })
  it.each([
    ['abs(x)', 0],
    ['sqrt(x)', 0],
    ['asin(x)', 1],
    ['acos(x)', -1],
    ['acosh(x)', 1],
    ['1/x', 0],
    ['ln(x)', -1],
  ] as const)('边界 %s @ %s 禁止伪导数', (text, x) => {
    const vector = calc(fieldDocument(text, '1'))
    expect(vector.differential([x, 1])).toHaveProperty('error')
    expect(calc(potential(text)).value([x, 1]).values.every(Number.isNaN)).toBe(true)
  })
  it('复合光滑场的解析梯度与等势线正交', () => {
    const smooth = calc(potential('exp(x*y)+sin(x)-cos(y)')),
      bowl = calc(potential('x^2+y^2'))
    let error = 0,
      orthogonal = 0
    for (let k = 0; k < 241; k++) {
      const x = Math.sin(k * 0.71) * 1.3,
        y = Math.cos(k * 0.42) * 1.7,
        e = Math.exp(x * y)
      const g = smooth.value([x, y]).values,
        j = smooth.differential([x, y])
      if ('error' in j) throw Error()
      const values = [...g, ...j.jacobian.flat()],
        hxy = e * (1 + x * y)
      const reference = [
        e * y + Math.cos(x),
        e * x + Math.sin(y),
        e * y * y - Math.sin(x),
        hxy,
        hxy,
        e * x * x + Math.cos(y),
      ]
      values.forEach((v, i) => {
        tol(v, reference[i])
        error = Math.max(error, Math.abs(v - reference[i]))
      })
      const [px, py] = bowl.value([x, y]).values
      orthogonal = Math.max(orthogonal, Math.abs(px * -y + py * x))
    }
    expect(orthogonal).toBe(0)
    console.log('V2_SMOOTH_MAX', error, 'ANALYTIC_TANGENT_DOT', orthogonal)
    expect(calc(potential('abs(x*y)')).value([0, 0]).values).toEqual([0, 0])
    expect(calc(potential('abs(x*y)')).differential([0, 0])).toHaveProperty('error')
  })
  it('二维与三维的旋度符号、散度和定义域', () => {
    const p: Coordinates = [1, 2],
      v = calc(fieldDocument('-y', 'x'))
    expect(v.differential(p)).toMatchObject({ div: 0, curl: 2 })
    const d = fieldDocument('z', 'x', '')
    d.R.text = 'y'
    expect(calc(d).differential([1, 2, 3])).toMatchObject({ div: 0, curl: [1, 1, 1] })
    expect(calc(potential('abs(a)+x^2')).value([0, 0]).values).toEqual([0, 0])
  })
})
describe('物理单位基与位置', () => {
  it('非奇异位置 2D/3D 变换与已知笛卡尔场相等', () => {
    let max = 0
    const diff = (actual: Coordinates, want: number[]) =>
      actual.forEach((v, i) => (max = Math.max(max, Math.abs(v - want[i]))))
    for (let k = 1; k <= 200; k++) {
      const a = k * 0.75,
        r = 0.3 + k / 13,
        t = 0.15 + (k % 80) / 29,
        ct = Math.cos(t),
        st = Math.sin(t),
        ca = Math.cos(a),
        sa = Math.sin(a)
      const x = r * ca,
        y = r * sa,
        z = k / 15
      const q = polar.fromWorld([x, y])!
      diff(polar.toWorld(q), [x, y])
      diff(polar.physicalToWorld(q, [2 * r, r]), [2 * x - y, 2 * y + x])
      const cyl = cylindrical.fromWorld([x, y, z])!
      diff(cylindrical.toWorld(cyl), [x, y, z])
      diff(cylindrical.physicalToWorld(cyl, [2 * r, r, z]), [2 * x - y, 2 * y + x, z])
      const p: Coordinates = [r * st * ca, r * st * sa, r * ct],
        s = spherical.fromWorld(p)!
      diff(spherical.toWorld(s), [...p])
      diff(spherical.physicalToWorld(s, [ct, -st, 0]), [0, 0, 1])
      diff(spherical.physicalToWorld(s, [0, 0, r * st]), [-p[1], p[0], 0])
      expect(cartesian.toWorld(p)).toEqual(p)
    }
    console.log('V2_ADAPTER_MAX', max)
    expect(max).toBeLessThanOrEqual(1e-10)
    expect(polar.singularityAt([0, 0])).toBe('origin')
    expect(spherical.singularityAt([0, 0, 0])).toBe('origin')
    expect(spherical.singularityAt([0, 0, -3])).toBe('axis')
    expect(cylindrical.singularityAt([0, 0, 2])).toBe('axis')
    expect(cylindrical.singularityAt([1, 0, 2])).toBeNull()
    expect(polar.fromWorld([0, 0])).toBeNull()
    expect(cylindrical.fromWorld([0, 0, 4])).toBeNull()
    expect(spherical.fromWorld([0, 0, 0])).toBeNull()
    expect(spherical.fromWorld([0, 0, -2])).toBeNull()
  })
  it('极坐标适配器进入所有求值入口，旋涡、势、角度跨缝及奇点', () => {
    const r = request(calculusPresets[1].draft),
      at = fieldEvaluator(r.programs, r.environment)
    for (const p of [
      [0.3, 0.7],
      [-3, 0],
      [0, 2],
      [1, -1],
    ] as const) {
      const f = at.value(p)
      tol(f.values[0], -p[1])
      tol(f.values[1], p[0])
      const j = at.differential(p)
      if ('error' in j) throw Error()
      tol(j.div, 0)
      tol(j.curl as number, 2)
    }
    expect(at.value([0, 0]).faults[0]?.reason).toBe('coordinate-singularity')
    const d = potential('r^2*cos(theta)^2+2*r^2*sin(theta)^2')
    d.coordinates = 'polar'
    const f = calc(d)
    const p = [-0.8, 1.7] as const
    const v = f.value(p).values
    tol(v[0], 2 * p[0])
    tol(v[1], 4 * p[1])
    const j = f.differential(p)
    if ('error' in j) throw Error()
    tol(j.div, 6)
    tol(j.curl as number, 0)
    const seam = potential('theta')
    seam.coordinates = 'polar'
    expect(calc(seam).differential([-1, 0])).toHaveProperty('error')
    const latex = fieldDocument()
    latex.coordinates = 'polar'
    latex.mode = 'vector'
    latex.vector = { text: '\\vec{F}(r,\\theta)=\\langle 0,r\\cos(\\theta)\\rangle', dialect: 'latex' }
    expect(analyze(latex).issues).toEqual([])
    const copy = { ...latex, vector: { text: canonicalLatex(latex), dialect: 'latex' as const } }
    const l = calc(copy).value([3, 4])
    tol(l.values[1], 1.8)
  })
  it('标识符级重命名避开已用名称，预览无副作用，一次撤销恢复', () => {
    const d = fieldDocument('r+rho', 'r', 'r=sqrt(x^2+y^2)\nrho=3')
    const s = defaultSettings()
    const h = new DocumentHistory()
    h.replaceScene(d, s)
    const moved = polarTransition(h.snapshot().draft, s)
    expect(moved.names.get('r')).toBe('rho2')
    expect(moved.draft.P.text).toBe('rho2+rho')
    expect(d.P.text).toBe('r+rho')
    expect(analyze(moved.draft).issues).toEqual([])
    h.replaceScene(moved.draft, moved.settings)
    h.undo()
    expect(h.snapshot().draft.P.text).toBe('r+rho')
  })
})
describe('Marching Squares 与屏蔽', () => {
  it('半径等值集、二次势正交与常值图例', () => {
    const d = fieldDocument(),
      m = background(request(d, 'magnitude'))!,
      f = background(request(potential('x^2+y^2'), 'potential'))!
    let radial = 0,
      angle = 0
    for (const { a, b, level } of m.lines)
      for (const p of [a, b]) radial = Math.max(radial, Math.abs(Math.hypot(...p) - level))
    for (const { a, b } of f.lines) {
      const x = a[0] + b[0],
        y = a[1] + b[1],
        dx = b[0] - a[0],
        dy = b[1] - a[1]
      angle = Math.max(angle, Math.abs((x * dx + y * dy) / (Math.hypot(x, y) * Math.hypot(dx, dy))))
    }
    expect(m.lines.length).toBeGreaterThan(100)
    expect(radial).toBeLessThan(0.009)
    expect(angle).toBeLessThan(0.095)
    console.log('V2_CONTOURS', m.lines.length, radial, angle)
    for (const [name, value] of [
      ['divergence', 0],
      ['curl', 2],
    ] as const)
      expect(background(request(d, name))).toMatchObject({ min: value, max: value, lines: [] })
    expect(f.min).toBe(-f.max)
    expect(m.values[(m.values.length-1)/2]).toBeNaN()
  })
  it('双线性中心翻转鞍点拓扑，屏蔽任一无效角', () => {
    const a = { min: 0, max: 1, count: 2 },
      axes: PlaneAxes = [a, a]
    function edges(v: number[]) {
      return marchingSquares(axes, new Float64Array(v), [0])
        .map((s) =>
          [s.a, s.b]
            .map(([x, y]) => (y === 0 ? 'B' : x === 1 ? 'R' : y === 1 ? 'T' : 'L'))
            .sort()
            .join(''),
        )
        .sort()
    }
    expect(edges([2, -1, -1, 2])).toEqual(['BR', 'LT'])
    expect(edges([1, -2, -2, 1])).toEqual(['BL', 'RT'])
    for (let i = 0; i < 4; i++) {
      const data = [2, -1, -1, 2]
      data[i] = NaN
      expect(edges(data)).toEqual([])
    }
    const layer = background(request(fieldDocument('abs(x)', '0'), 'curl'))!
    expect(layer.values[(layer.axes[0].count-1)/2]).toBeNaN()
  })
})
describe('物理时间粒子轨迹与序列化', () => {
  it('真实速度积分与解析解一致，冻结流线保持水平，暂停零场也可随后启动', () => {
    const req = request(calculusPresets[2].draft)
    req.flow = calculusPresets[2].settings.flow
    const start = { point: [0, 0] as const, time: 0, duration: 1.8 }
    const trail = integratePath((_p, t) => [1, t], req.axes, start)
    expect(trail.stop).toBe('duration')
    const p = trail.points.at(-1)!
    const error = Math.hypot(p[0] - 1.8, p[1] - 1.62)
    expect(error).toBeLessThan(1e-3)
    expect(prefix(trail, -0.5)).toEqual([])
    tol(prefix(trail, 0)[0][1], 0)
    expect(flowGeometry(req)!.lines[0].points.every((p) => p[1] === 0)).toBe(true)
    console.log('V2_PATH_END', p, error)
    const growing = integratePath((_p, t) => [0, t], req.axes, start)
    tol(growing.points.at(-1)![1], 1.62)
  })
  it('三维非匀速积分、坏起点和初始边界', () => {
    const a = { min: -8, max: 8, count: 13 },
      axes = [a, a, a] as const,
      seed = { point: [1, 1, 1] as const, time: 0, duration: 1 }
    const path = integratePath(([x, y, z]) => [x, -y, 2 * z!], axes, seed)
    expect(path.stop).toBe('duration')
    const v = path.points.at(-1)!,
      error = Math.hypot(v[0] - Math.E, v[1] - 1 / Math.E, v[2]! - Math.exp(2))
    expect(error).toBeLessThan(1e-5)
    console.log('V2_3D_RK_ERROR', error)
    for (const p of [
      integratePath(() => [0, NaN, 0], axes, seed),
      integratePath(() => [0, 0, 0], axes, { ...seed, point: [9, 0, 0] }),
    ]) {
      expect(p.points).toEqual([])
      expect(prefix(p, 1)).toEqual([])
    }
  })
  it('三维势场流线、切片和三维粒子共用已提交计划', () => {
    const d = potential('x^2+y^2+z*t')
    const req = request(d)
    req.volume = {
      ...req.volume!,
      slice: { axis: 'z', value: 0, mode: 'densityA' },
      seeds: [{ point: [0.5, 0, 0], time: 1 }],
    }
    const b = sample(req)
    addVolume(req, b)
    expect(b.slice!.batch.flow!.arrows.length).toBeGreaterThan(1)
    expect(b.lines3![0].points.length).toBeGreaterThan(1)
    req.analysisSettings!.particles = [{ point: [0, 0, 0], time: 0, duration: 1 }]
    req.environment!.time = 1
    const p = pathSampler()(req)![0]
    tol(p.visible.at(-1)![2]!, 0.5)
  })
  it.each(calculusPresets.map((p) => [p.name, p] as const))('%s 新场景 JSON 可逆', (_, p) => {
    const raw = serializeScene(p)
    expect(JSON.parse(raw).schemaVersion).toBe(4)
    expect(JSON.parse(serializeScene(parseScene(raw)))).toEqual(JSON.parse(raw))
  })
  it('v3 三维场景仍可无损导入，高版本与坏轨迹拒绝', () => {
    for (const p of volumePresets) {
      const orig = JSON.parse(serializeScene(p))
      expect(orig.schemaVersion).toBe(3)
      expect(JSON.parse(serializeScene(parseScene(JSON.stringify(orig))))).toEqual(orig)
    }
    const raw = JSON.parse(serializeScene(calculusPresets[2]))
    raw.analysis.particles[0].duration = -1
    expect(() => parseScene(JSON.stringify(raw))).toThrow(/analysis.particles\[0\].duration/)
    const wrong = JSON.parse(serializeScene(calculusPresets[2]))
    wrong.analysis.source = 'potential'
    expect(() => parseScene(JSON.stringify(wrong))).toThrow(/analysis.source/)
    raw.schemaVersion = 6
    expect(() => parseScene(JSON.stringify(raw))).toThrow(/schemaVersion/)
  })
})
