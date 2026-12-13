import { openSource } from '../fixtures/equations'
import { choose } from '../fixtures/choose'
import { test, expect, type Page, type TestInfo } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { openDetails, preset, bytes, download, importText } from '../fixtures/mvpb-browser'
const canvas = (p: Page) => p.locator('.plot canvas')
const ready = (p: Page) => expect(p.getByText('已完成采样', { exact: true })).toBeVisible()
async function save(p: Page, info: TestInfo, name: string, selector = '.field-panel') {
  const dir = process.env.V2_EVIDENCE
  if (dir) {
    await mkdir(dir, { recursive: true })
    await p.locator(selector).screenshot({ path: join(dir, info.project.name + '-' + name + '.png') })
  }
}
async function archive(info: TestInfo, name: string, data: Buffer) {
  if (process.env.V2_EVIDENCE) {
    await mkdir(process.env.V2_EVIDENCE, { recursive: true })
    await writeFile(join(process.env.V2_EVIDENCE, info.project.name + '-' + name), data)
  }
}
async function offline(p: Page) {
  const errors: string[] = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url())
  })
  p.on('request', (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(test.info().project.use.baseURL + '/')) errors.push(r.url())
  })
  await p.goto('/?lang=zh#workbench')
  await expect(p.getByText('离线就绪', { exact: true })).toBeVisible()
  await p.context().setOffline(true)
  await p.reload()
  await expect(p.getByText('离线就绪', { exact: true })).toBeVisible()
  return errors
}
async function time(p: Page, n: number) {
  await p.getByLabel('时间轴 t').evaluate((node, num) => {
    const input = node as HTMLInputElement
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, String(num))
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }, n)
}
async function query(p: Page, x: number, y: number) {
  await p.getByLabel('探针 x', { exact: true }).fill(String(x))
  await p.getByLabel('探针 y', { exact: true }).fill(String(y))
  await p.getByRole('button', { name: '查询', exact: true }).click()
}
test('离线势函数梯度、解析探针、等势线矢量和 4K PNG', async ({ page }, info) => {
  const errors = await offline(page)
  await preset(page, '抛物势与等势线')
  await choose(page.getByLabel('色标范围'), 'full')
  // The analytic legend ±8 is for the fixed square [-2,2]².
  await choose(page.getByLabel('采样视窗'), 'fixed')
  await ready(page)
  await expect(canvas(page)).toHaveAttribute('data-background', 'potential')
  await query(page, 1, 0.5)
  await expect(page.getByTestId('probe-values')).toContainText('(2, 1)')
  await expect(page.getByTestId('derivatives')).toContainText('散度 div F = 4')
  await expect(page.getByTestId('derivatives')).toContainText('二维旋度 = 0')
  await save(page, info, '01-potential')
  await openDetails(page, '导出图像')
  const svg = await bytes(await download(page, '导出 SVG')),
    png = await bytes(await download(page, '导出 PNG'))
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([3840, 2160])
  expect(svg.toString()).not.toMatch(/<image|data:image|foreignObject/i)
  const data = await page.evaluate((s) => {
    const doc = new DOMParser().parseFromString(s, 'image/svg+xml')
    return {
      rects: doc.querySelectorAll('[data-kind=heatmap] rect').length,
      lines: doc.querySelectorAll('path[data-kind=contour]').length,
      labels: doc.documentElement.textContent,
    }
  }, svg.toString())
  expect(data.rects).toBe(140*140)
  expect(data.lines).toBeGreaterThan(80)
  expect(data.labels).toContain('势 f · 零居中')
  for(const value of ['-8','8'])expect(data.labels).toContain(value)
  console.log('V2_VECTOR', info.project.name, data.rects, data.lines)
  await archive(info, 'potential-4k.png', png)
  await archive(info, 'potential-contours.svg', svg)
  await openDetails(page, '场景文件与 LaTeX')
  const file = (await bytes(await download(page, '导出 JSON'))).toString()
  expect(JSON.parse(file).schemaVersion).toBe(4)
  await preset(page, '旋转场')
  await importText(page, file)
  await expect(canvas(page)).toHaveAttribute('data-background', 'potential')
  await page.getByLabel('分布方式').getByRole('radio', { name: '变密度', exact: true }).check()
  await expect(page.getByTestId('density-summary')).toContainText('支箭头')
  await page.getByLabel('分布方式').getByRole('radio', { name: '流线', exact: true }).check()
  await expect(page.getByTestId('density-summary')).toContainText('条流线')
  expect(errors).toEqual([])
})
test('旋转场的模长等高线、常量散度和旋度图例、定义域遮罩', async ({ page }, info) => {
  const errors = await offline(page)
  await choose(page.getByLabel('背景标量'), 'magnitude')
  await expect(canvas(page)).toHaveAttribute('data-contours', /^[1-9]/)
  await expect(page.getByTestId('derivatives')).toContainText('散度 div F = 0')
  await expect(page.getByTestId('derivatives')).toContainText('二维旋度 = 2')
  await save(page, info, '02-rotation-contours')
  for (const [sourceName, label] of [
    ['divergence', '散度 div F · 单值 0'],
    ['curl', '标量旋度 · 单值 2'],
  ]) {
    await choose(page.getByLabel('背景标量'), sourceName)
    await ready(page)
    await expect(canvas(page)).toHaveAttribute('aria-description', new RegExp(label))
    await expect(canvas(page)).toHaveAttribute('data-contours', '0')
  }
  await (await openSource(page)).fill('abs(x)')
  await ready(page)
  await query(page, 0, 0)
  await expect(page.getByTestId('probe-values')).toContainText('(0, 0)')
  await expect(page.getByTestId('derivatives')).toContainText('不可导')
  await openDetails(page, '导出图像')
  const s = (await bytes(await download(page, '导出 SVG'))).toString()
  const cells = await page.evaluate(
    (s) =>
      new DOMParser().parseFromString(s, 'image/svg+xml').querySelectorAll('[data-kind=heatmap] rect')
        .length,
    s,
  )
  const [nx,ny]=(await canvas(page).getAttribute('data-scalar-grid'))!.split('x').map(Number)
  expect(cells).toBe((nx-3)*(ny-1))
  expect(errors).toEqual([])
})
test('真实时间轨迹与冻结流线、粒子增删和回放', async ({ page }, info) => {
  const errors = await offline(page)
  await preset(page, '粒子轨迹与冻结流线')
  await openDetails(page, '含时粒子轨迹')
  const pos = page.getByTestId('particle-position')
  await expect(pos).toContainText('(1.8, 1.62)')
  await expect(canvas(page)).toHaveAttribute('data-lines', '1')
  await save(page, info, '03-pathline-and-streamline')
  await time(page, 0.5)
  await expect(pos).toContainText('(0.5, 0.125)')
  await time(page, 1.8)
  await openDetails(page, '导出图像')
  const s = await bytes(await download(page, '导出 SVG'))
  expect(s.toString()).toContain('data-kind="pathline"')
  expect(s.toString()).toContain('data-kind="streamline"')
  await archive(info, 'pathline-comparison.svg', s)
  await query(page, 0, 0)
  await page.getByLabel('粒子起始时刻').fill('2')
  await page.getByLabel('粒子积分时长').fill('1')
  await page.getByRole('button', { name: '从探针发射粒子' }).click()
  await ready(page)
  await expect(pos.nth(1)).toContainText('尚未发射')
  await time(page, 2.5)
  await expect(pos.nth(1)).toContainText('(0.5, 1.125)')
  await page.getByRole('button', { name: '移除粒子 2' }).click()
  await expect(pos).toHaveCount(1)
  expect(errors).toEqual([])
})
test('极坐标单位基、r 命名冲突的全域预览与撤销', async ({ page }, info) => {
  const errors = await offline(page)
  await preset(page, '极坐标旋涡')
  await query(page, 1, 2)
  await expect(page.getByTestId('probe-values')).toContainText('(-2, 1)')
  await expect(page.getByTestId('derivatives')).toContainText('二维旋度 = 2')
  await query(page, 0, 0)
  await expect(page.getByTestId('probe-status')).toHaveText('坐标奇点，无定义 · r = 0')
  expect((await page.locator('.field-panel .probe').innerText()).match(/坐标奇点/g)).toHaveLength(1)
  await save(page, info, '04-polar-field', 'main')
  await preset(page, '点源（三维截面）')
  await choose(page.getByLabel('坐标系', { exact: true }), 'polar')
  await expect(page.getByText('极坐标保留名冲突 · 全域重命名预览')).toBeVisible()
  await expect((await openSource(page))).toHaveText('x/r^3')
  await save(page, info, '05-rename-preview', '.model-controls')
  await page.getByRole('button', { name: '应用重命名并切换' }).click()
  await ready(page)
  await expect((await openSource(page))).toHaveText('x/rho^3')
  await expect((await openSource(page, '中间变量定义'))).toContainText(
    'rho = sqrt(x^2+y^2)',
  )
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await ready(page)
  await expect(page.getByLabel('坐标系', { exact: true })).toHaveAttribute('data-value', 'cartesian')
  await expect((await openSource(page))).toHaveText('x/r^3')
  expect(errors).toEqual([])
})
test('三维势函数、切片密度、冻结流线、已走粒子和投影导出', async ({ page }, info) => {
  const errors = await offline(page)
  await choose(page.getByLabel('场的输入'), 'potential')
  await (await openSource(page, '标量势函数 f')).fill('x^2+y^2+t*z')
  await time(page, 1)
  const gl = page.getByLabel('三维轨道视图')
  await expect(gl).toHaveAttribute('data-instances', '2197')
  await expect(page.getByTestId('probe3-values')).toContainText('(2, 0, 1)')
  await expect(page.getByTestId('derivatives')).toContainText('旋度 curl F = (0, 0, 0)')
  await choose(page.getByLabel('切片平面'), 'z')
  await ready(page)
  await choose(page.getByLabel('切片分布'), 'densityB')
  await expect(page.getByTestId('density-summary')).toContainText('条流线')
  await page.getByRole('button', { name: '在探针处放种' }).click()
  await expect(gl).toHaveAttribute('data-lines', /^[1-9]/)
  await openDetails(page, '含时粒子轨迹')
  await page.getByLabel('粒子起始时刻').fill('0')
  await page.getByRole('button', { name: '从探针发射粒子' }).click()
  await expect(page.getByTestId('particle-position')).toContainText('到达边界')
  await openDetails(page, '三维图像导出')
  const file = await bytes(await download(page, '导出投影 SVG'))
  expect(file.toString()).toContain('data-kind="pathline"')
  expect(file.toString()).toContain('data-kind="particle"')
  expect(file.toString()).not.toContain('<image')
  await save(page, info, '06-volume-potential', '.volume-plot')
  expect(errors).toEqual([])
})
