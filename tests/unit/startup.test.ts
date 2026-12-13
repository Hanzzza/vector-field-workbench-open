// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { expect, it } from 'vitest'
import { FilmBudget, screenRatio, softwareGL } from '../../src/render/screen-budget'

it('detects software drivers without assuming integrated GPUs are software', () => {
  for (const renderer of ['ANGLE SwiftShader', 'Microsoft Basic Render Driver', 'llvmpipe', 'WARP', 'Intel Iris Xe']) {
    const gl = { getExtension: () => null, getParameter: () => renderer } as unknown as WebGLRenderingContext
    expect(softwareGL(gl)).toBe(!renderer.includes('Intel'))
  }
})

it('ignores isolated stalls and visibility pauses, steps down on sustained misses and stops at compact', () => {
  const quality = new FilmBudget()
  for (const dt of [16, 17, 68, 17, 16, 16, 16, 35, 38, 40, 0, 16, 16, 16, 16, 16, 16, 16]) quality.observe(dt)
  expect(quality.tier).toBe(0)
  for (let i = 0; i < 7; ++i) quality.observe(33)
  expect(quality.tier).toBe(1)
  for (let i = 0; i < 40; ++i) quality.observe(61)
  expect(quality.tier).toBe(3)
})

it('bounds high-DPI buffers without upscaling smaller displays', () => {
  expect(screenRatio(800, 600, 1.5, 3_200_000)).toBe(1.5)
  expect(screenRatio(800, 600, 2, 950_000, 1)).toBe(1)
  expect(screenRatio(3840, 2160, 2, 950_000) ** 2 * 3840 * 2160).toBeCloseTo(950_000)
})
