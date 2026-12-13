// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { openSource } from '../fixtures/equations'
import { choose } from '../fixtures/choose'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { verifyRotationExport } from '../fixtures/flow-export'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import {
  bytes,
  download,
  importText,
  openDetails,
  preset,
  trackWorkers,
} from '../fixtures/mvpb-browser'

const canvas = (p: Page) => p.locator('canvas')
async function mode(p: Page, name: string) {
  await p.getByLabel('分布方式').locator('input[value="' + name + '"]').check()
  await expect(canvas(p)).toHaveAttribute('data-distribution', name)
  await expect(p.getByText('已完成采样', { exact: true })).toBeVisible()
}
async function capture(p: Page, info: TestInfo, name: string) {
  const dir = process.env.V1A_EVIDENCE
  if (!dir) return
  await mkdir(dir, { recursive: true })
  await p.locator('.field-panel').screenshot({ path: join(dir, info.project.name + '-' + name + '.png') })
}
async function formats(p: Page, info: TestInfo, kind: string) {

  const file = await download(p, '导出 SVG')
  const xml = (await bytes(file)).toString()
  expect(xml).not.toMatch(/<image\b|data:image|foreignObject/i)
  expect(xml).toContain('<text')
  if (kind === 'densityA') {
    expect(xml).toContain('面密度')
    expect(xml.match(/data-kind="arrow"/g)!.length).toBeGreaterThan(20)
  } else {
    expect(xml).toContain('data-kind="streamline"')
    expect(xml).toContain('data-kind="direction"')
  }
  const png = await download(p, '导出 PNG'),
    data = await bytes(png)
  expect([data.readUInt32BE(16), data.readUInt32BE(20)]).toEqual([3840, 2160])
  if (kind === 'densityB') await verifyRotationExport(p, xml, data)
  if (process.env.V1A_EVIDENCE && kind === 'densityB') {
    await file.saveAs(join(process.env.V1A_EVIDENCE, info.project.name + '-rotation-B.svg'))
    await png.saveAs(join(process.env.V1A_EVIDENCE, info.project.name + '-rotation-B-4k.png'))
  }
  return xml
}

test('旋转场单击放种、叠加、清除；种子场景还原与两种图像导出', async ({ page }, info) => {
  await page.goto('/?lang=zh#workbench')
  await expect(page.getByText('已完成采样', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '放置流线种子' }).click()
  const size = await canvas(page).evaluate((c) => [c.clientWidth, c.clientHeight])
  const step = Math.min((size[0] - 72) / 4, (size[1] - 88) / 4)
  for (const radius of [0.6, 1])
    await canvas(page).click({ position: { x: size[0] / 2 + step * radius, y: size[1] / 2 - 10 } })
  await expect(canvas(page)).toHaveAttribute('data-lines', '2')
  await page.getByRole('button', { name: '结束放置' }).click()
  await openDetails(page, '种子与停止原因')
  await expect(page.locator('.flow-controls')).toContainText('闭合')
  await capture(page, info, '01-click-rotation')
  await formats(page, info, 'grid')
  await openDetails(page, '场景文件与 LaTeX')
  const json = (await bytes(await download(page, '导出 JSON'))).toString()
  expect(JSON.parse(json).flow.seeds).toHaveLength(2)
  await page.getByRole('button', { name: '清除种子（2）' }).click()
  await expect(canvas(page)).toHaveAttribute('data-lines', '0')
  await importText(page, json)
  await expect(canvas(page)).toHaveAttribute('data-lines', '2')
})
test('离线重开后点源变间距、旋转场密度流线、导出与场景 v2/v1 往返', async ({ page, context }, info) => {
  await trackWorkers(page)
  await page.goto('/?lang=zh#workbench')
  await expect(page.getByText('离线就绪', { exact: true })).toBeVisible()
  await context.setOffline(true)
  await page.reload()
  await preset(page, '点源（三维截面）')
  await mode(page, 'densityA')
  await expect(page.getByTestId('density-summary')).toContainText('支箭头')
  await expect(canvas(page)).toHaveAttribute('aria-description', /低.*中.*高/)
  await capture(page, info, '02-source-A')
  await formats(page, info, 'densityA')
  await preset(page, '旋转场')
  // Compare the same world seeds before and after importing a fixed-domain scene.
  await choose(page.getByLabel('采样视窗'), 'fixed')
  await mode(page, 'densityB')
  await expect.poll(async () => Number(await canvas(page).getAttribute('data-markers'))).toBeGreaterThan(10)
  await openDetails(page, '流线密度与通量')
  await expect(page.locator('.flow-controls')).toContainText('每条线没有固定通量')
  await capture(page, info, '03-rotation-B')
  const before = await formats(page, info, 'densityB')
  const sent = await page.locator('html').getAttribute('data-sent')
  await page.getByRole('button', { name: '放大视图' }).click()
  await expect(page.getByText('视图 125%')).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-sent', sent!)
  await page.getByRole('button', { name: '重置视图' }).click()
  await openDetails(page, '场景文件与 LaTeX')
  const json = (await bytes(await download(page, '导出 JSON'))).toString(),
    v1 = JSON.parse(json)
  v1.schemaVersion = 1
  delete v1.flow
  delete v1.densityReference
  await importText(page, JSON.stringify(v1))
  await expect(canvas(page)).toHaveAttribute('data-distribution', 'grid')
  await importText(page, json)
  await expect(canvas(page)).toHaveAttribute('data-distribution', 'densityB')
  expect((await bytes(await download(page, '导出 SVG'))).toString()).toBe(before)
})
test('P95 在拖参和播放期间冻结，手动锁定值随场景保存', async ({ page }) => {
  await page.goto('/?lang=zh#workbench')
  await preset(page, '可调剪切场')
  await mode(page, 'densityA')
  const plot = canvas(page),
    m = await plot.getAttribute('data-density-m')
  await openDetails(page, '场景文件与 LaTeX')
  const slider = page.getByLabel('a 滑块')
  await slider.dispatchEvent('pointerdown')
  await slider.fill('3')
  await expect(page.getByTestId('probe-values')).toContainText('(6, 1)')
  await expect(plot).toHaveAttribute('data-density-m', m!)
  const [saved] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: '导出 JSON' }).press('Enter'),
  ])
  const previewScene = (await bytes(saved)).toString()
  await slider.dispatchEvent('pointerup')
  await expect(plot).not.toHaveAttribute('data-density-m', m!)
  await importText(page, previewScene)
  await expect(plot).toHaveAttribute('data-density-m', m!)
  await (await openSource(page)).fill('1+t')
  await expect(plot).toHaveAttribute('data-density-m', String(Math.SQRT2))
  await page.getByRole('button', { name: '播放', exact: true }).click()
  await expect
    .poll(async () => Number(await page.getByLabel('时间轴 t').inputValue()))
    .toBeGreaterThan(0.25)
  await expect(plot).toHaveAttribute('data-density-m', String(Math.hypot(11,1)))
  await page.getByRole('button', { name: '暂停', exact: true }).click()
  await expect(plot).toHaveAttribute('data-density-m', String(Math.hypot(11,1)))
  await page.getByRole('button',{name:'清除帧缓存'}).click()
  await expect(plot).not.toHaveAttribute('data-density-m', String(Math.hypot(11,1)))
  await openDetails(page, '密度参数')
  await page.getByLabel('锁定参考场强').fill('4')
  await choose(page.getByLabel('强度权重'), 'power')
  await page.getByLabel('幂指数 γ').fill('2')
  await page.getByRole('button', { name: '应用密度参数' }).click()
  await expect(plot).toHaveAttribute('data-density-m', '4')
  await openDetails(page, '场景文件与 LaTeX')
  const scene = JSON.parse((await bytes(await download(page, '导出 JSON'))).toString())
  expect(scene.flow).toMatchObject({ lockedM: 4, gamma: 2, weight: 'power' })
})
