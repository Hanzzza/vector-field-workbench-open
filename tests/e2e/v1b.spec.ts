// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { openStudio } from '../fixtures/mvpb-browser'
import { openSource } from '../fixtures/equations'
import { choose } from '../fixtures/choose'
import { test, expect, type Page, type TestInfo } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { preset, openDetails, download, bytes, importText } from '../fixtures/mvpb-browser'

const gl = (p: Page) => p.getByLabel('三维轨道视图')
const ready = (p: Page) => expect(p.getByText('已完成采样', { exact: true })).toBeVisible()
async function pathFor(info: TestInfo, name: string) {
  const dir = process.env.V1B_EVIDENCE
  if (dir) {
    await mkdir(dir, { recursive: true })
    return join(dir, info.project.name + '-' + name)
  }
}
async function capture(page: Page, info: TestInfo, name: string, selector = '.volume-plot') {
  const path = await pathFor(info, name + '.png')
  if (path) await page.locator(selector).screenshot({ path })
}
async function exact(p: Page, point: number[]) {
  for (const [i, k] of [...'xyz'].entries()) await p.getByLabel('三维探针 ' + k).fill(String(point[i]))
  await p.getByRole('button', { name: '查询三维点' }).click()
}
async function scene(p: Page) {
  await openDetails(p, '场景文件与 LaTeX')
  return JSON.parse((await bytes(await download(p, '导出 JSON'))).toString())
}

test('离线初次打开三维，切片拾取、正交分解、冻结种子与场景恢复', async ({ page, context }, info) => {
  test.setTimeout(90000)
  const problems: string[] = []
  page.on('pageerror', (err) => problems.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') problems.push(msg.text())
  })
  page.on('response', (res) => {
    if (res.status() >= 400) problems.push(String(res.status()) + ' ' + res.url())
  })
  page.on('request', (req) => {
    if (/^https?:/.test(req.url()) && !req.url().startsWith(test.info().project.use.baseURL + '/'))
      problems.push(req.url())
  })
  await page.goto('/?lang=zh#workbench')
  await expect(page.getByText('离线就绪', { exact: true })).toBeVisible()
  const before = await page.evaluate(async () => ({
    cached: (
      await Promise.all(
        (await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)),
      )
    ).flat(),
    loaded: performance.getEntriesByType('resource').map((r) => r.name),
  }))
  expect(before.cached.some((url) => /\/three-[\w-]+\.js$/.test(url))).toBe(true)
  expect(before.loaded.some((url) => /\/three-[\w-]+\.js$/.test(url))).toBe(false)
  await context.setOffline(true)
  await page.reload()
  await preset(page, '三维螺旋场')
  await expect(gl(page)).toHaveAttribute('data-instances', '2197')
  await expect(page.getByTestId('probe3-values')).toContainText('(0, 1, 1)')
  await capture(page, info, '01-helix')
  await page.getByRole('button', { name: '在探针处放种' }).click()
  await expect(gl(page)).toHaveAttribute('data-lines', /^[1-9]/)
  await expect(page.getByText(/种子 1 ·.*域边界/)).toBeVisible()
  await choose(page.getByLabel('切片平面'), 'z')
  await ready(page)
  await page.getByLabel('切片位置').fill('0.5')
  await page.getByLabel('切片位置').press('Tab')
  await ready(page)
  await page.getByRole('button', { name: '点击放置三维种子' }).click()
  await gl(page).click()
  await expect(page.getByTestId('probe3-origin')).toHaveText('射线与切片交点')
  await expect(page.getByLabel('三维探针 z')).toHaveValue('0.5')
  await expect(page.getByTestId('probe3-parts')).toContainText('法向 +z 分量 1')
  await expect(page.getByRole('button', { name: '移除三维种子 2' })).toBeVisible()
  await page.getByRole('button', { name: '结束三维放种' }).click()
  await choose(page.getByLabel('切片分布'), 'densityB')
  await expect(page.getByTestId('density-summary')).toContainText('条流线')
  await expect(page.getByText('切片投影流线', { exact: true })).toBeVisible()
  await choose(page.getByLabel('箭长模式'), 'unit')
  await choose(page.getByLabel('主题'), 'paper')
  await capture(page, info, '02-streamlines-and-slice')
  await capture(page, info, '03-projected-streamlines', '.slice-figure')
  await capture(page, info, '07-probe-and-seeds', '.volume-panel')
  const saved = await scene(page)
  expect(saved.flow.referencePixels).toBeGreaterThan(100)
  expect(saved.flow.referencePixels).toBeLessThan(512)
  expect(saved.volume.seeds).toHaveLength(2)
  expect(saved.volume.slice).toEqual({ axis: 'z', mode: 'densityB', value: 0.5 })
  await page.getByRole('button', { name: '移除三维种子 1' }).click()
  await page.getByRole('button', { name: '清空三维种子' }).click()
  await expect(gl(page)).toHaveAttribute('data-lines', '0')
  await importText(page, JSON.stringify(saved))
  await ready(page)
  await expect(gl(page)).toHaveAttribute('data-lines', /^[1-9]/)
  expect((await scene(page)).volume).toEqual(saved.volume)
  await preset(page, '三维点源')
  await choose(page.getByLabel('切片平面'), 'y')
  await ready(page)
  await choose(page.getByLabel('切片分布'), 'densityA')
  await expect(page.getByTestId('density-summary')).toContainText('支箭头')
  await capture(page, info, '04-source-density', '.slice-figure')
  await exact(page, [0, 0, 0])
  const probe = page.locator('.volume-panel .probe')
  await expect(probe).toContainText(/除零.*P.*定义 r/)
  expect((await probe.innerText()).match(/除零/g)).toHaveLength(1)
  await page.getByRole('button', { name: '打开二维切片视图' }).click()
  await expect(gl(page)).toBeHidden()
  await page.getByLabel('二维切片画布').click()
  await expect(page.getByTestId('probe3-origin')).toHaveText('二维切片位置')
  expect(problems).toEqual([])
})

test('从格点拾取放种，4K PNG 与当前旋转相机技术线图的独立投影核验', async ({ page }, info) => {
  test.setTimeout(90000)
  await page.goto('/?lang=zh#workbench')
  await preset(page, '三维螺旋场')
  await expect(gl(page)).toHaveAttribute('data-instances', '2197')
  await gl(page).scrollIntoViewIfNeeded()
  await choose(page.getByLabel('箭长模式'), 'true')
  const initial = await scene(page)
  await gl(page).scrollIntoViewIfNeeded()
  const rect = (await gl(page).boundingBox())!
  await page.mouse.move(rect.x + rect.width * 0.45, rect.y + rect.height * 0.5)
  await page.mouse.down()
  await page.mouse.move(rect.x + rect.width * 0.57, rect.y + rect.height * 0.53, { steps: 8 })
  await page.mouse.up()
  const saved = await scene(page)
  expect(Math.hypot(...saved.orbit.eye.map((v:number,i:number)=>v-initial.orbit.eye[i]))).toBeGreaterThan(0.05)
  await page.getByRole('button', { name: '在探针处放种' }).click()
  await expect(gl(page)).toHaveAttribute('data-lines', /^[1-9]/)

  await openStudio(page, 'SVG')
  await expect(page.getByAltText('SVG 实际导出效果')).toBeVisible()
  const svg = await bytes(await download(page, '导出 SVG')),
    png = await bytes(await download(page, '导出 PNG'))
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([3840, 2160])
  expect(png.byteLength).toBeGreaterThan(100000)
  expect(svg.toString()).not.toMatch(/<image|data:image|foreignObject/i)
  const result = await page.evaluate(
    ({ source, orbit }) => {
      const doc = new DOMParser().parseFromString(source, 'image/svg+xml'),
        view = doc.querySelector('svg svg')!
      const w = Number(view.getAttribute('width')),
        h = Number(view.getAttribute('height'))
      const minus = (a: number[], b: number[]) => a.map((v, i) => v - b[i])
      const dot = (a: number[], b: number[]) => a.reduce((s, t, i) => s + t * b[i], 0)
      const norm = (a: number[]) => a.map((v) => v / Math.hypot(...a))
      const cross = (a: number[], b: number[]) => [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
      ]
      const back = norm(minus(orbit.eye, orbit.target)),
        right = norm(cross([0, 0, 1], back)),
        up = cross(back, right)
      function project(p: number[]) {
        const d = minus(p, orbit.eye),
          f = h / 2 / Math.tan((38 * Math.PI) / 360) / -dot(d, back)
        return [w / 2 + f * dot(d, right), h / 2 - f * dot(d, up)]
      }
      let maxError = 0,
        arrows = 0
      const picks: number[][] = []
      for (const path of view.querySelectorAll('path[data-index]')) {
        const index = Number(path.getAttribute('data-index'))
        if (index < 0) continue
        const p = [index % 13, Math.floor(index / 13) % 13, Math.floor(index / 169)].map((v) => -2 + v / 3)
        const field = [-p[1], p[0], 1],
          a = p.map((v,i) => v / 2 - field[i] * (0.82 / 6 / 6)),
          b = p.map((v,i) => v / 2 + field[i] * (0.82 / 6 / 6))
        const coords = (path.getAttribute('d')!.match(/[-+]?\d*\.?\d+(?:e[-+]?\d+)?/gi) ?? []).map(Number)
        const A = project(a),
          B = project(b)
        maxError = Math.max(
          maxError,
          Math.hypot(A[0] - coords[0], A[1] - coords[1]),
          Math.hypot(B[0] - coords[2], B[1] - coords[3]),
        )
        arrows++
        if (Math.hypot(B[0] - A[0], B[1] - A[1]) > 12)
          picks.push([(A[0] * 0.55 + B[0] * 0.45) / w, (A[1] * 0.55 + B[1] * 0.45) / h])
      }
      return {
        maxError,
        arrows,
        picks: picks.reverse().slice(0, 12),
        streamlines: view.querySelectorAll('[data-kind=streamline]').length,
        axis: view.querySelectorAll('[data-kind=axis]').length,
      }
    },
    { source: svg.toString(), orbit: saved.orbit },
  )
  expect(result.axis).toBe(3)
  expect(result.streamlines).toBeGreaterThan(20)
  expect(result.arrows).toBe(2197)
  expect(result.maxError).toBeLessThanOrEqual(2)
  console.log(
    'V1B_PROJECTION',
    JSON.stringify({ engine: info.project.name, endpoints: 2 * result.arrows, maxError: result.maxError }),
  )
  await page.getByRole('button', { name: '点击放置三维种子' }).click()
  await gl(page).scrollIntoViewIfNeeded()
  for (const [x, y] of result.picks) {
    await gl(page).click({ position: { x: x * rect.width, y: y * rect.height } })
    if ((await page.getByTestId('probe3-origin').textContent())?.startsWith('命中箭头')) break
  }
  await expect(page.getByTestId('probe3-origin')).toContainText('命中箭头采样格点')
  const id = Number((await page.getByTestId('probe3-origin').textContent())!.split('#')[1])
  for (const [i, k] of [...'xyz'].entries())
    expect(Number(await page.getByLabel('三维探针 ' + k).inputValue())).toBeCloseTo(
      -2 + (Math.floor(id / 13 ** i) % 13) / 3,
      9,
    )
  await expect(page.getByRole('button', { name: '移除三维种子 2' })).toBeVisible()
  for (const [filename, content] of [
    ['05-camera-4k.png', png],
    ['06-projection.svg', svg],
  ] as const) {
    const path = await pathFor(info, filename)
    if (path) await writeFile(path, content)
  }
})

test('锁定维度与损坏 R 保留同一三维图、探针与可下载的有效场景', async ({ page }) => {
  await page.goto('/?lang=zh#workbench')
  await preset(page, '三维螺旋场')
  await expect(gl(page)).toHaveAttribute('data-instances', '2197')
  const revision = await gl(page).getAttribute('data-drawn-revision')
  const r = await openSource(page, 'R')
  await r.fill('1+')
  await expect(page.getByText('当前草稿待修复')).toBeVisible()
  await expect(gl(page)).toHaveAttribute('data-drawn-revision', revision!)
  await expect(page.getByTestId('probe3-values')).toContainText('(0, 1, 1)')
  expect((await scene(page)).document.R.text).toBe('1')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await ready(page)
  await choose(page.getByLabel('维度', { exact: true }), '2d')
  await expect(page.getByText(/锁定二维时请清空 R/)).toBeVisible()
  await expect(r).toHaveText('1')
  await choose(page.getByLabel('维度', { exact: true }), '3d')
  await ready(page)
  await r.fill('z')
  await expect(page.getByTestId('probe3-values')).toContainText('(0, 1, 0)')
})

test('WebGL 上下文丢失可恢复，保留镜头、草稿、参数和种子', async ({ page }) => {
  await page.goto('/?lang=zh#workbench')
  await preset(page, '三维螺旋场')
  await expect(gl(page)).toHaveAttribute('data-instances', '2197')
  await page.getByRole('button', { name: '在探针处放种' }).click()
  await ready(page)
  const original = await scene(page)
  await gl(page).evaluate((el) => {
    const g = (el as HTMLCanvasElement).getContext('webgl2')!
    const ext = g.getExtension('WEBGL_lose_context')
    if (!ext) throw Error('浏览器缺少上下文丢失测试扩展')
    ext.loseContext()
  })
  await expect(page.getByText(/WebGL 上下文已丢失/)).toBeVisible()
  await expect(page.getByText(/WebGL 上下文已丢失/)).toHaveCount(0, { timeout: 10000 })
  expect(
    await gl(page).evaluate((el) => !(el as HTMLCanvasElement).getContext('webgl2')!.isContextLost()),
  ).toBe(true)
  await expect(gl(page)).toHaveAttribute('data-lines', /^[1-9]/)
  expect(await scene(page)).toEqual(original)
})

test('WebGL 初始化失败时二维切片保留第三分量', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = new Proxy(HTMLCanvasElement.prototype.getContext, {
      apply(fn, self, args) {
        return args[0] === 'webgl2' ? null : Reflect.apply(fn, self, args)
      },
    })
  })
  await page.goto('/?lang=zh#workbench')
  await preset(page, '三维螺旋场')
  await expect(page.getByText(/WebGL 2 初始化失败/)).toBeVisible()
  await page.getByRole('button', { name: '打开二维切片视图' }).click()
  await ready(page)
  await expect(page.getByLabel('二维切片画布')).toBeVisible()
  await exact(page, [1, 0, 0])
  await expect(page.getByTestId('probe3-parts')).toContainText('法向 +z 分量 1')
})
