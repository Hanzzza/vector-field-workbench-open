// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { openStudio } from '../fixtures/mvpb-browser'
import { openSource } from '../fixtures/equations'
import { choose } from '../fixtures/choose'
import { test, expect, type Page, type TestInfo } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { preset, download, bytes, importText, openDetails, trackWorkers } from '../fixtures/mvpb-browser'
test.use({ viewport: { width: 1440, height: 900 }, trace: 'off' })
async function evidence(info: TestInfo, name: string) {
  const base = process.env.V4A_EVIDENCE
  if (!base) return
  const dir = join(base, info.project.name)
  await mkdir(dir, { recursive: true })
  return join(dir, name)
}
async function shot(page: Page, info: TestInfo, name: string) {
  const path = await evidence(info, name + '.png')
  if (path) await page.screenshot({ path })
}
async function scene(p: Page) {
  await openDetails(p, '场景文件与 LaTeX')
  return JSON.parse((await bytes(await download(p, '导出 JSON'))).toString())
}
test('361.9% 偶极子实时粒子：两极同时可见、2000 粒子实际更新帧率', async ({ page, browser }, info) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/?lang=zh#workbench')
  await preset(page, '电偶极子（三维截面）')
  const s = await scene(page)
  s.camera.zoom = 3.619
  // Recompute the color percentiles for the zoomed viewport instead of locking the saved 100% reference.
  s.reference = null
  s.animation.count = 2000
  s.animation.speed = 2.8
  s.animation.trail = 1.15
  s.style.mode = 'unit'
  s.style.colorScale = 'log'
  s.style.theme = 'dark'
  s.animation.plane = true
  await importText(page, JSON.stringify(s))
  await expect(page.getByText('视图 361.9%')).toBeVisible()
  const layer = page.getByLabel('二维流动粒子尾迹')
  await expect(layer).toHaveAttribute('data-count', '2000')
  const metrics = await layer.evaluate(async (layer) => {
    const ints: number[] = [],
      work: number[] = []
    let prev = 0,
      last = '',
      warm = 0
    await new Promise<void>((resolve) => {
      const frame = (now: number) => {
        if (layer.dataset.frame !== last) {
          if (warm++ >= 30) {
            ints.push(now - prev)
            work.push(Number(layer.dataset.paintMs))
          }
          prev = now
          last = layer.dataset.frame!
        }
        if (ints.length < 100) requestAnimationFrame(frame)
        else resolve()
      }
      requestAnimationFrame(frame)
    })
    ints.sort((a, b) => a - b)
    work.sort((a, b) => a - b)
    return { paintP95: work[94], p50: ints[49], p95: ints[94], fps: 100000 / ints.reduce((s, v) => s + v, 0) }
  })
  const bounds = JSON.parse((await page.locator('.plot canvas').first().getAttribute('data-visible-bounds'))!)
  expect(bounds[0][0]).toBeLessThan(-0.5)
  expect(bounds[0][1]).toBeGreaterThan(0.5)
  const magnitudes: number[] = []
  for (let j = 0; j < 33; j++)
    for (let i = 0; i < 33; i++) {
      const x = bounds[0][0] + (i * (bounds[0][1] - bounds[0][0])) / 32,
        y = bounds[1][0] + (j * (bounds[1][1] - bounds[1][0])) / 32
      const u = Math.hypot(x - 0.5, y) ** 3,
        v = Math.hypot(x + 0.5, y) ** 3
      const m = Math.hypot((x - 0.5) / u - (x + 0.5) / v, y / u - y / v)
      if (m > 0 && Number.isFinite(m)) magnitudes.push(m)
    }
  magnitudes.sort((a, b) => a - b)
  const t = (magnitudes.length - 1) * 0.95,
    high = magnitudes[Math.floor(t)] * (1 - (t % 1)) + magnitudes[Math.ceil(t)] * (t % 1)
  expect(Number(await page.locator('.plot canvas').first().getAttribute('data-color-max'))).toBeCloseTo(
    high,
    8,
  )
  console.log(
    'V4A_BROWSER_DIPOLE',
    JSON.stringify({
      engine: info.project.name,
      browser: browser.version(),
      zoom: 3.619,
      speed:2.8, trail:1.15,
      bounds,
      ...metrics,
    }),
  )
  expect(metrics.p95).toBeLessThanOrEqual(20)
  await page.getByRole('button', { name: '暂停粒子' }).click()
  await shot(page, info, '01-dipole-360-particles')
  expect(errors).toEqual([])
})
test('三维深度与切片、全局流线与方向锥矢量导出、场景还原与粒子短尾迹', async ({ page, context }, info) => {
  test.setTimeout(90000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await trackWorkers(page)
  await page.goto('/?lang=zh#workbench')
  await page.getByText('离线就绪', { exact: true }).waitFor()
  await context.setOffline(true)
  await page.reload()
  await preset(page, '三维螺旋场')
  const gl = page.getByLabel('三维轨道视图')
  await expect(gl).toHaveAttribute('data-instances', '2197')
  await choose(page.getByLabel('切片平面'), 'z')
  await expect(page.getByLabel('切片分布')).toBeVisible()
  await page.getByText('已完成采样', { exact: true }).waitFor()
  await openDetails(page, '深度与透明度')
  const sent = await page.locator('html').getAttribute('data-sent')
  await page.getByLabel('整体透明度').fill('.84')
  const faded = await gl.screenshot()
  await shot(page, info, '02a-slice-front-faded')
  await page.getByLabel('隐藏切片前方箭头').check()
  expect((await gl.screenshot()).equals(faded)).toBe(false)
  await expect(page.locator('html')).toHaveAttribute('data-sent', sent!)
  await shot(page, info, '02-3d-depth-alpha-slice')

  await openStudio(page, 'SVG')
  const hidden = (await bytes(await download(page, '导出 SVG'))).toString()
  const amount = (hidden.match(/data-index="\d+"/g) || []).length
  expect(amount).toBeGreaterThan(1000)
  expect(amount).toBeLessThan(1500)
  await choose(page.getByLabel('切片平面'), 'off')
  await page.getByLabel('三维显示模式').getByRole('radio', { name: '全局流线', exact: true }).check()
  await choose(page.getByLabel('主题', { exact: true }), 'dark')
  await expect(gl).toHaveAttribute('data-global-segments', /^[1-9]/)
  await expect(gl).toHaveAttribute('data-instances', '0')
  await shot(page, info, '03-3d-global-streamlines')
  const svg = await download(page, '导出 SVG'),
    xml = (await bytes(svg)).toString()
  expect(xml).not.toMatch(/<image|data:image/i)
  expect(xml).toContain('direction-cone')
  expect(xml).toContain('data-kind="tick"')
  const colors = new Set([...xml.matchAll(/data-kind="global" stroke="([^"]+)"/g)].map((m) => m[1]))
  // Each circular helix has constant speed along its own radius.
  expect(colors.size).toBeGreaterThan(32)
  const png = await download(page, '导出 PNG'),
    raw = await bytes(png)
  expect([raw.readUInt32BE(16), raw.readUInt32BE(20)]).toEqual([3840, 2160])
  expect(raw.byteLength).toBeGreaterThan(100000)
  const file = await evidence(info, '03-global.svg')
  if (file) {
    await svg.saveAs(file)
    await png.saveAs((await evidence(info, '03-global-4k.png'))!)
  }
  await page.getByLabel('叠加参考箭头').check()
  await expect(gl).toHaveAttribute('data-instances', '2197')
  const saved = await scene(page)
  expect(saved.volume.globalLines).toBe(64)
  expect(saved.style.referenceArrows).toBe(true)
  expect(saved.style.opacity).toBe(0.84)
  await page.getByLabel('三维显示模式').getByRole('radio', { name: '流动粒子', exact: true }).check()
  await page.getByLabel('叠加参考箭头').uncheck()
  await expect(gl).toHaveAttribute('data-instances', '0')
  await expect.poll(async () => Number(await gl.getAttribute('data-tail-segments'))).toBeGreaterThan(3000)
  await shot(page, info, '06-3d-particle-trails')
  await importText(page, JSON.stringify(saved))
  await expect(gl).toHaveAttribute('data-global-segments', /^[1-9]/)
  await expect(gl).toHaveAttribute('data-instances', '2197')
  expect(errors).toEqual([])
})
test('窄场强区间的分位着色与自适应长度；偶极子的对数长度封顶', async ({ page }, info) => {
  await page.goto('/?lang=zh#workbench')
  await (await openSource(page, 'P')).fill('2.025+0.005*x')
  await (await openSource(page, 'Q')).fill('0')
  await page.getByText('已完成采样', { exact: true }).waitFor()
  await expect(page.getByLabel('色标范围')).toHaveAttribute('data-value', 'percentile')
  await expect(page.getByLabel('箭长模式')).toHaveAttribute('data-value', 'adaptive')
  const plot = page.locator('.plot canvas').first()
  await expect.poll(async () => Number(await plot.getAttribute('data-color-min'))).toBeGreaterThan(2)
  await shot(page, info, '04-adaptive-color-and-length')
  await preset(page, '电偶极子（三维截面）')
  await expect(plot).toHaveAttribute('data-mode', 'log')
  await shot(page, info, '05-dipole-capped-length')
})
