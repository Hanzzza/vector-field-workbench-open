// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { test, expect } from '@playwright/test'

test('a blocked film worker keeps Skip, orbit and direct launch available with bounded paint calls', async ({ page }) => {
  await page.addInitScript(() => {
    const Native = Worker
    window.Worker = class extends Native {
      constructor(url: string | URL, options?: WorkerOptions) {
        if (String(url).includes('film.worker')) throw new Error('No GPU worker')
        super(url, options)
      }
    }
    const proto = CanvasRenderingContext2D.prototype
    const stroke = proto.stroke
    proto.stroke = new Proxy(stroke, { apply(target, ctx, args) {
      const canvas = ctx.canvas as HTMLCanvasElement
      if (canvas.dataset?.quality) canvas.dataset.strokes = String(Number(canvas.dataset.strokes || 0) + 1)
      return Reflect.apply(target, ctx, args)
    } })
  })
  await page.goto('/')
  const canvas = page.locator('.film-stage canvas')
  await expect(canvas).toHaveAttribute('data-quality', /^(compact|canvas)$/)
  await page.locator('.skip-film').click()
  const count = await canvas.evaluate(async el => {
    const read = () => Number(el.getAttribute('data-strokes'))
    const initial = read()
    for (let i=0; i<5; i++) await new Promise(requestAnimationFrame)
    return read() - initial
  })
  expect(count).toBeGreaterThan(0)
  expect(count).toBeLessThanOrEqual(5 * 16)
  await page.locator('.opening-launch').click()
  await expect(page.locator('.plot canvas[data-distribution]')).toBeVisible()
})
