// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { openSource } from '../fixtures/equations'
import { test, expect, type Page, type TestInfo } from '@playwright/test'
import { mkdir, writeFile, appendFile } from 'node:fs/promises'
import { join } from 'node:path'
import { choose } from '../fixtures/choose'
import { bytes, download, preset, trackWorkers } from '../fixtures/mvpb-browser'

test.use({ viewport: { width: 1440, height: 900 } })
const dir = process.env.V7B_EVIDENCE
async function shot(p: Page, i: TestInfo, name: string) {
  if (!dir) return
  await mkdir(join(dir, i.project.name), { recursive: true })
  await p.evaluate(async () => {
    await document.fonts.ready
    await Promise.all(
      [...document.querySelectorAll('.tactical-menu,.menu-rail')].flatMap((n) =>
        n.getAnimations().map((a) => a.finished.catch(() => undefined)),
      ),
    )
  })
  expect(
    await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]),
  ).toEqual([1440, 900])
  await p.screenshot({ path: join(dir, i.project.name, name + '.png'), fullPage: true })
}
async function log(i: TestInfo, name: string, data: unknown) {
  if (!dir) return
  await mkdir(join(dir, 'verification'), { recursive: true })
  await appendFile(join(dir, 'verification', name), i.project.name + ' ' + JSON.stringify(data) + '\n')
}
const theme = (p: Page) => p.getByRole('combobox', { name: '主题', exact: true })
const presets = (p: Page) => p.getByRole('combobox', { name: '经典场预设', exact: true })
async function motion(p: Page, i: TestInfo, selector: string, axis: 'm41' | 'm42', act: () => Promise<void>) {
  await p.evaluate(
    ({ selector, axis }) => {
      const el = document.querySelector<HTMLElement>(selector)!,
        frames: number[][] = [],
        start = performance.now()
      delete document.documentElement.dataset.motion
      function frame(t: number) {
        frames.push([+(t - start).toFixed(2), new DOMMatrix(getComputedStyle(el).transform)[axis]])
        if (t - start < 720) requestAnimationFrame(frame)
        else document.documentElement.dataset.motion = JSON.stringify(frames)
      }
      requestAnimationFrame(frame)
    },
    { selector, axis },
  )
  await act()
  await p.waitForFunction(() => !!document.documentElement.dataset.motion)
  const frames = JSON.parse((await p.locator('html').getAttribute('data-motion'))!) as number[][]
  expect(new Set(frames.map((f) => f[1])).size).toBeGreaterThan(2)
  await log(i, 'motion.log', { selector, axis, frames })
}
test('图标、键盘滑轨、专注覆盖与主题选区', async ({ page }, i) => {
  await trackWorkers(page)
  await page.goto('/?lang=zh#workbench')
  await page.getByText('已完成采样', { exact: true }).waitFor()
  await choose(theme(page), 'default')
  const c = page.locator('.plot canvas').first(),
    menu = page.getByRole('listbox')
  await expect(page.locator('.instrument-mark polygon')).toHaveCount(2)
  await presets(page).press('Enter')
  await expect(menu.getByRole('group')).toHaveCount(4)
  await presets(page).press('Home')
  await motion(page, i, '.menu-rail', 'm42', () => presets(page).press('ArrowDown'))
  await shot(page, i, '01-tactical-select-and-icon')
  await presets(page).press('Escape')
  await expect(presets(page)).toBeFocused()
  const editor = await openSource(page, 'P')
  await editor.focus()
  // Editing opens at the end of the active row. Home scrolls the page on macOS.
  await editor.press('Shift+ArrowLeft')
  expect(await editor.evaluate((e) => getComputedStyle(e, '::selection').backgroundColor)).toContain(
    '246, 200, 0',
  )
  await expect(page.locator('.cm-focused .cm-selectionBackground')).toHaveCSS(
    'background-color',
    'rgba(246, 200, 0, 0.34)',
  )
  await shot(page, i, '02-machined-inputs-and-selection')
  const box = await c.boundingBox(),
    n = await page.locator('html').getAttribute('data-sent')
  await c.evaluate((el) => {
    document.documentElement.dataset.resizes = '0'
    let init = false
    new ResizeObserver(() => {
      if (init)
        document.documentElement.dataset.resizes = String(
          Number(document.documentElement.dataset.resizes) + 1,
        )
      init = true
    }).observe(el)
  })
  await motion(page, i, '.rail-edge', 'm41', () => page.getByRole('button', { name: '进入专注输入' }).click())
  expect((await page.locator('.columns').boundingBox())!.width).toBeGreaterThan(540)
  expect(await c.boundingBox()).toEqual(box)
  await shot(page, i, '03-rail-focus-overlay-mode')
  const coordinate = page.getByRole('combobox', { name: '坐标系', exact: true })
  await coordinate.press('Space')
  await coordinate.press('Escape')
  await expect(menu).toHaveCount(0)
  await expect(page.locator('.workspace')).toHaveAttribute('data-rail-mode', 'focus')
  await motion(page, i, '.rail-edge', 'm41', () => coordinate.press('Escape'))
  expect(await c.boundingBox()).toEqual(box)
  expect(await page.locator('html').getAttribute('data-sent')).toBe(n)
  expect(await page.locator('html').getAttribute('data-resizes')).toBe('0')
  await log(i, 'motion.log', { workerDelta: 0, canvasResizeDelta: 0 })
  await page.getByRole('button', { name: '收起控制栏' }).click()
  await page.getByRole('button', { name: '展开控制栏' }).click()
  await choose(theme(page), 'dark')
  await presets(page).click()
  await presets(page).press('ArrowDown')
  await shot(page, i, '05-dark-theme-preset-dropdown')
  await presets(page).press('Escape')
  await choose(theme(page), 'paper')
  expect(
    await page
      .locator('.instrument-mark polygon')
      .evaluateAll((nodes) => nodes.map((n) => getComputedStyle(n).fill)),
  ).toEqual(['rgb(23, 23, 23)', 'rgb(104, 104, 104)'])
  await theme(page).click()
  expect(await page.locator('.menu-rail').evaluate((e) => getComputedStyle(e).transitionDuration)).toBe('0s')
  const arrow=await theme(page).evaluate(el=>{const s=getComputedStyle(el,'::after');return [s.position,s.display,s.opacity]})
  expect(arrow).toEqual(['static','block','1'])
  await shot(page, i, '06-paper-theme-monochrome-icon')
  await theme(page).press('Tab')
  await expect(menu).toHaveCount(0)
})
import { measureHeat } from '../fixtures/heat-contrast'
test('电偶极子热图叠绘、端点及后台通道', async ({ page }, i) => {
  await page.addInitScript(() => {
    const registered = new WeakSet<Worker>()
    Worker.prototype.postMessage = new Proxy(Worker.prototype.postMessage, {
      apply(fn, worker: Worker, args) {
        const m = args[0],
          d = document.documentElement.dataset
        if (m.axes && m.id !== undefined) d.geometry = String(Number(d.geometry ?? 0) + 1)
        if (!registered.has(worker)) {
          registered.add(worker)
          worker.addEventListener('message', (e) => {
            const reply = e.data
            if (reply.kind === 'layers') d.patches = String(Number(d.patches ?? 0) + 1)
            const lines = reply.update?.flow?.lines ?? reply.batch?.flow?.lines
            if (lines?.length) {
              const ends = [lines[0], lines[lines.length - 1]].map((l) => [l.points[0], l.points.at(-1)])
              d.endpointSignature = JSON.stringify(ends)
              d.lineResults = String(Number(d.lineResults ?? 0) + 1)
            }
          })
        }
        return Reflect.apply(fn, worker, args)
      },
    })
  })
  await page.goto('/?lang=zh#workbench')
  await preset(page, '电偶极子（三维截面）')
  await choose(theme(page), 'dark')
  await page.getByRole('radio', { name: '流线', exact: true }).check()
  await choose(page.getByLabel('流线配色'), 'viridis')
  const hud = page.locator('.hud-sampling [role=status]'),
    c = page.locator('.plot canvas').first()
  await expect(hud).toHaveAttribute('data-stage', 'refined')
  const snap = () =>
    page
      .locator('html')
      .evaluate((e) => [e.dataset.geometry, e.dataset.lineResults, e.dataset.endpointSignature])
  const before = await snap(),
    n = Number(await c.getAttribute('data-lines'))
  expect(n).toBeGreaterThan(5)
  expect(before[2]).toBeTruthy()
  await c.evaluate((el) => {
    document.documentElement.dataset.flicker = '0'
    const n = el.dataset.lines
    new MutationObserver(() => {
      if (el.dataset.lines !== n) document.documentElement.dataset.flicker = '1'
    }).observe(el, { attributes: true, attributeFilter: ['data-lines'] })
  })
  const bg = page.getByLabel('背景标量'),
    patch = () => page.locator('html').evaluate((e) => Number(e.dataset.patches ?? 0))
  async function layer(action: () => Promise<unknown>) {
    const k = await patch()
    await action()
    await expect.poll(patch).toBeGreaterThan(k)
    await page.getByText('已完成采样', { exact: true }).waitFor()
  }
  await layer(() => choose(bg, 'magnitude'))
  await expect(c).toHaveAttribute('data-background', 'magnitude')
  await layer(() => page.getByLabel('热力图', { exact: true }).uncheck())
  await layer(() => page.getByLabel('热力图', { exact: true }).check())
  await layer(() => page.getByLabel('等高线', { exact: true }).uncheck())
  await layer(() => page.getByLabel('等高线', { exact: true }).check())
  await layer(() => page.getByLabel('等高线级数').fill('11'))
  await expect(c).toHaveAttribute('aria-description', /高对比叠绘/)
  await shot(page, i, '04-dipole-magnitude-heatmap-streamlines')

  const xml = (await bytes(await download(page, '导出 SVG'))).toString()
  expect(xml).not.toMatch(/<image\b|data:image|foreignObject/i)
  if (dir) await writeFile(join(dir, 'verification', i.project.name + '-dipole.svg'), xml)
  expect(xml).toContain('data-kind="streamline-fade"')
  expect(xml).toContain('data-kind="streamline-halo-fade"')
  const stats = await c.evaluate(measureHeat, xml)
  expect(stats.pixels).toBeGreaterThan(100)
  expect(stats.median).toBeGreaterThan(3)
  expect(stats.halos).toBe(n)
  expect(stats.lines).toBe(n)
  expect(stats.contourHalos).toBeGreaterThan(0)
  expect(stats.allWhite).toBe(true)
  for (const source of ['divergence', 'curl', 'none']) await layer(() => choose(bg, source))
  expect(await snap()).toEqual(before)
  expect(await page.locator('html').getAttribute('data-flicker')).toBe('0')
  await log(i, 'layers.log', {
    endpoints: JSON.parse(before[2]!),
    geometryDelta: 0,
    lineResultDelta: 0,
    flicker: 0,
    patches: await patch(),
    ...stats,
  })
})
test('精化票据等待中切换标量，两个回包各自保留另一图层', async ({ page }) => {
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = new Proxy(post, {
      apply(fn, w, args) {
        const msg = args[0],
          root = document.documentElement
        if (msg.control === 'resume') {
          root.dataset.heldTicket = String(msg.ticket)
          window.addEventListener('test-release-refine', () => Reflect.apply(fn, w, args), { once: true })
          return
        }
        if (msg.kind === 'layers') root.dataset.layerOn = String(msg.id)
        return Reflect.apply(fn, w, args)
      },
    })
  })
  await page.goto('/?lang=zh#workbench')
  await preset(page, '电偶极子（三维截面）')
  await page.getByRole('radio', { name: '流线', exact: true }).check()
  const hud = page.locator('.hud-sampling [role=status]'),
    c = page.locator('.plot canvas').first()
  await expect(hud).toHaveAttribute('data-stage', 'preview')
  const id = await hud.getAttribute('data-sample-id')
  await expect(page.locator('html')).toHaveAttribute('data-held-ticket', /\d+/)
  await choose(page.getByLabel('背景标量'), 'magnitude')
  await expect(c).toHaveAttribute('data-background', 'magnitude')
  await expect(page.locator('html')).toHaveAttribute('data-layer-on', id!)
  await page.evaluate(() => window.dispatchEvent(new Event('test-release-refine')))
  await expect(hud).toHaveAttribute('data-stage', 'refined')
  await expect(hud).toHaveAttribute('data-sample-id', id!)
  await expect(c).toHaveAttribute('data-background', 'magnitude')
})
