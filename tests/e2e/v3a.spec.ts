// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { openSource } from '../fixtures/equations'
import { choose } from '../fixtures/choose'
import { test, expect, type Page, type TestInfo } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { preset, download, bytes, trackWorkers } from '../fixtures/mvpb-browser'
test.use({ viewport: { width: 1440, height: 900 }, trace: 'off' })
const plot = (p: Page) => p.locator('.plot canvas').first()
async function capture(p: Page, info: TestInfo, name: string, selector = '.plot') {
  const dir = process.env.V3A_EVIDENCE
  if (!dir) return
  await mkdir(dir, { recursive: true })
  await p.locator(selector).screenshot({ path: join(dir, info.project.name + '-' + name + '.png') })
}
test('可见域边界、小幅平移零采样、跨密度阈值补采一次，固定域稳定', async ({ page }, info) => {
  await trackWorkers(page)
  await page.addInitScript(() => {
    const root = () => document.documentElement
    for (const event of ['pointerup', 'wheel'])
      window.addEventListener(
        event,
        () => {
          root().dataset.lastGesture = String(performance.now())
        },
        true,
      )
    const send = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (this: Worker, ...args: Parameters<typeof send>) {
      root().dataset.sentAfter = String(performance.now() - Number(root().dataset.lastGesture))
      return Reflect.apply(send, this, args)
    } as typeof send
  })
  await page.goto('/?lang=zh#workbench')
  await preset(page, '点源（三维截面）')
  await expect(page.getByLabel('采样视窗')).toHaveAttribute('data-value', 'fill')
  const canvas = plot(page),
    html = page.locator('html')
  const bounds = async () => JSON.parse((await canvas.getAttribute('data-sample-bounds'))!) as number[][]
  const initialBox=(await canvas.boundingBox())!
  const [xb,yb]=await bounds()
  // The sampling area covers the wide drawable clip after reserving axes and the legend.
  expect(xb[1]-xb[0]).toBeGreaterThan(4)
  expect((xb[1]-xb[0])/(yb[1]-yb[0])).toBeCloseTo((initialBox.width-74)/(initialBox.height-74),1)
  await capture(page, info, 'source-fill')
  await preset(page, '电偶极子（三维截面）')
  await choose(page.getByLabel('色标映射'), 'log')
  await capture(page, info, 'dipole-fill')
  const before = Number(await html.getAttribute('data-sent')),
    prior = await bounds()
  await canvas.scrollIntoViewIfNeeded()
  const box = (await canvas.boundingBox())!,
    x = box.x + box.width / 2,
    y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 70, y - 20, { steps: 8 })
  // Still holding the button, even a pause longer than the debounce cannot dispatch.
  await page.waitForTimeout(220)
  expect(Number(await html.getAttribute('data-sent'))).toBe(before)
  await page.mouse.up()
  await page.waitForTimeout(200)
  expect(Number(await html.getAttribute('data-sent'))).toBe(before)
  expect(await bounds()).toEqual(prior)
  // Zoom past the density threshold but stay inside coverage.
  await page.mouse.wheel(0, -260)
  await expect(html).toHaveAttribute('data-sent', String(before + 1))
  expect(Number(await html.getAttribute('data-sent-after'))).toBeGreaterThanOrEqual(120)
  await page.waitForTimeout(200)
  expect(Number(await html.getAttribute('data-sent'))).toBe(before+1)
  await choose(page.getByLabel('采样视窗'), 'fixed')
  await expect(canvas).toHaveAttribute('data-sample-bounds', '[[-2,2],[-2,2]]')
  const fixed = await html.getAttribute('data-sent')
  await page.getByRole('button', { name: '放大视图' }).click()
  await page.waitForTimeout(200)
  expect(await html.getAttribute('data-sent')).toBe(fixed)
})
test('极坐标径向场 · 同色前后对照、局部 viridis 与矢量导出', async ({ page }, info) => {
  await page.goto('/?lang=zh#workbench')
  await preset(page, '极坐标旋涡')
  for (const [k, v] of [
    ['P', 'r'],
    ['Q', '0'],
  ])
    await (await openSource(page, k)).fill(v)
  await page.getByLabel('分布方式').getByRole('radio', { name: '流线', exact: true }).check()
  await expect(plot(page)).toHaveAttribute('data-distribution', 'densityB')
  await page.waitForTimeout(250)
  await page.getByText('已完成采样', { exact: true }).waitFor()
  await capture(page, info, 'radial-B-mono')
  await choose(page.getByLabel('流线配色'), 'viridis')
  await capture(page, info, 'radial-B-viridis')

  const file = await download(page, '导出 SVG'),
    xml = (await bytes(file)).toString()
  expect(xml).not.toMatch(/<image|data:image/i)
  const colors = new Set([...xml.matchAll(/data-kind="streamline"[^>]*stroke="([^"]+)"/g)].map((m) => m[1]))
  expect(colors.size).toBeGreaterThan(60)
  expect(xml).toContain('每条线没有固定通量')
  if (process.env.V3A_EVIDENCE)
    await file.saveAs(join(process.env.V3A_EVIDENCE, info.project.name + '-radial-B.svg'))
})
test('断网运行二维 3000 粒子、暂停与 4K 同帧截图、三维 Points', async ({ page, context, browser }, info) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await trackWorkers(page)
  await page.goto('/?lang=zh#workbench')
  await page.getByText('离线就绪', { exact: true }).waitFor()
  await context.setOffline(true)
  await page.reload()
  await preset(page, '旋转场')
  await page.getByLabel('分布方式').getByRole('radio', { name: '流动粒子', exact: true }).check()
  await page.getByLabel('粒子数量').fill('3000')
  const layer = page.getByLabel('二维流动粒子尾迹'),
    html = page.locator('html')
  await layer.scrollIntoViewIfNeeded()
  await expect(layer).toHaveAttribute('data-count', '3000')
  const sent = await html.getAttribute('data-sent')
  const metric = await layer.evaluate(async (c) => {
    const samples: number[] = []
    let old = Number(c.dataset.frame),
      last = 0
    return new Promise<{ p50: number; p95: number; fps: number }>((resolve) => {
      let warm = 0
      function read(now: number) {
        const frame = Number(c.dataset.frame)
        if (frame !== old) {
          if (warm++ >= 12) samples.push(now - last)
          old = frame
          last = now
        }
        if (samples.length < 90) {
          requestAnimationFrame(read)
          return
        }
        const ordered = samples.slice().sort((a, b) => a - b)
        resolve({ p50: ordered[44], p95: ordered[85], fps: 90000 / samples.reduce((a, b) => a + b, 0) })
      }
      requestAnimationFrame(read)
    })
  })
  console.log(
    'V3A_PARTICLES',
    JSON.stringify({ engine: info.project.name, browser: browser.version(), count: 3000, ...metric }),
  )
  expect(metric.p95).toBeLessThanOrEqual(20)
  expect(await html.getAttribute('data-sent')).toBe(sent)
  await page.getByRole('button', { name: '暂停粒子' }).click()
  const paused = await layer.getAttribute('data-frame')
  await capture(page, info, 'particles-3000')

  const file = await download(page, '导出 PNG'),
    png = await bytes(file)
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([3840, 2160])
  const match = await page.evaluate(async (base64) => {
    const src = document.querySelector<HTMLCanvasElement>('.tracer-layer')!,
      base = src.previousElementSibling as HTMLCanvasElement
    const image = new Image()
    image.src = 'data:image/png;base64,' + base64
    await image.decode()
    const out = document.createElement('canvas')
    out.width = image.width
    out.height = image.height
    const c = out.getContext('2d')!
    c.drawImage(image, 0, 0)
    const pixels = c.getImageData(0, 0, out.width, out.height).data
    const a = src.getContext('2d')!.getImageData(0, 0, src.width, src.height).data
    const bg = base.getContext('2d')!.getImageData(0, 0, base.width, base.height).data
    const fit = Math.min(out.width / src.width, out.height / src.height),
      dx = (out.width - fit * src.width) / 2,
      dy = (out.height - fit * src.height) / 2
    let n = 0,
      total = 0,
      absent = 0
    for (let i = 0; i < a.length; i += 4 * 11) {
      if (a[i + 3] < 220) continue
      const x = (i / 4) % src.width,
        y = Math.floor(i / 4 / src.width)
      const j = 4 * (Math.floor(dx + fit * (x + 0.5)) + out.width * Math.floor(dy + fit * (y + 0.5)))
      for (let k = 0; k < 3; k++) {
        const expected = (a[i + k] * a[i + 3] + bg[i + k] * (255 - a[i + 3])) / 255
        total += Math.abs(expected - pixels[j + k])
        absent += Math.abs(bg[i + k] - pixels[j + k])
      }
      n++
    }
    return { n, error: total / (n * 3), absent: absent / (n * 3) }
  }, png.toString('base64'))
  expect(match.n).toBeGreaterThan(50)
  expect(match.error).toBeLessThan(match.absent * 0.4)
  console.log('V3A_PNG', info.project.name, match)
  expect(await layer.getAttribute('data-frame')).toBe(paused)
  if (process.env.V3A_EVIDENCE)
    await file.saveAs(join(process.env.V3A_EVIDENCE, info.project.name + '-particles-4k.png'))
  await page.getByRole('button', { name: '播放粒子' }).click()
  await expect(layer).not.toHaveAttribute('data-frame', paused!)
  await preset(page, '三维螺旋场')
  await page.getByRole('radio', { name: '流动粒子', exact:true }).check()
  const gl = page.getByLabel('三维轨道视图')
  await expect.poll(async () => Number(await gl.getAttribute('data-flow-particles'))).toBeGreaterThan(1500)
  await capture(page, info, 'particles-3d', '.volume-plot')
  await page.getByRole('radio', { name: '箭头网格', exact:true }).check()
  await expect(gl).not.toHaveAttribute('data-flow-particles', /.+/)
  expect(errors).toEqual([])
})
