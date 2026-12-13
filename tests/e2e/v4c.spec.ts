import { openSource } from '../fixtures/equations'
import { choose } from '../fixtures/choose'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { bytes, download, importText, openDetails, preset } from '../fixtures/mvpb-browser'

test.use({ viewport: { width: 1440, height: 900 } })
async function shot(page: Page, info: TestInfo, name: string) {
  if (!process.env.V4C_EVIDENCE) return
  const dir = join(process.env.V4C_EVIDENCE, info.project.name)
  await mkdir(dir, { recursive: true })
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  expect(
    await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]),
  ).toEqual([1440, 900])
  await page.screenshot({ path: join(dir, name + '.png'), fullPage: true })
}
async function dipole(page: Page, particles: boolean) {
  await page.goto('/?lang=zh#workbench')
  await preset(page, '电偶极子（三维截面）')
  await openDetails(page, '场景文件与 LaTeX')
  const s = JSON.parse((await bytes(await download(page, '导出 JSON'))).toString())
  s.camera.zoom = particles ? 3.619 : 4.779
  s.reference = null
  Object.assign(s.style, {
    theme: particles ? 'dark' : 'default',
    color: 'viridis',
    colorScale: particles ? 'log' : 'linear',
  })
  if (particles)
    Object.assign(s.animation, { plane: true, count: 2000, speed: 2.8, trail: 1.15, color: 'viridis' })
  await importText(page, JSON.stringify(s))
  await expect(page.getByText('视图 ' + (particles ? '361.9' : '477.9') + '%')).toBeVisible()
  await page.getByRole('navigation', { name: '控制栏分区' }).getByRole('button', { name: /^显示$/ }).click()
  await expect
    .poll(() =>
      page
        .locator('.plot canvas')
        .first()
        .evaluate((el) => {
          const [[lo, hi]] = JSON.parse((el as HTMLElement).dataset.visibleBounds!)
          return hi - lo
        }),
    )
    .toBeLessThan(2.6)
  await expect(page.getByText('已完成采样', { exact: true })).toBeVisible()
}
test('477.9% 浅色偶极子、实时视口与可选锚点', async ({ page }, info) => {
  await dipole(page, false)
  await openDetails(page, '采样范围与箭头样式')
  await expect(page.getByLabel('实际可见范围')).toContainText('当前视口')
  await expect(page.getByLabel('x min', { exact: true })).toHaveCount(0)
  await expect(page.getByLabel('箭头对齐')).toHaveAttribute('data-value','midpoint')
  await expect(page.getByLabel('杆宽', { exact: true })).toHaveValue('1.25')
  await expect(page.getByLabel('经典场预设')).toHaveText('电偶极子（三维截面）')
  await shot(page, info, '01-light-dipole-arrows')
  await choose(page.getByLabel('箭头对齐'), 'tail')
  await choose(page.getByLabel('采样视窗'), 'fixed')
  await expect(page.getByLabel('x min', { exact: true })).toBeVisible()
})
test('361.9% 暗夜双极两侧的实际尾迹亮度', async ({ page }, info) => {
  await dipole(page, true)
  const layer = page.getByLabel('二维流动粒子尾迹')
  await expect.poll(() => layer.evaluate((c) => Number(c.dataset.frame))).toBeGreaterThan(160)
  // Use the sampled world bounds and the actual plot clip to locate matched annuli.
  const ratio = await layer.evaluate(async (el) => {
    const canvas = el as HTMLCanvasElement,
      base = canvas.previousElementSibling as HTMLCanvasElement
    const bounds = JSON.parse(base.dataset.visibleBounds!) as number[][]
    const clip = JSON.parse(base.dataset.plotClip!) as { x: number; y: number; width: number; height: number }
    const scale = clip.width / (bounds[0][1] - bounds[0][0]),
      dpr = canvas.width / canvas.clientWidth
    const context = canvas.getContext('2d')!,
      sum = [0, 0]
    for (let frame = 0; frame < 6; frame++) {
      for (let i = 0; i < 2; i++) {
        const pole = i ? 0.5 : -0.5,
          cx = (clip.x + (pole - bounds[0][0]) * scale) * dpr
        const cy = (clip.y + bounds[1][1] * scale) * dpr,
          r = 0.14 * scale * dpr
        const left = Math.floor(cx - r),
          top = Math.floor(cy - r),
          n = Math.ceil(2 * r) + 1
        const data = context.getImageData(left, top, n, n).data
        for (let y = 0; y < n; y++)
          for (let x = 0; x < n; x++) {
            const d = Math.hypot(left + x - cx, top + y - cy) / (scale * dpr)
            if (d < 0.045 || d > 0.14) continue
            const p = (y * n + x) * 4
            sum[i] += (data[p + 3] / 255) * (0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2])
          }
      }
      await new Promise(requestAnimationFrame)
    }
    return sum[1] / sum[0]
  })
  console.log('V4C_TRAIL_LUMINANCE', info.project.name, ratio)
  expect(ratio).toBeGreaterThanOrEqual(0.7)
  expect(ratio).toBeLessThanOrEqual(1.4)
  await shot(page, info, '02-dark-dipole-particles')
})
test('浅底三维网格、切片和采样格点', async ({ page }, info) => {
  await page.goto('/?lang=zh#workbench')
  await preset(page, '三维螺旋场')
  await choose(page.getByLabel('切片平面'), 'z')
  await openDetails(page, '深度与透明度')
  await page.getByLabel('隐藏切片前方箭头').check()
  await expect(page.getByTestId('probe3-parts')).toBeVisible()
  const view = page.getByLabel('三维轨道视图'),
    b = (await view.boundingBox())!
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await page.mouse.wheel(0, -100)
  await page.getByRole('navigation', { name: '控制栏分区' }).getByRole('button', { name: /^显示$/ }).click()
  await shot(page, info, '03-light-3d-arrows-slice')
})
test('指针缩放、锁定/恢复、草稿改写反馈、标量图例与采样面板', async ({ page }, info) => {
  await page.goto('/?lang=zh#workbench')
  await preset(page, '抛物势与等势线')
  await openDetails(page, '采样范围与箭头样式')
  const c = page.locator('.plot canvas').first(),
    box = (await c.boundingBox())!
  const x = Math.round(box.x + box.width * 0.63),
    y = Math.round(box.y + box.height * 0.4),
    out = page.getByTestId('probe-values')
  await page.mouse.move(x, y)
  const at = async () =>
    JSON.parse('[' + (await out.getAttribute('title'))!.split(')')[0].slice(1) + ']') as number[]
  const before = await at()
  await page.mouse.wheel(0, -170)
  await expect(page.locator('.view-tools')).not.toContainText('视图 100%')
  await page.mouse.move(x + 1, y)
  await page.mouse.move(x, y)
  const after = await at()
  expect(Math.hypot(after[0] - before[0], after[1] - before[1])).toBeLessThan(1e-10)
  await page.mouse.click(x, y)
  await page.mouse.move(x + 50, y + 27)
  expect(await at()).toEqual(after)
  await expect(page.getByLabel('实际可见范围')).toBeVisible()
  const bounds=page.getByLabel('实际可见范围')
  await bounds.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}))
  await expect(bounds).toBeInViewport()
  await expect(page.getByLabel('y count',{exact:true})).toBeInViewport()
  await shot(page, info, '04-light-2d-ux')
  await page.getByRole('button', { name: '恢复悬停' }).click()
  await page.mouse.move(x + 28, y)
  expect(await at()).not.toEqual(after)
  await page.getByRole('navigation', { name: '控制栏分区' }).getByRole('button', { name: /^表达式$/ }).click()
  await (await openSource(page, '标量势函数 f')).fill('x^2+y^2+1')
  await expect(page.getByLabel('经典场预设')).toHaveAttribute('data-value', '-1')
})
