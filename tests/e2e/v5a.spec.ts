// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { openStudio } from '../fixtures/mvpb-browser'
import { choose } from '../fixtures/choose'
import { test, expect, type Page, type TestInfo } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { preset, openDetails, trackWorkers, download, bytes, importText } from '../fixtures/mvpb-browser'

test.use({ viewport: { width: 1440, height: 900 }, trace: 'off' })
const plot = (p: Page) => p.locator('.plot canvas').first()
const ready = (p: Page) => p.getByText('已完成采样', { exact: true }).waitFor()
async function capture(p: Page, info: TestInfo, name: string) {
  if (!process.env.V5A_EVIDENCE) return
  const dir = join(process.env.V5A_EVIDENCE, info.project.name)
  await mkdir(dir, { recursive: true })
  await p.evaluate(() => document.fonts.ready.then(() => undefined))
  expect(
    await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]),
  ).toEqual([1440, 900])
  await p.screenshot({ path: join(dir, name + '.png'), fullPage: true })
}
async function frames(page: Page, slider?: string) {
  const stats = await page.evaluate(async (selector) => {
    const samples: number[] = []
    const input = selector ? document.querySelector<HTMLInputElement>(selector) : null
    const plot = document.querySelector<HTMLCanvasElement>(selector ? '.volume-plot canvas' : '.plot canvas')!
    let lastDraw = Number(plot.dataset.frame),
      previous = 0
    for (let i = 0; i < 72; i++) {
      const now = await new Promise<number>((resolve) => requestAnimationFrame(resolve))
      if (i >= 12) {
        if (Number(plot.dataset.frame) <= lastDraw) throw Error('视图未提交新帧 ' + i)
        samples.push(now - previous)
      }
      lastDraw = Number(plot.dataset.frame)
      previous = now
      if (!input) {
        const r = plot.getBoundingClientRect()
        plot.dispatchEvent(
          new PointerEvent('pointermove', {
            bubbles: true,
            buttons: 1,
            pointerType: 'mouse',
            pointerId: Number(plot.dataset.dragId),
            clientX: r.x + r.width / 2 + i + 5,
            clientY: r.y + r.height / 2,
          }),
        )
      } else {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(
          input,
          String((20 + (i % 50)) / 100),
        )
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }
    }
    samples.sort((a, b) => a - b)
    return { p50: samples[29], p95: samples[56] }
  }, slider)
  expect(stats.p50).toBeLessThanOrEqual(18)
  expect(stats.p95).toBeLessThanOrEqual(20)
  return stats
}
test('景深滑块和正交视角均无采样；剖切、切片与相机可往返', async ({ page, browser }, info) => {
  await trackWorkers(page)
  await page.goto('/?lang=zh#workbench')
  await preset(page, '三维螺旋场')
  // This projection test checks the light theme's three axis inks explicitly.
  await choose(page.getByLabel('主题', { exact: true }), 'default')
  const gl = page.getByLabel('三维轨道视图')
  await expect(gl).toHaveAttribute('data-instances', '2197')
  await page.getByRole('navigation', { name: '控制栏分区' }).getByRole('button', { name: /^显示$/ }).click()
  await openDetails(page, '深度与透明度')
  const send = await page.locator('html').getAttribute('data-sent')
  const meshes = await gl.getAttribute('data-mesh-builds')
  const mode = page.getByLabel('景深模式')
  await expect(mode).toHaveAttribute('data-value', 'focus-core')
  await choose(mode, 'front-solid')
  await capture(page, info, 'reference-front-solid')
  await choose(mode, 'focus-core')
  await page.getByLabel('前景透视').fill('.9')
  await page.getByLabel('前景剖切').fill('.38')
  const before = await gl.screenshot()
  await choose(mode, 'front-solid')
  expect((await gl.screenshot()).equals(before)).toBe(false)
  await choose(mode, 'focus-core')
  await page.getByLabel('前景剖切').evaluate((e) => (e.id = 'depth-control'))
  console.log(
    'V5A_GPU',
    info.project.name,
    browser.version(),
    JSON.stringify(await frames(page, '#depth-control')),
  )
  await page.getByLabel('前景剖切').fill('.38')
  await page.mouse.move(0, 0)
  await capture(page, info, '01-3d-front-peel-core')
  for (const name of ['XY', 'XZ', 'YZ', '等轴']) await page.getByRole('button', { name, exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-sent', send!)
  await expect(gl).toHaveAttribute('data-mesh-builds', meshes!)
  await choose(page.getByLabel('切片平面'), 'z')
  await ready(page)
  await page.getByRole('button', { name: '等轴', exact: true }).click()
  await expect(page.getByRole('button', { name: '等轴', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await capture(page, info, '02-3d-ortho-rgb-axes')
  await page.getByRole('button', { name: 'XY', exact: true }).click()

  await openStudio(page, 'SVG')
  const svg = (await bytes(await download(page, '导出 SVG'))).toString()
  expect(svg).not.toMatch(/<image|data:image/i)
  const opacity = await page.evaluate((text) => {
    const svg = new DOMParser().parseFromString(text, 'image/svg+xml')
    return [0, 6, 12].map(
      (layer) => svg.querySelector('path[data-index="' + 169 * layer + '"]')?.getAttribute('opacity') ?? null,
    )
  }, svg)
  expect(Number(opacity[0])).toBeCloseTo(0.41, 5)
  expect(Number(opacity[1])).toBeCloseTo(0.82, 5)
  expect(opacity[2]).toBeNull()
  const png = await bytes(await download(page, '导出 PNG'))
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([3840, 2160])
  for (const color of ['#aa3332', '#187446', '#16659a']) expect(svg).toContain('fill="' + color + '"')
  const glBox = (await gl.boundingBox())!
  const cx = glBox.x + glBox.width / 2,
    cy = glBox.y + glBox.height / 2
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx + 56, cy + 29, { steps: 5 })
  await page.mouse.up()
  const axisProjection = async () => {
    const data = (await bytes(await download(page, '导出 SVG'))).toString()
    return page.evaluate(
      (xml) =>
        Array.from(
          new DOMParser().parseFromString(xml, 'image/svg+xml').querySelectorAll('path[data-kind="axis"]'),
          (p) => p.getAttribute('d')!.slice(1).replace('L', ' ').trim().split(/\s+/).map(Number),
        ).flat(),
      data,
    )
  }
  const rotated = await axisProjection()
  await openDetails(page, '场景文件与 LaTeX')
  const scene = (await bytes(await download(page, '导出 JSON'))).toString(),
    s = JSON.parse(scene)
  expect(s.style.nearClip).toBe(0.38)
  expect(s.style.frontFade).toBe(0.9)
  expect(s.orbit.orthoHeight).toBeGreaterThan(0)
  expect(s.orbit.upAxis).toBe('y')
  await preset(page, '旋转场')
  await importText(page, scene)
  await expect(page.getByLabel('前景透视')).toHaveValue('0.9')

  const restored = await axisProjection()
  expect(restored).toHaveLength(12)
  restored.forEach((p, i) => expect(p).toBeCloseTo(rotated[i], 5))
})
test('缓冲内平移20%和缩小1.35倍在手势中读取四边实际箭头像素', async ({ page }, info) => {
  await trackWorkers(page)
  await page.goto('/?lang=zh#workbench')
  await preset(page, '电偶极子（三维截面）')
  const canvas = plot(page),
    html = page.locator('html')
  await expect(canvas).toHaveAttribute('data-buffer-state', 'covered')
  const count = await html.getAttribute('data-sent'),
    box = (await canvas.boundingBox())!
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2
  const ink = async () =>
    canvas.evaluate((el) => {
      const c = el as HTMLCanvasElement,
        ctx = c.getContext('2d')!,
        s = c.width / c.clientWidth
      const r = JSON.parse(c.dataset.plotClip!),
        data = ctx.getImageData(0, 0, c.width, c.height).data
      const bands = [0, 0, 0, 0]
      for (let py = Math.ceil((r.y + 2) * s); py < (r.y + r.height - 2) * s; py++)
        for (let px = Math.ceil((r.x + 2) * s); px < (r.x + r.width - 2) * s; px++) {
          const k = 4 * (py * c.width + px),
            red = data[k],
            green = data[k + 1],
            blue = data[k + 2]
          // Colored glyphs only: neutral axes, ticks, background and grid do not count.
          if (Math.max(red, green, blue) - Math.min(red, green, blue) < 32) continue
          if (px < (r.x + 40) * s) bands[0]++
          if (px > (r.x + r.width - 40) * s) bands[1]++
          if (py < (r.y + 40) * s) bands[2]++
          if (py > (r.y + r.height - 40) * s) bands[3]++
        }
      return bands
    })
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 0.2 * box.width, y, { steps: 10 })
  const pan = await ink()
  expect(Math.min(...pan)).toBeGreaterThan(12)
  await capture(page, info, '03-2d-overscan-pan-zoom')
  await page.mouse.up()
  await page.mouse.dblclick(x, y)
  await page.mouse.wheel(0, Math.log(1.35) / 0.002)
  await expect.poll(() => canvas.getAttribute('data-buffer-state')).toBe('covered')
  const zoom = await ink()
  expect(Math.min(...zoom)).toBeGreaterThan(12)
  await page.waitForTimeout(200)
  await expect(html).toHaveAttribute('data-sent', count!)
  console.log('V5A_EDGES', info.project.name, JSON.stringify({ pan, zoom }))
})
test('标量解析求值、独立细网格、等势线和纯矢量导出', async ({ page }, info) => {
  await page.goto('/?lang=zh#workbench')
  await preset(page, '抛物势与等势线')
  const c = plot(page)
  await expect(c).toHaveAttribute('data-background', 'potential')
  const work: Record<string, number> = {}
  for (const source of ['divergence', 'curl', 'potential']) {
    await choose(page.getByLabel('背景标量'), source)
    await expect(c).toHaveAttribute('data-background', source)
    work[source] = Number(await c.getAttribute('data-scalar-ms'))
    expect(work[source]).toBeGreaterThan(0)
  }
  const shape = (await c.getAttribute('data-scalar-grid'))!.split('x').map(Number)
  expect(Math.min(...shape)).toBeGreaterThanOrEqual(97)
  expect(Math.max(...shape)).toBe(161)
  // Move the camera with the cached high-resolution scalar field while timing frames.
  const box = (await c.boundingBox())!,
    stats = [box.x + box.width / 2, box.y + box.height / 2]
  await c.evaluate((el) =>
    el.addEventListener(
      'pointerdown',
      (e) => el.setAttribute('data-drag-id', String((e as PointerEvent).pointerId)),
      { once: true },
    ),
  )
  await page.mouse.move(stats[0], stats[1])
  await page.mouse.down()
  const timing = await frames(page)
  await page.mouse.up()
  console.log('V5A_SCALAR', info.project.name, JSON.stringify({ shape, workerMs: work, camera: timing }))
  await page.mouse.dblclick(stats[0], stats[1])
  await page.mouse.move(0, 0)
  await capture(page, info, '04-2d-highres-heatmap')

  const svg = await bytes(await download(page, '导出 SVG'))
  expect(svg.toString()).not.toMatch(/<image|data:image|foreignObject/i)
  expect((svg.toString().match(/data-kind="contour"/g) ?? []).length).toBeGreaterThan(250)
  if (process.env.V5A_EVIDENCE)
    await writeFile(join(process.env.V5A_EVIDENCE, info.project.name, 'potential-contours.svg'), svg)
})

test('延迟 Worker 时的大幅缩小仍绘制有数据的旧缓冲，完成后达到目标视野', async ({ page }) => {
  await page.addInitScript(() => {
    const send = Worker.prototype.postMessage
    Worker.prototype.postMessage = new Proxy(send, {
      apply(fn, w, args) {
        if (document.documentElement.dataset.hold === 'yes') setTimeout(() => Reflect.apply(fn, w, args), 420)
        else Reflect.apply(fn, w, args)
      },
    })
  })
  await page.goto('/?lang=zh#workbench')
  await preset(page, '电偶极子（三维截面）')
  const c = plot(page),
    old = await c.getAttribute('data-drawn-revision')
  const box = (await c.boundingBox())!,
    cx = box.x + box.width / 2,
    cy = box.y + box.height / 2
  await page.evaluate(() => (document.documentElement.dataset.hold = 'yes'))
  await page.mouse.move(cx, cy)
  await page.mouse.wheel(0, 430)
  await expect(c).toHaveAttribute('data-buffer-state', 'exhausted')
  const covers = await c.evaluate((el) => {
    const rect = JSON.parse(el.getAttribute('data-visible-bounds')!) as number[][]
    const cache = JSON.parse(el.getAttribute('data-sample-bounds')!) as number[][]
    return rect.every(([lo, hi], i) => lo >= cache[i][0] - 1e-9 && hi <= cache[i][1] + 1e-9)
  })
  expect(covers).toBe(true)
  await expect(c).toHaveAttribute('data-drawn-revision', old!)
  await expect(c).not.toHaveAttribute('data-drawn-revision', old!)
  await expect(c).toHaveAttribute('data-buffer-state', 'covered')
})
test('拖参使用65级标量预览，松手复原161级并保持箭头网格设置', async ({ page }) => {
  await page.goto('/?lang=zh#workbench')
  await preset(page, '可调剪切场')
  await choose(page.getByLabel('背景标量'), 'curl')
  const c = plot(page)
  await expect(c).toHaveAttribute('data-scalar-grid', /^161x/)
  const slider = page.getByLabel('a 滑块', { exact: true })
  await slider.scrollIntoViewIfNeeded()
  const bounds = (await slider.boundingBox())!
  await page.mouse.move(bounds.x + bounds.width * 0.65, bounds.y + bounds.height / 2)
  await page.mouse.down()
  await expect(c).toHaveAttribute('data-scalar-grid', /^65x/)
  await page.mouse.up()
  await expect(c).toHaveAttribute('data-scalar-grid', /^161x/)
  await expect(page.getByTestId('sample-grid')).toContainText('33 × 33')
})

test('暂停粒子后仍可平移查看缓冲区内早已生成的尾迹', async ({ page }) => {
  await trackWorkers(page)
  await page.goto('/?lang=zh#workbench')
  await preset(page, '匀强场')
  await page.getByLabel('分布方式').getByRole('radio', { name: '流动粒子', exact: true }).check()
  const trail = page.getByLabel('二维流动粒子尾迹'),
    base = plot(page)
  await expect.poll(() => trail.evaluate((e) => Number(e.dataset.frame))).toBeGreaterThan(45)
  await page.getByRole('button', { name: '暂停粒子' }).click()
  const before = await trail.getAttribute('data-frame'),
    sent = await page.locator('html').getAttribute('data-sent')
  const r = (await base.boundingBox())!,
    cx = r.x + r.width / 2,
    cy = r.y + r.height / 2
  await page.mouse.move(cx, cy)
  await page.mouse.down()
  await page.mouse.move(cx + r.width * 0.2, cy, { steps: 8 })
  await page.mouse.up()
  const ink = await trail.evaluate((el) => {
    const c = el as HTMLCanvasElement,
      base = c.previousElementSibling as HTMLCanvasElement,
      r = JSON.parse(base.dataset.plotClip!),
      dpr = c.width / c.clientWidth
    const { data } = c
      .getContext('2d')!
      .getImageData(
        Math.ceil((r.x + 4) * dpr),
        Math.ceil((r.y + 25) * dpr),
        Math.floor(65 * dpr),
        Math.floor((r.height - 50) * dpr),
      )
    let pixels = 0
    for (let i = 3; i < data.length; i += 4) if (data[i] > 12) pixels++
    return pixels
  })
  expect(ink).toBeGreaterThan(20)
  expect(await trail.getAttribute('data-frame')).toBe(before)
  expect(await page.locator('html').getAttribute('data-sent')).toBe(sent)
})

test('连续大幅缩小时尚有缓冲即预取，轻度缩小保持缓存', async ({ page }) => {
  await trackWorkers(page)
  await page.goto('/?lang=zh#workbench')
  await preset(page, '电偶极子（三维截面）')
  const c = plot(page),
    count = Number(await page.locator('html').getAttribute('data-sent'))
  const state = await c.evaluate(async (el) => {
    const c = el as HTMLCanvasElement,
      r = c.getBoundingClientRect(),
      frames = () => new Promise(requestAnimationFrame)
    function wheel(ratio: number) {
      c.dispatchEvent(
        new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          clientX: r.x + r.width / 2,
          clientY: r.y + r.height / 2,
          deltaY: Math.log(ratio) / 0.002,
        }),
      )
    }
    wheel(1.32)
    await frames()
    const small = Number(document.documentElement.dataset.sent)
    wheel(1.14)
    await frames()
    const bounds = JSON.parse(c.dataset.visibleBounds!),
      buffer = JSON.parse(c.dataset.sampleBounds!)
    return {
      small,
      large: Number(document.documentElement.dataset.sent),
      inside: bounds.every(([a, b]: number[], i: number) => a >= buffer[i][0] && b <= buffer[i][1]),
      state: c.dataset.bufferState,
    }
  })
  expect(state.small).toBe(count)
  expect(state.large).toBe(count + 1)
  expect(state.inside).toBe(true)
  expect(state.state).not.toBe('exhausted')
})
