// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Euler, Matrix4, OrthographicCamera, PerspectiveCamera } from 'three'
import { projectedSvg } from '../../src/render/volume-export'
import type { SampleRequest } from '../../src/contracts'
import { analyze } from '../../src/math/binding/document'
import {
  definitionNameIssue,
  definitionInUse,
  editDefinition,
  removeDefinition,
} from '../../src/math/binding/definitionEdit'
import { definitionSource, inputDialect } from '../../src/math/language/dialect'
import { toLatex } from '../../src/math/language/latex'
import { compileField } from '../../src/math/evaluate/program'
import { sample } from '../../src/field/sample'
import { addVolume } from '../../src/field/volume'
import {
  alignedTarget,
  alignedView,
  compassAxes,
  compassLayout,
  nextPole,
  viewDirection,
} from '../../src/render/orientation'
import { volumeFigure } from '../../src/render/volume-figure'
import { domain } from '../../src/render/scales'
import { defaultSettings, defaultVolumeDensity, fieldDocument } from '../../src/scene/defaults'
import { parseScene, serializeScene } from '../../src/scene/exchange'
import { sequenceChanged } from '../../src/app/useSequence'
import { publicSite } from '../../src/platform/distribution'
import { shareUrl, sharedText } from '../../src/platform/share'

describe('Equation cards preserve source and bindings', () => {
  it.each(['x^10', 'a*x+y', '-sin(x)', 'sqrt(x^2+y^2)'])('plain %s', (text) => {
    expect(inputDialect(text)).toBe('text')
  })
  it.each(['x^{10}', '\\frac{x}{y', '\\sin(x)', '\\sqrt{x}', '\\hat{k}', '\\langle x,y\\rangle'])(
    'TeX %s',
    (text) => {
      expect(inputDialect(text)).toBe('latex')
    },
  )
  it('supports compact single-digit TeX emitted by actual MathLive key presses', () => {
    const base = fieldDocument()
    const value = (text: string) => analyze({ ...base, P: { text, dialect: 'latex' } })
    const doc = value('\\frac12+\\sqrt2')
    expect(doc.issues).toEqual([])
    expect(toLatex(doc.previews.P!)).toBe('\\frac{1}{2}+\\sqrt{2}')
    expect(doc.previews.P!.span).toEqual({ start: 0, end: 14 })
    expect(value('\\frac123').issues.length).toBeGreaterThan(0)
    expect(value('\\sqrt21').issues.length).toBeGreaterThan(0)
  })
  it('parses mixed rows, preserves spans and round-trips the unmodified block', async () => {
    const draft = fieldDocument('v', 'u')
    const plain = '  u = x^10\n\n'
    draft.definitions = definitionSource(plain + 'v = \\sqrt{u^2+y^2}')
    const a = analyze(draft)
    expect(a.issues).toEqual([])
    expect(a.allDefinitions.map((d) => [d.line, toLatex(d.node)])).toEqual([
      [1, 'x^{10}'],
      [3, '\\sqrt{u^{2}+y^{2}}'],
    ])
    const scene = serializeScene({ draft, settings: defaultSettings() })
    const url = await shareUrl(scene, 'file:///C:/Demo%20folder/open-workbench.html?local')
    expect(url.startsWith(publicSite + '#scene=')).toBe(true)
    expect(url).not.toContain('Demo')
    expect(parseScene(await sharedText(new URL(url).hash)).draft.definitions).toEqual(draft.definitions)
    const broken = definitionSource(plain + 'v=\\frac{x}{y')
    const issue = analyze({ ...draft, definitions: broken }).issues.find((i) => i.field === 'definitions')!
    expect(issue.start).toBeGreaterThanOrEqual(plain.length)
    expect(issue.end).toBe(broken.text.length)
    expect(issue.choices?.[0].insert).toBe('}')
    // Never reinterpret the explicit LaTeX dialect in an imported document.
    expect(
      analyze({ ...draft, definitions: { ...draft.definitions, dialect: 'latex' } }).issues.length,
    ).toBeGreaterThan(0)
  })
  it('renames only complete references in all visible fields in one edit', () => {
    const doc = fieldDocument('(u)+sumvar', 'u/(u+1)', 'u = x+y\nsumvar = (u)^2')
    doc.R = { text: '\\frac{u}{sumvar}', dialect: 'latex' }
    expect(definitionInUse(doc, 'u')).toBe(true)
    const next = { ...doc, ...editDefinition(doc, 1, 'radius') }
    expect(analyze(next).issues).toEqual([])
    expect(next.definitions.text).toBe('radius = x+y\nsumvar = (radius)^2')
    expect(next.P.text).toBe('(radius)+sumvar')
    expect(next.Q.text).toBe('radius/(radius+1)')
    expect(next.R.text).toBe('\\frac{radius}{sumvar}')
    expect(doc.P.text).toBe('(u)+sumvar')
    const extended = { ...next, ...editDefinition(next, -1, 'extra', '\\sqrt{x^2}') }
    expect(analyze(extended).issues).toEqual([])
    expect(definitionInUse(extended, 'extra')).toBe(false)
    expect(removeDefinition(extended, 3).definitions).toEqual(next.definitions)
  })
  it('rejects variable capture and retains all renamed references during repairs', () => {
    const doc = fieldDocument('u+v', 'u', 'u=x\nv=y')
    for (const name of ['x', 'pi', 'v', 'a b', '']) {
      expect(definitionNameIssue(doc, 1, name)).toBeTruthy()
      expect(editDefinition(doc, 1, name)).toEqual({})
    }
    expect(definitionNameIssue({ ...doc, declared: ['beta'] }, 1, 'beta')).toBeTruthy()
    const renamed = { ...doc, ...editDefinition(doc, 1, 'rad', '\\frac{x}{y') }
    expect(renamed.P.text).toEqual('rad+v')
    expect(renamed.Q.text).toEqual('rad')
    expect(analyze(renamed).issues.some((i) => i.field === 'definitions')).toBe(true)
  })
  it('renames symbols inside vector and potential expressions with exact offsets', () => {
    const doc = fieldDocument('x', 'y', 'u=x+y')
    doc.mode = 'vector'
    doc.vector = { text: '\\langle u,-u\\rangle', dialect: 'latex' }
    expect(editDefinition(doc, 1, 'field').vector?.text).toBe('\\langle field,-field\\rangle')
    const potential = { ...doc, kind: 'potential' as const, potential: { ...doc.potential, text: 'u^2' } }
    expect(editDefinition(potential, 1, 'field').potential?.text).toBe('field^2')
  })
})

describe('The compass is a projection-only operation', () => {
  it('keeps all four targets distinct under arbitrary rotations and end-on views', () => {
    for (let i = 0; i < 128; ++i) {
      const matrix = new Matrix4().makeRotationFromEuler(new Euler(i * 0.43, i * 1.77, i * 0.96))
      const tips = compassLayout(matrix)
      const targets = [{ x: 0, y: 0 }, ...tips]
      for (const [index, p] of tips.entries()) {
        expect(Math.hypot(p.x, p.y)).toBeLessThanOrEqual(43.001)
        expect(p.dx).toBeCloseTo(43 * matrix.elements[4 * index], 12)
        expect(p.dy).toBeCloseTo(-43 * matrix.elements[4 * index + 1], 12)
        for (const q of targets.slice(0, index + 1))
          expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThanOrEqual(28)
      }
    }
  })
  it('flips signed poles about an offset target and retains cached world frames', () => {
    const s = defaultSettings()
    for (const [i, axis] of compassAxes.entries()) {
      const pos = nextPole(axis)
      const neg = nextPole(axis, pos)
      expect(nextPole(axis, neg)).toEqual(pos)
      for (const pole of [pos, neg]) {
        const [x, y, z] = viewDirection(pole)
        const orbit = { ...s.orbit, orthoHeight: 2 }
        orbit.target = [5, -2, 3]
        orbit.eye = [5 + 2 * x, -2 + 2 * y, 3 + 2 * z]
        expect(alignedTarget(orbit)).toBe(pole)
        expect(alignedView(orbit)).toBe(['YZ', 'XZ', 'XY'][i])
        expect(sequenceChanged(s, { ...s, orbit }, true)).toBe(false)
      }
    }
    expect(sequenceChanged(s, { ...s, volume: { ...s.volume, seeds: [] } }, true)).toBe(true)
  })
})

it('trails suppress stale grids, density samples and direction markers, including the active plane', () => {
  const settings = defaultSettings()
  const doc = fieldDocument('-y', 'x')
  doc.R.text = '1'
  const plan = compileField(analyze(doc))
  const req: SampleRequest = {
    id: 1,
    axes: settings.volume.axes,
    programs: plan.programs,
    environment: { values: {}, time: 0, definitions: plan.definitions },
    flow: settings.flow,
    volume: {
      ...settings.volume,
      densityEnabled: true,
      density: defaultVolumeDensity(),
      seeds: [{ point: [1, 0, 0], time: 0 }],
      slice: { axis: 'z', mode: 'grid', value: 0 },
    },
  }
  const batch = sample(req)
  addVolume(req, batch)
  expect(batch.slice).toBeDefined()
  expect(batch.density3).toBeDefined()
  const common = [settings.volume.axes, batch, settings.style, domain(batch.magnitudes)] as const
  expect(volumeFigure(...common).arrows.length).toBeGreaterThan(100)
  const clean = volumeFigure(...common, 'viridis', true)
  expect(clean.arrows).toHaveLength(0)
  expect(clean.strokes.filter((s) => s.kind === 'slice')).toHaveLength(4)
  expect(clean.sliceLabel).toContain('轮廓')
  expect(clean.strokes.some((s) => s.kind === 'streamline')).toBe(true)
  const explicit = volumeFigure(...common, 'viridis', true, 'en', true)
  expect(explicit.arrows.length).toBeGreaterThan(10)
  expect(explicit.arrows.every((a) => a.index === -1)).toBe(true)
  for (const camera of [
    new OrthographicCamera(-2, 2, 2, -2, 0.01, 1000),
    new PerspectiveCamera(38, 1, 0.01, 1000),
  ]) {
    camera.position.set(0, 0, 5)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld()
    const m = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    const svg = projectedSvg(clean, m, 740, 740, 1, [0, 0, 5], [0, 0, 1])
    expect(svg).not.toMatch(/data-kind="(arrow|direction-cone)"|<image|data:image|foreignObject/)
    expect(svg).toContain('data-kind="streamline"')
    expect(projectedSvg(explicit, m, 740, 740, 1, [0, 0, 5], [0, 0, 1])).toContain('data-kind="arrow"')
  }
  delete batch.slice
  delete batch.density3
  expect(volumeFigure(...common, 'viridis', true).arrows).toHaveLength(0)
  expect(volumeFigure(...common, 'viridis', true).sliceLabel).toBe('')
})

it('Windows fallback reserves its actual loopback listener without a probe/bind race', () => {
  const launcher = readFileSync('scripts/windows/start-windows.ps1', 'utf8')
  expect(launcher).toContain('[Net.IPAddress]::Loopback')
  expect(launcher).toContain('@(49139, 0)')
  expect(launcher).toContain('$listener.LocalEndpoint.Port')
  expect(launcher).not.toContain('8080')
  for (const name of ['README.md', 'README.zh-CN.md']) {
    const readme = readFileSync(name, 'utf8')
    expect(readme).toContain('open-workbench.html')
    expect(readme).toContain('http.server 0 --bind 127.0.0.1')
    expect(readme).not.toContain('8080')
  }
})
