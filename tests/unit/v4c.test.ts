import { expect, it } from 'vitest'
import { presets } from '../../src/scene/presets'
import { compileField } from '../../src/math/evaluate/program'
import { analyze } from '../../src/math/binding/document'
import { sample } from '../../src/field/sample'
import { exactVelocity } from '../../src/field/velocity'
import { Tracers } from '../../src/render/advection'
import { fieldGeometry } from '../../src/render/field'
import { volumeFigure } from '../../src/render/volume-figure'
import { lightInk } from '../../src/render/light-ink'
import { domain, colorAt } from '../../src/render/scales'
import { viewport, zoomAbout } from '../../src/render/geometry'
import { defaultAnimation } from '../../src/scene/defaults'
import { serializeScene, parseScene } from '../../src/scene/exchange'
import { saveRecovery, takeRecovery, clearRecovery } from '../../src/app/updateRecovery'
import type { Axes, GridAxis, PlaneAxes } from '../../src/contracts'
const plane = presets.find((p) => p.name === '电偶极子（三维截面）')!,
  volume = presets.find((p) => p.name === '三维电偶极子')!
const x = { min: -1, max: 1, count: 33 },
  y = { min: -0.55, max: 0.55, count: 33 }
function model(three: boolean, axes: Axes<GridAxis>) {
  const d = three ? volume : plane
  const { programs, definitions, model } = compileField(analyze(d.draft))
  const environment = { definitions, model, time: 0, values: {} }
  const batch = sample({ id: 0, axes, programs, environment })
  return { batch, query: exactVelocity(programs, environment) }
}
function luminance(hex: string) {
  const linear = hex
    .slice(1)
    .match(/../g)!
    .map((k) => parseInt(k, 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
}
it('浅色全 256 档对两种浅底均达到 3.5:1，保留战术主题端色', () => {
  const minima = ['default', 'paper'].map((theme) =>
    Math.min(
      ...Array.from({ length: 256 }, (_, i) => luminance(colorAt(i / 255, theme as 'default' | 'paper'))).map(
        (l) => Math.min(...['#f9fafb', '#ffffff'].map((bg) => (luminance(bg) + 0.05) / (l + 0.05))),
      ),
    ),
  )
  const rayMinimum = Math.min(
    ...Array.from(
      { length: 1025 },
      (_, i) => (luminance('#f9fafb') + 0.05) / (luminance(lightInk(i / 1024, 'default')) + 0.05),
    ),
  )
  expect(rayMinimum).toBeGreaterThanOrEqual(3.5)
  console.log('V4C_CONTRAST', minima, { rayMinimum })
  expect(Math.min(...minima)).toBeGreaterThanOrEqual(3.5)
  expect(colorAt(1, 'dark')).toBe('#fde725')
  expect(new Set(presets.map((p) => p.settings.style.width))).toEqual(new Set([1.25]))
})
it('偶极子两侧所有非零线段的端点集合镜像，包括 3D、2D 与真实采样点', () => {
  const axes = [x, y] as PlaneAxes,
    cube = [x, y, { ...y, count: 5 }] as const
  const s = model(false, axes).batch,
    g = fieldGeometry(axes, s, plane.settings.style, domain(s.magnitudes))
  const arrows = g.glyphs.filter((v) => v.kind === 'arrow'),
    lookup = new Map(arrows.map((v) => [v.index, v]))
  let error = 0
  for (const a of arrows) {
    const b = lookup.get(a.index + 32 - 2 * (a.index % 33))!
    error = Math.max(
      error,
      Math.abs(a.x + b.x + b.dx),
      Math.abs(a.y - b.y - b.dy),
      Math.abs(a.x + a.dx + b.x),
      Math.abs(a.y + a.dy - b.y),
      Math.abs((a.x + a.dx / 2) * g.unit + g.cx - (x.min + (a.index % 33) / 16)),
    )
  }
  const batch = model(true, cube).batch,
    fig = volumeFigure(cube, batch, volume.settings.style, domain(batch.magnitudes))
  const indices = new Map(fig.arrows.map((v) => [v.index, v]))
  for (const a of fig.arrows) {
    const b = indices.get(a.index + 32 - 2 * (a.index % 33))!
    for (let k = 0; k < 3; k++)
      error = Math.max(
        error,
        Math.abs((a.a[k] + a.b[k]) / 2 - a.sample![k]),
        Math.abs((k === 0 ? -1 : 1) * a.a[k] - b.b[k]),
        Math.abs((k === 0 ? -1 : 1) * a.b[k] - b.a[k]),
      )
  }
  console.log('V4C_GEOMETRY', arrows.length, fig.arrows.length, error)
  expect(error).toBeLessThan(1e-10)
})
it('泊松箭头与嵌入切片采用同一锚点，显式尾对齐保留真正采样位置', () => {
  const axes = [x, y] as PlaneAxes,
    cube = [x, y, y] as const
  const { batch } = model(false, axes),
    parent = model(true, cube).batch
  const point = [0.32, -0.27] as const
  batch.flow = {
    mode: 'densityA',
    arrows: [{ point, direction: [0.6, 0.8], spacing: 0.12 }],
    lines: [],
    M: 1,
    referenceUnit: 1,
    arrowLength: 0.1,
    capped: false,
    attempts: 1,
    legendSpacing: [],
  }
  parent.slice = { axes, batch, plane: { axis: 'z', value: 0.13, mode: 'densityA' } }
  for (const anchor of ['midpoint', 'tail'] as const) {
    const style = { ...plane.settings.style, anchor },
      fraction = anchor === 'midpoint' ? 0.5 : 0
    const colors = domain(batch.magnitudes),
      g = fieldGeometry(axes, batch, style, colors),
      arrow = g.glyphs.find((v) => v.kind === 'arrow')!
    expect((arrow.x + fraction * arrow.dx) * g.unit + g.cx).toBeCloseTo(point[0], 13)
    expect(g.cy - (arrow.y + fraction * arrow.dy) * g.unit).toBeCloseTo(point[1], 13)
    const f = volumeFigure(cube, parent, style, colors),
      projected = f.arrows.find((v) => v.index === -1)!
    for (let k = 0; k < 3; k++)
      expect(projected.a[k] + fraction * (projected.b[k] - projected.a[k])).toBeCloseTo(
        [...point, 0.13][k],
        13,
      )
    const grid = f.arrows.find((v) => v.index >= 0)!
    expect(grid.sample![0]).toBeCloseTo(grid.a[0] + fraction * (grid.b[0] - grid.a[0]), 13)
  }
})
it.each([
  { three: false, speed: 1 },
  { three: false, speed: 2.8 },
  { three: true, speed: 1 },
  { three: true, speed: 2.8 },
])('稳态源汇等半径环带粒子数及可见权重 $three / $speed×', ({ three, speed }) => {
  const axes: Axes<GridAxis> = three ? [x, y, y] : [x, y],
    { batch, query } = model(three, axes)
  let seed = 123456
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  const c = new Tracers(2000, axes, batch, query, random),
    sums = [0, 0],
    weights = [0, 0]
  c.setPixelScale(580)
  for (let frame = 0; frame < 360; frame++) {
    c.step(1 / 60, { ...defaultAnimation(), speed })
    if (frame < 120) continue
    for (let i = 0; i < c.count; i++) {
      if (c.strength[i] < 0) continue
      const off = 3 * i,
        px = c.positions[off],
        pole = px > 0 ? 1 : 0
      const r = Math.hypot(px - (pole ? 0.5 : -0.5), c.positions[off + 1], c.positions[off + 2])
      if (r >= 0.045 && r <= 0.17) {
        sums[pole]++
        weights[pole] += c.opacity[i]
      }
    }
  }
  const ratio = sums[1] / sums[0],
    brightness = weights[1] / weights[0]
  console.log('V4C_PARTICLES', three ? '3D' : '2D', speed, sums, ratio, brightness)
  for (const n of [ratio, brightness]) {
    expect(n).toBeGreaterThanOrEqual(0.7)
    expect(n).toBeLessThanOrEqual(1.4)
  }
})
it('屏幕角落和缩放上限处，滚轮指针固定在相同世界坐标', () => {
  const axis = [x, y] as PlaneAxes,
    camera = { cx: 0.1, cy: -0.24, zoom: 4.779 }
  for (const pixel of [
    [100, 118],
    [880, 501],
  ] as const)
    for (const factor of [0.5, 1.33, 100]) {
      const anchor = viewport(1027, 690, axis, camera).world(pixel)
      const next = viewport(1027, 690, axis, zoomAbout(camera, anchor, factor)).pixel(anchor)
      expect(Math.hypot(next[0] - pixel[0], next[1] - pixel[1])).toBeLessThan(1e-10)
    }
})
it('旧场景缺省居中、显式杆宽与尾锚可往返；更新同时保存无效原文、有效场和相机', () => {
  const old = JSON.parse(serializeScene(plane))
  delete old.style.anchor
  old.style.width = 0.85
  const s = parseScene(JSON.stringify(old))
  expect(s.settings.style).toMatchObject({ width: 0.85, anchor: 'midpoint' })
  s.settings.style.anchor = 'tail'
  s.settings.camera.zoom = 4.779
  const d = { ...s.draft, P: { ...s.draft.P, text: 'x+' } },
    map = new Map<string, string>()
  const storage = {
    getItem: (k: string) => map.get(k),
    setItem: (k: string, v: string) => map.set(k, v),
    removeItem: (k: string) => map.delete(k),
  } as unknown as Storage
  saveRecovery(storage, 'here', s, d)
  expect(takeRecovery(storage, 'elsewhere')).toBeUndefined()
  const recovered = takeRecovery(storage, 'here')!
  expect(recovered.draft.P.text).toBe('x+')
  expect(recovered.scene.draft.P).toEqual(s.draft.P)
  expect(recovered.scene.settings.camera.zoom).toBe(4.779)
  expect(recovered.scene.settings.style.anchor).toBe('tail')
  clearRecovery(storage)
  expect(takeRecovery(storage, 'here')).toBeUndefined()
})
