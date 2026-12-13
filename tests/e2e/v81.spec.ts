// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { preset, bytes, download } from '../fixtures/mvpb-browser'
import { choose } from '../fixtures/choose'

const root = process.env.V81_EVIDENCE
test.use({ deviceScaleFactor: 2, viewport: { width: 1440, height: 900 } })
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const ready = (p: Page) => expect(p.getByText('已完成采样', { exact: true })).toBeVisible({ timeout: 15000 })
async function shot(p: Page, i: TestInfo, key: string) {
  if (!root) return
  const dir = join(root, i.project.name)
  await mkdir(dir, { recursive: true })
  await p.screenshot({ path: join(dir, key + '.png'), scale: 'device' })
}
async function record(i: TestInfo, key: string, values: object) {
  const json = JSON.stringify(values)
  console.log('V81', i.project.name, key, json)
  if (root) {
    const dir = join(root, 'verification')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, i.project.name + '-' + key + '.json'), json)
  }
}
for (const [name, mode, key] of [
  ['行波涡旋', '流线', '01-wave'],
  ['呼吸源汇', '变密度', '02-breath'],
  ['含时扭转场', '全局流线', '03-volume'],
  ['含时扭转场', '变密度', '04-volume-density'],
] as const)
  test(name + mode + ' · 原生双倍分辨率、几何序列和实际播放时钟', async ({ page: p }, i) => {
    test.setTimeout(85000)
    const errors: string[] = []
    p.on('pageerror', (e) => errors.push(e.message))
    await p.addInitScript(() => {
      const s = ((window as any).perf81 = { bytes: 0, bitmaps: 0, count: 0, start: 0, end: 0, sent: 0 })
      window.Worker = new Proxy(Worker, {
        construct(t, args) {
          const w = Reflect.construct(t, args) as Worker
          const pool = String(args[0]).includes('sequence.worker')
          if (pool) {
            s.start ||= performance.now()
            w.addEventListener('message', ({ data: d }) => {
              if (d.frame) {
                s.bytes += d.frame.bytes
                s.count++
                s.end = performance.now()
                if (d.frame.image) s.bitmaps++
              }
            })
          }
          w.postMessage = new Proxy(w.postMessage, {
            apply(fn, self, a) {
              s.sent++
              return Reflect.apply(fn, self, a)
            },
          })
          return w
        },
      })
    })
    await p.goto('/?lang=zh#workbench')
    await preset(p, name)
    await p.locator('.rail-tabs button').nth(1).click()
    await p.getByRole('radio', { name: mode, exact: true }).check()
    await ready(p)
    await expect(p.getByLabel('播放帧率')).toContainText('24 帧/秒')
    await button(p, '播放').click()
    await expect(button(p, '清除帧缓存')).toContainText('已缓存 240 帧', { timeout: 52000 })
    await p.waitForTimeout(240)
    const result = await p.evaluate(async () => {
      const c = document.querySelector<HTMLCanvasElement>('canvas[data-field-time][data-frame]')!
      const s = (window as any).perf81
      const calls = s.sent
      const times: number[] = [],
        ms: number[] = [],
        states = new Set<string>()
      const until = performance.now() + 2100
      while (performance.now() < until) {
        times.push(await new Promise<number>((r) => requestAnimationFrame(r)))
        const state = c.dataset.fieldTime!
        if (!states.has(state)) {
          ms.push(+c.dataset.paintMs!)
          states.add(state)
        }
      }
      const dt = times.at(-1)! - times[0]
      ms.sort((a, b) => a - b)
      return {
        precompute: s.end - s.start,
        bytes: s.bytes,
        count: s.count,
        bitmaps: s.bitmaps,
        w: c.width,
        h: c.height,
        css: [c.clientWidth, c.clientHeight],
        dpr: devicePixelRatio,
        hz: ((times.length - 1) * 1000) / dt,
        fps: ((ms.length - 1) * 1000) / dt,
        frames: ms.length,
        ms50: ms[ms.length >> 1],
        ms95: ms[Math.floor(ms.length * 0.95)],
        workerDelta: s.sent - calls,
      }
    })
    await record(i, key, result)
    await shot(p, i, key)
    await button(p, '暂停').click()
    await p.getByLabel('时间轴 t').press('End')
    await expect(p.locator('.hud-sampling [role=status]')).toHaveAttribute('data-field-time', '10')
    expect(result.count).toBe(240)
    expect(result.bytes).toBeLessThanOrEqual(320 * 1024 ** 2)
    expect(result.bitmaps).toBe(0)
    expect(result.workerDelta).toBe(0)
    expect(result.dpr).toBe(2)
    if (name !== '含时扭转场') {
      expect(Math.abs(result.w - result.css[0] * 2)).toBeLessThanOrEqual(1)
      expect(Math.abs(result.h - result.css[1] * 2)).toBeLessThanOrEqual(1)
    }
    expect(result.fps).toBeGreaterThan(20)
    expect(errors).toEqual([])
  })

test('简洁中文导航、双量尺和三维投影刻度在两种视口下无交叠', async ({ page: p }, i) => {
  test.setTimeout(80000)
  await p.goto('/?lang=zh#workbench')
  await ready(p)
  await expect(p.locator('.rail-tabs button')).toHaveText(['表达式', '显示', '分析'])
  await expect(p.locator('.columns')).not.toContainText(
    /P95|P5\b|EQUATIONS|VISUALIZATION|ANALYSIS|Min–Max|viridis|预算上限|序列统一标尺|INPUT FOCUS|CARTESIAN/,
  )
  await choose(p.getByLabel('主题', { exact: true }), 'default')
  await shot(p, i, '05-light')
  for (const volume of [false, true]) {
    await preset(p, volume ? '三维螺旋场' : '电偶极子（三维截面）')
    await choose(p.getByLabel('主题', { exact: true }), volume ? 'default' : 'dark')
    await p.locator('.rail-tabs button').nth(1).click()
    await p.getByRole('radio', { name: volume ? '全局流线' : '变密度', exact: true }).check()
    if (!volume) await choose(p.getByLabel('背景标量'), 'divergence')
    await ready(p)
    for (const width of [1440, 1024]) {
      await p.setViewportSize({ width, height: 900 })
      await p.locator('.rail-tabs button').nth(1).click()
      await p.waitForTimeout(800)
      await ready(p)
      const key = (volume ? '07-projection-' : '06-dual-') + width
      await shot(p, i, key)

      const xml = (await bytes(await download(p, '导出 SVG'))).toString()
      expect(xml).not.toMatch(/<image\b|data:image|foreignObject|NaN|Infinity/)
      const measured = await p.evaluate((xml) => {
        const d = new DOMParser().parseFromString(xml, 'image/svg+xml')
        const svg = document.importNode(d.documentElement, true) as unknown as SVGSVGElement
        svg.style.cssText = 'visibility:hidden;position:fixed;top:0;left:0;pointer-events:none'
        document.body.append(svg)
        try {
          const bounds = svg.getBoundingClientRect()
          const all = [...svg.querySelectorAll('text')]
          const ticks = all.filter((t) => t.dataset.kind === 'tick')
          let overlaps = 0,
            outside = 0
          for (const tick of ticks) {
            const a = tick.getBoundingClientRect()
            if (
              a.left < bounds.left ||
              a.right > bounds.right ||
              a.top < bounds.top ||
              a.bottom > bounds.bottom
            )
              outside++
            for (const t of all)
              if (t !== tick) {
                const b = t.getBoundingClientRect()
                if (b.left < a.right && b.right > a.left && b.top < a.bottom && b.bottom > a.top) overlaps++
              }
          }
          return { labels: ticks.map((t) => t.textContent), overlaps, outside }
        } finally {
          svg.remove()
        }
      }, xml)
      await record(i, key, measured)
      expect(measured.labels.length).toBeGreaterThanOrEqual(volume ? 3 : 6)
      if (!volume) expect(measured.labels).toContain('0')
      expect(measured.outside).toBe(0)
      expect(measured.overlaps).toBe(0)
    }
  }
})
test('两种视口下逐项核对八种模式的画布刻度', async ({ page: p }, i) => {
  test.setTimeout(75000)
  await p.addInitScript(() => {
    const proto = CanvasRenderingContext2D.prototype
    const original = proto.fillText
    const seen = new WeakMap<HTMLCanvasElement, { text: string; left: number; right: number }[]>()
    ;(window as any).ticks81 = seen
    const fill = proto.fillRect,
      clear = proto.clearRect
    proto.clearRect = function (...a) {
      seen.delete(this.canvas)
      return clear.apply(this, a)
    }
    proto.fillRect = function (...a) {
      if (a[2] >= this.canvas.width) seen.delete(this.canvas)
      return fill.apply(this, a)
    }
    proto.fillText = function (...a) {
      const [text, x, y] = a
      if (this.textAlign === 'center' && [23, 47, 49].includes(y) && Number.isFinite(Number(text))) {
        const half = this.measureText(text).width / 2
        const list = seen.get(this.canvas) ?? []
        list.push({ text, left: x - half, right: x + half })
        seen.set(this.canvas, list)
      }
      return original.apply(this, a)
    }
  })
  await p.goto('/?lang=zh#workbench')
  const measurements = []
  for (const three of [false, true]) {
    await preset(p, three ? '三维螺旋场' : '电偶极子（三维截面）')
    for (const width of [1440, 1024]) {
      await p.setViewportSize({ width, height: 900 })
      await p.locator('.rail-tabs button').nth(1).click()
      for (const name of ['箭头网格', '变密度', three ? '全局流线' : '流线', '流动粒子']) {
        await p.getByRole('radio', { name, exact: true }).check()
        await ready(p)
        if (name === '流动粒子') await choose(p.getByLabel('粒子配色'), 'viridis')
        await p.waitForTimeout(270)
        const box = await p
          .locator(three ? '.volume-overlay' : '.plot canvas')
          .first()
          .evaluate((c) => {
            const labels: { text: string; left: number; right: number }[] =
              (window as any).ticks81.get(c) ?? []
            return {
              labels: labels.map((l) => l.text),
              inside: labels.every((l) => l.left >= 0 && l.right <= c.clientWidth),
              separate: labels.every((l, j) => !j || l.left > labels[j - 1].right),
            }
          })
        measurements.push({ width, three, name, ...box })
        expect(box.labels.length, JSON.stringify(measurements.at(-1))).toBeGreaterThanOrEqual(3)
        expect(box.inside && box.separate).toBe(true)
      }
    }
  }
  await record(i, 'ticks', measurements)
})
