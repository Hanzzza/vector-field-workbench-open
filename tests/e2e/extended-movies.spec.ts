// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { choose } from '../fixtures/choose'
import { expect, test, type Page } from '@playwright/test'
import { bytes, download, preset } from '../fixtures/mvpb-browser'

test.use({ viewport: { width: 1512, height: 862 } })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function setup(page: Page, name: string, mode: string) {
  await page.goto('/?lang=zh#workbench')
  await preset(page, name)
  await page.getByRole('radio', { name: mode, exact: true }).check()
  if (mode === '光迹' && !name.startsWith('三维')) await page.locator('canvas[data-rays]').waitFor()
  else await page.locator('[data-stage=refined]').waitFor()
  await page.locator('.export-top').click()
  const studio = page.locator('dialog.studio')
  const tab = (kind: string) =>
    studio
      .locator('.formats button')
      .filter({ has: page.getByText(kind, { exact: true }) })
      .click()
  return { studio, tab, extend: studio.getByLabel('补全流线与光迹') }
}

test('the MP4 contains the extended 3D trails, not just the preview', async ({ page, browserName }) => {
  test.setTimeout(100000)
  const { studio, tab, extend } = await setup(page, '三维电偶极子', '光迹')
  const live = page.locator('canvas[data-ribbons]')
  const builds = await live.getAttribute('data-mesh-builds')
  await tab('MP4')
  await studio.getByLabel(/纯画面/).check()
  await button(page, '640').click()
  await button(page, '2 秒').click()
  await button(page, '12 fps').click()
  async function exportFrameStats(label: string) {
    const video = await download(page, '导出 MP4')
    const data = await bytes(video)
    if (process.env.EVIDENCE)
      await video.saveAs(process.env.EVIDENCE + '/' + browserName + '-' + label + '.mp4')
    expect(data.readUInt32BE(data.indexOf('stsz') + 12)).toBe(24)
    return page.evaluate(async (raw) => {
      const video = document.createElement('video')
      const url = URL.createObjectURL(
        new Blob([Uint8Array.from(atob(raw), (c) => c.charCodeAt(0))], { type: 'video/mp4' }),
      )
      video.playsInline = true
      video.muted = true
      const event = (type: string) =>
        new Promise<void>((resolve, reject) => {
          video.addEventListener(type, () => resolve(), { once: true })
          video.onerror = () => reject(Error(video.error?.message))
        })
      try {
        const loaded = event('loadedmetadata')
        video.src = url
        await loaded
        const canvas = document.createElement('canvas')
        const w = (canvas.width = video.videoWidth),
          h = (canvas.height = video.videoHeight)
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!
        const frame = async (t: number) => {
          const ready = event('seeked')
          video.currentTime = t
          await ready
          ctx.drawImage(video, 0, 0)
          return ctx.getImageData(0, 0, w, h).data
        }
        const a = await frame(0.1),
          b = await frame(1.1)
        let changed = 0,
          outer = 0
        for (let i = 0; i < w * h; i++) {
          const j = i * 4
          if (Math.abs(a[j + 2] - b[j + 2]) > 32) changed++
          if (
            Math.hypot((i % w) - w / 2, Math.floor(i / w) - h / 2) > h * 0.4 &&
            Math.max(a[j + 2], b[j + 2]) > 50
          )
            outer++
        }
        return { changed, outer }
      } finally {
        URL.revokeObjectURL(url)
        video.removeAttribute('src')
        video.load()
      }
    }, data.toString('base64'))
  }
  const original = await exportFrameStats('original')
  await extend.check()
  await expect(studio.locator('[data-extended]')).toBeVisible()
  if (process.env.EVIDENCE)
    await page.screenshot({ path: process.env.EVIDENCE + '/' + browserName + '-mp4.png' })
  const completed = await exportFrameStats('extended')
  console.log({ original, completed })
  expect(completed.outer).toBeGreaterThan(original.outer + 40)
  expect(completed.changed).toBeGreaterThan(100)
  await expect(live).toHaveAttribute('data-mesh-builds', builds!)
  await tab('WebM')
  await button(page, '环绕').click()
  await expect(extend).toBeChecked()
  const webm = await bytes(await download(page, '导出 WebM'))
  expect(webm.readUInt32BE(0)).toBe(0x1a45dfa3)
  await extend.uncheck()
  await expect(studio.locator('[data-extended]')).toHaveCount(0)
})

test('2D trail continuation survives format changes and reaches both animated image encoders', async ({
  page,
}) => {
  test.setTimeout(80000)
  const { studio, tab, extend } = await setup(page, '鞍点', '光迹')
  await tab('PNG')
  await extend.check()
  await expect(studio.locator('[data-extended]')).toBeVisible()
  for (const format of ['GIF', 'APNG']) {
    await tab(format)
    await expect(extend).toBeChecked()
    await button(page, '640').click()
    await button(page, '2 秒').click()
    await button(page, '12 fps').click()
    const data = await bytes(await download(page, '导出 ' + format))
    if (format === 'GIF') expect(data.subarray(0, 3).toString()).toBe('GIF')
    else expect(data.readUInt32BE(data.indexOf('acTL') + 4)).toBe(24)
    expect(data.length).toBeGreaterThan(30000)
  }
})

test('a complete time-varying 3D stream field is sought for every animated frame', async ({ page }) => {
  test.setTimeout(85000)
  await page.goto('/?lang=zh#workbench')
  await preset(page, '含时扭转场')
  await page.getByRole('radio', { name: '全局流线', exact: true }).check()
  await choose(page.getByLabel('播放帧率'), '12')
  await page.locator('.time-window input[name=max]').fill('2')
  await button(page, '应用时段').click()
  await button(page, '播放').click()
  await expect(button(page, '清除帧缓存')).toBeVisible({ timeout: 30000 })
  await page.locator('.export-top').click()
  const studio = page.locator('dialog.studio')
  await studio.getByRole('button', { name: /APNG 无损/ }).click()
  for (const n of ['2 秒', '640', '12 fps']) await button(page, n).click()
  await studio.getByLabel('补全流线与光迹').check()
  await expect(button(page, '导出 APNG')).toBeEnabled()
  await expect(studio.getByText(/按各帧的方程/)).toBeVisible()
  const data = await bytes(await download(page, '导出 APNG'))
  expect(data.readUInt32BE(data.indexOf('acTL') + 4)).toBe(24)
  const frames = new Set<string>()
  for (let i = 8; i < data.length; i += data.readUInt32BE(i) + 12) {
    if (data.toString('ascii', i + 4, i + 8) === 'fdAT')
      frames.add(data.subarray(i + 12, i + 8 + data.readUInt32BE(i)).toString('base64'))
  }
  expect(frames.size).toBeGreaterThan(16)
  await button(page, '关闭导出').click()
  await expect(button(page, '暂停')).toBeVisible()
})
