import { expect, it, vi } from 'vitest'
import type { PlaneAxes } from '../../src/contracts'
import { defaultSettings, fieldDocument } from '../../src/scene/defaults'
import { analyze } from '../../src/math/binding/document'
import { compileField } from '../../src/math/evaluate/program'
import { background, scalarAxes } from '../../src/field/background'
import { sample } from '../../src/field/sample'
import { depthOpacity } from '../../src/render/depth'
import { scalarColor, scalarFigure } from '../../src/render/analysis'
import { bilinear, heatmap } from '../../src/render/heatmap'
import { bufferState, samplingWindow, coveredCamera } from '../../src/render/geometry'
const visible: PlaneAxes = [
  { min: -4, max: 4, count: 33 },
  { min: -2, max: 2, count: 33 },
]
it('中心聚焦峰、经典模式、连续剖切羽化、反向相机与切片透视', () => {
  const cfg = defaultSettings().style,
    depth = { half: [1, 1, 1] as [number, number, number], axis: -1, plane: 0, reference: false }
  const opacity = (u: number, style = cfg, dir = 1) =>
    depthOpacity([2 * u - 1, 0, 0], [dir, 0, 0], [3 * dir, 0, 0], depth, style, true)
  expect(opacity(0.5)).toBeCloseTo(0.82)
  expect(opacity(1)).toBeCloseTo(0.205)
  expect(opacity(0)).toBeCloseTo(0.41)
  expect(opacity(1, { ...cfg, nearClip: 0.000001 })).toBeCloseTo(opacity(1), 7)
  expect(opacity(0.8, { ...cfg, nearClip: 0.3 })).toBe(0)
  expect(opacity(0.74, { ...cfg, nearClip: 0.3 })).toBeCloseTo(opacity(0.74) * 0.5)
  expect(opacity(0.26, { ...cfg, nearClip: 0.3 }, -1)).toBeCloseTo(opacity(0.74) * 0.5)
  expect(opacity(1, { ...cfg, depthMode: 'front-solid' })).toBeCloseTo(0.82)
})
it.each([17, 33, 65, 129])('外扩保留 %i 点可见网格原位、双向余量与固定域', (n) => {
  const v = visible.map((a) => ({ ...a, count: n })) as unknown as PlaneAxes
  const b = samplingWindow(v, true)
  expect(samplingWindow(v, false)).toBe(v)
  for (const [i, a] of b.entries()) {
    const step = (a.max - a.min) / (a.count - 1),
      margin = (a.count - n) / 2
    expect(step).toBeCloseTo((v[i].max - v[i].min) / (n - 1), 12)
    expect(a.min + margin * step).toBeCloseTo(v[i].min, 12)
    expect(a.count).toBeLessThanOrEqual(207)
    expect(a.min).toBeLessThanOrEqual(v[i].min - 0.3 * (v[i].max - v[i].min))
  }
  const p = compileField(analyze(fieldDocument()))
  const batch = sample({ id: 1, axes: b, visibleAxes: v, programs: p.programs })
  expect(batch.visibleMagnitudes?.length).toBe(n * n)
  expect(batch.visibleMagnitudes?.[(n * n - 1) / 2]).toBe(0)
})
it('轻移及缩小落在缓冲内，大幅越界等待新帧时保留已覆盖视窗', () => {
  const b = samplingWindow(visible, true)
  expect(bufferState([{ ...visible[0], min: -2.4, max: 5.6 }, visible[1]], b)).toBe('covered')
  expect(bufferState([{ ...visible[0], min: -5.4, max: 5.4 }, visible[1]], b)).toBe('covered')
  const moved: PlaneAxes = [{ ...visible[0], min: 36, max: 44 }, visible[1]]
  expect(bufferState(moved, b)).toBe('exhausted')
  const c = coveredCamera({ cx: 40, cy: 0, zoom: 1 }, moved, b)
  expect(c.cx + 4).toBeLessThanOrEqual(b[0].max)
})
it('标量网格独立比例、预览与四角定义域掩膜', () => {
  const [x, y] = scalarAxes(visible)
  expect([x.count, y.count]).toEqual([161, 97])
  expect(scalarAxes([visible[0], visible[0]])[0].count ** 2).toBeLessThanOrEqual(20000)
  expect(scalarAxes(visible, true)[0].count).toBe(65)
  const p = compileField(analyze(fieldDocument('abs(x)', 'y')))
  const grid = background({
    id: 1,
    axes: visible,
    programs: p.programs,
    analysisSettings: { ...defaultSettings().analysis, source: 'divergence' },
  })!
  expect(grid.axes).toEqual([x, y])
  expect(grid.values[(x.count - 1) / 2]).toBeNaN()
  expect(bilinear(0, 2, 4, 6, 0.25, 0.5)).toBe(2.5)
  for (let i = 0; i < 4; i++) {
    const corners: [number, number, number, number] = [1, 2, 3, 4]
    corners[i] = NaN
    expect(bilinear(...corners, 0, 0)).toBeNaN()
  }
})

it('逐行插值保留每个设备像素、色标和无效角点掩膜', () => {
  const grid = {
    axes: [
      { min: 0, max: 2, count: 3 },
      { min: 0, max: 1, count: 2 },
    ] as PlaneAxes,
    source: 'curl' as const,
    heat: true,
    min: -2,
    max: 2,
    valid: 5,
    lines: [],
    values: Float64Array.of(-2, 0, NaN, 0, 2, 1),
  }
  const field = scalarFigure(grid, ([x, y]) => [4 * x, 4 * (1 - y)])!
  let data = new Uint8ClampedArray()
  class Tile {
    getContext() {
      return {
        createImageData(w: number, h: number) {
          data = new Uint8ClampedArray(4 * w * h)
          return { data }
        },
        putImageData() {},
      }
    }
  }
  vi.stubGlobal('OffscreenCanvas', Tile)
  try {
    heatmap(
      { drawImage() {} } as unknown as OffscreenCanvasRenderingContext2D,
      field,
      { x: 0, y: 0, width: 8, height: 4 },
      2,
      'dark',
      false,
    )
    expect(data).toHaveLength(16 * 8 * 4)
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 16; x++) {
        const i = 4 * (16 * y + x)
        if (x >= 8) expect(data[i + 3]).toBe(0)
        else {
          const v = bilinear(-2, 0, 0, 2, (x + 0.5) / 8, 1 - (y + 0.5) / 8)
          const expected = scalarColor(Math.round(511 * field.fraction(v)) / 511, true, 'dark')
          expect(data[i + 3]).toBe(255)
          expect(
            '#' + Array.from(data.subarray(i, i + 3), (a) => a.toString(16).padStart(2, '0')).join(''),
          ).toBe(expected)
        }
      }
  } finally {
    vi.unstubAllGlobals()
  }
})
