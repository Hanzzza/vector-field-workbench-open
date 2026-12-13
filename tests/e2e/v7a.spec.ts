// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { openStudio } from '../fixtures/mvpb-browser'
import { openSource } from '../fixtures/equations'
import { choose } from '../fixtures/choose'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { build } from 'vite'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { preset, download, bytes } from '../fixtures/mvpb-browser'

test.use({ viewport: { width: 1440, height: 900 }, trace: 'off' })
const radio = (p: Page, name: string) => p.getByRole('radio', { name, exact: true })
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const time = (p: Page) => p.getByRole('slider', { name: '时间轴 t' })
const cache = (p: Page) => button(p, '清除帧缓存')
const hud = (p: Page) => p.locator('.hud-sampling [role=status]')
async function shot(p: Page, info: TestInfo, name: string) {
  const root = process.env.V7A_EVIDENCE
  if (!root) return
  const dir = join(root, info.project.name)
  await mkdir(dir, { recursive: true })
  expect(
    await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]),
  ).toEqual([1440, 900])
  await p.screenshot({ path: join(dir, name + '.png'), fullPage: true })
}
async function track(p: Page) {
  await p.addInitScript(() => {
    const state = ((window as any).tasks = {
      sent: 0,
      live: 0,
      loads: 0,
      ended: 0,
      start: 0,
      end: 0,
      lines: [] as number[],
      url: '',
      spec: null,
    })
    const native = Worker
    window.Worker = new Proxy(native, {
      construct(target, args) {
        const w = Reflect.construct(target, args) as Worker
        const pool = String(args[0]).includes('sequence.worker')
        if (pool) {
          if (!state.live) {
            state.start = performance.now()
            state.loads = 0
            state.lines = []
          }
          state.url = String(args[0])
          state.live++
          w.addEventListener('message', ({ data }) => {
            if (data.kind === 'frame') {
              const f = data.frame
              state.lines[data.index] =
                f.batch.refinement?.segments ??
                (f.batch.density3 ? f.batch.density3.samples.length / 8 : (f.arrows?.length ?? 0) / 5)
            }
          })
          const stop = w.terminate.bind(w)
          w.terminate = () => {
            state.live--
            state.ended++
            state.end = performance.now()
            stop()
          }
        }
        w.postMessage = new Proxy(w.postMessage, {
          apply(fn, self, params) {
            state.sent++
            if (pool && params[0].kind === 'init') {
              state.spec = params[0].spec
              state.loads++
            }
            return Reflect.apply(fn, self, params)
          },
        })
        return w
      },
    })
  })
}
const messages = (p: Page) => p.evaluate(() => (window as any).tasks.sent as number)
async function show(p: Page) {
  await p.getByRole('navigation', { name: '控制栏分区' }).getByRole('button', { name: /^显示$/ }).click()
}
async function play(p: Page) {
  await button(p, '播放').click()
  await expect(cache(p)).toBeVisible({ timeout: 90000 })
}
async function stop(p: Page) {
  await button(p, '暂停').click()
}
test('四种完整几何序列：同输入 60 帧串并行对比、跨帧标尺、播放与拖动零请求', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(360000)
  await track(page)
  await page.goto('/?lang=zh#workbench')
  const fixture = await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      lib: { entry: 'tests/fixtures/sequence-benchmark.ts', formats: ['iife'], name: 'bench' },
    },
  })
  const result = Array.isArray(fixture) ? fixture[0] : fixture
  if (!('output' in result)) throw Error('未生成计时用模块')
  await page.addScriptTag({ content: result.output.find((c) => c.type === 'chunk')!.code })
  for (const [dim, name, mode] of [
    [2, '呼吸源汇', '变密度'],
    [2, '行波涡旋', '流线'],
    [3, '含时扭转场', '变密度'],
    [3, '含时扭转场', '全局流线'],
  ] as const) {
    await preset(page, name)
    await show(page)
    await radio(page, mode).check()
    await page.locator('.time-window input[name=max]').fill('5')
    await button(page, '应用时段').click()
    await choose(page.getByLabel('播放帧率'), '12')
    await expect(hud(page)).toHaveText('已完成采样', { timeout: 20000 })
    await button(page, '播放').click()
    const modal = page.getByRole('dialog', { name: '时变序列预计算' })
    await expect(modal).toBeVisible()
    if (dim === 2 && mode === '流线') {
      await page.waitForFunction(() => {
        const v = Number(document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow'))
        return v >= 10 && v < 60
      })
      await shot(page, info, '01-prerender-progress-modal')
    }
    await expect(cache(page)).toContainText('已缓存 60 帧', { timeout: 90000 })
    await expect(modal).toHaveCount(0)
    await expect
      .poll(async () => Number(await hud(page).getAttribute('data-field-time')))
      .toBeGreaterThan(0.17)
    if (dim === 2 && mode === '流线') await shot(page, info, '02-2d-streamlines-cached-playback')
    if (dim === 3 && mode === '变密度') await shot(page, info, '03-3d-density-cached-playback')
    await stop(page)
    if (mode.includes('流线')) {
      await expect(hud(page)).toHaveAttribute('data-stage', 'refined')
      expect(Number(await hud(page).getAttribute('data-lines'))).toBeGreaterThan(5)
    }
    const before = await messages(page),
      scale = dim === 2 ? await page.locator('.plot canvas').first().getAttribute('data-color-max') : null
    await choose(page.getByLabel('播放倍速'), '2')
    await button(page, '播放').click()
    await page.waitForTimeout(270)
    await stop(page)
    await time(page).press('End')
    await expect(hud(page)).toHaveAttribute('data-field-time', '5')
    await time(page).press('Home')
    await expect(hud(page)).toHaveAttribute('data-field-time', '0')
    if (dim === 2)
      await expect(page.locator('.plot canvas').first()).toHaveAttribute('data-color-max', scale!)
    const frames = await time(page).evaluate(async (el) => {
      const slider = el as HTMLInputElement,
        set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      let last = 0
      const dt: number[] = [],
        hits: number[] = [],
        input: number[] = []
      for (let i = 0; i <= 60; i++) {
        const now = await new Promise<number>(requestAnimationFrame)
        if (last) dt.push(now - last)
        last = now
        if (i > 0)
          hits.push(
            Number(document.querySelector('.hud-sampling [role=status]')?.getAttribute('data-field-time')),
          )
        const begin = performance.now()
        set.call(slider, String((5 * (i % 60)) / 59))
        slider.dispatchEvent(new Event('input', { bubbles: true }))
        input.push(performance.now() - begin)
      }
      dt.sort((a, b) => a - b)
      input.sort((a, b) => a - b)
      return {
        inputP95: input[57],
        fps: (1000 * dt.length) / dt.reduce((a, b) => a + b, 0),
        p50: dt[29],
        p95: dt[56],
        distinct: new Set(hits).size,
      }
    })
    expect(frames.distinct).toBeGreaterThan(52)
    const requests = (await messages(page)) - before
    expect(requests).toBe(0)
    const stats = await page.evaluate(() => {
      const s = (window as any).tasks
      return { ms: s.end - s.start, threads: s.loads, live: s.live, lines: s.lines }
    })
    expect(stats.live).toBe(0)
    expect(stats.threads).toBeGreaterThan(1)
    const serial = (await page.evaluate(() => {
      const w = window as any
      return w.bench.serial(w.tasks.url, w.tasks.spec)
    })) as { ms: number; bytes: number; lines: number[] }
    expect(serial.lines).toEqual(stats.lines)
    console.log(
      'V7A_BENCH',
      JSON.stringify({
        engine: info.project.name,
        version: browser.version(),
        dim,
        mode,
        threads: stats.threads,
        parallel: stats.ms,
        serial: serial.ms,
        speedup: serial.ms / stats.ms,
        bytes: serial.bytes,
        ...frames,
        requests,
        minGeometry: Math.min(...stats.lines),
        maxGeometry: Math.max(...stats.lines),
      }),
    )
    await cache(page).click()
    await expect(cache(page)).toHaveCount(0)
  }
})
test('取消、Esc、重新计算、探针与导出时刻一致、公式/参数/视窗失效及离线', async ({ page, context }, info) => {
  test.setTimeout(90000)
  await track(page)
  await page.goto('/?lang=zh#workbench')
  await expect(page.getByText('离线就绪', { exact: true })).toBeVisible()
  await context.setOffline(true)
  await page.reload()
  await preset(page, '呼吸源汇')
  await radio(page, '流线').check()
  await show(page)
  await choose(page.getByLabel('播放帧率'), '12')
  for (const esc of [false, true]) {
    await button(page, '播放').click()
    await expect(page.getByRole('dialog')).toBeVisible()
    if (esc) await page.keyboard.press('Escape')
    else await button(page, '取消').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(await page.evaluate(() => (window as any).tasks.live)).toBe(0)
    await expect(time(page)).toHaveValue('0')
  }
  await play(page)
  await stop(page)
  await time(page).press('End')
  const t = Number(await hud(page).getAttribute('data-field-time'))
  expect(t).toBe(10)
  const readout = await page.getByTestId('probe-values').getAttribute('title')
  expect(readout).toContain(String(Math.cos(t) - 1))

  const svg = (await bytes(await download(page, '导出 SVG'))).toString()
  expect(svg).toContain('data-field-time="10"')
  expect(svg).not.toMatch(/<image\b|data:image/i)
  const target = page.locator('.plot canvas').first()
  const size = await target.evaluate((c) => [
    (c as HTMLCanvasElement).clientWidth,
    (c as HTMLCanvasElement).clientHeight,
  ])
  await openStudio(page, 'PNG', false)
  await page.getByRole('button', { name: '锁定宽高比' }).click()
  await page.getByLabel('输出宽度', { exact: true }).fill(String(size[0]))
  await page.getByLabel('输出高度', { exact: true }).fill(String(size[1]))
  const raster = await bytes(await download(page, '导出 PNG'))
  const difference = await target.evaluate(async (el, data) => {
    const canvas = el as HTMLCanvasElement,
      image = new Image()
    image.src = 'data:image/png;base64,' + data
    await image.decode()
    const w = canvas.width,
      h = canvas.height,
      ref = document.createElement('canvas')
    ref.width = w
    ref.height = h
    const ctx = ref.getContext('2d')!
    ctx.drawImage(image, 0, 0, w, h)
    const crop = [32, 100, w - 64, h - 140] as const,
      a = ctx.getImageData(...crop).data,
      b = canvas.getContext('2d')!.getImageData(...crop).data
    let sum = 0
    for (let n = 0; n < a.length; n++) sum += Math.abs(a[n] - b[n])
    return sum / a.length
  }, raster.toString('base64'))
  expect(difference).toBeLessThan(1.5)
  const evidence =
    process.env.V7A_EVIDENCE && join(process.env.V7A_EVIDENCE, 'verification', info.project.name)
  if (evidence) {
    await mkdir(evidence, { recursive: true })
    await writeFile(join(evidence, 'cached-2d.svg'), svg)
  }
  await button(page, '放大视图').click()
  await expect(cache(page)).toHaveCount(0)
  await (await openSource(page)).fill('a*cos(t)*x-0.5*y')
  await play(page)
  await stop(page)
  await page.getByLabel('a 滑块').press('ArrowRight')
  await expect(cache(page)).toHaveCount(0)
  await play(page)
  await (await openSource(page)).fill('x+')
  await expect(cache(page)).toHaveCount(0)
  await expect(hud(page)).toContainText('待修复')
  await preset(page, '含时扭转场')
  await radio(page, '变密度').check()
  await play(page)
  await stop(page)
  await time(page).press('End')

  const projected = (await bytes(await download(page, '导出 SVG'))).toString()
  expect(projected).toContain('data-field-time="10"')
  expect(projected).not.toMatch(/<image\b|data:image/i)
  if (evidence) await writeFile(join(evidence, 'cached-3d.svg'), projected)
  const posts = await messages(page)
  await button(page, 'XY').click()
  await expect(button(page, 'XY')).toHaveAttribute('aria-pressed','true')
  await expect(cache(page)).toBeVisible()
  expect(await messages(page)).toBe(posts)
})

test('轻模式无需帧池，12 帧/秒与区间变更按场景生效', async ({ page }) => {
  test.setTimeout(45000)
  await track(page)
  await page.goto('/?lang=zh#workbench')
  for (const name of ['行波涡旋', '含时扭转场']) {
    await preset(page, name)
    for (const mode of ['箭头网格', '流动粒子']) {
      await radio(page, mode).check()
      await button(page, '播放').click()
      await expect(button(page, '暂停')).toBeVisible()
      await stop(page)
      expect(await page.evaluate(() => (window as any).tasks.loads)).toBe(0)
    }
  }
  await radio(page, '变密度').check()
  await choose(page.getByLabel('播放帧率'), '12')
  await play(page)
  await stop(page)
  await expect(cache(page)).toContainText('120 帧')
  await time(page).press('End')
  await expect(hud(page)).toHaveAttribute('data-field-time', '10')
  await page.locator('.time-window input[name=max]').fill('4')
  await button(page, '应用时段').click()
  await expect(cache(page)).toHaveCount(0)
  await play(page)
  await stop(page)
  await time(page).press('End')
  await expect(hud(page)).toHaveAttribute('data-field-time', '4')
  await choose(page.getByLabel('播放帧率'), '30')
  await expect(cache(page)).toHaveCount(0)
})
