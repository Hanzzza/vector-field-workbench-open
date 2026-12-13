import { describe, expect, it } from 'vitest'
import { dipoleMeridian, filaments } from '../../src/field/dipole'
import { analyze } from '../../src/math/binding/document'
import { fieldDocument } from '../../src/scene/defaults'
import { compileField } from '../../src/math/evaluate/program'
import { sample } from '../../src/field/sample'
import { fieldGeometry } from '../../src/render/field'
import { figure } from '../../src/render/figure'
import { domain } from '../../src/render/scales'
import { svg } from '../../src/render/svg'
import { dipoleEye, filmCamera } from '../../src/render/field-film'
import { exhibit, type Exhibit } from '../../src/scene/exhibits'
import { presets, presetGroups } from '../../src/scene/presets'
import { parseScene, serializeScene } from '../../src/scene/exchange'
import { currentLanguage, setLanguage } from '../../src/platform/locale'
import { displayName } from '../../src/platform/messages'
import { diagnostic } from '../../src/platform/diagnostics'

describe('Opening field', () => {
  it('travels from positive to negative charge along the real 3D dipole field', () => {
    for (const radius of [0.028, 0.12, 0.45, 1, 1.7, 2.25]) {
      const path = dipoleMeridian(radius)
      expect(Math.hypot(path[0].x - 0.5, path[0].r)).toBeLessThan(0.0021)
      expect(path[(path.length - 1) / 2].r).toBe(radius)
      let minDot = 1,
        error = 0
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1],
          b = path[i],
          m = path[path.length - 1 - i]
        error = Math.max(
          error,
          Math.abs(b.x + m.x),
          Math.abs(b.r - m.r),
          Math.abs(b.s + m.s - path.at(-1)!.s),
        )
        expect(b.s).toBeGreaterThan(a.s)
        const x = (a.x + b.x) * 0.5,
          r = (a.r + b.r) * 0.5
        const u = Math.hypot(x - 0.5, r) ** -3,
          v = Math.hypot(x + 0.5, r) ** -3
        const fx = (x - 0.5) * u - (x + 0.5) * v,
          fr = r * (u - v)
        const dx = b.x - a.x,
          dr = b.r - a.r
        minDot = Math.min(minDot, (fx * dx + fr * dr) / (Math.hypot(fx, fr) * Math.hypot(dx, dr)))
      }
      expect(error).toBeLessThan(1e-12)
      expect(minDot).toBeGreaterThan(0.999)
    }
    expect(filaments(3)).toEqual(filaments(3))
  })
  it('opens a z-up scene at the same apparent dipole orientation after orbiting', () => {
    for (const [yaw, roll] of [
      [0, 0],
      [0.92, -0.6],
      [-1.12, 0.27],
      [1.73, 2.54],
    ]) {
      const pose = { time: 7.6, intro: 1, yaw, roll }
      const { basis } = filmCamera(1440, 800, pose, false)
      const [x, y, z] = dipoleEye(pose),
        r = Math.hypot(x, y),
        d = Math.hypot(x, y, z)
      expect(d).toBeCloseTo(4.5, 6)
      for (const [i, value] of [-y / r, (-x * z) / (r * d), x / d].entries())
        expect(value).toBeCloseTo(basis[i], 6)
    }
  })
  it('rotates without distorting lengths or sending the outermost filaments behind the eye', () => {
    for (const intro of [0, 0.4, 1]) {
      const pose = { intro, time: 3.5, yaw: 1, roll: -0.32 }
      const { basis, distance, origin } = filmCamera(1440, 822, pose, false)
      expect(distance).toBeGreaterThan(2.5)
      for (let i = 0; i < 3; i++)
        for (let j = i; j < 3; j++) {
          let dot = 0
          for (let k = 0; k < 3; k++) dot += basis[3 * i + k] * basis[3 * j + k]
          expect(dot).toBeCloseTo(i === j ? 1 : 0, 6)
        }
      if (intro === 1) {
        expect(origin[0]).toBeGreaterThan(1440 * 0.64)
        expect(filmCamera(390, 784, pose, true).origin[1]).toBeLessThan(784 * 0.35)
      }
    }
  })
})

describe('Exhibits and languages', () => {
  const examples: Exhibit[] = [
    'rotation',
    'rotation-lines',
    'rotation-particles',
    'dipole',
    'vortices',
    'helix',
    'saddle',
  ]
  it('opens seven reproducible scenes without modifying the user presets', () => {
    const baseline = structuredClone(presets)
    for (const id of examples) {
      const value = exhibit(id)
      const copy = parseScene(serializeScene(value))
      expect(analyze(copy.draft).issues).toEqual([])
      expect(copy.draft.P).toEqual(value.draft.P)
      expect(copy.settings.animation).toMatchObject(value.settings.animation)
      value.draft.P.text = '1'
    }
    expect(exhibit('vortices').settings.analysis.source).toBe('curl')
    expect(exhibit('rotation-lines').settings.flow.mode).toBe('densityB')
    expect(exhibit('rotation-particles').settings.animation.plane).toBe(true)
    expect(exhibit('dipole').settings.animation.light3).toBe(true)
    expect(presets).toEqual(baseline)
  })
  it('defaults to English and localizes group labels, every preset and diagnostics, leaving source intact', () => {
    expect(currentLanguage()).toBe('en')
    const canonical = serializeScene(exhibit('saddle'))
    const error = '缺少与起始定界符配对的 )'
    try {
      for (const name of [...presets.map((p) => p.name), ...presetGroups.map((g) => g.label)]) {
        expect(displayName(name)).not.toMatch(/\p{Script=Han}/u)
      }
      expect(diagnostic(error)).toMatch(/missing.*\)/i)
      setLanguage('zh')
      expect(diagnostic(error)).toBe(error)
      expect(displayName('旋转场')).toBe('旋转场')
      expect(serializeScene(exhibit('saddle'))).toBe(canonical)
    } finally {
      setLanguage('en')
    }
  })
  it('localizes real math diagnostics and fixes without modifying suggestions or source', () => {
    for (const source of ['(x+y', 'x+', 'x*/y', 'sni(x)', 'xy', 'sinx', '\\sni(x)', '\\frac{x}{y', 'x^10']) {
      const draft = fieldDocument(source, 'x')
      if (source.includes('\\') || source.includes('^')) draft.P.dialect = 'latex'
      const issue = analyze(draft).issues[0]
      const original = structuredClone(issue)
      for (const text of [issue.message, ...(issue.choices ?? []).map((c) => c.label)]) {
        expect(diagnostic(text)).not.toMatch(/\p{Script=Han}/u)
        expect(diagnostic(text).trim().length).toBeGreaterThan(2)
      }
      expect(issue).toEqual(original)
      expect(draft.P.text).toBe(source)
    }
  })
  it('resolves language on the exported figure without changing vector geometry', () => {
    const {
      settings: { style, axes, camera },
      draft,
    } = exhibit('rotation')
    const data = sample({ axes, id: 1, ...compileField(analyze(draft)) })
    const colors = domain(data.magnitudes)
    const geometry = fieldGeometry(axes, data, style, colors)
    const output = (language: 'en' | 'zh') =>
      svg(figure(1060, 680, axes, geometry, camera, style, colors, true, false, language), 2120, 1360)
    const en = output('en'),
      zh = output('zh')
    expect(en).not.toMatch(/\p{Script=Han}/u)
    expect(en).toContain('Linear')
    expect(zh).toContain('线性')
    const positions = (source: string) => source.match(/<path data-index[^>]+>/g)
    expect(positions(en)?.length).toBeGreaterThan(100)
    expect(positions(en)).toEqual(positions(zh))
  })
})
