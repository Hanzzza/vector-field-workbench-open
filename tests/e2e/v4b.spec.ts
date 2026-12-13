// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { choose } from '../fixtures/choose'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { bytes, download, importText, openDetails, preset } from '../fixtures/mvpb-browser'

test.use({ viewport: { width: 1440, height: 900 }, trace: 'off' })

async function capture(page: Page, info: TestInfo, name: string) {
  if (!process.env.V4B_EVIDENCE) return
  const dir = join(process.env.V4B_EVIDENCE, info.project.name)
  await mkdir(dir, { recursive: true })
  await page.mouse.move(0, 0)
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  expect(
    await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]),
  ).toEqual([1440, 900])
  await page.screenshot({ path: join(dir, name + '.png'), fullPage: true })
}

async function measureLayout(page: Page, width: number, three: boolean) {
  await page.setViewportSize({ width, height: 900 })
  const canvas = page.locator(three ? '.volume-plot' : '.plot').first()
  const box = (await canvas.boundingBox())!
  const probe = (await page.locator('.probe').boundingBox())!
  const header = (await page.locator('.mast').boundingBox())!
  expect(header.height).toBeGreaterThanOrEqual(48)
  expect(header.height).toBeLessThanOrEqual(52)
  expect(box.width / width).toBeGreaterThanOrEqual(width === 1440 ? 0.72 : 0.68)
  expect(probe.y + probe.height).toBeLessThanOrEqual(900)
  console.log(
    'V4B_LAYOUT',
    JSON.stringify({
      width,
      three,
      plotWidth: box.width,
      plotHeight: box.height,
      probeBottom: probe.y + probe.height,
    }),
  )
}

test('工业与出版主题、三组真实控件、两档首屏与出版对比度', async ({ page }, info) => {
  await page.goto('/?lang=zh#workbench')
  await page.getByText('离线就绪', { exact: true }).waitFor()
  await expect(page.getByTestId('probe-values')).toContainText('(-2, 1)')
  await measureLayout(page, 1024, false)
  await measureLayout(page, 1440, false)
  await capture(page, info, '01-light-2d')
  const mode = page.getByLabel('分布方式')
  await expect(page.getByRole('region', { name: '显示与流动' }).getByLabel('分布方式')).toBeVisible()
  await mode.getByRole('radio', {name: '流动粒子'}).check()
  const slider = page.getByRole('region', { name: '显示与流动' }).getByLabel('粒子数量')
  await slider.fill('3000')
  expect(await slider.evaluate((el) => el.style.getPropertyValue('--fill'))).toBe('100%')
  const modeBox = (await mode.boundingBox())!,
    sliderBox = (await slider.boundingBox())!
  expect(sliderBox.y - modeBox.y).toBeGreaterThan(0)
  expect(sliderBox.y - modeBox.y).toBeLessThan(140)
  await expect(page.getByRole('region', { name: '分析与导出' }).getByLabel('背景标量')).toBeAttached()
  await preset(page, '抛物势与等势线')
  await page.getByLabel('热力图', { exact: true }).uncheck()
  await expect(page.getByLabel('等高线', { exact: true })).toBeChecked()
  await choose(page.getByLabel('主题', { exact: true }), 'paper')
  await page.getByRole('navigation', { name: '控制栏分区' }).getByRole('button', { name: /^表达式$/ }).click()
  const ratios = await page.locator('main').evaluate((main) => {
    const luminance = (color: string) => {
      const rgb = color
        .match(/\d+/g)!
        .map(Number)
        .map((x) => x / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722
    }
    const titles = ['h1', '.group-heading h2', '.samples h2', '.probe output', '.offline', '.snapshot', 'dt']
    return titles.map(
      (selector) => 1.05 / (luminance(getComputedStyle(main.querySelector(selector)!).color) + 0.05),
    )
  })
  expect(Math.min(...ratios.slice(0, 4))).toBeGreaterThanOrEqual(17)
  expect(Math.min(...ratios)).toBeGreaterThanOrEqual(4.5)
  expect(await page.locator('.plot').evaluate((el) => getComputedStyle(el, '::after').display)).toBe('none')
  await expect(page.getByText('已完成采样', { exact: true })).toBeVisible()
  await capture(page, info, '06-paper-publication')

  // Measure the visible SVG legend itself. It now shares a scale band
  // outside the plot, instead of covering the lower-right corner of the data.
  const measureLegend = async () => {
    const xml = (await bytes(await download(page, '导出 SVG'))).toString()
    return page.evaluate((xml) => {
      const doc = new DOMParser().parseFromString(xml, 'image/svg+xml')
      const svg = document.importNode(doc.documentElement, true) as unknown as SVGSVGElement
      svg.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none'
      document.body.append(svg)
      try {
        const plot = svg.querySelector<SVGRectElement>('clipPath#plot rect')!.getBBox()
        const labels = [...svg.querySelectorAll('text')]
        const title = labels.find((n) => n.textContent?.startsWith('势 f'))!
        const box = title.getBBox()
        const intersects = (b:DOMRect) => b.y < plot.y+plot.height && b.y+b.height > plot.y
        const keys = [...svg.querySelectorAll<SVGRectElement>('[data-kind=scales] rect')]
        const overlaps = labels.filter((n) => {
          if(n===title) return false
          const b=n.getBBox()
          return b.x<box.x+box.width && b.x+b.width>box.x && b.y<box.y+box.height && b.y+b.height>box.y
        })
        return {
          text:title.textContent,
          padding:svg.getBoundingClientRect().right-title.getBoundingClientRect().right,
          keyCount:keys.length,
          collisions:overlaps.length,
          obscures:intersects(box)||keys.some(n=>intersects(n.getBBox())),
        }
      } finally {
        svg.remove()
      }
    }, xml)
  }
  const contour = await measureLegend()
  expect(contour.text).toMatch(/势 f · 等高线 [1-9]/)
  await page.getByLabel('热力图', { exact:true }).check()
  await expect(page.locator('.plot canvas').first()).toHaveAttribute('aria-description',/势 f .*零居中/)
  const heat = await measureLegend()
  expect(heat.text).toContain('势 f')
  expect(heat.text).toContain('零居中')
  for(const legend of [contour,heat]){
    expect(legend.padding).toBeGreaterThanOrEqual(4)
    expect(legend.keyCount).toBeGreaterThan(32)
    expect(legend.obscures).toBe(false)
    expect(legend.collisions).toBe(0)
  }
  console.log('V4B_SCALAR_LEGEND', info.project.name, JSON.stringify({contour,heat}))
  console.log('V4B_PAPER', info.project.name, JSON.stringify(ratios))
})

test('战术主题下 361.9% 双极粒子与相邻流动参数', async ({ page }, info) => {
  await page.goto('/?lang=zh#workbench')
  await preset(page, '电偶极子（三维截面）')
  await openDetails(page, '场景文件与 LaTeX')
  const scene = JSON.parse((await bytes(await download(page, '导出 JSON'))).toString())
  scene.camera.zoom = 3.619
  scene.reference = null
  Object.assign(scene.animation, { plane: true, count: 2000, speed: 2.8, trail: 1.15, color: 'viridis' })
  Object.assign(scene.style, { theme: 'dark', mode: 'unit', colorScale: 'log' })
  await importText(page, JSON.stringify(scene))
  await page.getByText('视图 361.9%', { exact: true }).waitFor()
  await page.getByRole('navigation', { name: '控制栏分区' }).getByRole('button', { name: /^显示$/ }).click()
  const layer = page.getByLabel('二维流动粒子尾迹')
  await expect(layer).toHaveAttribute('data-count', '2000')
  await expect.poll(() => layer.evaluate((e) => Number(e.dataset.frame))).toBeGreaterThan(100)
  await capture(page, info, '02-dark-dipole-particles')
})

test('三维切片、全局流线、12 帧粒子丝带的实机帧率及首屏', async ({ page, browser }, info) => {
  test.setTimeout(60000)
  await page.goto('/?lang=zh#workbench')
  await preset(page, '三维螺旋场')
  const gl = page.getByLabel('三维轨道视图')
  await expect(gl).toHaveAttribute('data-instances', '2197')
  await choose(page.getByLabel('切片平面'), 'z')
  await openDetails(page, '深度与透明度')
  await page.getByLabel('隐藏切片前方箭头').check()
  const nav = page.getByRole('navigation', { name: '控制栏分区' })
  await nav.getByRole('button', { name: /^显示$/ }).click()
  await expect(page.getByTestId('probe3-parts')).toBeVisible()
  await measureLayout(page, 1024, true)
  await measureLayout(page, 1440, true)
  await capture(page, info, '04-light-3d-slice-alpha')
  await choose(page.getByLabel('切片平面'), 'off')
  await choose(page.getByLabel('主题', { exact: true }), 'dark')
  await page.getByLabel('三维显示模式').getByRole('radio', { name: '全局流线', exact: true }).check()
  await expect(gl).toHaveAttribute('data-global-segments', /^[1-9]/)
  await nav.getByRole('button', { name: /^显示$/ }).click()
  await capture(page, info, '03-dark-3d-streamlines')
  await page.getByLabel('三维显示模式').getByRole('radio', { name: '流动粒子', exact: true }).check()
  await page.getByLabel('粒子数量').fill('2000')
  await expect(page.getByLabel('流速倍率')).toHaveValue('1')
  await expect(gl).toHaveAttribute('data-trail-frames', '12')
  await expect.poll(() => gl.evaluate((e) => Number(e.dataset.tailSegments))).toBeGreaterThan(18000)
  const result = await gl.evaluate(async (el) => {
    const intervals: number[] = []
    let previous = 0,
      observed = '',
      warmup = 0
    while (intervals.length < 120) {
      const now = await new Promise<number>((r) => requestAnimationFrame(r))
      if (el.dataset.particleFrame === observed) continue
      if (warmup++ >= 30) intervals.push(now - previous)
      previous = now
      observed = el.dataset.particleFrame!
    }
    intervals.sort((a, b) => a - b)
    return {
      fps: 120000 / intervals.reduce((a, b) => a + b, 0),
      p50: intervals[59],
      p95: intervals[113],
      segments: Number(el.dataset.tailSegments),
    }
  })
  console.log(
    'V4B_RIBBONS',
    JSON.stringify({
      engine: info.project.name,
      browser: browser.version(),
      count: 2000,
      speed: 1,
      ...result,
    }),
  )
  expect(result.fps).toBeGreaterThanOrEqual(58)
  expect(result.p95).toBeLessThanOrEqual(20)
  await nav.getByRole('button', { name: /^显示$/ }).click()
  await capture(page, info, '05-dark-3d-particle-ribbons')
})
