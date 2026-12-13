// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { choose } from '../fixtures/choose'
import { test, expect, type Page, type TestInfo } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { measureOrbit } from '../fixtures/volume-orbit'
import { openDetails, preset, bytes, download, importText, trackWorkers } from '../fixtures/mvpb-browser'

test.use({ viewport: { width: 1440, height: 900 }, trace: 'off' })
const gl = (p: Page) => p.getByLabel('三维轨道视图')
const theme = (p: Page) => p.getByLabel('主题', { exact: true })
async function section(p: Page) {
  await p.getByRole('navigation', { name: '控制栏分区' }).getByRole('button', { name: /^显示$/ }).click()
}
async function capture(p: Page, info: TestInfo, name: string) {
  if (!process.env.V5C_EVIDENCE) return
  const dir = join(process.env.V5C_EVIDENCE, info.project.name)
  await mkdir(dir, { recursive: true })
  await p.mouse.move(900, 48)
  await p.evaluate(() => document.fonts.ready.then(() => undefined))
  expect(
    await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]),
  ).toEqual([1440, 900])
  await p.screenshot({ path: join(dir, name + '.png'), fullPage: true, animations: 'disabled' })
}
async function scene(p: Page) {
  await openDetails(p, '场景文件与 LaTeX')
  return JSON.parse((await bytes(await download(p, '导出 JSON'))).toString())
}
async function prepare(p: Page) {
  await trackWorkers(p)
  await p.goto('/?lang=zh#workbench')
  await preset(p, '三维电偶极子')
  const source = await scene(p)
  source.volume.axes = source.volume.axes.map(() => ({ min: -1.2, max: 1.2, count: 10 }))
  source.orbit = { eye: [1.15, -4.35, 1.18], target: [0, 0, 0] }
  source.style.scale = 4.95
  await importText(p, JSON.stringify(source))
  await expect(gl(p)).toHaveAttribute('data-instances', '1000')
  await section(p)
}
test('0.4.1 实机旧场景高倍率中点箭头封顶，主题枚举与名称', async ({ page }, info) => {
  await prepare(page)
  await openDetails(page, '采样范围与箭头样式')
  await expect(page.getByLabel('箭长比例')).toHaveValue('4.95')
  await expect(page.getByText(/已防重叠封顶/)).toBeVisible()
  await theme(page).click()
  await expect(page.getByRole('option')).toHaveText(['工业浅色', '战术暗色', '出版白底'])
  await theme(page).press('Escape')
  await capture(page, info, '01-3d-dipole-adaptive-capped')
  const sends = await page.locator('html').getAttribute('data-sent')
  await choose(page.getByLabel('箭长模式'), 'log')
  // All four 3D length modes now share the 85% cell budget. Preserve the requested
  // multiplier in the scene and show the effective cap even in logarithmic mode.
  await expect(page.getByLabel('箭长模式')).toHaveAttribute('data-value', 'log')
  await expect(page.getByLabel('箭长比例')).toHaveValue('4.95')
  await expect(page.getByText('已防重叠封顶 · 最长为最小格距的 85%', { exact: true })).toBeVisible()
  await expect(page.getByText(/手动放大/)).toHaveCount(0)
  await choose(page.getByLabel('箭长模式'), 'adaptive')
  await expect(page.getByText(/已防重叠封顶/)).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-sent', sends!)
})
test('三维泊松箭头、剖切、相机、切片、真实世界拾取、PNG/SVG 与场景往返', async ({ page, browser }, info) => {
  test.setTimeout(90000)
  await prepare(page)
  const start = Date.now()
  await page.getByLabel('三维显示模式').getByRole('radio', { name: '变密度', exact: true }).check()
  const summary = page.getByTestId('volume-density-summary')
  await expect(summary).toContainText(/\d+ 支箭头/)
  const count = Number((await summary.innerText()).match(/\d+/)![0])
  expect(count).toBeGreaterThan(100)
  expect(count).toBeLessThanOrEqual(4000)
  await expect(gl(page)).toHaveAttribute('data-instances', String(count))
  const latency = Date.now() - start
  const sent = await page.locator('html').getAttribute('data-sent')
  await openDetails(page, '深度与透明度')
  await page.getByLabel('前景剖切').fill('.22')
  await section(page)
  await capture(page, info, '02-3d-dipole-density-mode')
  await choose(theme(page), 'dark')
  await capture(page, info, '03-dark-theme-renamed')
  const rotation = await measureOrbit(page, gl(page))
  const frames = rotation.frames.sort((a, b) => a - b),
    p50 = frames[29],
    p95 = frames[56]
  expect(p95).toBeLessThanOrEqual(20)
  await choose(page.getByLabel('配色', { exact: true }), 'solid')
  await page.getByRole('button', { name: 'XZ', exact: true }).click()
  await page.getByRole('button', { name: '等轴', exact: true }).click()
  await expect(page.locator('html')).toHaveAttribute('data-sent', sent!)

  const solid = (await bytes(await download(page, '导出 SVG'))).toString()
  const analyze = async (source: string) =>
    page.evaluate((s) => {
      const doc = new DOMParser().parseFromString(s, 'image/svg+xml'),
        view = doc.querySelector('svg svg')!
      const w = Number(view.getAttribute('width')),
        h = Number(view.getAttribute('height'))
      return Array.from(view.querySelectorAll('path[data-world]'), (node) => {
        const [x, y, xx, yy] = node
          .getAttribute('d')!
          .match(/[-+]?\d*\.?\d+(?:e[-+]?\d+)?/gi)!
          .map(Number)
        return {
          world: node.getAttribute('data-world')!,
          color: node.getAttribute('stroke'),
          u: (x * 0.55 + xx * 0.45) / w,
          v: (y * 0.55 + yy * 0.45) / h,
          alpha: Number(node.getAttribute('opacity') ?? 1),
        }
      })
    }, source)
  expect(new Set((await analyze(solid)).map((a) => a.color)).size).toBe(1)
  await choose(page.getByLabel('配色', { exact: true }), 'viridis')
  const svg = (await bytes(await download(page, '导出 SVG'))).toString()
  expect(svg).not.toMatch(/<image\b|data:image/i)
  const entries = await analyze(svg)
  expect(new Set(entries.map((a) => a.color)).size).toBeGreaterThan(20)
  expect(svg).toContain('体密度随场强增加')
  const png = await bytes(await download(page, '导出 PNG'))
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([3840, 2160])
  const rect = (await gl(page).boundingBox())!
  for (const a of entries
    .filter((a) => a.u > 0.05 && a.u < 0.95 && a.v > 0.05 && a.v < 0.95 && a.alpha > 0.04)
    .reverse()
    .slice(0, 35)) {
    await gl(page).click({ position: { x: rect.width * a.u, y: rect.height * a.v } })
    if ((await page.getByTestId('probe3-origin').textContent())?.includes('命中体密度')) break
  }
  await expect(page.getByTestId('probe3-origin')).toHaveText('命中体密度箭头采样点')
  const pt = await Promise.all(
    [...'xyz'].map(async (k) => Number(await page.getByLabel('三维探针 ' + k).inputValue())),
  )
  expect(entries.some((a) => a.world === pt.join(' '))).toBe(true)
  const [x, y, z] = pt,
    u = Math.hypot(x - 0.5, y, z) ** 3,
    v = Math.hypot(x + 0.5, y, z) ** 3
  const values = (await page.getByTestId('probe3-values').getAttribute('title'))!
    .split('→ (')[1]
    .split(')')[0]
    .split(',')
    .map(Number)
  ;[(x - 0.5) / u - (x + 0.5) / v, y / u - y / v, z / u - z / v].forEach((ref, i) =>
    expect(values[i]).toBeCloseTo(ref, 9),
  )
  await expect(page.locator('.volume-panel .probe')).toContainText('散度')
  await choose(page.getByLabel('切片平面'), 'z')
  await page.getByText('已完成采样', { exact: true }).waitFor()
  await gl(page).click({ position: { x: rect.width / 2, y: rect.height / 2 } })
  await expect(page.getByTestId('probe3-origin')).toHaveText('射线与切片交点')
  await openDetails(page, '体密度参数')
  await page.getByLabel('锁定参考场强').fill('3.5')
  await page.getByRole('button', { name: '应用体密度参数' }).click()
  await expect(summary).toHaveAttribute('data-reference','3.5')
  await expect(summary).toHaveAttribute('data-range','fixed')
  await expect(summary).toContainText('参考场强已锁定')
  const saved = await scene(page)
  expect(saved.volume).toMatchObject({
    densityEnabled: true,
    density: { lockedM: 3.5 },
    slice: { axis: 'z' },
  })
  await preset(page, '旋转场')
  await importText(page, JSON.stringify(saved))
  await expect(summary).toHaveAttribute('data-reference','3.5')
  await expect(summary).toHaveAttribute('data-range','fixed')
  await expect(summary).toContainText('参考场强已锁定')
  expect((await scene(page)).volume).toEqual(saved.volume)
  if (process.env.V5C_EVIDENCE) {
    const dir = join(process.env.V5C_EVIDENCE, info.project.name)
    await writeFile(join(dir, 'density-projection.svg'), svg)
  }
  console.log(
    'V5C_REAL',
    info.project.name,
    browser.version(),
    JSON.stringify({
      count,
      latency,
      p50,
      p95,
      gpu: rotation.gpu,
      svgPaths: entries.length,
      pngBytes: png.length,
      pick: pt,
    }),
  )
})

test('参数拖动与时间播放冻结体密度 M，松手重新计算实际标尺', async ({ page }) => {
  await page.goto('/?lang=zh#workbench')
  await preset(page, '三维螺旋场')
  const initial = await scene(page)
  initial.document.P.text = 'a*(1+t)'
  initial.document.Q.text = '0'
  initial.document.R.text = '0'
  initial.volume.densityEnabled = true
  initial.volume.density = {
    minPercent: 8,
    maxPercent: 16,
    weight: 'linear',
    gamma: 1,
    lockedM: null,
    randomSeed: 45,
  }
  await importText(page, JSON.stringify(initial))
  const summary = page.getByTestId('volume-density-summary')
  await expect(summary).toHaveAttribute('data-reference','1')
  await expect(summary).toHaveAttribute('data-range','auto')
  const slider = page.getByLabel('a 滑块')
  await slider.dispatchEvent('pointerdown')
  await slider.fill('2')
  await expect(gl(page)).toHaveAttribute('data-drawn-revision', /\d+/)
  await expect(page.getByTestId('probe3-values')).toContainText('→ (2, 0, 0)')
  await expect(summary).toHaveAttribute('data-reference','1')
  await expect(summary).toHaveAttribute('data-range','held')
  await slider.dispatchEvent('pointerup')
  await expect(summary).toHaveAttribute('data-reference','2')
  await expect(summary).toHaveAttribute('data-range','auto')
  await page.getByRole('button', { name: '播放', exact: true }).click()
  await expect.poll(async () => Number(await page.getByLabel('时间轴 t').inputValue())).toBeGreaterThan(0.12)
  await expect(summary).toHaveAttribute('data-reference','22')
  await expect(summary).toHaveAttribute('data-range','sequence')
  await page.getByRole('button', { name: '暂停', exact: true }).click()
  await expect(summary).toHaveAttribute('data-reference','22')
  await expect(summary).toHaveAttribute('data-range','sequence')
  await page.getByRole('button',{name:'清除帧缓存'}).click()
  await expect(summary).toHaveAttribute('data-range','auto')
  const t = Number(await page.getByLabel('时间轴 t').inputValue())
  await expect
    .poll(async () => Number(await summary.getAttribute('data-reference')))
    .toBeCloseTo(2 * (1 + t), 1)
})

test('二维导出的全部实际箭形在 5× 和 10× 共享同一封顶几何', async ({ page }) => {
  await page.goto('/?lang=zh#workbench')
  await preset(page, '电偶极子（三维截面）')
  await choose(page.getByLabel('箭长模式'), 'adaptive')
  await openDetails(page, '采样范围与箭头样式')

  async function paths(scale: string) {
    await page.getByLabel('箭长比例').fill(scale)
    const s = (await bytes(await download(page, '导出 SVG'))).toString()
    return page.evaluate(
      (svg) =>
        Array.from(
          new DOMParser().parseFromString(svg, 'image/svg+xml').querySelectorAll('path[data-kind="arrow"]'),
          (p) => p.getAttribute('d'),
        ),
      s,
    )
  }
  const base = await paths('1'),
    cap = await paths('5')
  expect(cap.length).toBeGreaterThan(100)
  expect(cap).not.toEqual(base)
  expect(await paths('10')).toEqual(cap)
  await expect(page.getByText(/已防重叠封顶/)).toBeVisible()
})
