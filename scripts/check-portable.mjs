// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
// Test the real document at a fresh, nested Unicode path with networking disabled.
import { chromium, webkit, expect } from '@playwright/test'
import { copyFile, cp, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

async function check(channel, url, fallback) {
  const driver = channel === 'webkit' ? webkit : chromium
  // CI hosts are headless. Request a software WebGL implementation on them
  // without granting access to local files, disabling browser isolation or changing origin policy.
  const args = process.platform === 'win32' && process.env.CI ? ['--use-angle=swiftshader'] : []
  const browser = await driver.launch(driver === webkit ? {} : { channel, args })
  const errors = [],
    workers = new Set(),
    external = []
  try {
    const context = await browser.newContext({ offline: true, viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()
    page.setDefaultTimeout(20000)
    page.on('worker', (w) => workers.add(w.url()))
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (r) => {
      if (!r.url().startsWith('blob:') && !r.url().startsWith('data:') && !r.url().startsWith(url))
        external.push(r.url().split(':')[0])
    })
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 160))
    })
    const help = await page.context().newPage()
    help.on('pageerror', (error) => errors.push(error.message))
    help.on('requestfailed', (request) => errors.push('Help page request failed: ' + request.resourceType()))
    help.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 160))
    })
    await help.goto(fallback)
    await expect(help.locator('#local-help')).toBeVisible()
    await expect(help.getByRole('link', { name: /Open offline/ })).toHaveAttribute(
      'href',
      '../open-workbench.html',
    )
    await help.close()
    await page.goto(url)
    assert.equal(await page.evaluate(() => navigator.onLine), false)
    await expect(page.locator('.plot canvas[data-distribution]').first()).toBeVisible({ timeout: 20000 })
    await expect(page.locator('.offline')).toHaveAttribute('data-ready', 'true')
    await page.getByRole('button', { name: '切换到中文', exact: true }).click()
    await expect(page.getByText('已完成采样', { exact: true })).toBeVisible()
    const fonts = await page.evaluate(async () => {
      await document.fonts.ready
      return Promise.all(
        [...document.fonts]
          .filter((f) => f.family.includes('KaTeX'))
          .map((f) => f.load().then((face) => face.status)),
      )
    })
    assert.ok(fonts.length >= 20 && fonts.every((f) => f === 'loaded'))
    const panel = page.getByRole('region', { name: 'P 分量' })
    await panel.locator('.eq-read').dblclick()
    await panel.locator('math-field').evaluate((m) => {
      m.value = '\\frac{x}{2}'
    })
    await panel.getByRole('button', { name: '应用', exact: true }).click()
    await expect(page.locator('.stage-math').first()).toHaveAttribute('data-latex', /frac/)
    await page.getByLabel('经典场预设').click()
    await page.getByRole('option', { name: '旋转场', exact: true }).click()
    await page.getByLabel('曲线积分', { exact: true }).check()
    await expect.poll(async () => {
      const integral = await page.getByTestId('integrals').getAttribute('data-circulation')
      return Number(integral)
    }).toBeCloseTo(2 * Math.PI, 8)
    await page.getByLabel('经典场预设').click()
    await page.getByRole('option', { name: '行波涡旋', exact: true }).click()
    await page.getByRole('radio', { name: '变密度', exact: true }).check()
    await page.locator('.time-window input[name=max]').fill('3')
    await page.getByRole('button', { name: '应用时段' }).click()
    await page.getByLabel('播放帧率').click()
    await page.locator('[role=option][data-value="12"]').click()
    await page.getByRole('button', { name: '播放', exact: true }).click()
    await expect(page.locator('.sequence-badge')).toContainText('36', { timeout: 60000 })
    await page.getByRole('button', { name: '暂停', exact: true }).click()
    await page.getByLabel('经典场预设').click()
    await page.getByRole('option', { name: '三维螺旋场', exact: true }).click()
    const volume = page.getByLabel('三维轨道视图')
    await expect(volume).toBeVisible({ timeout: 20000 })
    await expect.poll(() => volume.evaluate((el) => !!el.getContext('webgl2') && el.width > 300)).toBe(true)
    await expect(page.getByText('已完成采样', { exact: true })).toBeVisible()
    await expect(volume).toHaveAttribute('data-instances', '2197', { timeout: 20000 })
    await page.locator('[data-pole=X]').dblclick()
    await expect(page.locator('[data-pole=X]')).toHaveText('+X', { timeout: 15000 })
    await page.locator('.export-top').click()
    await page.locator('.formats button', { hasText: 'MP4' }).click()
    await page.getByRole('button', { name: '自定义', exact: true }).click()
    await page.getByRole('button', { name: '插入关键帧', exact: true }).click()
    await expect(page.getByLabel('关键帧时刻', { exact: true })).toHaveValue('25')
    await page.getByRole('button', { name: '关闭导出', exact: true }).click()
    assert.ok(workers.size >= 2 && [...workers].every((url) => url.startsWith('blob:')))
    assert.deepEqual(external, [])
    assert.deepEqual(errors, [])
    console.log(
      JSON.stringify({
        channel,
        version: browser.version(),
        file: true,
        offline: true,
        fonts: fonts.length,
        workers: workers.size,
        external,
        errors,
        math: true,
        integrals: true,
        shotEditor: true,
        webgl: true,
        instances: 2197,
        view: '+X',
        frames: 36,
        indexHelp: true,
      }),
    )
  } finally {
    if (errors.length || external.length) console.error({ channel, errors: errors.slice(0, 4), external })
    await browser.close()
  }
}
const folder = await mkdtemp(join(tmpdir(), 'vf-local-'))
try {
  const path = join(folder, '场 & Study (1) #2')
  await mkdir(path)
  const dest = join(path, 'open-workbench.html')
  const fallback = join(path, 'dist', 'index.html')
  const entry = process.env.VF_PORTABLE || 'artifacts/open-workbench.html'
  await copyFile(entry, dest)
  await cp(process.env.VF_PORTABLE ? join(dirname(entry), 'dist') : 'dist', join(path, 'dist'), {
    recursive: true,
  })
  const list = process.argv.slice(2)
  for (const channel of list.length ? list : ['chromium', 'webkit'])
    await check(channel, pathToFileURL(dest).href, pathToFileURL(fallback).href)
} finally {
  await rm(folder, { recursive: true, force: true })
}
