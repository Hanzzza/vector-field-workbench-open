import { choose } from '../fixtures/choose'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { bytes, download, importText, openDetails, preset } from '../fixtures/mvpb-browser'
import { brokenFraction } from '../fixtures/fields'

test.use({ viewport: { width: 1440, height: 900 } })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const rail = (page: Page, index: number) =>
  page.getByRole('navigation', { name: '控制栏分区' }).getByRole('button', { name: ['表达式','显示','分析'][index-1],exact:true })
const ready = (page: Page) => page.getByText('已完成采样', { exact: true }).waitFor()
async function shot(page: Page, info: TestInfo, name: string) {
  if (!process.env.V5B_EVIDENCE) return
  const dir = join(process.env.V5B_EVIDENCE, info.project.name)
  await mkdir(dir, { recursive: true })
  await page.evaluate(() => document.fonts.ready)
  expect(
    await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]),
  ).toEqual([1440, 900])
  await page.screenshot({ path: join(dir, name + '.png'), fullPage: true })
}
async function onPage(page: Page) {
  await page.goto('/?lang=zh#workbench')
  await page.getByText('离线就绪', { exact: true }).waitFor()
  await ready(page)
}
async function aligned(page: Page, names: string[]) {
  const edges = await Promise.all(
    names.map(async (name) => {
      const r = (await page.getByLabel(name, { exact: true }).boundingBox())!
      return [r.x, r.x + r.width]
    }),
  )
  for (const edge of edges)
    for (let side = 0; side < 2; side++) expect(Math.abs(edge[side] - edges[0][side])).toBeLessThanOrEqual(1)
}

test('检视器双端基准线、跨分区滚动跟随、真滑动指示与首屏', async ({ page }, info) => {
  await onPage(page)
  // Model properties share a horizontal band. Properties in the expanded
  // inspector still align to both ends of the vertical control column.
  const row = await Promise.all(['场的输入', '坐标系', '维度'].map(async (name) =>
    (await page.getByLabel(name, {exact:true}).boundingBox())!))
  for (const [i, box] of row.entries()) {
    expect(Math.abs(box.y-row[0].y)).toBeLessThanOrEqual(1)
    expect(Math.abs(box.width-row[0].width)).toBeLessThanOrEqual(1)
    if(i) expect(box.x).toBeGreaterThanOrEqual(row[i-1].x+row[i-1].width-1)
  }
  expect(Math.abs(row[2].x-2*row[1].x+row[0].x)).toBeLessThanOrEqual(1)
  await aligned(page, ['采样视窗', '箭长模式', '配色', '色标范围'])
  await expect(rail(page, 1)).toHaveAttribute('aria-current', 'location')
  await shot(page, info, '01-light-2d-overview')
  await rail(page, 2).click()
  await expect(rail(page, 2)).toHaveAttribute('aria-current', 'location')
  await page.locator('aside').evaluate((el) => (el.scrollTop = el.scrollHeight))
  await expect(rail(page, 3)).toHaveAttribute('aria-current', 'location')
  const indicator = page.locator('.dimensions')
  const transform = () => indicator.evaluate((el) => getComputedStyle(el, '::before').transform)
  const first = await transform()
  await button(page, '3D 空间').click()
  await expect.poll(transform).not.toBe(first)
  expect(await indicator.evaluate((el) => getComputedStyle(el, '::before').transitionDuration)).toBe('0.185s')
  await page.getByLabel('三维轨道视图').waitFor()
  for (const width of [1440, 1024]) {
    await page.setViewportSize({ width, height: 900 })
    const plot = (await page.locator('.volume-plot').boundingBox())!,
      probe = (await page.locator('.probe').boundingBox())!
    expect(plot.width / width).toBeGreaterThanOrEqual(width === 1440 ? 0.72 : 0.68)
    expect(probe.y + probe.height).toBeLessThanOrEqual(900)
  }
})

test('诊断快门悬停、减少动态效果及编辑焦点不劫持', async ({ page }, info) => {
  await onPage(page)
  await choose(page.getByLabel('P 输入格式'), 'latex')
  const editor = page.getByRole('textbox', { name: 'P 源码', exact: true })
  await editor.fill(brokenFraction.text)
  const fix = button(page, '补全 }'),
    help = page.getByRole('dialog', { name: '快捷键速查' })
  await expect(page.locator('.diagnostic')).toContainText('列 11')
  await page.keyboard.type('?')
  await expect(help).toHaveCount(0)
  await editor.fill(brokenFraction.text)
  await button(page, '快捷键帮助').click()
  await expect(help).toBeVisible()
  await fix.hover()
  const motion = () =>
    fix.evaluate((el) => {
      const s = getComputedStyle(el, '::before')
      return { duration: s.transitionDuration, transform: s.transform, property: s.transitionProperty }
    })
  await expect
    .poll(() => fix.evaluate((el) => new DOMMatrix(getComputedStyle(el, '::before').transform).m41))
    .toBe(0)
  expect(await motion()).toMatchObject({ duration: '0.18s', property: 'transform' })
  await shot(page, info, '02-hover-and-diagnostic')
  await page.keyboard.press('Escape')
  await expect(help).toHaveCount(0)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  expect((await motion()).duration).toBe('0s')
  await fix.click()
  await ready(page)
  await page.getByLabel('经典场预设').focus()
  await page.keyboard.press('?')
  await expect(help).toHaveCount(0)
  await button(page, '放大视图').click()
  const coordinate = page.locator('.probe input').first()
  await coordinate.focus()
  await page.keyboard.type('r')
  await expect(page.getByText('视图 125%', { exact: true })).toBeVisible()
  await page.locator('.plot canvas').first().focus()
  await page.keyboard.press('r')
  await expect(page.getByText('视图 100%', { exact: true })).toBeVisible()
  await page.keyboard.press('?')
  await expect(help).toBeVisible()
  await page.keyboard.press('?')
  await expect(help).toHaveCount(0)
  await button(page, '放置流线种子').click()
  await page.keyboard.press('Escape')
  await expect(button(page, '放置流线种子')).toHaveAttribute('aria-pressed', 'false')
})

test('暗夜双极粒子、三列刻度和空格播放', async ({ page }, info) => {
  await onPage(page)
  await preset(page, '电偶极子（三维截面）')
  await openDetails(page, '场景文件与 LaTeX')
  const s = JSON.parse((await bytes(await download(page, '导出 JSON'))).toString())
  s.camera.zoom = 3.619
  s.reference = null
  s.style.theme = 'dark'
  s.style.colorScale = 'log'
  Object.assign(s.animation, { plane: true, count: 2000, trail: 1.15, speed: 2.8, color: 'viridis' })
  await importText(page, JSON.stringify(s))
  await expect(page.getByText('视图 361.9%', { exact: true })).toBeVisible()
  await rail(page, 2).click()
  const count = page.getByLabel('粒子数量')
  await expect(count).toHaveValue('2000')
  await expect(count.locator('..').locator('.reading')).toHaveText('2000')
  const canvas = page.locator('.plot canvas').first()
  await canvas.focus()
  await page.keyboard.press('Space')
  await expect(button(page, '播放粒子')).toBeVisible()
  await page.keyboard.press('Space')
  await expect(button(page, '暂停粒子')).toBeVisible()
  await expect
    .poll(() =>
      page
        .locator('.plot canvas')
        .last()
        .evaluate((e) => Number(e.dataset.frame ?? e.dataset.frames ?? 0)),
    )
    .toBeGreaterThan(180)
  await openDetails(page, '采样范围与箭头样式')
  await rail(page, 2).click()
  await page.mouse.move(1, 1)
  await shot(page, info, '03-dark-dipole-particles')
})

test('三维前景调控和标准开关、切换视角', async ({ page }, info) => {
  await onPage(page)
  await preset(page, '三维螺旋场')
  await expect(page.getByLabel('三维轨道视图')).toHaveAttribute('data-instances', '2197')
  await rail(page, 2).click()
  await openDetails(page, '深度与透明度')
  const mode = page.getByLabel('景深模式')
  await choose(mode, 'front-solid')
  await expect(page.getByLabel('前景透视')).toBeDisabled()
  await choose(mode, 'focus-core')
  await expect(page.getByLabel('前景透视')).toBeEnabled()
  await page.getByLabel('前景剖切').fill('.38')
  await page.getByRole('radio', { name: '流动粒子' }).check()
  const sw = page.getByRole('checkbox', { name: '叠加参考箭头' })
  await sw.check()
  await expect(sw).toBeChecked()
  await sw.focus()
  await page.keyboard.press('Space')
  await expect(sw).not.toBeChecked()
  await page.getByRole('radio', { name:'箭头网格' }).check()
  await button(page, '等轴').click()
  await expect(button(page, '等轴')).toHaveAttribute('aria-pressed', 'true')
  await rail(page, 2).click()
  await page.mouse.move(1, 1)
  await shot(page, info, '04-light-3d-core-peel')
})

test('分析开关、无装饰出版主题、完整精度复制回退', async ({ page }, info) => {
  await onPage(page)
  await preset(page, '抛物势与等势线')
  await rail(page, 3).click()
  const heat = page.getByRole('checkbox', { name: '热力图', exact: true })
  await heat.uncheck()
  await heat.check()
  const box = (await heat.boundingBox())!
  expect([box.width, box.height]).toEqual([30, 16])
  await ready(page)
  await page.mouse.move(1, 1)
  await shot(page, info, '05-light-highres-heatmap')
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          document.documentElement.dataset.copiedReading = value
        },
      },
    }),
  )
  await button(page, '复制完整精度读数').click()
  await expect(page.getByText('读数已复制', { exact: true })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute(
    'data-copied-reading',
    (await page.getByTestId('probe-values').getAttribute('title'))!,
  )
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }),
  )
  await button(page, '复制完整精度读数').click()
  await expect(page.getByLabel('完整精度读数', { exact: true })).toHaveValue(
    (await page.getByTestId('probe-values').getAttribute('title'))!,
  )
  await button(page, '收起').click()
  await heat.uncheck()
  await choose(page.getByLabel('主题', { exact: true }), 'paper')
  await rail(page, 1).click()
  await page.mouse.move(1, 1)
  const contrast = await page.locator('main').evaluate((el) =>
    ['h1', '.probe output', '.offline', '.snapshot', 'dt'].map((sel) => {
      const s = getComputedStyle(el.querySelector(sel)!).color
      const c = s
        .match(/\d+/g)!
        .slice(0, 3)
        .map(Number)
        .map((v) => v / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      return 1.05 / (0.05 + c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722)
    }),
  )
  expect(Math.min(...contrast.slice(0, 2))).toBeGreaterThanOrEqual(17)
  expect(Math.min(...contrast)).toBeGreaterThanOrEqual(11)
  expect(await page.locator('.share-button').evaluate((el) => getComputedStyle(el, '::before').display)).toBe(
    'none',
  )
  await shot(page, info, '06-paper-publication')
})

test('时间轴、MathLive 工作副本、三维视角与分享浮层的键盘归属', async ({ page }) => {
  await onPage(page)
  await preset(page, '含时旋转场')
  const canvas = page.locator('.plot canvas').first()
  await canvas.focus()
  await page.keyboard.press('Space')
  await expect(button(page, '暂停')).toBeAttached()
  await page.keyboard.press('Space')
  await expect(button(page, '播放')).toBeAttached()
  const component = page.getByRole('region', { name: 'P 分量' })
  await component.getByRole('button', { name: '编辑公式' }).click()
  const math = component.locator('math-field')
  await math.focus()
  await page.keyboard.press('?')
  await expect(page.getByRole('dialog', { name: '快捷键速查' })).toHaveCount(0)
  await component.getByRole('button', { name: '取消' }).click()
  await preset(page, '三维螺旋场')
  await button(page, 'XY').click()
  await expect(button(page, 'XY')).toHaveAttribute('aria-pressed', 'true')
  await page.getByLabel('三维轨道视图').focus()
  await page.keyboard.press('r')
  await expect(button(page, 'XY')).toHaveAttribute('aria-pressed', 'false')
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }),
  )
  await button(page, '复制分享链接').click()
  const fallback = page.getByLabel('场景分享链接', { exact: true })
  await expect(fallback).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(fallback).toHaveCount(0)
  await expect(button(page, '复制分享链接')).toBeFocused()
})
