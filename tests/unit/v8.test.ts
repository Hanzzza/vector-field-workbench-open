// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { figure } from '../../src/render/figure'
import { fieldGeometry } from '../../src/render/field'
import { domain } from '../../src/render/scales'
import { scalarLimits } from '../../src/render/analysis'
import { describe, it, expect, vi } from 'vitest'
import { presets } from '../../src/scene/presets'
import { parseScene, serializeScene } from '../../src/scene/exchange'
import { fieldDocument, defaultVolume } from '../../src/scene/defaults'
import { analyze } from '../../src/math/binding/document'
import { compileField, evaluate } from '../../src/math/evaluate/program'
import { bindPrograms, Op } from '../../src/math/evaluate/bytecode'
import { functions } from '../../src/math/language/functions'
import { fieldEvaluator } from '../../src/field/calculus'
import { exactVelocity } from '../../src/field/velocity'
import { grid, sample } from '../../src/field/sample'
import { integrate } from '../../src/field/streamline'
import { integrate3 } from '../../src/field/streamline3'
import { integratePath, prefix } from '../../src/field/pathline'
import { background, marchingSquares, scalarAxes } from '../../src/field/background'
import { segmentIndex } from '../../src/field/segment-index'
import type { FieldDocument, PlaneAxes } from '../../src/contracts'

function setup(doc: FieldDocument) {
  const analysis = analyze(doc)
  expect(analysis.issues).toEqual([])
  const { programs, model, definitions } = compileField(analysis)
  const env = { definitions, model, values: { a: 2 }, time: 1.25 }
  return { programs, env }
}
function field(d: FieldDocument) {
  const { programs, env } = setup(d)
  return fieldEvaluator(programs, env)
}
function potential(text: string) {
  const d = fieldDocument()
  d.kind = 'potential'
  d.potential.text = text
  return d
}

describe('V8 数值指令与诊断', () => {
  it('常量只折叠一次，跨分量重复子树共享，每次切换快照只计算一次时间函数', () => {
    const { programs, env } = setup(
      fieldDocument('sin(t)*x+cos(a*t)*y+sqrt(5)', 'w+sin(t)+cos(a*t)+sqrt(5)', 'w=x^2+y^3+x^4'),
    )
    const spies = ['sin', 'cos', 'sqrt'].map((name) => vi.spyOn(functions.get(name)!, 'calc'))
    try {
      const vm = bindPrograms(programs, env)
      expect(vm.ops).toBeInstanceOf(Uint8Array)
      expect(vm.values).toBeInstanceOf(Float64Array)
      for (const code of [Op.Square, Op.Cube, Op.Fourth, Op.Sin, Op.Cos, Op.Sqrt])
        expect(vm.ops.filter((x) => x === code)).toHaveLength(1)
      for (let k = 0; k < 10000; k++) vm.run(k / 1000, k / 3000, 0)
      expect(spies.map((s) => s.mock.calls.length)).toEqual([1, 1, 1])
      vm.setEnvironment({ ...env, time: -0.5, values: { a: 3 } })
      vm.run(-2, 3, 0)
      expect(vm.values[vm.outputs[0]]).toBeCloseTo(
        -2 * Math.sin(-0.5) + 3 * Math.cos(-1.5) + Math.sqrt(5),
        14,
      )
      expect(vm.values[vm.outputs[1]]).toBeCloseTo(47 + Math.sin(-0.5) + Math.cos(-1.5) + Math.sqrt(5), 14)
      expect(spies.map((s) => s.mock.calls.length)).toEqual([2, 2, 1])
    } finally {
      spies.forEach((s) => s.mockRestore())
    }
  })
  it('标量入口复用同一份定义，原地更新参数和切换定义都能正确刷新', () => {
    const { programs, env } = setup(fieldDocument('x+w', '0', 'w=a*sin(t)'))
    const spy = vi.spyOn(functions.get('sin')!, 'calc')
    try {
      for (let j = 0; j < 500; j++)
        expect(evaluate(programs[0], [j, 0], undefined, env)).toEqual({ value: j + 2 * Math.sin(1.25) })
      expect(spy).toHaveBeenCalledTimes(1)
      env.time = -1
      env.values.a = 3
      expect(evaluate(programs[0], [0, 0], undefined, env)).toEqual({ value: 3 * Math.sin(-1) })
      env.values.a = 4
      env.time = NaN
      expect(() => evaluate(programs[0], [0, 0], undefined, env)).toThrow()
      env.time = -1
      expect(evaluate(programs[0], [0, 0], undefined, env)).toEqual({ value: 4 * Math.sin(-1) })
      const other = setup(fieldDocument('x+w', '0', 'w=7'))
      expect(evaluate(programs[0], [1, 0], undefined, other.env)).toEqual({ value: 8 })
    } finally {
      spy.mockRestore()
    }
  })
  it('二维物理向量允许恰好两个槽位，长度不足的输出区返回失败', () => {
    for (const coordinates of ['cartesian', 'polar'] as const) {
      const d = coordinates === 'polar' ? fieldDocument('0', 'r') : fieldDocument('-y', 'x')
      d.coordinates = coordinates
      const { programs, env } = setup(d)
      const at = exactVelocity(programs, env),
        out = new Float64Array(2)
      expect(at(3, 4, 0, out)).toBe(true)
      expect([...out]).toEqual([-4, 3])
      expect(at(3, 4, 0, out.subarray(0, 1))).toBe(false)
    }
  })
  it('共享除数保留各自的源码范围与嵌套定义调用链', () => {
    const bad = field(fieldDocument('1/x', '2 + 1/x')).value([0, 2])
    expect(bad.faults.map((f) => f?.span)).toEqual([
      { start: 2, end: 3 },
      { start: 6, end: 7 },
    ])
    const nested = field(fieldDocument('w', 'u+1', 'w=u^2\nu=1/x'))
    const faults = nested.value([0, 2]).faults
    expect(faults[0]).toMatchObject({
      component: 0,
      reason: 'division-by-zero',
      definition: 'u',
      trace: ['w', 'u'],
    })
    expect(faults[1]).toMatchObject({
      component: 1,
      reason: 'division-by-zero',
      definition: 'u',
      trace: ['u'],
    })
    expect(nested.value([2, 0]).values).toEqual([0.25, 1.5])
  })
  it('零点、常量与时间故障不会被零次幂和乘零掩盖，更换快照可恢复', () => {
    for (const text of ['x/x', '(1/x)^0', '(1/0)^0', '(x^(-1))*0', '0*(x/x)']) {
      expect(field(fieldDocument(text, '1')).value([0, 0]).faults[0]?.reason).toBe('division-by-zero')
    }
    const { programs, env } = setup(fieldDocument('x+sqrt(t)', '(a/t)^0'))
    const at = fieldEvaluator(programs, { ...env, time: -1 })
    expect(at.value([1, 0]).faults[0]?.reason).toBe('negative-root')
    at.setEnvironment({ ...env, time: 0 })
    expect(at.value([1, 0]).faults[1]?.reason).toBe('division-by-zero')
    at.setEnvironment({ ...env, time: 4 })
    expect(at.value([1, 0]).values).toEqual([3, 1])
    expect(at.differential([1, 0])).toMatchObject({ div: 1, curl: 0 })
    expect(field(potential('sqrt(x^2)')).value([0, 0]).faults[0]?.reason).toBe('nondifferentiable')
  })
  it('Hessian 避免未参与二阶项的溢出，并按尺度安排乘法', () => {
    const flat = field(potential('sin(1e200*x)')).differential([0, 0])
    expect(flat).toMatchObject({
      div: 0,
      curl: 0,
      jacobian: [
        [0, 0],
        [0, 0],
      ],
    })
    const small = field(potential('exp(1e200*x)')).differential([-7e-198, 0])
    if ('error' in small) throw Error(small.error.reason)
    expect(small.div / (Math.exp(-700) * 1e200 * 1e200)).toBeCloseTo(1, 11)
    const mixed = field(potential('exp(1e-200*x+1e100*y)')).differential([0, -3e-98])
    if ('error' in mixed) throw Error(mixed.error.reason)
    expect(mixed.jacobian[1][0] / (Math.exp(-300) * 1e-100)).toBeCloseTo(1, 12)
    expect(mixed.jacobian[1][0]).toBe(mixed.jacobian[0][1])
  })
  it('变底变指数 Hessian 对称，故障的导数不会污染后续成功点', () => {
    const at = field(potential('x^y'))
    expect(at.differential([-1, 2])).toMatchObject({ error: { reason: 'nondifferentiable' } })
    const f = at.differential([2, 3])
    if ('error' in f) throw Error(f.error.reason)
    const H = f.jacobian
    expect(H[0][0]).toBe(12)
    expect(H[1][0]).toBe(H[0][1])
    expect(H[0][1]).toBeCloseTo(4 * (1 + 3 * Math.log(2)), 14)
    expect(H[1][1]).toBeCloseTo(8 * Math.log(2) ** 2, 14)
    expect(f.curl).toBe(0)
  })
  it('负 z 轴附近仍用水平半径与真实单位基，正好落在轴上保留奇点', () => {
    for (const [text, want] of [
      ['r^2/2', [1e-20, 0, -2]],
      ['phi', [0, 1e20, 0]],
    ] as const) {
      const d = potential(text)
      d.lock = '3d'
      d.coordinates = 'spherical'
      const at = field(d),
        { programs, env } = setup(d)
      const velocity = exactVelocity(programs, env),
        out = new Float64Array(3)
      expect(velocity(1e-20, 0, -2, out)).toBe(true)
      expect([...out]).toEqual(want)
      expect(at.value([1e-20, 0, -2]).values).toEqual(want)
      expect(velocity(0, 0, -2, out)).toBe(false)
      expect(at.value([0, 0, -2]).faults[0]).toMatchObject({
        reason: 'coordinate-singularity',
        singularity: 'axis',
      })
    }
  })
})
describe('V8 嵌入式弧长积分与物理时间轨迹', () => {
  it('无拒步圆流线每次接收仅增加六次求值，顶点模长随积分传出', () => {
    let calls = 0
    const line = integrate(
      ([x, y]) => {
        calls++
        return [-y, x]
      },
      grid,
      [1, 0],
    )
    expect(line.stops).toEqual(['closed'])
    expect(calls).toBe(1 + 6 * (line.points.length - 1))
    expect(line.magnitudes).toEqual(line.points.map(([x, y]) => Math.hypot(-y, x)))
    expect(Math.max(...line.magnitudes.map((v) => Math.abs(v - 1)))).toBeLessThan(1e-12)
  })
  it('三维双向积分共用初始求值，3D 与 2D 末步都不越界求值', () => {
    let calls = 0
    const cube = defaultVolume().axes
    const line = integrate3(
      () => {
        calls++
        return [1, 2, 1]
      },
      cube,
      [0, 0, 0],
      8,
    )
    expect(line.points).toHaveLength(17)
    expect(calls).toBe(1 + 6 * 16)
    expect([...line.magnitudes]).toEqual(line.points.map(() => Math.hypot(1, 2, 1)))
    let outside = false
    const a = integrate(
      ([x, y]) => {
        if (Math.abs(y) > 2 || Math.abs(x) > 2) outside = true
        return [1, 0.7]
      },
      grid,
      [0.31, -0.07],
    )
    const b = integrate3(
      ([x, y, z]) => {
        if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) > 2) outside = true
        return [1, 0.4, 2]
      },
      cube,
      [0.31, -0.07, 0.02],
    )
    expect(outside).toBe(false)
    expect([a.points[0][0], a.points.at(-1)![0], b.points[0][2], b.points.at(-1)![2]]).toEqual([-2, 2, -2, 2])
    expect(a.points.at(-1)![1]).toBeCloseTo(-0.07 + 0.7 * (2 - 0.31), 13)
    expect(b.points.at(-1)![1]).toBeCloseTo(-0.07 + 0.2 * (2 - 0.02), 13)
  })
  it('只经过种子附近的缓慢螺旋不能被吸附成周期轨道', () => {
    const line = integrate(([x, y]) => [-y - 0.00001 * x, x - 0.00001 * y], grid, [1, 0], { budget: 600 })
    expect(line.closed).toBe(false)
    expect(line.stops).toEqual(['budget', 'budget'])
    const helix = integrate3(([x, y]) => [-y, x, 0.00001], defaultVolume().axes, [1, 0, 0], 200)
    expect(helix.stops).toEqual(['budget', 'budget'])
  })
  it('时刻落在两个积分节点之间也能恢复抛物线上的真实位置', () => {
    let calls = 0
    const path = integratePath(
      (_, t) => {
        calls++
        return [1, t]
      },
      grid,
      { point: [0, 0], time: 0, duration: 1 },
    )
    expect(calls).toBe(1 + 6 * (path.points.length - 1))
    expect(path.stop).toBe('duration')
    for (const t of [0.001, 0.0731, 0.3121, 0.513, 0.962, 0.999]) {
      const p = prefix(path, t).at(-1)!
      expect(p[0]).toBeCloseTo(t, 14)
      expect(p[1]).toBeCloseTo((t * t) / 2, 14)
    }
  })
})
it('共享等值边交点逐位相同，极大值跨零插值不溢出，遮罩不连线', () => {
  const axes: PlaneAxes = [
    { min: -1, max: 1, count: 3 },
    { min: 0, max: 2, count: 2 },
  ]
  const lines = marchingSquares(axes, Float64Array.of(-1e308, -1e308, -1e308, 1e308, 1e308, 1e308), [0])
  expect(lines).toHaveLength(2)
  expect(lines.map((l) => [l.a, l.b].find((p) => p[0] === 0))).toEqual([
    [0, 1],
    [0, 1],
  ])
  expect(marchingSquares(axes, Float64Array.of(-1, NaN, -1, 1, 1, 1), [0])).toHaveLength(0)
})
it('扁平排斥索引覆盖跨格斜线相交、端点及临界距离', () => {
  const index = segmentIndex(100, 100, 8)
  index.insert(0, 0, 100, 100, 2)
  index.insert(0, 72, 20, 72, 3)
  expect(index.occupied(0, 100, 100, 0, 2, 0.5)).toBe(true)
  expect(index.occupied(4, 75, 4, 75, 2, 1)).toBe(false)
  expect(index.occupied(4, 74.999, 4, 74.999, 2, 1)).toBe(true)
  expect(index.occupied(21, 72, 21, 72, 2, 1)).toBe(true)
  expect(index.occupied(75, 0, 75, 5, 2, 1)).toBe(false)
})

describe('局部物理基的导数收缩', () => {
  it.each(['polar', 'cylindrical'] as const)('%s 强膨胀不应淹没小旋度，强旋转不应淹没小散度', (chart) => {
    for (const [u, v] of [
      [1e8, 1e-15],
      [1e-15, 1e8],
    ]) {
      const d = fieldDocument(u + '*r', v + '*r')
      d.coordinates = chart
      if (chart === 'cylindrical') {
        d.R.text = '0'
        d.lock = '3d'
      }
      const at = field(d)
      for (const [x, y] of [
        [1, 0],
        [3, -4],
        [1.3, 2.9],
        [-1, 0],
      ]) {
        const result = at.differential(chart === 'polar' ? [x, y] : [x, y, 0])
        if ('error' in result) throw Error(result.error.reason)
        const curl = typeof result.curl === 'number' ? result.curl : result.curl[2]
        expect(curl / (2 * v)).toBeCloseTo(1, 14)
        expect(result.div / (2 * u)).toBeCloseTo(1, 14)
      }
    }
  })
  it('球坐标的强径向场和极小绕轴旋转可以同时分辨', () => {
    const d = fieldDocument('1e8*r', '0')
    d.coordinates = 'spherical'
    d.R.text = '1e-15*r*sin(theta)'
    d.lock = '3d'
    const at = field(d)
    for (const z of [-2, 0, 1]) {
      const result = at.differential([3, 4, z])
      if ('error' in result || typeof result.curl === 'number') throw Error('缺少三维旋度')
      expect(result.div / 3e8).toBeCloseTo(1, 14)
      expect(result.curl[2] / 2e-15).toBeCloseTo(1, 14)
      expect(Math.hypot(result.curl[0], result.curl[1])).toBeLessThan(2e-30)
    }
  })
})

describe('场景 JSON v1–v5', () => {
  it('22 个预设保留原有导出版本，紧凑与完整 v5 换算结果一致', () => {
    const versions = new Set<number>()
    for (const scene of presets) {
      const raw = JSON.parse(serializeScene(scene))
      versions.add(raw.schemaVersion)
      const legacy = parseScene(JSON.stringify(raw))
      expect(JSON.parse(serializeScene(legacy))).toEqual(raw)
      const extended = parseScene(JSON.stringify({ ...raw, schemaVersion: 5 }))
      expect(extended.settings.sequenceFrames).toBe(60)
      expect(analyze(extended.draft).components).toEqual(analyze(legacy.draft).components)
      expect(extended.settings.style.theme).toBe(legacy.settings.style.theme)
      for (const frames of [36, 60, 96, 120, 240, 300, 600] as const) {
        const text = serializeScene({ ...scene, settings: { ...scene.settings, sequenceFrames: frames } })
        const encoded = JSON.parse(text)
        expect(encoded.schemaVersion).toBe(5)
        expect(encoded.time.frames).toBe(frames)
        expect(JSON.parse(serializeScene(parseScene(text)))).toEqual(encoded)
      }
    }
    expect([...versions].sort()).toEqual([2, 3, 4])
    const raw = JSON.parse(serializeScene(presets[0]))
    raw.schemaVersion = 1
    delete raw.flow
    expect(parseScene(JSON.stringify(raw)).settings.flow.mode).toBe('grid')
  })
  it('v5 继续验证帧数、轨迹、主题和几何，并拒绝未知版本', () => {
    const scene = presets.find((p) => p.name === '粒子轨迹与冻结流线')!
    const text = serializeScene({ ...scene, settings: { ...scene.settings, sequenceFrames: 36 } })
    const raw = JSON.parse(text)
    for (const frames of [0, 35, 60.5, 97, 9999, null, '36']) {
      raw.time.frames = frames
      expect(() => parseScene(JSON.stringify(raw))).toThrow(/time.frames/)
    }
    raw.time.frames = 36
    raw.analysis.particles[0].duration = -1
    expect(() => parseScene(JSON.stringify(raw))).toThrow(/analysis.particles\[0\].duration/)
    raw.analysis.particles[0].duration = 2
    raw.style.theme = 'unknown'
    expect(() => parseScene(JSON.stringify(raw))).toThrow(/style.theme/)
    raw.style.theme = 'dark'
    raw.axes[0].count = 130
    expect(() => parseScene(JSON.stringify(raw))).toThrow(/axes\[0\].count/)
    raw.schemaVersion = 6
    expect(() => parseScene(JSON.stringify(raw))).toThrow(/schemaVersion/)
  })
})

it('有限大视窗先取比例，背景栅格与等比例普通视窗一致', () => {
  const axes: PlaneAxes = [
    { min: -2e307, max: 2e307, count: 17 },
    { min: -2e307, max: 2e307, count: 17 },
  ]
  for (const preview of [true, false]) {
    expect(scalarAxes(axes, preview).map((a) => a.count)).toEqual(
      scalarAxes(grid, preview).map((a) => a.count),
    )
  }
})
it('无效积分起点不会交给用户函数', () => {
  const at = vi.fn((): [number, number] => [1, 0])
  expect(integrate(at, grid, [NaN, 0]).stops).toEqual(['invalid'])
  expect(integratePath(at, grid, { point: [1, 1], time: NaN, duration: 1 }).stop).toEqual('invalid')
  expect(at).not.toHaveBeenCalled()
})
it('极端尺度下可导复合势保留解析梯度与 Hessian', () => {
  for (const scale of [1e-310, 1e-240, 1e240]) {
    for (const fn of ['ln', 'log10', 'sqrt']) {
      const at = field(potential(fn + '(' + scale + '*(x+2*y))'))
      const r = at.differential([1, 0])
      if ('error' in r) throw Error(fn + ' ' + scale + ' ' + r.error.reason)
      const factor = fn === 'sqrt' ? Math.sqrt(scale) / 2 : fn === 'log10' ? 1 / Math.LN10 : 1
      const h = fn === 'sqrt' ? -factor / 2 : -factor
      const g = at.value([1, 0]).values
      for (let i = 0; i < 2; i++) {
        expect(g[i] / factor).toBeCloseTo(i + 1, 11)
        for (let j = 0; j < 2; j++) expect(r.jacobian[i][j] / h).toBeCloseTo((i + 1) * (j + 1), 11)
      }
    }
  }
})

it('小于网格最小步长的平滑涡旋仍能闭合，同时禁止越过真正的速度跳变', () => {
  for (const radius of [1e-5, 1e-7, 1e-9]) {
    const a = integrate(([x, y]) => [-y, x], grid, [radius, 0])
    const b = integrate3(([x, y]) => [-y, x, 0], defaultVolume().axes, [radius, 0, 0])
    for (const line of [a, b]) {
      expect(line.stops).toEqual(['closed'])
      expect(line.points.length).toBeGreaterThan(20)
      expect(Math.max(...line.points.map(([x, y]) => Math.abs(Math.hypot(x, y) / radius - 1)))).toBeLessThan(
        5e-9,
      )
    }
    for (const jump of [-1, 10000]) {
      const line = integrate(([x]) => (x < 0 ? [1, 0] : [jump, 0]), grid, [-radius, 0])
      expect(line.stops[1]).toBe('discontinuity')
      expect(line.points.every(([x]) => x < 0)).toBe(true)
    }
  }
})
it('独立等值图例匹配可见的单色线级数，出版图数据区不被图例遮挡', () => {
  const { draft, settings: s } = presets.find((p) => p.name === '抛物势与等势线')!
  const { programs, env } = setup(draft)
  for (const heat of [true, false]) {
    const req = { id: 1, programs, environment: env, axes: s.axes, analysisSettings: { ...s.analysis, heat } }
    const batch = sample(req)
    batch.background = background(req)
    const style = { ...s.style, theme: 'paper' as const }
    const mag = domain(batch.magnitudes, style.range)
    const d = { ...mag, scalar: scalarLimits(batch.background!, style.range, mag) }
    for (const width of [712, 1058]) {
      for (const zoom of [1, 5]) {
        const f = figure(
          width,
          735,
          s.axes,
          fieldGeometry(s.axes, batch, style, d),
          { ...s.camera, zoom },
          style,
          d,
          false,
        )
        expect(f.swatches.every((b) => b.y + b.height <= f.clip.y || b.y >= f.clip.y + f.clip.height)).toBe(
          true,
        )
        expect(f.labels.filter((l) => l.text.startsWith('势 f'))).toHaveLength(1)
        if (!heat) {
          expect(f.labels.find((l) => l.text.startsWith('势 f'))!.text).toMatch(
            zoom === 1 ? /等高线 [1-9]/ : /视窗内无等高线/,
          )
          expect(f.swatches.filter((b) => b.color === f.overlay.contour).length).toBe(zoom === 1 ? 1 : 0)
        }
      }
    }
  }
})

it('四次稠密输出复用相同步内斜率，任意时刻准确恢复三次含时速度的积分', () => {
  let calls = 0
  const path = integratePath(
    (_, t) => {
      calls++
      return [1, t * t * t]
    },
    grid,
    { point: [0, 0], time: 0, duration: 1 },
  )
  const before = calls
  for (let i = 0; i <= 128; i++) {
    const t = i / 128,
      p = prefix(path, t).at(-1)!
    expect(Math.abs(p[0] - t)).toBeLessThan(1e-15)
    expect(Math.abs(p[1] - t ** 4 / 4)).toBeLessThan(1e-15)
  }
  expect(calls).toBe(before)
  expect(calls).toBe(1 + 6 * (path.points.length - 1))
})
it('同一涡胞内只走一周，变曲率闭合曲线不会被正反重画', () => {
  for (const x of [0.053, 0.186, 0.32, 0.48])
    for (const y of [0.08, 0.25, 0.41, 0.5]) {
      const line = integrate(
        ([u, v]) => [
          Math.sin(Math.PI * u) * Math.cos(Math.PI * v),
          -Math.cos(Math.PI * u) * Math.sin(Math.PI * v),
        ],
        grid,
        [x, y],
      )
      expect(line.stops).toEqual(['closed'])
      const pts = line.points
      expect(pts.at(-1)).toEqual([x, y])
      let sweep = 0
      for (let k = 1; k < pts.length; k++) {
        const a = pts[k - 1][0] - 0.5,
          b = pts[k - 1][1] - 0.5,
          c = pts[k][0] - 0.5,
          d = pts[k][1] - 0.5
        sweep += Math.atan2(a * d - b * c, a * c + b * d)
      }
      expect(sweep / (Math.PI * 2)).toBeCloseTo(1, 12)
    }
})

describe('V8 角坐标在轴与切口附近的精度', () => {
  it('球坐标下的线性势在两极附近仍有常梯度及零 Hessian', () => {
    const point = new Float64Array(3)
    for (const [axis, text] of ['r*sin(theta)*cos(phi)', 'r*sin(theta)*sin(phi)', 'r*cos(theta)'].entries()) {
      const d = potential(text)
      d.coordinates = 'spherical'
      d.lock = '3d'
      const a = field(d),
        { programs, env } = setup(d),
        at = exactVelocity(programs, env)
      for (const p of [
        [1e-20, 0, -2],
        [0, 1e-20, -2],
        [2, 0, 1e-20],
        [1e-60, 3e-60, -1.7],
        [2e-120, -7e-120, 2],
      ] as const) {
        const q = a.value(p)
        expect(at(p[0], p[1], p[2], point)).toBe(true)
        expect([...point]).toEqual(q.values)
        if (p[axis]) expect(q.potential! / p[axis]).toBeCloseTo(1, 14)
        for (let j = 0; j < 3; j++) expect(q.values[j]).toBeCloseTo(j === axis ? 1 : 0, 14)
        const h = a.differential(p)
        if ('error' in h) throw Error(h.error.reason)
        expect(Math.max(...h.jacobian.flat().map(Math.abs))).toBe(0)
      }
      expect(at(0, 0, -2, point)).toBe(false)
    }
  })
  it('极小非零半径不妨碍归一化，柱坐标 z 不是角变量', () => {
    const a = fieldDocument('1', '0')
    a.coordinates = 'spherical'
    a.lock = '3d'
    a.R.text = '0'
    const z = Number.MIN_VALUE
    const at = field(a)
    for (const v of at.value([z, z, z]).values) expect(v).toBeCloseTo(1 / Math.sqrt(3), 14)
    const b = field({ ...a, coordinates: 'cylindrical', R: { ...a.R, text: 'sin(z)' } })
    expect(b.value([1, 1, 2]).values[2]).toBe(Math.sin(2))
    expect(b.differential([1, 1, 2])).toMatchObject({ div: expect.closeTo(1 / Math.SQRT2 + Math.cos(2), 14) })
  })
  it('直接角函数保留真极点与除零，轴旁可分辨的非零分母仍有效', () => {
    const d = fieldDocument('1/cos(theta)', 'tan(theta)')
    d.coordinates = 'polar'
    const a = field(d)
    expect(a.value([0, 1]).faults.map((f) => f?.reason)).toEqual(['division-by-zero', 'tangent-pole'])
    const near = a.value([1e-20, 1]).values
    expect(near).toEqual([-1e20, 1e20])
    const p = potential('1/sin(theta)')
    p.coordinates = 'polar'
    expect(field(p).value([-1, 0]).faults[0]?.reason).toBe('division-by-zero')
  })
  it('小量角度跳变保留，周期函数在 ±π 的舍入噪声不会触发伪切口', () => {
    for (const chart of ['polar', 'cylindrical', 'spherical'] as const) {
      const name = chart === 'spherical' ? 'phi' : 'theta'
      const p = chart === 'polar' ? ([-1, 0] as const) : ([-1, 0, 2] as const)
      for (const [expression, valid] of [
        ['1e-15*a', false],
        ['1e-15*a^2', false],
        ['sin(a/2)', false],
        ['1e8*r*sin(a)', true],
        ['1e8*cos(11*a)', true],
        ['sin(2*a)^2', true],
        ['1e-18*sin(3*a)', true],
      ] as const) {
        const d = potential(expression.replaceAll('a', name))
        d.coordinates = chart
        if (chart !== 'polar') d.lock = '3d'
        const { programs, env } = setup(d),
          at = exactVelocity(programs, env),
          q = field(d)
        expect(at(-1, 0, 2, new Float64Array(3))).toBe(valid)
        expect(q.value(p).values.every(Number.isFinite)).toBe(valid)
        expect('error' in q.differential(p)).toBe(!valid)
      }
    }
  })
  it('物理 Hessian 保持对称，强 z 分量不会清掉独立的微小方位曲率', () => {
    const d = potential('r*cos(theta)+1e-15*cos(phi)')
    d.lock = '3d'
    d.coordinates = 'spherical'
    const h = field(d).differential([1, 0, 2])
    if ('error' in h) throw Error(h.error.reason)
    expect(h.jacobian[1][1] / 1e-15).toBeCloseTo(-1, 12)
    expect(h.div / 1e-15).toBeCloseTo(-1, 12)
    for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) expect(h.jacobian[j][k]).toBe(h.jacobian[k][j])
  })
})

describe('V8 显式 π 倍角的零场与极点', () => {
  it('静止点恰好为零，左右相邻的可表示点保留相反的微小速度', () => {
    const wave = presets.find((p) => p.name === '行波涡旋')!
    const { programs, env } = setup(wave.draft)
    env.time = 0
    const values = fieldEvaluator(programs, env),
      velocity = exactVelocity(programs, env),
      out = new Float64Array(3)
    for (const [x, y] of [
      [1, 2],
      [1.5, -0.5],
      [-2, -3],
      [0.5, 0.5],
    ] as const) {
      expect(velocity(x, y, 0, out)).toBe(true)
      expect(Math.hypot(out[0], out[1])).toBe(0)
      expect(Math.hypot(...values.value([x, y]).values)).toBe(0)
    }
    for (const delta of [-Number.EPSILON / 2, Number.EPSILON]) {
      expect(velocity(1 + delta, 2, 0, out)).toBe(true)
      expect(out[0] / (-Math.PI * delta)).toBeCloseTo(1, 15)
    }
  })
  it('二阶导数、普通小数和直接 π 常量各自保留含义', () => {
    const a = field(potential('sin(x*pi)+cos(pi*y)'))
    const point = [1, 0.5] as const
    const v = a.value(point)
    expect(v.values).toEqual([-Math.PI, -Math.PI])
    const h = a.differential(point)
    if ('error' in h) throw Error(h.error.reason)
    expect(Math.max(...h.jacobian.flat().map(Math.abs))).toBe(0)
    const pair = field(fieldDocument('sin(pi)+cos(pi/2)', 'sin(3.141592653589793)')).value([1, 0])
    expect(Math.abs(pair.values[0])).toBe(0)
    expect(pair.values[1]).toBe(Math.sin(Math.PI))
    expect(pair.values[1]).not.toBe(0)
  })
  it('真零分母、正切极点和非法乘积保持故障，极点两侧不被吸附', () => {
    const a = field(fieldDocument('1/sin(pi*x)', 'tan(pi*y)'))
    for (const x of [0, -2, 1, 123, 2 ** 28]) {
      expect(a.value([x, x + 0.5]).faults.map((f) => f?.reason)).toEqual(['division-by-zero', 'tangent-pole'])
    }
    for (const delta of [-Number.EPSILON / 4, Number.EPSILON / 2]) {
      const [u, v] = a.value([1 + 2 * delta, 0.5 + delta]).values
      expect(v * (-Math.PI * delta)).toBeCloseTo(1, 14)
      expect(Number.isFinite(u)).toBe(true)
    }
    expect(a.value([1e308, 1e308]).faults.map((f) => f?.reason)).toEqual(['nonfinite', 'nonfinite'])
    const faulty = field(fieldDocument('sin(pi*(x/x))', 'cos(pi*sqrt(y))')).value([0, -1])
    expect(faulty.faults.map((f) => f?.reason)).toEqual(['division-by-zero', 'negative-root'])
  })
})

describe('V8 双线性等高线的退化情形', () => {
  it('鞍点按对角积而非中心和配对，恰好相等时两条曲线相交', () => {
    const a = { min: 0, max: 1, count: 2 }
    const cells = (v: number[]) => marchingSquares([a, a], Float64Array.from(v), [0])
    expect(
      cells([9, -4, -4, 1]).some((s) => (s.a[1] === 0 && s.b[0] === 0) || (s.b[1] === 0 && s.a[0] === 0)),
    ).toBe(true)
    for (const n of [1e-250, 1, 1e250]) {
      const cross = cells([n, -n, -n, n])
      expect(cross).toHaveLength(2)
      for (const { a, b } of cross) {
        expect((a[0] + b[0]) / 2).toBe(0.5)
        expect((a[1] + b[1]) / 2).toBe(0.5)
      }
    }
    expect(cells([0, -1, -1, 9])).toHaveLength(1)
    expect(cells([0, -1, -1, 0])).toHaveLength(0)
  })
  it('沿网格边的等值线只绘制一次，包含边界、穿越、平台和无效半邻域', () => {
    const axis = { min: -1, max: 1, count: 5 }
    const cases: [(x: number, y: number) => number, number][] = [
      [(x, y) => x * y, 4],
      [(x) => -x * x, 2],
      [(x) => x * x, 2],
      [(x) => x + 2, 2],
      [(x) => Math.max(0, x), 2],
    ]
    for (const [fn, expected] of cases) {
      const values = Float64Array.from({ length: 25 }, (_, k) => fn((k % 5) - 2, Math.floor(k / 5) - 2))
      const paths = marchingSquares([axis, axis], values, [0])
      let length = 0
      for (const { a, b } of paths) {
        expect(a[0] === b[0] || a[1] === b[1]).toBe(true)
        length += Math.hypot(b[0] - a[0], b[1] - a[1])
      }
      expect(length).toBe(expected)
      const key = (p: (typeof paths)[number]) => [p.a.join(), p.b.join()].sort().join(':')
      expect(new Set(paths.map(key)).size).toBe(paths.length)
    }
    const x = { min: 0, max: 2, count: 3 },
      y = { min: 0, max: 1, count: 2 }
    const masked = marchingSquares([x, y], Float64Array.of(NaN, 0, 1, 1, 0, -1), [0])
    expect(masked).toEqual([
      { level: 0, a: [1, 0], b: [1, 1] },
      { level: 0, a: [1, 0.5], b: [2, 0.5] },
    ])
    expect(marchingSquares([x, y], new Float64Array(6), [0])).toHaveLength(0)
  })
})
it('带负号与中间变量的显式倍角不遗漏真零点', () => {
  const d = fieldDocument('sin(-pi*x)', 'sin(-w)', 'w=x*pi')
  const a = field(d)
  expect(Math.hypot(...a.value([2, 0]).values)).toBe(0)
  const h = a.differential([2, 0])
  if ('error' in h) throw Error(h.error.reason)
  expect(h.jacobian[0][0]).toBe(-Math.PI)
  expect(h.jacobian[1][0]).toBe(-Math.PI)
})

describe('复合场的可表示微分与真奇点', () => {
  function jet(text: string, x = 1, y = 0) {
    const { programs, env } = setup(potential(text))
    const f = fieldEvaluator(programs, env)
    const d = f.differential([x, y])
    if ('error' in d) throw Error(text + ' / ' + d.error.reason)
    const g = f.value([x, y]).values
    const out = new Float64Array(2)
    expect(exactVelocity(programs, env)(x, y, 0, out), text).toBe(true)
    expect(Array.from(out)).toEqual(g)
    expect(d.jacobian[0][1]).toBe(d.jacobian[1][0])
    return [...g, ...d.jacobian.flat()]
  }
  function related(observed: number, expected: number) {
    if (expected === 0) expect(observed).toBe(0)
    else expect(Math.abs(observed / expected - 1)).toBeLessThan(4e-15)
  }
  it('反函数的外层二阶导数下溢时，缩放内层仍能给出正确曲率', () => {
    for (const fn of ['asinh', 'acosh', 'atan']) {
      const c = fn === 'atan' ? 1e-240 : 1,
        d = fn === 'atan' ? -2e-240 : -1
      const row = jet(fn + '(1e240*(x-2*y))')
      for (const [i, t] of [c, -2 * c, d, -2 * d, -2 * d, 4 * d].entries()) related(row[i], t)
    }
    const [g, , h] = jet('asinh(-1e240*x)')
    related(g, -1)
    related(h, 1)
  })
  it('幂函数保留微小底数、大底数和变量指数的二阶混合项', () => {
    for (const a of [1e-310, 1e-250, 1e240, 1e308]) {
      const b = 0.25,
        v = a ** b,
        L = Math.log(a)
      const actual = jet('(' + a + '*x)^y', 1, b)
      const theory = [v * b, v * L, v * b * (b - 1), v * (1 + b * L), v * (1 + b * L), v * L * L]
      for (let j = 0; j < theory.length; j++) related(actual[j], theory[j])
      const power = jet('(' + a + '*x)^0.5')
      related(power[0], Math.sqrt(a) / 2)
      related(power[2], -Math.sqrt(a) / 4)
    }
  })
  it('三四次幂和指数函数的值虽已下溢，梯度和曲率仍可能非零', () => {
    const cube = jet('(1e-200+1e200*x)^3', 0)
    related(cube[0], 3e-200)
    related(cube[2], 6e200)
    const fourth = jet('(-1e-140+1e200*x)^4', 0)
    related(fourth[0], -4e-220)
    related(fourth[2], 12e120)
    const factor = Math.exp(-400) * 1e200
    const e = jet('exp(-800+1e200*x)', 0)
    related(e[0], factor * Math.exp(-400))
    related(e[2], factor * factor)
    const t = jet('tanh(400+1e200*x)', 0)
    related(t[0], 4 * factor * Math.exp(-400))
    related(t[2], -8 * factor * factor)
  })
  it('负底数的变指数和原式溢出仍不可导，缩放分支不影响普通点和常量指数', () => {
    const f = field(potential('x^y'))
    for (const p of [
      [-1e240, 1],
      [0, 0.25],
      [1e240, 2],
    ] as const)
      expect(f.differential([...p])).toHaveProperty('error')
    for (const p of [
      [1e240, 0.25],
      [1, 2],
      [1e-160, 0.25],
      [2, 1],
    ] as const)
      expect(f.differential([...p])).not.toHaveProperty('error')
    // At x=1e-240 the gradient exists in binary64, but Hxx is about -1.875e419.
    related(f.value([1e-240, 0.25]).values[0], 2.5e179)
    expect(f.differential([1e-240, 0.25])).toMatchObject({ error: { reason: 'nonfinite' } })
    expect(jet('(-1e240*x)^0')).toEqual([0, 0, 0, 0, 0, 0])
    expect(field(potential('acosh(1e240*x)')).differential([-1, 0])).toHaveProperty('error')
  })
})

describe('全部一元函数在数字指令、诊断和导数入口一致', () => {
  const t = 0.375
  const a = Math.sqrt(1 - t * t)
  const c = Math.cosh(t)
  const h = 1 / (c * c)
  const cases: [string, number, number, number, number][] = [
    ['sin', t, Math.sin(t), Math.cos(t), -Math.sin(t)],
    ['cos', t, Math.cos(t), -Math.sin(t), -Math.cos(t)],
    ['tan', t, Math.tan(t), 1 / Math.cos(t) ** 2, (2 * Math.tan(t)) / Math.cos(t) ** 2],
    ['asin', t, Math.asin(t), 1 / a, t / a ** 3],
    ['acos', t, Math.acos(t), -1 / a, -t / a ** 3],
    ['atan', t, Math.atan(t), 1 / (1 + t * t), (-2 * t) / (1 + t * t) ** 2],
    ['sinh', t, Math.sinh(t), c, Math.sinh(t)],
    ['cosh', t, c, Math.sinh(t), c],
    ['tanh', t, Math.tanh(t), h, -2 * h * Math.tanh(t)],
    ['asinh', t, Math.asinh(t), 1 / Math.sqrt(1 + t * t), -t / (1 + t * t) ** 1.5],
    ['acosh', 2, Math.acosh(2), 1 / Math.sqrt(3), -2 / 3 ** 1.5],
    ['atanh', t, Math.atanh(t), 1 / (1 - t * t), (2 * t) / (1 - t * t) ** 2],
    ['exp', t, Math.exp(t), Math.exp(t), Math.exp(t)],
    ['ln', t, Math.log(t), 1 / t, -1 / (t * t)],
    ['log', t, Math.log(t), 1 / t, -1 / (t * t)],
    ['log10', t, Math.log10(t), Math.LOG10E / t, -Math.LOG10E / (t * t)],
    ['sqrt', t, Math.sqrt(t), 0.5 / Math.sqrt(t), -0.25 / t ** 1.5],
    ['abs', -t, t, -1, 0],
  ]
  it('覆盖注册表中的每一项', () => {
    expect(cases.map((row) => row[0]).sort()).toEqual(Array.from(functions.keys()).sort())
  })
  it.each(cases)('%s 在一般点的标量、势函数、速度、一阶和二阶导数', (fn, x, f, df, d2) => {
    const text = fn + '(x+2*y)'
    const { programs, env } = setup(potential(text))
    const target = fieldEvaluator(programs, env)
    const v = new Float64Array(3)
    const fast = exactVelocity(programs, env)
    expect(evaluate(programs[0], [x, 0], undefined, env)).toEqual({ value: f })
    expect(fast(x, 0, 0, v)).toBe(true)
    const value = target.value([x, 0])
    expect(value.potential).toBe(f)
    expect(value.values).toEqual(Array.from(v).slice(0, 2))
    expect(v[0]).toBeCloseTo(df, 13)
    expect(v[1]).toBeCloseTo(2 * df, 13)
    expect(target.differentialInto(x, 0, 0)).toBe(true)
    for (const [i, m] of [1, 2, 2, 4].entries()) expect(target.result.jac[i]).toBeCloseTo(d2 * m, 12)
    expect(target.result.curl[0]).toBe(0)
  })
  it.each([
    ['tan', Math.PI / 2, 0, 'tangent-pole'],
    ['asin', -1.01, 0, 'inverse-trig-domain'],
    ['acos', 1.01, 0, 'inverse-trig-domain'],
    ['acosh', 0.99, 2, 'inverse-hyperbolic-domain'],
    ['atanh', -1, 0, 'inverse-hyperbolic-domain'],
    ['ln', 0, 2, 'nonpositive-log'],
    ['log', -1, 2, 'nonpositive-log'],
    ['log10', 0, 2, 'nonpositive-log'],
    ['sqrt', -1, 0, 'negative-root'],
    ['exp', 1000, 1, 'nonfinite'],
  ] as const)('%s 失败保留源码位置，再用同一组槽位计算有效点', (fn, bad, good, reason) => {
    const text = fn + '(x)'
    const { programs, env } = setup(fieldDocument(text, 'y'))
    const f = fieldEvaluator(programs, env)
    const run = exactVelocity(programs, env)
    const out = new Float64Array(2)
    expect(run(bad, 1, 0, out)).toBe(false)
    expect(f.value([bad, 1]).faults[0]).toMatchObject({ reason, span: { start: 0, end: text.length } })
    expect(evaluate(programs[0], [bad, 1])).toMatchObject({ reason, span: { start: 0, end: text.length } })
    expect(run(good, 1, 0, out)).toBe(true)
    expect(Array.from(out)).toEqual(f.value([good, 1]).values)
  })
})
