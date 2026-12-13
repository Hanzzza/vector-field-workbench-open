import { describe, expect, it } from 'vitest'
import { waveRadius, waveReach, waveTracks, WAVE_SAMPLES } from '../../src/render/theme-wave'
import { sequenceChanged } from '../../src/app/useSequence'
import { defaultSettings } from '../../src/scene/defaults'

const points = (clip: string) =>
  Array.from(clip.matchAll(/(-?[\d.]+)px (-?[\d.]+)px/g), (m) => [+m[1], +m[2]])

describe('主题行进波', () => {
  it('三项谐波分别沿切向行进，包络平滑起落，射线向外单调推进', () => {
    const reach = 1460
    const phase = (k: number, u: number) => {
      let x = 0,
        y = 0
      for (let i = 0; i < 96; i++) {
        const a = (i * Math.PI) / 48
        const r = waveRadius(a, u, reach)
        x += r * Math.sin(k * a)
        y += r * Math.cos(k * a)
      }
      return Math.atan2(y, x)
    }
    for (const [k, speed] of [
      [3, -5.4],
      [5, 8.6],
      [8, -13],
    ]) {
      const delta = phase(k, 0.51) - phase(k, 0.41)
      expect(Math.atan2(Math.sin(delta), Math.cos(delta))).toBeCloseTo(speed * 0.1, 10)
    }
    let smallestStep = Infinity,
      deviation = 0
    for (let i = 0; i < 360; i++) {
      const theta = (i * Math.PI) / 180
      let r = waveRadius(theta, 0, reach)
      expect(r).toBe(0)
      for (let k = 1; k <= 240; k++) {
        const u = k / 240,
          next = waveRadius(theta, u, reach)
        smallestStep = Math.min(next - r, smallestStep)
        deviation = Math.max(deviation, Math.abs(next / reach - u * (1.72 - 0.72 * u)))
        r = next
      }
      expect(r).toBeCloseTo(reach, 8)
    }
    expect(smallestStep).toBeGreaterThan(0)
    expect(deviation).toBeGreaterThan(0.045)
    expect(deviation).toBeLessThanOrEqual(0.062)
  })

  it.each([
    [1440, 900, 1159.5, 25.5],
    [1024, 900, 808.75, 28],
    [390, 844, 325, 95],
    [3840, 2160, 3780, 30],
  ])('从触发器中心出发，结束时光带内缘每条弦均越过 %i × %i 视口', (w, h, x, y) => {
    const { reveal, halo } = waveTracks(x, y, w, h, false)
    const first = points(reveal[0])
    expect(first).toHaveLength(WAVE_SAMPLES)
    expect(first.every(([px, py]) => px === x && py === y)).toBe(true)
    const last = points(halo.at(-1)!).slice(WAVE_SAMPLES + 1)
    let clearance = Infinity
    for (let i = 1; i < last.length; i++) {
      const [ax, ay] = last[i - 1],
        [bx, by] = last[i]
      clearance = Math.min(
        clearance,
        Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / Math.hypot(bx - ax, by - ay),
      )
    }
    expect(clearance).toBeGreaterThan(Math.hypot(Math.max(x, w - x), Math.max(y, h - y)))
    expect(waveReach(x, y, w, h)).toBeGreaterThan(clearance)
  })

  it.each([false, true])('细锋与光带逐帧沿同一轮廓闭合，出版细锋 %s', (ink) => {
    const { reveal, halo, crest } = waveTracks(1159.5, 25.5, 1440, 900, ink)
    let error = 0
    for (const [i, front] of reveal.entries()) {
      const vertices = points(front)
      for (const [clip, width] of [
        [halo[i], ink ? 7 : 14],
        [crest[i], ink ? 1.6 : 2.9],
      ] as const) {
        const ring = points(clip)
        expect(ring).toHaveLength(2 * WAVE_SAMPLES + 2)
        expect(ring[0]).toEqual(ring[WAVE_SAMPLES])
        expect(ring.at(-1)).toEqual(ring[WAVE_SAMPLES + 1])
        for (const [j, [px, py]] of vertices.entries()) {
          const [a, b] = ring[j],
            [c, d] = ring[ring.length - 1 - j]
          error = Math.max(
            error,
            Math.abs((a + c) / 2 - px),
            Math.abs((b + d) / 2 - py),
            Math.abs(Math.hypot(a - c, b - d) - (i ? width : 0)),
          )
        }
      }
    }
    expect(error).toBeLessThan(0.016)
  })

  it('只更换主题复用缓存，附带其他样式变化仍立即失效', () => {
    const s = defaultSettings()
    expect(s.style.theme).toBe('dark')
    const style = { ...s.style, theme: 'default' as const }
    expect(sequenceChanged(s, { ...s, style })).toBe(false)
    expect(sequenceChanged(s, { ...s, style: { ...style, width: style.width + 1 } })).toBe(true)
    expect(sequenceChanged(s, { ...s, style: { ...style, nearClip: 0.26 } })).toBe(true)
    expect(sequenceChanged({ ...s, style: { ...style, nearClip: 0.26 } }, s)).toBe(true)
  })
})
