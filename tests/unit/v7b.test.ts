import { describe, expect, it, vi } from 'vitest'
import type { SampleRequest } from '../../src/contracts'
import { changedLayers, computeLayers } from '../../src/workers/analysis-layers'
import { overlayInk } from '../../src/render/figure'
import { defaultAnalysis, defaultSettings } from '../../src/scene/defaults'

describe('背景增量更新', () => {
  const settings = defaultAnalysis()
  const base: SampleRequest = { id: 4, axes: defaultSettings().axes, programs: [[], []] }
  it('标量与轨迹分别拥有自己的补丁字段，版号由调用方保留', () => {
    const paths = vi.fn(() => [])
    const patch = (scalar: boolean, trails: boolean) =>
      computeLayers(base, { kind: 'layers', id: 4, revision: 7, settings, scalar, trails }, paths)
    expect(Object.keys(patch(true, false))).toEqual(['background'])
    expect(paths).not.toHaveBeenCalled()
    expect(Object.keys(patch(false, true))).toEqual(['paths'])
    expect(paths).toHaveBeenCalledTimes(1)
    expect(patch(false, false)).toEqual({})
  })
  it('改变级数、标量源、热图或等高线时只请求标量', () => {
    for (const s of [{ levels: 7 }, { source: 'curl' as const }, { heat: false }, { contours: false }])
      expect(changedLayers(settings, { ...settings, ...s })).toEqual({ scalar: true, trails: false })
    expect(changedLayers(settings, { ...settings, particles: [] })).toEqual({ scalar: false, trails: true })
  })
})
describe('热图叠绘墨色', () => {
  for (const theme of ['default', 'dark', 'paper'] as const)
    it(theme + ' 的模长热图、异源热图及普通流线', () => {
      const style = { ...defaultSettings().style, color: 'viridis' as const, theme }
      expect(overlayInk(true, true, style).core).toBe(theme === 'dark' ? '#ffffff' : '#0f141e')
      expect(overlayInk(true, false, style)).toMatchObject({ core: undefined, halo: expect.any(String) })
      expect(overlayInk(false, true, style)).toMatchObject({ core: undefined, halo: undefined })
    })
})
