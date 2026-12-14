// SPDX-License-Identifier: GPL-3.0-only
import { expect, it } from 'vitest'
import { Matrix4 } from 'three'
import { sample } from '../../src/field/sample'
import { analyze } from '../../src/math/binding/document'
import { compileField } from '../../src/math/evaluate/program'
import { volumePresets } from '../../src/scene/presets'
import { volumeFigure } from '../../src/render/volume-figure'
import { projectedSvg } from '../../src/render/volume-export'
import { particleColor } from '../../src/render/analysis'
import { domain } from '../../src/render/scales'

it.each([3, 9])('3D particle heads follow the last visible sample at grid density %i', (count) => {
  const axis = { min: -2, max: 2, count }
  const axes = [axis, axis, axis] as const
  const preset = volumePresets.find((p) => p.name === '三维螺旋场')!
  const { programs, definitions, model } = compileField(analyze(preset.draft))
  const batch = sample({
    id: 1, axes, programs, environment: { definitions, model, values: { a: 2 }, time: 0 },
  })
  batch.paths = [
    { visible: [[1, 0, 0], [0, 1, 0]], stop: 'duration', endTime: 1 },
    { visible: [], stop: 'invalid', endTime: null },
    { visible: [[0, 0, 0]], stop: 'duration', endTime: 0 },
  ]
  const fig = volumeFigure(axes, batch, { ...preset.settings.style, theme: 'dark' }, domain(batch.magnitudes))
  expect(fig.pathHeads).toEqual([[0, 0.5, 0], [0, 0, 0]])
  expect(fig.strokes.filter((s) => s.kind === 'pathline')).toHaveLength(1)
  const svg = projectedSvg(fig, new Matrix4(), 1480, 1480, 1)
  expect(svg.match(/<circle data-kind="particle"/g)).toHaveLength(2)
  expect(svg).toContain('cx="740" cy="370" r="9"')
  expect(svg).not.toContain('<path data-kind="particle"')
  expect(svg.match(/<radialGradient id="path-head"/g)).toHaveLength(1)
  expect(svg.match(/fill="url\(#path-head\)"/g)).toHaveLength(2)
  expect(svg).not.toMatch(/<image|data:image|foreignObject/i)

  const paper = projectedSvg({ ...fig, style: { ...fig.style, theme: 'paper' } }, new Matrix4(), 740, 740, 1)
  expect(paper).toContain(`cx="370" cy="185" r="4.5" fill="${particleColor}"`)
  expect(paper).not.toContain('path-head')

  const offscreen = projectedSvg(fig, new Matrix4().makeTranslation(3, 0, 0), 740, 740, 1)
  expect(offscreen).not.toMatch(/path-head|data-kind="particle"/)
})
