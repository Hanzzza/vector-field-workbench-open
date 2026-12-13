// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { appendFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { preset, trackWorkers } from '../fixtures/mvpb-browser'

const dir = process.env.V8_EVIDENCE
const trigger = (p: Page) => p.getByRole('combobox', { name: '主题', exact: true })
const option = (p: Page, theme: string) => p.locator('[role=option][data-value="' + theme + '"]')
const idle = (p: Page) => p.locator('html[data-theme-wave]').waitFor({ state: 'detached' })
const sent = (p: Page) => p.evaluate(() => Number(document.documentElement.dataset.sent ?? 0))
const outcome = async (i: TestInfo, name: string, data: object) => {
  const line = JSON.stringify({ engine: i.project.name, name: 'theme-wave-' + name, ...data })
  console.log('V8_WAVE ' + line)
  if (dir) {
    await mkdir(join(dir, 'verification'), { recursive: true })
    await appendFile(join(dir, 'verification', 'motion.log'), line + '\n')
  }
}

interface WaveObservation {
  origin: number[]
  menuAtCapture: boolean
  frameAtStart: number
  syncDraws: number
  readyMs: number
  elapsed: number
  duration: number
  tracks: number
  activeMs: number
  samples: number[]
  jsCallbacks: number
  jsMs: number
  interruptions: number
}
declare global {
  interface Window {
    waveRuns: WaveObservation[]
    freezeWave?: number
    waveHeld?: Animation[]
  }
}

async function open(p: Page, width = 1440) {
  const errors: string[] = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  await p.setViewportSize({ width, height: 900 })
  await trackWorkers(p)
  await p.addInitScript(() => {
    const start = document.startViewTransition?.bind(document)
    window.waveRuns = []
    if (!start) return
    const frame = window.requestAnimationFrame.bind(window)
    let running: WaveObservation | undefined
    // The measurement loop uses the unwrapped scheduler, so it never counts itself.
    window.requestAnimationFrame = (fn) =>
      frame((time) => {
        if (!running) return fn(time)
        const log = running
        const at = performance.now()
        fn(time)
        log.jsCallbacks++
        log.jsMs += performance.now() - at
      })
    const draws = () =>
      Number(
        document.querySelector<HTMLCanvasElement>('canvas[aria-label="三维轨道视图"],.plot canvas')?.dataset
          .frame ?? 0,
      )
    document.startViewTransition = (options) => {
      const box = document.querySelector('[role=combobox][aria-label="主题"]')!.getBoundingClientRect()
      const log: WaveObservation = {
        origin: [box.x + box.width / 2, box.y + box.height / 2],
        menuAtCapture: !!document.querySelector('[role=listbox]'),
        frameAtStart: draws(),
        syncDraws: 0,
        readyMs: 0,
        elapsed: 0,
        duration: 0,
        tracks: 0,
        activeMs: 0,
        samples: [],
        jsCallbacks: 0,
        jsMs: 0,
        interruptions: 0,
      }
      window.waveRuns.push(log)
      const t0 = performance.now()
      const vt = start(options)
      const skip = vt.skipTransition.bind(vt)
      vt.skipTransition = () => {
        log.interruptions++
        skip()
      }
      void vt.updateCallbackDone.then(() => {
        log.syncDraws = draws() - log.frameAtStart
      })
      void vt.ready
        .then(() => {
          log.readyMs = performance.now() - t0
          // Read animations only after the application's ready-handler has installed all tracks.
          queueMicrotask(() => {
            const tracks = document
              .getAnimations()
              .filter((a) => (a.effect as KeyframeEffect)?.pseudoElement?.includes('::view-transition-'))
            log.tracks = tracks.length
            if (!tracks.length) return
            log.duration = Number(tracks[0].effect!.getTiming().duration)
            if (window.freezeWave) {
              for (const a of tracks) {
                a.pause()
                a.currentTime = window.freezeWave
              }
              window.waveHeld = tracks
              return
            }
            running = log
            const tick = (time: number) => {
              if (running !== log) return
              log.samples.push(time)
              log.activeMs = Number(tracks[0].currentTime)
              frame(tick)
            }
            frame(tick)
          })
        })
        .catch(() => {})
      void vt.finished.then(() => {
        if (running === log) running = undefined
        log.elapsed = performance.now() - t0
      })
      return vt
    }
  })
  await p.goto('/?lang=zh#workbench')
  await p.getByText('已完成采样', { exact: true }).waitFor()
  await expect(p.locator('main')).toHaveAttribute('data-theme', 'dark')
  // Start the light → dark transition tests explicitly in daylight.
  const quiet = await p.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await select(p, 'default')
  await clean(p, 'default')
  await p.emulateMedia({ reducedMotion: quiet ? 'reduce' : 'no-preference' })
  await p.evaluate(() => document.fonts.ready)
  return errors
}

async function select(p: Page, theme: string) {
  await trigger(p).click()
  await option(p, theme).click()
}
async function clean(p: Page, theme: string) {
  await idle(p)
  await expect(p.locator('main')).toHaveAttribute('data-theme', theme)
  await expect(trigger(p)).toHaveAttribute('aria-expanded', 'false')
  await expect(p.locator('.vf-wave-crest,[role=listbox],html[data-theme-wave]')).toHaveCount(0)
  expect(
    await p.evaluate(() => {
      const box = document.querySelector('[role=combobox][aria-label="主题"]')!.getBoundingClientRect()
      return [
        document
          .getAnimations()
          .filter((a) => (a.effect as KeyframeEffect)?.pseudoElement?.includes('view-transition')).length,
        document.documentElement.style.clipPath,
        document
          .elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
          ?.closest('[role=combobox]')
          ?.getAttribute('aria-label'),
      ]
    }),
  ).toEqual([0, '', '主题'])
}

const span = (arr: number[]) => Math.max(...arr) - Math.min(...arr)
async function measure(p: Page, theme: string) {
  await select(p, theme)
  await clean(p, theme)
  const row = await p.evaluate(() => window.waveRuns.at(-1)!)
  expect(row.menuAtCapture).toBe(false)
  expect(row.syncDraws).toBeGreaterThan(0)
  expect(row.tracks).toBe(3)
  expect(row.duration).toBe(500)
  expect(row.interruptions).toBe(0)
  expect(row.samples.length).toBeGreaterThan(22)
  const frames = row.samples
  const gaps = frames
    .slice(1)
    .map((t, k) => t - frames[k])
    .sort((a, b) => a - b)
  const pct = (n: number) => +gaps[Math.ceil(gaps.length * n) - 1].toFixed(2)
  const fps = +((1000 * gaps.length) / span(frames)).toFixed(2)
  return { ...row, fps, p50: pct(0.5), p95: pct(0.95), max: pct(1) }
}

// Compare real browser pixels against the same scene immediately before and after
// the reveal. This catches an old bitmap, a missing WebGL draw or a hidden crest.
async function capture(p: Page, info: TestInfo, theme: string, file: string, ms: number) {
  const before = await p.screenshot()
  await p.evaluate((t) => {
    window.freezeWave = t
  }, ms)
  await select(p, theme)
  await p.waitForFunction(() => window.waveHeld?.length === 3)
  const view = await p.evaluate(async () => {
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)
    const root = document.documentElement
    const clip = getComputedStyle(root, '::view-transition-new(root)').clipPath
    const vertices = Array.from(clip.matchAll(/(-?[\d.]+)px\s+(-?[\d.]+)px/g), (m) => [+m[1], +m[2]])
    const box = document
      .querySelector('canvas[aria-label="三维轨道视图"],.plot canvas')!
      .getBoundingClientRect()
    return {
      vertices,
      box: [box.left, box.top, box.right, box.bottom],
      origin: window.waveRuns.at(-1)!.origin,
    }
  })
  const during = await p.screenshot()
  if (dir) {
    await mkdir(join(dir, info.project.name), { recursive: true })
    await writeFile(join(dir, info.project.name, file + '.png'), during)
  }
  await p.evaluate(() => {
    for (const a of window.waveHeld!) a.play()
    delete window.waveHeld
    delete window.freezeWave
  })
  await clean(p, theme)
  const after = await p.screenshot()
  expect(view.vertices.length).toBe(96)
  const stats = await p.evaluate(
    async ({ view, images, accent }) => {
      const pixels = await Promise.all(
        images.map(async (raw) => {
          const image = new Image()
          image.src = 'data:image/png;base64,' + raw
          await image.decode()
          const canvas = document.createElement('canvas')
          canvas.width = image.width
          canvas.height = image.height
          const ctx = canvas.getContext('2d')!
          ctx.drawImage(image, 0, 0)
          return ctx.getImageData(0, 0, image.width, image.height)
        }),
      )
      const [old, mid, next] = pixels
      const [x0, y0, x1, y1] = view.box,
        [ox, oy] = view.origin
      const index = (x: number, y: number) => 4 * (Math.floor(y) * mid.width + Math.floor(x))
      const match = (a: ImageData, b: ImageData, k: number) =>
        [0, 1, 2].every((j) => Math.abs(a.data[k + j] - b.data[k + j]) <= 4)
      let hits = 0,
        tested = 0
      const radii: number[] = [],
        observed: number[] = [],
        distances: number[] = []
      const sides = [
        { total: 0, agree: 0, ink: 0 },
        { total: 0, agree: 0, ink: 0 },
      ]
      for (const [i, [ax, ay]] of view.vertices.entries()) {
        const [bx, by] = view.vertices[(i + 1) % view.vertices.length]
        for (let n = 0; n < 8; n++) {
          const x = ax + ((bx - ax) * n) / 8,
            y = ay + ((by - ay) * n) / 8
          if (x < x0 + 18 || x > x1 - 18 || y < y0 + 18 || y > y1 - 18) continue
          const r = Math.hypot(x - ox, y - oy),
            dx = (x - ox) / r,
            dy = (y - oy) / r
          radii.push(r)
          tested++
          // Sample in both directions from the actual CSS edge, in device pixels at DPR 1.
          const offsets: number[] = []
          for (let t = -5; t <= 5; t += 0.25) {
            const k = index(x + dx * t, y + dy * t)
            if (accent.every((v, j) => Math.abs(mid.data[k + j] - v) < 37)) offsets.push(t)
          }
          if (offsets.length) {
            hits++
            const d = (offsets[0] + offsets.at(-1)!) / 2
            observed.push(r + d)
            distances.push(Math.abs(d))
          }
          for (const [i, sign] of [1, -1].entries()) {
            for (let t = 13; t < 420; t += 3) {
              const u = x + sign * t * dx,
                v = y + sign * t * dy
              if (u < x0 + 10 || u >= x1 - 10 || v < y0 + 10 || v >= y1 - 10) continue
              const k = index(u, v),
                ref = i === 0 ? old : next
              if (match(old, next, k)) continue
              sides[i].total++
              if (match(mid, ref, k)) sides[i].agree++
              if (Math.max(...mid.data.subarray(k, k + 3)) - Math.min(...mid.data.subarray(k, k + 3)) > 44)
                sides[i].ink++
            }
          }
        }
      }
      const spread = (arr: number[]) => +(Math.max(...arr) - Math.min(...arr)).toFixed(2)
      distances.sort((a, b) => a - b)
      return {
        size: [mid.width, mid.height],
        tested,
        hits,
        cssSpan: spread(radii),
        observedSpan: spread(observed),
        offset95: distances[Math.ceil(distances.length * 0.95) - 1],
        sides,
      }
    },
    {
      view,
      images: [before, during, after].map((v) => v.toString('base64')),
      accent: theme === 'dark' ? [34, 167, 240] : [246, 200, 0],
    },
  )
  return { file, ms, ...stats }
}

// As in the orbit benchmarks, don't run a continuous screencast over
// the rAF probe. Keep the failure trace and the separate pixel captures.
const timedWave = test.extend({
  trace: { mode: 'retain-on-failure', screenshots: false },
})
for (const dim of [2, 3]) {
  timedWave(dim + 'D 主题波在新旧画布间连续推进，浪尖贴合并且不发采样请求', async ({ page: p }, i) => {
    const errors = await open(p)
    const theme = dim === 2 ? 'dark' : 'default'
    const old = dim === 2 ? 'default' : 'dark'
    const file = dim === 2 ? '24-theme-wave-to-dark' : '25-theme-wave-to-light'
    if (dim === 3) {
      await preset(p, '三维螺旋场')
      await expect(p.getByLabel('三维轨道视图')).toHaveAttribute('data-instances', '2197')
      await p.emulateMedia({ reducedMotion: 'reduce' })
      await select(p, old)
      await clean(p, old)
      await p.emulateMedia({ reducedMotion: 'no-preference' })
    }
    await p.waitForTimeout(250)
    const initial = await sent(p)
    const timing = await measure(p, theme)
    // Seek a separate transition, keeping screenshot I/O out of the timing run.
    await p.emulateMedia({ reducedMotion: 'reduce' })
    await select(p, old)
    await clean(p, old)
    await p.emulateMedia({ reducedMotion: 'no-preference' })
    await p.waitForTimeout(240)
    const shot = await capture(p, i, theme, file, dim === 2 ? 150 : 136)
    const workerDelta = (await sent(p)) - initial
    await outcome(i, dim + 'd', { ...timing, shot, workerDelta, errors })
    expect(errors).toEqual([])
    expect(workerDelta).toBe(0)
    expect(timing.fps).toBeGreaterThan(53)
    expect(timing.p95).toBeLessThan(28)
    expect(shot.tested).toBeGreaterThan(120)
    expect(shot.hits / shot.tested).toBeGreaterThan(0.95)
    expect(shot.observedSpan).toBeGreaterThan(60)
    expect(Math.abs(shot.observedSpan - shot.cssSpan)).toBeLessThan(3)
    expect(shot.offset95).toBeLessThanOrEqual(1)
    for (const side of shot.sides) {
      expect(side.total).toBeGreaterThan(3000)
      expect(side.agree / side.total).toBeGreaterThan(0.99)
      expect(side.ink).toBeGreaterThan(60)
    }
  })
}

test('a second press follows the live trigger when the toolbar shifts during a theme change', async ({
  page: p,
}) => {
  const errors = await open(p)
  await select(p, 'dark')
  await p.waitForFunction(() => window.waveRuns.at(-1)!.activeMs >= 55)
  // Simulate toolbar space being reclaimed before the transition finishes.
  const point = await trigger(p).evaluate((button) => {
    button.style.translate = '-165px'
    const box = button.getBoundingClientRect()
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 }
  })
  await p.mouse.click(point.x, point.y)
  await expect(trigger(p)).toBeFocused()
  await expect(option(p, 'default')).toBeVisible()
  await p.keyboard.press('Escape')
  await trigger(p).evaluate((button) => button.style.removeProperty('translate'))
  await clean(p, 'dark')
  expect(errors).toEqual([])
})

test('紧凑视口中真实指针三连切，打断前两次并恢复焦点与命中', async ({ page: p }, i) => {
  const errors = await open(p, 1024)
  const initial = await sent(p)
  await select(p, 'dark')
  for (const theme of ['paper', 'default']) {
    await p.waitForFunction(() => window.waveRuns.at(-1)!.activeMs >= 75)
    await expect(p.locator('.vf-wave-crest')).toHaveCount(1)
    const box = (await trigger(p).boundingBox())!
    // A locator auto-waits until root hit testing resumes, masking dropped presses.
    await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await expect(trigger(p)).toBeFocused()
    await expect(option(p, theme)).toBeVisible()
    await option(p, theme).click()
  }
  await clean(p, 'default')
  const runs = await p.evaluate(() => window.waveRuns)
  const workerDelta = (await sent(p)) - initial
  const timings = runs.map(({ activeMs, interruptions, tracks, menuAtCapture }) => ({
    activeMs,
    interruptions,
    tracks,
    menuAtCapture,
  }))
  await outcome(i, 'rapid', { timings, workerDelta, errors, final: 'default' })
  expect(runs.map((r) => r.interruptions)).toEqual([1, 1, 0])
  expect(runs.every((r) => r.tracks === 3 && !r.menuAtCapture)).toBe(true)
  expect(runs.slice(0, 2).every((r) => r.activeMs < 400)).toBe(true)
  expect(errors).toEqual([])
  expect(workerDelta).toBe(0)
})

test('减少动态效果、无原生过渡与重复选中直接生效，零过渡层', async ({ page: p }, i) => {
  await p.emulateMedia({ reducedMotion: 'reduce' })
  const errors = await open(p)
  const initial = await sent(p)
  await p.evaluate(() => {
    const observer = new MutationObserver((rows) => {
      if (
        rows.some(
          (r) =>
            r.attributeName === 'data-theme-wave' ||
            Array.from(r.addedNodes).some((n) => n instanceof Element && n.matches('.vf-wave-crest')),
        )
      )
        console.error('瞬时路径意外创建了动效层')
    })
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributeFilter: ['data-theme-wave'],
    })
  })
  await select(p, 'dark')
  await clean(p, 'dark')
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await select(p, 'dark')
  await clean(p, 'dark')
  await p.evaluate(
    () =>
      Object.defineProperty(document, 'startViewTransition', { value: undefined, configurable: true }) &&
      true,
  )
  await select(p, 'paper')
  await clean(p, 'paper')
  const transitions = await p.evaluate(() => window.waveRuns.length)
  const workerDelta = (await sent(p)) - initial
  await outcome(i, 'quiet', { transitions, workerDelta, errors })
  expect(transitions).toBe(0)
  expect(errors).toEqual([])
  expect(workerDelta).toBe(0)
})

test('缓存换色复用同一帧几何，切回原配色仍可回放', async ({ page: p }, i) => {
  const errors = await open(p)
  await preset(p, '呼吸源汇')
  await p.locator('.rail-tabs button').nth(1).click()
  await p.getByRole('radio', { name: '变密度', exact: true }).check()
  await p.getByText('已完成采样', { exact: true }).waitFor()
  await p.getByRole('button', { name: '播放', exact: true }).click()
  const cache = p.getByRole('button', { name: '清除帧缓存' })
  await expect(cache).toContainText('已缓存 240 帧', { timeout: 15000 })
  await p.getByRole('button', { name: '暂停', exact: true }).click()
  const c = p.locator('.plot canvas').first()
  const time = await c.getAttribute('data-field-time')
  const initial = await sent(p)
  const palette = () =>
    c.evaluate((el: HTMLCanvasElement) => {
      const ctx = el.getContext('2d')!,
        { width, height } = el
      const data = ctx.getImageData(0, 0, width, height).data
      let dark = 0,
        light = 0,
        ink = 0
      for (let k = 0; k < data.length; k += 16) {
        if (data[k] < 30 && data[k + 2] < 35) dark++
        if (data[k] > 230 && data[k + 2] > 230) light++
        if (Math.max(data[k], data[k + 1], data[k + 2]) - Math.min(data[k], data[k + 1], data[k + 2]) > 55)
          ink++
      }
      return { dark, light, ink }
    })
  const before = await palette()
  await select(p, 'dark')
  await clean(p, 'dark')
  await expect(cache).toContainText('已缓存 240 帧')
  await expect(c).toHaveAttribute('data-field-time', time!)
  const changed = await palette()
  expect(changed.dark).toBeGreaterThan(changed.light * 3)
  expect(changed.ink).toBeGreaterThan(100)
  await p.getByLabel('时间轴 t').press('End')
  await expect(c).toHaveAttribute('data-field-time', '10')
  await select(p, 'default')
  await clean(p, 'default')
  await expect(cache).toContainText('已缓存 240 帧')
  const restored = await palette()
  expect(restored.light).toBeGreaterThan(restored.dark * 3)
  expect(restored.ink).toBeGreaterThan(100)
  const workerDelta = (await sent(p)) - initial
  await outcome(i, 'cache', { before, changed, restored, workerDelta, errors, framesRetained: 240 })
  expect(errors).toEqual([])
  expect(workerDelta).toBe(0)
})
