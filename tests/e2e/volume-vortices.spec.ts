// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { expect, test } from '@playwright/test'
import { preset } from '../fixtures/mvpb-browser'

test.use({ viewport: { width: 1512, height: 862 } })
test('traveling vortices retain all cells when lifted to 3D', async ({ page, browserName }) => {
  await page.goto('/?lang=zh#workbench')
  await preset(page, '行波涡旋')
  await page.getByRole('button', { name: '3D 空间', exact: true }).click()
  await page.getByRole('radio', { name: '全局流线', exact: true }).check()
  await expect(page.locator('[data-stage=refined]')).toHaveAttribute('data-lines', '64')
  const canvas = page.locator('canvas[data-ribbons]')
  await expect.poll(async () => Number(await canvas.getAttribute('data-ribbons'))).toBeGreaterThan(4000)
  for (const view of ['等轴', 'XY']) {
    const button = page.getByRole('button', { name: view, exact: true })
    await button.click()
    await expect(button).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('canvas[data-turn]')).toHaveCount(0)
    if (process.env.EVIDENCE) {
      await page.mouse.move(2, 2)
      await page.screenshot({ path: process.env.EVIDENCE + '/' + browserName + '-' + view + '.png' })
    }
  }
})
