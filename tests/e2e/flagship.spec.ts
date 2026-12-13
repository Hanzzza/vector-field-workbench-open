// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { expect, test, type Page } from '@playwright/test'
import { bytes, download, importText, preset, trackWorkers } from '../fixtures/mvpb-browser'
import { serializeScene } from '../../src/scene/exchange'
import { volumePresets } from '../../src/scene/presets'
import { choose } from '../fixtures/choose'

test.use({ viewport: { width: 1440, height: 900 } })
const key = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const mode = (p: Page, name: string) => p.getByRole('radio', { name, exact: true }).check()
const field = (p: Page) => p.locator('.plot canvas[data-distribution]')
const ready = (p: Page) => p.locator('[data-stage=refined]').waitFor({ timeout: 15000 })
const zoom = async (p: Page, delta: number, x = 895, y = 420) => {
  const surface = field(p)
  const bounds = await surface.getAttribute('data-visible-bounds')
  await p.mouse.move(x, y)
  await p.mouse.wheel(0, delta)
  await expect(surface).not.toHaveAttribute('data-visible-bounds', bounds!)
}
const open = async (p: Page, name: string) => {
  await p.goto('/?lang=zh#workbench')
  await preset(p, name)
}

test('the discovery cue and top navigation traverse one document, including reduced motion', async ({
  page: p,
}) => {
  await p.goto('/')
  await key(p, 'Skip intro').click()
  const cue = p.locator('.film-scroll')
  await expect(cue).toBeInViewport()
  const move = async (selector: string) => {
    return p.locator(selector).evaluate(async (a) => {
      const target = document.querySelector(a.getAttribute('href')!)!
      const top = scrollY
      const destination = Math.min(
        document.documentElement.scrollHeight - innerHeight,
        top + target.getBoundingClientRect().top,
      )
      const start = performance.now()
      const ys = new Set<number>()
      ;(a as HTMLElement).click()
      while (performance.now() - start < 1800) {
        await new Promise(requestAnimationFrame)
        if (Math.abs(scrollY - destination) < 2) break
        if (scrollY > top + 1) ys.add(scrollY)
      }
      return { intermediate: ys.size, delta: Math.abs(scrollY - destination), distance: scrollY - top }
    })
  }
  for (const selector of ['.film-scroll', 'a[href="#examples"]']) {
    const result = await move(selector)
    expect(result.delta).toBeLessThan(2)
    expect(result.distance).toBeGreaterThan(300)
    expect(result.intermediate).toBeGreaterThan(2)
  }
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await p.evaluate(() => window.scrollTo(0, 0))
  const snap = await move('a[href="#examples"]')
  expect(snap.intermediate).toBe(0)
  expect(snap.delta).toBeLessThan(2)
})

test('the English export action fits on a narrow desktop with its formats visible', async ({ page: p }) => {
  await p.setViewportSize({ width: 1024, height: 900 })
  await p.goto('/?lang=en#workbench')
  const action = p.locator('aside .open-studio')
  await action.scrollIntoViewIfNeeded()
  await expect(action).toContainText('Export studio')
  await p.evaluate(() => document.fonts.ready)
  const bounds = await action.evaluate((el) => {
    const title = el.querySelector('span')!.getBoundingClientRect()
    const list = el.querySelector('small')!
    const hint = list.getBoundingClientRect()
    return {
      aligned: title.left === hint.left && title.bottom <= hint.top,
      fits:
        list.scrollWidth <= list.clientWidth &&
        hint.height <= parseFloat(getComputedStyle(list).lineHeight) + 1,
    }
  })
  expect(bounds).toEqual({ aligned: true, fits: true })
  await action.click()
  await expect(p.getByRole('dialog', { name: 'Export studio' })).toBeVisible()
})

test('measurements survive JSON and sharing without a resample and can be removed again', async ({
  page: p,
}) => {
  await trackWorkers(p)
  await open(p, '旋转场')
  await mode(p, '流线')
  await ready(p)
  const sent = await p.locator('html').getAttribute('data-sent')
  const path = p.getByLabel('曲线积分', { exact: true })
  const roots = p.getByLabel('平衡点分析', { exact: true })
  const save = async () => {
    if (!(await key(p, '导出 JSON').isVisible())) await p.locator('.scene-actions summary').click()
    return (await bytes(await download(p, '导出 JSON'))).toString()
  }
  const restored = async () => {
    await expect(p.getByLabel('x(s)', { exact: true })).toHaveValue('2 cos(s)')
    await expect(p.locator('.root-readout button')).toContainText('线性化中心')
    expect(Number(await p.getByTestId('integrals').getAttribute('data-circulation'))).toBeCloseTo(-4 * Math.PI, 9)
  }
  await path.check()
  await roots.check()
  await choose(p.getByLabel('积分路径'), { label: '参数曲线' })
  await p.getByLabel('x(s)', { exact: true }).fill('2 cos(s)')
  await key(p, '反向').click()
  await restored()
  const text = await save()
  expect(JSON.parse(text)).toMatchObject({
    measure: { kind: 'custom', x: '2 cos(s)', reverse: true },
    equilibria: true,
  })
  await p.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }),
  )
  await key(p, '复制分享链接').click()
  const href = await p.getByLabel('场景分享链接', { exact: true }).inputValue()
  await p.keyboard.press('Escape')
  await expect(p.locator('html')).toHaveAttribute('data-sent', sent!)
  await path.uncheck()
  await roots.uncheck()
  await importText(p, text)
  await restored()
  await ready(p)
  await path.uncheck()
  await roots.uncheck()
  const removed = JSON.parse(await save())
  expect(removed).not.toHaveProperty('measure')
  expect(removed).not.toHaveProperty('equilibria')
  await p.goto(href)
  await restored()
})

test('one export studio, slash help, an editable contour and signed measurements in the live plot and SVG', async ({
  page: p,
}) => {
  await trackWorkers(p)
  await open(p, '旋转场')
  await mode(p, '流线')
  await ready(p)
  await field(p).focus()
  await p.keyboard.press('/')
  await expect(p.locator('#shortcuts')).toBeVisible()
  await p.keyboard.press('?')
  await expect(p.locator('#shortcuts')).toBeHidden()
  const sent = await p.locator('html').getAttribute('data-sent')
  await expect(p.locator('aside .open-studio')).toHaveCount(1)
  await expect(p.locator('summary', { hasText: /导出图像|图像导出/ })).toHaveCount(0)
  await p.getByLabel('曲线积分', { exact: true }).check()
  await p.getByLabel('平衡点分析', { exact: true }).check()
  const reading = p.getByTestId('integrals')
  const measured = async (name = 'circulation') => Number(await reading.getAttribute('data-' + name))
  await expect(p.locator('.root-readout button')).toContainText('线性化中心')
  expect(await measured()).toBeCloseTo(2 * Math.PI, 9)
  await p.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }),
  )
  await key(p, '复制完整精度积分数据').click()
  const row = await reading.locator('textarea').inputValue()
  expect(row.split('\n')[1].split('\t').map(Number)).toEqual([
    0,
    Number(await reading.getAttribute('data-length')),
    await measured(),
    0,
  ])
  await reading.locator('textarea').press('Escape')
  await expect(reading.locator('textarea')).toHaveCount(0)
  expect(await measured('flux')).toBeCloseTo(0, 10)
  const box = (await p.locator('[data-handle=b]').boundingBox())!
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2
  await p.mouse.move(x, y)
  await p.mouse.down()
  await p.mouse.move(x + 90, y, { steps: 8 })
  await p.mouse.up()
  expect(await measured()).toBeGreaterThan(11)
  await choose(p.getByLabel('积分路径'), { label: '矩形' })
  await key(p, '在图上绘制').click()
  const rect = p.locator('.measure-draw')
  const clip = (await rect.boundingBox())!
  const cx = clip.x + clip.width / 2,
    cy = clip.y + clip.height / 2
  // The plot margins depend on the current legend. Use the live
  // world bounds to draw a 2 by 1 box and measure circulation 4.
  const [, [y0, y1]] = JSON.parse((await field(p).getAttribute('data-visible-bounds'))!)
  const unit = clip.height / (y1 - y0)
  await p.mouse.move(cx - unit, cy - unit / 2)
  await p.mouse.down()
  await p.mouse.move(cx + unit, cy + unit / 2, { steps: 8 })
  await p.mouse.up()
  await expect(rect).toHaveCount(0)
  expect(Math.abs((await measured()) - 4)).toBeLessThan(0.06)
  expect(await measured('flux')).toBeCloseTo(0, 9)
  await key(p, '在图上绘制').click()
  await p.keyboard.press('Escape')
  await expect(rect).toHaveCount(0)
  await choose(p.getByLabel('积分路径'), { label: '参数曲线' })
  const expr = p.getByLabel('x(s)', { exact: true })
  await expr.fill('1')
  await expr.press('/')
  await expr.press('s')
  await expect(p.locator('#shortcuts')).toBeHidden()
  await expect(p.locator('.measure-card [role=alert]')).toBeVisible()
  await expect(reading).toHaveCount(0)
  await expr.fill('2 cos(s)')
  await key(p, '反向').click()
  expect(await measured()).toBeCloseTo(-4 * Math.PI, 9)
  expect(await measured('flux')).toBeCloseTo(0, 10)
  await expect(p.locator('html')).toHaveAttribute('data-sent', sent!)
  const svg = (await bytes(await download(p, '导出 SVG'))).toString()
  expect(svg).toContain('data-kind="measurement"')
  expect(svg).not.toMatch(/<image\b|foreignObject|data:image/)
  console.log(
    'V09_INTEGRAL',
    JSON.stringify({ circulation: await measured(), flux: await measured('flux'), svg: svg.length }),
  )
})

test('a 9.1% travelling wave retains thousands of vortices, 60 fps controls and vector layers', async ({
  page: p,
}) => {
  test.setTimeout(90000)
  await trackWorkers(p)
  await open(p, '行波涡旋')
  await mode(p, '流线')
  await ready(p)
  const canvas = field(p)
  for (let i = 0; i < 3; i++) {
    await zoom(p, 400)
    await p.waitForTimeout(320)
  }
  await expect.poll(async () => Number(await canvas.getAttribute('data-lines'))).toBeGreaterThan(5000)
  const tile = Number(await canvas.getAttribute('data-tile'))
  expect(tile).toBeGreaterThanOrEqual(8)
  const rate = p.getByLabel('播放帧率')
  await rate.click()
  expect(await p.getByRole('option').allTextContents()).toEqual([
    '12 帧/秒',
    '24 帧/秒',
    '30 帧/秒',
    '60 帧/秒',
  ])
  await p.getByRole('option', { name: '60 帧/秒' }).click()
  await key(p, '播放').click()
  await expect(p.locator('.sequence-badge')).toContainText('600', { timeout: 60000 })
  await expect(p.locator('.transport-key [data-glyph=pause]')).toHaveCount(1)
  const playback = await canvas.evaluate(async (e) => {
    const times = new Set<number>(),
      start = performance.now(),
      html = document.documentElement.dataset
    const sent = Number(html.sent)
    let min = Infinity,
      frames = 0
    while (performance.now() - start < 1100) {
      await new Promise(requestAnimationFrame)
      times.add(Number(e.dataset.fieldTime))
      min = Math.min(Number(e.dataset.lines), min)
      frames++
    }
    return {
      effective: times.size,
      seconds: (performance.now() - start) / 1000,
      frames,
      min,
      sent: Number(html.sent) - sent,
    }
  })
  console.log('V09_PLAYBACK', JSON.stringify({ tile, ...playback }))
  expect(playback.min).toBeGreaterThan(5000)
  expect(playback.effective).toBeGreaterThan(10)
  expect(playback.sent).toBe(0)
  await key(p, '暂停').click()
  await choose(p.getByLabel('背景标量'), 'curl')
  await p.getByLabel('热力图', { exact: true }).check()
  await p.getByLabel('等高线', { exact: true }).check()
  await expect(canvas).toHaveAttribute('data-scalar-grid', '81x81')
  const svg = (await bytes(await download(p, '导出 SVG'))).toString()
  for (const layer of ['streamlines', 'heat', 'contours'])
    expect(svg).toContain('data-kind="periodic-' + layer + '"')
  expect(svg).not.toMatch(/<image\b|data:image|foreignObject/)
})

test('saddle pan reuses refined streamlines and the 1775% optical overlay never clears at a handoff', async ({
  page: p,
}) => {
  test.setTimeout(50000)
  await open(p, '鞍点')
  await mode(p, '流线')
  await ready(p)
  const c = field(p)
  const revision = () => c.getAttribute('data-drawn-revision')
  const pan = async (dx: number, dy: number) => {
    await p.mouse.move(890, 441)
    await p.mouse.down()
    await p.mouse.move(890 + dx, 441 + dy, { steps: 12 })
    await p.mouse.up()
  }
  await zoom(p, -498, 901, 431)
  await expect(p.getByText(/视图 270/)).toBeVisible()
  await p.waitForTimeout(440)
  await ready(p)
  const first = await revision()
  await pan(298, 25)
  await expect.poll(revision, { timeout: 10000 }).not.toBe(first)
  await ready(p)
  await expect.poll(async () => Number(await c.getAttribute('data-reused'))).toBeGreaterThan(15)
  const reused = await c.getAttribute('data-reused')
  await key(p, '重置视图').click()
  await mode(p, '光迹')
  const light = p.locator('.plot canvas[data-rays]')
  await expect(light).toBeVisible()
  for (const [delta, x, y] of [
    [-498, 901, 431],
    [-470, 1050, 301],
    [-470, 1072, 274],
  ]) {
    await zoom(p, delta, x, y)
    await p.waitForTimeout(430)
  }
  await expect(p.getByText(/视图 1774/)).toBeVisible()
  await light.evaluate((el) => {
    const overlay = el as HTMLCanvasElement,
      base = document.querySelector<HTMLCanvasElement>('[data-plot-clip]')!
    const mini = document.createElement('canvas')
    mini.width = 256
    mini.height = 160
    const ctx = mini.getContext('2d', { willReadFrequently: true })!
    ctx.imageSmoothingQuality = 'high'
    const tick = () => {
      if (!el.isConnected || el.dataset.done) return
      const r = JSON.parse(base.dataset.plotClip!),
        z = overlay.width / overlay.clientWidth
      ctx.clearRect(0, 0, 256, 160)
      ctx.drawImage(
        overlay,
        (r.x + 2) * z,
        (r.y + 2) * z,
        (r.width - 4) * z,
        (r.height - 4) * z,
        0,
        0,
        256,
        160,
      )
      const data = ctx.getImageData(0, 0, 256, 160).data
      const bins = new Uint16Array(32 * 20)
      for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 2) bins[(i >> 13) * 32 + ((i >> 5) & 31)]++
      const fill = bins.filter((n) => n > 2).length / bins.length
      el.dataset.worst = String(Math.min(fill, Number(el.dataset.worst ?? 1)))
      el.dataset.last = String(fill)
      el.dataset.samples = String(1 + Number(el.dataset.samples ?? 0))
      requestAnimationFrame(tick)
    }
    tick()
  })
  await pan(-180, 36)
  await zoom(p, -87)
  await p.waitForTimeout(450)
  await zoom(p, 98)
  await p.waitForTimeout(550)
  const measured = await light.evaluate((el) => {
    el.dataset.done = 'y'
    return { ...el.dataset }
  })
  console.log('V09_SADDLE', JSON.stringify({ reused, ...measured }))
  expect(Number(measured.samples)).toBeGreaterThan(15)
  expect(Number(measured.worst)).toBeGreaterThan(0.86)
  expect(Number(measured.last)).toBeGreaterThan(0.96)
})

test('3D stream density controls, unobstructed zero axis and real high zoom particle trails', async ({
  page: p,
}) => {
  test.setTimeout(45000)
  await open(p, '三维电偶极子')
  await mode(p, '全局流线')
  const gl = p.locator('canvas[data-ribbons]')
  await ready(p)
  const segments = async () => Number(await gl.getAttribute('data-global-segments'))
  const first = await segments()
  await p.getByLabel('流线密度', { exact: true }).press('End')
  await expect.poll(segments).toBeGreaterThan(first)
  await mode(p, '光迹')
  await p.getByLabel('光迹密度', { exact: true }).press('End')
  await expect.poll(async () => Number(await gl.getAttribute('data-ribbons'))).toBeGreaterThanOrEqual(380)
  await expect(gl).toHaveAttribute('data-zero-marks', '0')
  await expect(gl).toHaveAttribute('data-arrow-count', '0')
  await preset(p, '三维螺旋场')
  await mode(p, '流动粒子')
  await p.mouse.move(890, 450)
  // The first dolly still leaves the camera outside the cube. Move through
  // the nearest corner, then let a full generation of old tails expire.
  for (let step = 0; step < 3; step++) {
    await p.mouse.wheel(0, -1250)
    await p.waitForTimeout(240)
  }
  await expect.poll(async () => Number(await gl.getAttribute('data-tail-segments'))).toBeGreaterThan(10000)
  await p.waitForTimeout(980)
  // White heads are short. Require long coloured runs, excluding labels,
  // the white axes, neutral box and orientation dial from the crop.
  const frame = await gl.screenshot()
  const stats = await p.evaluate(async (data) => {
    const c = document.createElement('canvas'),
      img = new Image()
    img.src = 'data:image/png;base64,' + data
    await img.decode()
    const w = (c.width = img.width),
      h = (c.height = img.height)
    const g = c.getContext('2d')!
    g.drawImage(img, 0, 0)
    const pixels = g.getImageData(0, 0, w, h).data
    let ink = 0,
      streaks = 0
    for (let y = 76; y < h - 100; y++) {
      let run = 0
      for (let x = 45; x < w - 45; x++) {
        const i = 4 * (y * w + x)
        const r = pixels[i],
          green = pixels[i + 1],
          b = pixels[i + 2]
        if (Math.max(r, green, b) > 85 && Math.max(r, green, b) - Math.min(r, green, b) > 50) {
          ink++
          if (++run === 14) streaks++
        } else run = 0
      }
    }
    return { ink, streaks, w, h }
  }, frame.toString('base64'))
  console.log('V09_HELIX', JSON.stringify(stats))
  expect(stats.ink).toBeGreaterThan(14000)
  expect(stats.streaks).toBeGreaterThan(22)
})

test('a whole axis of zero velocities is visible only on the sampling grid, including after restoring a reference', async ({
  page: p,
}) => {
  const saddle = volumePresets.find((item) => item.name === '三维鞍点')!
  const draft = { ...saddle.draft, Q: { ...saddle.draft.Q, text: '-y' }, R: { ...saddle.draft.R, text: '0' } }
  await p.goto('/?lang=zh#workbench')
  await importText(p, serializeScene({ ...saddle, draft }))
  const gl = p.locator('canvas[data-ribbons]')
  await expect(gl).toHaveAttribute('data-zero-marks', '13')
  await mode(p, '光迹')
  await expect.poll(async () => Number(await gl.getAttribute('data-ribbons'))).toBeGreaterThan(20)
  await expect(gl).toHaveAttribute('data-zero-marks', '0')
  await expect(gl).toHaveAttribute('data-arrow-count', '0')
  const ref = p.getByLabel('叠加参考箭头', { exact: true })
  await ref.check()
  await expect(gl).toHaveAttribute('data-zero-marks', '13')
  await ref.uncheck()
  await expect(gl).toHaveAttribute('data-zero-marks', '0')
  await mode(p, '全局流线')
  await ready(p)
  await expect(gl).toHaveAttribute('data-zero-marks', '0')
  await mode(p, '流动粒子')
  await expect(gl).toHaveAttribute('data-zero-marks', '0')
  await mode(p, '箭头网格')
  await expect(gl).toHaveAttribute('data-zero-marks', '13')
})
