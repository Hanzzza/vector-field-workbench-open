import { choose } from '../fixtures/choose'
import { test, expect, type Page, type TestInfo } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { preset, trackWorkers, openDetails, download, bytes } from '../fixtures/mvpb-browser'
test.use({ viewport: { width: 1440, height: 900 }, trace: 'retain-on-failure' })
const gl = (p: Page) => p.getByLabel('三维轨道视图')
const ready = (p: Page) => expect(p.getByText('已完成采样', { exact: true })).toBeVisible()
async function shot(page: Page, info: TestInfo, name: string) {
  if (!process.env.V3B_EVIDENCE) return
  const dir = join(process.env.V3B_EVIDENCE, info.project.name)
  await mkdir(dir, { recursive: true })
  await page.locator('.columns').evaluate((e) => (e.scrollTop = 0))
  await page.mouse.move(4, 3)
  await page.evaluate(async () => {
    await document.fonts.ready
  })
  expect(
    await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]),
  ).toEqual([1440, 900])
  await page.screenshot({ path: join(dir, name + '.png'), fullPage: true })
}
async function point(page: Page, x: number, y: number, z: number) {
  for (const [i, k] of [...'xyz'].entries()) await page.getByLabel('三维探针 ' + k).fill(String([x, y, z][i]))
  await page.getByRole('button', { name: '查询三维点' }).click()
}
test('首屏布局、折叠、双维主切换、极坐标升维与暗夜粒子', async ({ page }, info) => {
  await trackWorkers(page)
  await page.goto('/?lang=zh#workbench')
  await page.getByText('离线就绪', { exact: true }).waitFor()
  const canvas = page.locator('.plot canvas').first()
  await expect(canvas).toHaveAttribute('data-drawn-revision', '0')
  for (const width of [1440, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    const rect = (await canvas.boundingBox())!,
      probe = (await page.getByTestId('probe-values').boundingBox())!
    expect(rect.width / width).toBeGreaterThanOrEqual(0.68)
    expect(rect.height).toBeGreaterThan(640)
    expect(probe.y + probe.height).toBeLessThanOrEqual(900)
    console.log(
      'V3B_LAYOUT',
      info.project.name,
      JSON.stringify({ width, canvas: rect.width, height: rect.height, probeBottom: probe.y + probe.height }),
    )
  }
  await shot(page, info, '01-2d-default-full')
  await page.getByLabel('收起控制栏').click()
  expect((await canvas.boundingBox())!.width).toBeGreaterThan(1390)
  await page.getByLabel('展开控制栏').click()
  await page.getByRole('button', { name: '3D 空间', exact: true }).click()
  await expect(gl(page)).toHaveAttribute('data-instances', '2184')
  await expect(page.getByRole('textbox', { name: 'R 源码', exact: true })).toHaveText('0')
  await page.getByRole('button', { name: '2D 平面', exact: true }).click()
  await expect(page.getByTestId('probe-values')).toContainText('(-2, 1)')
  const component = page.getByRole('textbox', { name: 'P 源码', exact: true })
  await component.fill('1+')
  await expect(page.locator('.snapshot')).toContainText('保留的有效表达式')
  await page.getByRole('button', { name: '3D 空间', exact: true }).click()
  await expect(gl(page)).toHaveAttribute('data-instances', '2184')
  await page.getByRole('button', { name: '2D 平面', exact: true }).click()
  await expect(component).toHaveText('1+')
  await expect(page.getByTestId('probe-values')).toContainText('(-2, 1)')
  await expect(page.locator('.snapshot')).toContainText('F = (-y, x)')
  await preset(page, '极坐标旋涡')
  await page.getByRole('button', { name: '3D 空间', exact: true }).click()
  await expect(page.getByLabel('坐标系')).toHaveAttribute('data-value', 'cylindrical')
  await point(page, 1, 2, 0)
  await expect(page.getByTestId('probe3-values')).toContainText('(-2, 1, 0)')
  await preset(page, '旋转场')
  await page.getByLabel('分布方式').getByRole('radio', { name: '流动粒子', exact: true }).check()
  await page.getByLabel('粒子数量').fill('3000')
  const tracer = page.getByLabel('二维流动粒子尾迹')
  await expect(tracer).toHaveAttribute('data-count', '3000')
  await expect.poll(() => tracer.evaluate((e) => Number(e.dataset.frame))).toBeGreaterThan(8)
  const before = await canvas.getAttribute('data-drawn-revision')
  await choose(page.getByLabel('主题', { exact: true }), 'dark')
  await expect(canvas).toHaveAttribute('data-drawn-revision', before!)
  await expect.poll(() => tracer.evaluate((e) => Number(e.dataset.frame))).toBeGreaterThan(65)
  await shot(page, info, '02-dark-particles')
  await openDetails(page, '导出图像')
  const svg = (await bytes(await download(page, '导出 SVG'))).toString()
  expect(svg).toContain('#0b1016')
  const png = await bytes(await download(page, '导出 PNG'))
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([3840, 2160])
  const rgb = await page.evaluate(async (data) => {
    const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob())
    const c = document.createElement('canvas'),
      ctx = c.getContext('2d')!
    ctx.drawImage(img, 0, 0)
    return [...ctx.getImageData(1, 1, 1, 1).data].slice(0, 3)
  }, png.toString('base64'))
  expect(rgb).toEqual([11, 16, 22])
  await preset(page, '极坐标旋涡')
  await choose(page.getByLabel('主题', { exact: true }), 'default')
  for (const [k, v] of [
    ['P', 'r'],
    ['Q', '0'],
  ])
    await page.getByRole('textbox', { name: k + ' 源码', exact: true }).fill(v)
  await page.getByLabel('分布方式').getByRole('radio', { name: '流线', exact: true }).check()
  await choose(page.getByLabel('流线配色'), 'viridis')
  await expect(canvas).toHaveAttribute('data-distribution', 'densityB')
  await expect.poll(() => canvas.evaluate((c) => Number(c.dataset.markers))).toBeGreaterThan(20)
  await shot(page, info, '03-radial-streamlines')
})
test('柱球预设、物理探针、暗夜三维、有效快照分享与离线重开', async ({ page, context }, info) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: () => Promise.reject(new Error('clipboard unavailable')) },
      configurable: true,
    }),
  )
  await page.goto('/?lang=zh#workbench')
  await page.getByText('离线就绪', { exact: true }).waitFor()
  await preset(page, '柱坐标螺旋涡管')
  await point(page, 1, 2, 1)
  await expect(page.getByTestId('probe3-values')).toContainText('(-2, 1, 0.65)')
  await expect(page.getByTestId('derivatives')).toContainText('2)')
  await preset(page, '球坐标径向点源')
  await expect(page.getByLabel('坐标系')).toHaveAttribute('data-value', 'spherical')
  await point(page, 0, 0, 1)
  await expect(page.getByTestId('probe-status')).toContainText('z 轴')
  await point(page, 0, 0, 0)
  await expect(page.getByTestId('probe-status')).toContainText('r = 0')
  await point(page, 2, 0, 0)
  await expect(page.getByTestId('probe3-values')).toContainText('0.25')
  await choose(page.getByLabel('主题', { exact: true }), 'dark')
  await page.getByRole('radio', { name: '流动粒子', exact:true }).check()
  await expect(gl(page)).toHaveAttribute('data-flow-particles', /^[1-9]/)
  await shot(page, info, '04-3d-spherical')
  const b = (await gl(page).boundingBox())!
  await page.mouse.move(b.x + b.width * 0.45, b.y + b.height * 0.45)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width * 0.54, b.y + b.height * 0.52, { steps: 6 })
  await page.mouse.up()
  async function json() {
    await openDetails(page, '场景文件与 LaTeX')
    return JSON.parse((await bytes(await download(page, '导出 JSON'))).toString())
  }
  const before = await json()
  await page.getByRole('textbox', { name: 'R 源码', exact: true }).fill('1+')
  await expect(page.locator('.snapshot')).toContainText('保留的有效表达式')
  await page.getByLabel('复制分享链接').click()
  const url = await page.getByLabel('场景分享链接').inputValue()
  expect(url.length).toBeLessThanOrEqual(8192)
  await context.setOffline(true)
  await page.goto('about:blank')
  await page.goto(url)
  await page.getByText('离线就绪', { exact: true }).waitFor()
  await expect(gl(page)).toHaveAttribute('data-flow-particles', /^[1-9]/)
  await expect(page.getByRole('textbox', { name: 'R 源码', exact: true })).toHaveText('0')
  const after = await json()
  expect(after.coordinates).toBe('spherical')
  expect(after.style.theme).toBe('dark')
  expect(after.orbit.eye).toEqual(before.orbit.eye)
  expect(after.animation).toEqual(before.animation)
  await page.getByRole('button', { name: '2D 平面', exact: true }).click()
  await expect(page.locator('.plot canvas')).toBeVisible()
  await page.goto('about:blank')
  await page.goto('/#scene=broken')
  await expect(page.getByRole('alert')).toContainText('已打开默认场景')
  await expect(page.getByTestId('probe-values')).toContainText('(-2, 1)')
})
test('球坐标保留名预览与文档撤销', async ({ page }) => {
  await page.goto('/?lang=zh#workbench')
  await preset(page, '三维点源')
  await choose(page.getByLabel('坐标系'), 'spherical')
  await expect(page.locator('.rename-preview')).toContainText('r → rho')
  await page.getByRole('button', { name: '应用重命名并切换' }).click()
  await expect(page.getByLabel('坐标系')).toHaveAttribute('data-value', 'spherical')
  await ready(page)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(page.getByLabel('坐标系')).toHaveAttribute('data-value', 'cartesian')
  await expect(page.getByRole('textbox', { name: '中间变量定义 源码' })).toContainText('r=sqrt(')
})
test('二维分享在同一标签页恢复视窗和参数；无效片段保留当前草稿', async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        write: async ([item]: ClipboardItem[]) => {
          document.documentElement.dataset.activation = String(navigator.userActivation.isActive)
          document.documentElement.dataset.shared = await (await item.getType('text/plain')).text()
        },
      },
    }),
  )
  await page.goto('/?lang=zh#workbench')
  await preset(page, '可调剪切场')
  await page.getByLabel('a 精确值').fill('2.5')
  await page.getByLabel('a 精确值').press('Enter')
  await page.getByLabel('放大视图').click()
  await expect(page.getByTestId('probe-values')).toContainText('(5, 1)')
  await page.getByLabel('复制分享链接').click()
  await expect(page.getByRole('status').filter({ hasText: '分享链接已复制' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-activation', 'true')
  const url = await page.locator('html').getAttribute('data-shared')
  await preset(page, '鞍点')
  await page.evaluate((h) => (location.hash = h), new URL(url!).hash)
  await expect(page.getByLabel('a 精确值')).toHaveValue('2.5')
  await expect(page.getByText('视图 125%')).toBeVisible()
  await expect(page.getByTestId('probe-values')).toContainText('(5, 1)')
  await page.evaluate(() => (location.hash = 'scene=bad'))
  await expect(page.getByRole('alert')).toContainText('当前场景已保留')
  await expect(page.getByTestId('probe-values')).toContainText('(5, 1)')
})
