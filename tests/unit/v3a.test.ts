import { it, expect } from 'vitest'
import type { Axes, GridAxis, SampleBatch, XY } from '../../src/contracts'
import { defaultAnimation, defaultFlow, defaultSettings, fieldDocument, home } from '../../src/scene/defaults'
import { parseScene, serializeScene } from '../../src/scene/exchange'
import {exactVelocity} from '../../src/field/velocity'
import {analyze} from '../../src/math/binding/document'
import {compileField} from '../../src/math/evaluate/program'
import { Tracers, speedReference } from '../../src/render/advection'
import { sampleLines } from '../../src/field/line-density'
import { projectedLine } from '../../src/render/flow'
import { plotWindow } from '../../src/render/geometry'

const axis = { min: -2, max: 2, count: 5 }
const plane = [axis, axis] as const,
  volume = [axis, axis, axis] as const
function samples(axes: Axes<GridAxis>): SampleBatch {
  const size = 5 ** axes.length,
    arrays = axes.map(() => new Float64Array(size)) as unknown as Axes<Float64Array>
  const magnitudes = new Float64Array(size)
  for (let i = 0; i < size; i++) {
    const [x, y, z] = [(i % 5) - 2, (Math.floor(i / 5) % 5) - 2, Math.floor(i / 25) - 2]
    arrays[0][i] = x + y
    arrays[1][i] = x - y
    if (arrays[2]) arrays[2][i] = z + x
    magnitudes[i] = Math.hypot(...arrays.map((a) => a[i]))
  }
  return { id: 0, components: arrays, status: new Uint8Array(size), errors: new Map(), magnitudes }
}
it.each([plane,volume].map(axes=>({axes})))('任意非格点与真实定义域，包含网格外的数学场',({axes})=>{
 const d=fieldDocument('x+y','x-y')
 if(axes.length===3)d.R.text='x+z'
 const f=exactVelocity(compileField(analyze(d)).programs),v=new Float64Array(3)
 expect(f(.2,-.4,1.4,v)).toBe(true);expect(v[0]).toBeCloseTo(-.2,13);expect(v[1]).toBeCloseTo(.6,13)
 if(axes.length===3)expect(v[2]).toBeCloseTo(1.6,13)
 expect(f(2.1,0,0,v)).toBe(true)
})
it('真实速度与秒相乘，暂停时间上限、无效重生和 P95 饱和', () => {
  const batch = samples(plane)
  batch.components[0].fill(2)
  batch.components[1].fill(0)
  batch.magnitudes.fill(2)
  const cloud = new Tracers(1,plane,batch,(_x,_y,_z,out)=>{out[0]=batch.components[0][0];out[1]=out[2]=0;return batch.status[0]===0},()=>.5)
  cloud.step(0.01, { ...defaultAnimation(), motion: 'physical' })
  expect(cloud.positions[0]).toBeCloseTo(0.02, 13)
  expect(cloud.positions[1]).toBe(0)
  batch.status.fill(1)
  cloud.step(0.02, defaultAnimation())
  expect(cloud.strength[0]).toBe(-1)
  expect(cloud.positions[0]).toBe(0)
  batch.status.fill(0)
  batch.components[0].fill(0)
  cloud.step(0.02, defaultAnimation())
  expect(cloud.strength[0]).toBe(-1)
  expect(speedReference(Float64Array.from([...Array(20).fill(2), 999, NaN, 0]))).toBe(2)
})
it('固定域缩放时粒子在视口与采样域交集中重生，移出整个场时清空', () => {
  const batch = samples(plane)
  batch.components[0].fill(1)
  batch.components[1].fill(0)
  const cloud = new Tracers(1,plane,batch,(_x,_y,_z,out)=>{out[0]=batch.components[0][0];out[1]=out[2]=0;return batch.status[0]===0},()=>.5)
  cloud.setVisible(1, 1.5, 1, 1.5)
  cloud.step(0.01, defaultAnimation())
  expect(Array.from(cloud.positions)).toEqual([1.25, 1.25, 0])
  cloud.setVisible(4, 5, 4, 5)
  cloud.step(0.01, defaultAnimation())
  expect(cloud.strength[0]).toBe(-1)
})
it('填充边界与实际裁剪矩形在宽屏、竖屏和偏心相机上一致', () => {
  for (const [w, h] of [
    [1200, 420],
    [400, 800],
  ])
    for (const mode of ['grid', 'densityB'] as const) {
      const camera = { cx: 7, cy: -11, zoom: 2 }
      const { view, bounds, clip } = plotWindow(w, h, plane, camera, mode)
      expect(view.pixel([bounds[0].min, bounds[1].max])[0]).toBeCloseTo(clip.x, 10)
      expect(view.pixel([bounds[0].max, bounds[1].min])[1]).toBeCloseTo(clip.y + clip.height, 10)
      expect(view.world(view.pixel([0, 0]))).toEqual([0, 0])
    }
  const { bounds } = plotWindow(900, 440, plane, home(plane))
  expect(bounds[0].min).toBeLessThan(-4)
})
it('径向线在整圈有覆盖，短线门槛、方向、小箭标间距与确定性', () => {
  const config = { ...defaultFlow(), mode: 'densityB' as const, referencePixels: 400 }
  const at = ([x, y]: XY): XY => (x || y ? [x, y] : [NaN, NaN])
  const run = () => sampleLines(plane, at, config, 2)
  const result = run()
  expect(result.placement.neighbours).toBeGreaterThan(result.lines.length / 2)
  expect(run().lines).toEqual(result.lines)
  const angles: number[] = []
  for (const l of result.lines) {
    let arc = 0,
      crosses = false
    l.points.slice(1).forEach((p, i) => {
      const a = l.points[i]
      arc += 100 * Math.hypot(p[0] - a[0], p[1] - a[1])
      if (Math.hypot(...a) <= 1.6 && Math.hypot(...p) >= 1.6) crosses = true
    })
    expect(arc).toBeGreaterThanOrEqual(24 - 1e-9)
    if (crosses) angles.push(Math.atan2(l.points[0][1], l.points[0][0]))
    for (const m of projectedLine(l.points, ([x, y]) => [100 * x, 100 * y], '#123', undefined, 68).marks) {
      const x = m.x + m.dx / 2,
        y = m.y + m.dy / 2
      expect((x * m.dx + y * m.dy) / (Math.hypot(x, y) * Math.hypot(m.dx, m.dy))).toBeGreaterThanOrEqual(0.99)
    }
  }
  angles.sort((a, b) => a - b)
  const maxGap = Math.max(...angles.map((a, i) => (angles[i + 1] ?? angles[0] + 2 * Math.PI) - a))
  console.log('V3A_RADIAL', { ...result.placement, lines: result.lines.length, maxGapDegrees: (maxGap * 180) / Math.PI })
  expect(maxGap).toBeLessThan(Math.PI / 8)
  const marks = projectedLine(
    [
      [0, 0],
      [200, 0],
    ],
    (p) => p,
    '#123',
    undefined,
    68,
  ).marks
  expect(marks[1].x - marks[0].x).toBe(68)
  expect(marks[0].dx).toBeLessThan(10)
})
it('旧版本显式坐标都是固定域，新场景完整保留播放设置', () => {
  const s = defaultSettings()
  const text = serializeScene({ draft: fieldDocument(), settings: s })
  const raw = JSON.parse(text)
  Object.assign(raw, { volume: s.volume, orbit: s.orbit, analysis: s.analysis })
  Object.assign(raw.document, {
    R: { text: '', dialect: 'text' },
    lock: 'auto',
    potential: { text: 'x^2+y^2', dialect: 'text' },
    kind: 'vector',
  })
  delete raw.viewportMode
  delete raw.animation
  for (const version of [1, 2, 3, 4]) {
    const parsed = parseScene(JSON.stringify({ ...raw, schemaVersion: version }))
    expect(parsed.settings.viewportMode).toBe('fixed')
    expect(parsed.settings.axes).toEqual(s.axes)
  }
  s.animation = {
    ...s.animation,
    plane: true,
    volume: true,
    playing: false,
    count: 3000,
    speed: 2,
    trail: 0.85,
  }
  const saved = parseScene(serializeScene({ draft: fieldDocument(), settings: s }))
  expect(saved.settings.animation).toEqual(s.animation)
  expect(saved.settings.viewportMode).toBe('fill')
  expect(() =>
    parseScene(JSON.stringify({ ...JSON.parse(text), animation: { ...s.animation, count: 3001 } })),
  ).toThrow(/animation.count/)
})
