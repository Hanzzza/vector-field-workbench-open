// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { openStudio } from '../fixtures/mvpb-browser'
import { openSource } from '../fixtures/equations'
import { choose } from '../fixtures/choose'
import { test, expect } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import {
  samples,
  grid,
  openDetails,
  preset,
  capture,
  setGrid,
  download,
  bytes,
  importText,
  trackWorkers,
} from '../fixtures/mvpb-browser'
test('自定义坐标与密度复用计划，出版主题、重置视窗和事务回退', async ({ page }) => {
  await trackWorkers(page)
  await page.goto('/?lang=zh#workbench')
  const plot = page.locator('canvas'),
    root = page.locator('html')
  await expect(plot).toHaveAttribute('data-drawn-revision', '0')
  await choose(page.getByLabel('色标范围'), 'full')
  await openDetails(page, '采样范围与箭头样式')
  await choose(page.getByLabel('采样视窗'), 'fixed')
  await page.getByLabel('x min', { exact: true }).fill('-10')
  await page.getByLabel('x max', { exact: true }).fill('4')
  await page.getByLabel('y max', { exact: true }).fill('7')
  await page.getByLabel('x count', { exact: true }).fill('65')
  await page.getByRole('button', { name: '应用网格' }).click()
  await expect(grid(page)).toContainText('65 × 33')
  await expect(root).toHaveAttribute('data-sent-axes', '65,33')
  await expect(samples(page)).toHaveAttribute('data-plan-id', '0')
  // A stale 33-square Worker grid would have both the wrong count and the wrong maximum magnitude.
  expect(Number(await plot.getAttribute('data-color-max'))).toBeCloseTo(Math.hypot(10, 7))
  const sent = await root.getAttribute('data-sent')
  await page.getByRole('button', { name: '放大视图' }).click()
  await choose(page.getByLabel('主题', { exact: true }), 'paper')
  await expect(page.getByText('视图 125%')).toBeVisible()
  await page.getByRole('button', { name: '重置视图' }).click()
  await expect(page.getByText('视图 100%')).toBeVisible()
  await expect(root).toHaveAttribute('data-sent', sent!)
  await preset(page, '鞍点')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(grid(page)).toContainText('65 × 33')
  await expect(page.getByLabel('主题', { exact: true })).toHaveAttribute('data-value', 'paper')
})
test('点源、偶极子、出版主题和异常层实机证据', async ({ page }, info) => {
  await page.goto('/?lang=zh#workbench')
  await preset(page, '电偶极子（三维截面）')
  await choose(page.getByLabel('色标映射'), 'log')
  await capture(page, info, '01-dipole-log')
  await preset(page, '点源（三维截面）')
  await choose(page.getByLabel('主题', { exact: true }), 'paper')
  await choose(page.getByLabel('色标映射'), 'log')
  await expect(page.locator('canvas')).toHaveAttribute('data-mode', 'unit')
  await expect(page.getByLabel('配色', { exact: true })).toBeDisabled()
  await page.getByLabel('探针 x').fill('0')
  await page.getByLabel('探针 y').fill('0')
  await page.getByRole('button', { name: '查询', exact: true }).click()
  await expect(page.getByTestId('probe-status')).toContainText('除零')
  await openDetails(page, '采样范围与箭头样式')
  await expect(page.getByLabel('显示异常采样点', { exact: false })).toBeChecked()
  const plot = page.locator('canvas'),
    image = () => plot.evaluate((c) => (c as HTMLCanvasElement).toDataURL())
  const before = await image()
  await page.getByLabel('显示异常采样点', { exact: false }).uncheck()
  expect(await image()).not.toBe(before)
  await page.getByLabel('显示异常采样点', { exact: false }).check()
  await capture(page, info, '02-source-paper-unit-invalid')
})
test('4K PNG 与可编辑 SVG 共享屏幕投影；错误草稿导出有效图', async ({ page }, info) => {
  await page.goto('/?lang=zh#workbench')
  await choose(page.getByLabel('箭长模式'), 'true')
  // This reference projects the explicitly fixed [-2,2]² grid.
  await choose(page.getByLabel('采样视窗'), 'fixed')
  await page.getByText('已完成采样', {exact:true}).waitFor()
  await choose(page.getByLabel('主题', { exact: true }), 'paper')
  await page.getByRole('button', { name: '放大视图' }).click()
  const plot = page.locator('canvas')
  await plot.scrollIntoViewIfNeeded()
  const box = (await plot.boundingBox())!
  const cx = Math.floor(box.x + box.width / 2),
    cy = Math.floor(box.y + box.height / 2)
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx + 27, cy - 13)
  await page.mouse.up()
  await (await openSource(page)).fill('x+')
  await expect(page.getByText('当前草稿待修复', { exact: true })).toBeVisible()

  await openStudio(page, 'PNG')
  await expect(page.getByText('将导出上次有效画面')).toBeVisible()
  const png = await download(page, '导出 PNG'),
    data = await bytes(png)
  expect(data.subarray(1, 4).toString()).toBe('PNG')
  expect([data.readUInt32BE(16), data.readUInt32BE(20)]).toEqual([3840, 2160])
  const file = await download(page, '导出 SVG'),
    xml = (await bytes(file)).toString()
  expect(xml).not.toMatch(/<image|data:image|foreignObject/i)
  const metrics = await page.evaluate((xml) => {
    const screen = document.querySelector('canvas')!
    const w = screen.clientWidth,
      h = screen.clientHeight,
      s = 1.25 * Math.min((w - 72) / 4, (h - 88) / 4)
    const fit = Math.min(3840 / w, 2160 / h),
      left = (3840 - fit * w) / 2,
      top = (2160 - fit * h) / 2
    const root = new DOMParser().parseFromString(xml, 'image/svg+xml').documentElement
    // SVG2 getCTM includes the actual exported ancestry transform; mount at its intrinsic output size.
    const host = document.createElement('div')
    host.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden'
    host.append(document.importNode(root, true))
    document.body.append(host)
    let worst = 0,
      count = 0
    for (const el of host.querySelectorAll<SVGPathElement>('[data-kind=arrow]')) {
      const i = Number(el.dataset.index),
        x = -2 + (i % 33) * 0.125,
        y = -2 + Math.floor(i / 33) * 0.125
      const k = (0.82 * 0.125) / Math.sqrt(8)
      const coords = el
        .getAttribute('d')!
        .match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gi)!
        .slice(0, 4)
        .map(Number)
      const ctm = el.getCTM()!
      for (const [offset, wx, wy] of [
        [0, x + y * k / 2, y - x * k / 2],
        [2, x - y * k / 2, y + x * k / 2],
      ]) {
        const actual = new DOMPoint(coords[offset], coords[offset + 1]).matrixTransform(ctm)
        worst = Math.max(
          worst,
          Math.hypot(
            actual.x - (left + fit * (w / 2 + 27 + s * wx)),
            actual.y - (top + fit * (h / 2 - 10 - 13 - s * wy)),
          ),
        )
      }
      count++
    }
    const labels = host.querySelectorAll('text').length
    host.remove()
    return { worst, count, labels }
  }, xml)
  expect(metrics.count).toBe(1088)
  expect(metrics.labels).toBeGreaterThan(4)
  expect(metrics.worst).toBeLessThanOrEqual(1)
  console.log('MVPB_SVG', info.project.name, JSON.stringify(metrics))
  const dir = process.env.MVPB_EVIDENCE
  if (dir) {
    await mkdir(dir, { recursive: true })
    await png.saveAs(join(dir, info.project.name + '-rotation-4k.png'))
    await file.saveAs(join(dir, info.project.name + '-rotation.svg'))
  }
  await openStudio(page, 'PNG', false)
  await page.getByRole('button', { name: '锁定宽高比' }).click()
  await page.getByLabel('输出宽度').fill('1024')
  await page.getByLabel('输出高度').fill('768')
  const custom = await bytes(await download(page, '导出 PNG'))
  expect([custom.readUInt32BE(16), custom.readUInt32BE(20)]).toEqual([1024, 768])
})
test('有效快照场景文件、坏文件零副作用、剪贴板回退与导入撤销', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
  })
  await trackWorkers(page)
  await page.goto('/?lang=zh#workbench')
  await preset(page, '点源（三维截面）')
  await (await openSource(page)).fill('x+')
  await openDetails(page, '场景文件与 LaTeX')
  await page.getByRole('button', { name: '复制定义与向量' }).click()
  const fallback = page.getByLabel('可复制 LaTeX')
  await expect(fallback).toHaveValue(/r = .*\\sqrt/)
  expect(await fallback.evaluate((e) => (e as HTMLTextAreaElement).selectionEnd)).toBe(
    (await fallback.inputValue()).length,
  )
  await page.getByRole('button', { name: '仅复制向量' }).click()
  await expect(fallback).toHaveValue(/^\\vec/)
  const text = (await bytes(await download(page, '导出 JSON'))).toString(),
    scene = JSON.parse(text)
  expect(scene.document.P.text).toBe('x/r^3')
  expect(scene.style.mode).toBe('unit')
  const sent = await page.locator('html').getAttribute('data-sent')
  for (const [bad, path] of [
    ['{', 'JSON 语法'],
    [JSON.stringify({ ...scene, schemaVersion: 50 }), 'schemaVersion'],
    [' '.repeat(1048577), '1 MiB'],
  ]) {
    await importText(page, bad)
    await expect(page.getByText(/导入失败/)).toContainText(path)
    await expect((await openSource(page))).toHaveText('x+')
    await expect(page.locator('html')).toHaveAttribute('data-sent', sent!)
  }
  await importText(page, text)
  await expect((await openSource(page))).toHaveText('x/r^3')
  await expect(page.getByText('已完成采样', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect((await openSource(page))).toHaveText('x+')
})
test('播放含时场时冻结色标，重定标采用已提交帧，暂停后恢复自动范围', async ({ page }) => {
  await page.goto('/?lang=zh#workbench')
  await (await openSource(page)).fill('1+t')
  await (await openSource(page, 'Q')).fill('0')
  await choose(page.getByLabel('箭长模式'), 'unit')
  const canvas = page.locator('canvas'),
    time = page.getByLabel('时间轴 t')
  await expect(canvas).toHaveAttribute('data-color-max', '1')
  await page.getByRole('button', { name: '播放', exact: true }).click()
  await expect.poll(async () => Number(await time.inputValue())).toBeGreaterThan(0.12)
  await expect(canvas).toHaveAttribute('data-color-max', '1')
  await page.getByRole('button', { name: '重定标', exact: true }).click()
  await expect.poll(async () => Number(await canvas.getAttribute('data-color-max'))).toBeGreaterThan(1)
  const ref = await canvas.getAttribute('data-color-max')
  await expect.poll(async () => Number(await time.inputValue()) + 1 - Number(ref)).toBeGreaterThan(0.12)
  await expect(canvas).toHaveAttribute('data-color-max', ref!)
  await page.getByRole('button', { name: '暂停', exact: true }).click()
  await expect
    .poll(async () => Number(await canvas.getAttribute('data-color-max')))
    .toBeGreaterThan(Number(ref))
  await time.fill('3')
  await expect(canvas).toHaveAttribute('data-color-max', '4')
  await page.getByRole('button', { name: '播放', exact: true }).click()
  await expect.poll(async () => Number(await time.inputValue())).toBeGreaterThan(3.12)
  await expect(canvas).toHaveAttribute('data-color-max', '4')
  await page.getByRole('button', { name: '暂停', exact: true }).click()
})
test('生产包离线重开后加载预设、129² 采样并导出文件', async ({ page, context }) => {
  await page.goto('/?lang=zh#workbench')
  await expect(page.getByText('离线就绪', { exact: true })).toBeVisible()
  await context.setOffline(true)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(page.getByText('离线就绪', { exact: true })).toBeVisible()
  await preset(page, '点源（三维截面）')
  await setGrid(page, 129)
  await expect(page.getByText('16640', { exact: true })).toBeVisible()

  expect((await bytes(await download(page, '导出 SVG'))).toString()).toContain('data-index="16640"')
  await openDetails(page, '场景文件与 LaTeX')
  const json = (await bytes(await download(page, '导出 JSON'))).toString()
  expect(JSON.parse(json).axes[0].count).toBe(129)
  await importText(page, json)
  await expect(grid(page)).toContainText('129 × 129')
  await expect(page.getByText('已载入 test.json')).toBeVisible()
})
