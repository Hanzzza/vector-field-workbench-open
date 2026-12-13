// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { test, expect, type Page } from '@playwright/test'
import { preset } from '../fixtures/mvpb-browser'
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

test.use({ viewport: { width: 1440, height: 900 }, trace: 'off' })
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const panel = (p: Page) => p.getByRole('dialog', { name: '导出中心' })
async function capture(p: Page, ext: string, key: string) {
  const saving = p.waitForEvent('download', { timeout: 20000 })
  await panel(p)
    .getByRole('button', { name: '导出 ' + ext, exact: true })
    .click()
  const d = await saving
  const bytes = await readFile(await d.path())
  expect(d.suggestedFilename()).toMatch(new RegExp('\\.' + ext.toLowerCase() + '$'))
  const root = process.env.LIGHT_ARTIFACTS
  if (root) {
    const dir = join(root, test.info().project.name)
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, key + '.' + ext.toLowerCase()), bytes)
  }
  return bytes
}
async function showDipoleTraces(p: Page) {
  await expect(p.locator('#rail-1 .group-heading button')).toHaveCount(0)
  await preset(p, '电偶极子（三维截面）')
  await p.getByRole('radio', { name: '光迹', exact: true }).check()
  await expect(p.getByText('光点沿场线标示方向，移动快慢不代表场强。')).toBeVisible()
}
async function sizes(p: Page) {
  for (const name of ['640', '2 秒', '12 fps']) await button(p, name).click()
}
test('光迹演示使用真实轨迹，暂停、高清静图与可编辑循环 SVG', async ({ page: p }) => {
  await p.goto('/?lang=zh#workbench')
  await showDipoleTraces(p)
  const overlay = p.locator('[data-rays]')
  await expect.poll(async () => Number(await overlay.getAttribute('data-rays'))).toBeGreaterThan(60)
  await button(p, '暂停光迹').click()
  const held = await overlay.getAttribute('data-phase')
  await p.waitForTimeout(100)
  expect(await overlay.getAttribute('data-phase')).toBe(held)
  await button(p, '导出').click()
  await panel(p).getByRole('button', { name: /SVG/ }).first().click()
  const vector = (await capture(p, 'SVG', 'dipole')).toString()
  expect(vector).toContain('data-kind="light-traces"')
  expect(vector).toContain('<animate ')
  expect(vector).not.toMatch(/<image|foreignObject|data:image|NaN|Infinity|<script/i)
  await panel(p)
    .getByRole('button', { name: /PNG 高清/ })
    .click()
  const still = await capture(p, 'PNG', 'dipole')
  expect(still.readUInt32BE(16)).toBe(3840)
  await p.keyboard.press('Escape')
  await expect(panel(p)).toHaveCount(0)
  await button(p, '播放光迹').click()
  await expect.poll(() => overlay.getAttribute('data-phase')).not.toBe(held)
})
test('导出独立 GIF / APNG，取消时不下载且原场继续工作', async ({ page: p }) => {
  await p.goto('/?lang=zh#workbench')
  await showDipoleTraces(p)
  await expect(p.locator('[data-rays]')).toBeVisible()
  await button(p, '导出').click()
  await p.getByLabel(/纯画面/).check()
  await button(p, '导出 GIF').click()
  await button(p, '取消生成').click()
  await sizes(p)
  const bytes = await capture(p, 'GIF', 'dipole')
  expect(bytes.subarray(0, 6).toString()).toBe('GIF89a')
  expect(bytes.readUInt16LE(6)).toBe(640)
  expect(bytes.at(-1)).toBe(59)
  await panel(p).getByRole('button', { name: /APNG/ }).click()
  const png = await capture(p, 'APNG', 'dipole')
  expect(png.toString('ascii', 1, 4)).toBe('PNG')
  expect(png.readUInt32BE(png.indexOf('acTL') + 4)).toBe(24)
  expect(png.subarray(-8, -4).toString()).toBe('IEND')
})
test('三维光迹与环绕动图导出，工作台相机保持原位', async ({ page: p }) => {
  await p.goto('/?lang=zh#workbench')
  await preset(p, '三维螺旋场')
  await p.getByRole('radio', { name: '光迹', exact: true }).check()
  await expect(p.locator('[data-light-phase]')).toBeVisible()
  await expect(p.getByText('已完成采样', { exact: true })).toBeVisible()
  await button(p, '导出').click()
  await sizes(p)
  const bytes = await capture(p, 'GIF', 'helix')
  expect(bytes.readUInt16LE(6)).toBe(640)
  await button(p, '关闭导出').click()
  await p.getByRole('radio', { name: '箭头网格', exact: true }).check()
  await expect(p.getByText('已完成采样', { exact: true })).toBeVisible()
  await button(p, '导出').click()
  await panel(p)
    .getByRole('button', { name: /GIF 通用/ })
    .click()
  await sizes(p)
  expect((await capture(p, 'GIF', 'orbit')).length).toBeGreaterThan(20000)
})
test('一键演示保留公式、退出恢复，光迹可直接从导出窗口启用', async ({ page: p }) => {
  await p.goto('/?lang=zh#workbench')
  await expect(p.getByText('已完成采样', { exact: true })).toBeVisible()
  await button(p, '演示视图').click()
  await expect(p.locator('.stage-formula')).toBeVisible()
  await expect.poll(() => p.locator('.plot').evaluate((el) => el.clientWidth)).toBeGreaterThan(1400)
  await p.keyboard.press('Escape')
  await button(p, '导出').click()
  await panel(p)
    .getByRole('button', { name: /GIF 通用/ })
    .click()
  await button(p, '切换到光迹').click()
  await expect(panel(p)).toBeVisible()
  await expect(button(p, '导出 GIF')).toBeEnabled()
  await button(p, '关闭导出').click()
  await expect(p.getByRole('radio', { name: '光迹', exact: true })).toBeChecked()
  await expect(p.locator('[data-rays]')).toBeVisible()
})
test('离线真实粒子录制，GIF 帧时长合计两秒', async ({ page: p, context }) => {
  await p.goto('/?lang=zh#workbench')
  await p.getByText('离线就绪', { exact: true }).waitFor()
  await p.waitForFunction(() => !!navigator.serviceWorker.controller)
  await context.setOffline(true)
  await p.reload()
  await p.getByRole('radio', { name: '流动粒子', exact: true }).check()
  await expect(button(p, '暂停粒子')).toBeVisible()
  await button(p, '导出').click()
  await panel(p)
    .getByRole('button', { name: /GIF 通用/ })
    .click()
  await sizes(p)
  const b = await capture(p, 'GIF', 'particles')
  let delay = 0,
    count = 0
  for (let i = 13 + 3 * (1 << ((b[10] & 7) + 1)); i < b.length; ) {
    const marker = b[i++]
    if (marker === 59) break
    if (marker === 33) {
      if (b[i++] === 249) delay += b.readUInt16LE(i + 2)
    } else if (marker === 44) {
      count++
      const flags = b[i + 8]
      i += 9
      if (flags & 128) i += 3 * (1 << ((flags & 7) + 1))
      i++
    } else throw Error('动图块结构错误')
    while (i < b.length && b[i]) i += b[i] + 1
    i++
  }
  expect(count).toBeGreaterThan(3)
  expect(delay).toBe(200)
})

test('行波涡旋 · 旋度热图和九级等高线 240 帧自动播放，切光迹后时钟连续', async ({ page: p }) => {
  test.setTimeout(110000)
  await p.goto('/?lang=zh#workbench')
  await preset(p, '行波涡旋')
  await p.getByRole('radio', { name: '流线', exact: true }).check()
  await p.getByRole('combobox', { name: '背景标量', exact: true }).click()
  await p.getByRole('option', { name: '二维标量旋度', exact: true }).click()
  await expect(p.getByLabel('热力图', { exact: true })).toBeChecked()
  await expect(p.getByLabel('等高线', { exact: true })).toBeChecked()
  await button(p, '播放').click()
  await expect(button(p, '清除帧缓存')).toContainText('已缓存 240 帧', { timeout: 85000 })
  const field = p.locator('canvas[data-field-time]')
  await expect.poll(async () => Number(await field.getAttribute('data-field-time'))).toBeGreaterThan(0.2)
  await button(p, '暂停').click()
  await p.getByRole('radio', { name: '光迹', exact: true }).check()
  const layer = p.locator('canvas[data-phase]')
  await expect(layer).toBeVisible()
  await button(p, '播放').click()
  const measurements = await layer.evaluate(async (c) => {
    const base = document.querySelector<HTMLCanvasElement>('canvas[data-field-time]')!
    let phase = Number(c.dataset.phase),
      max = 0,
      steps = 0
    const times = new Set<string | undefined>()
    for (let i = 0; i < 40; i++) {
      await new Promise(requestAnimationFrame)
      const next = Number(c.dataset.phase)
      const delta = next >= phase ? next - phase : 1 - phase + next
      max = Math.max(delta, max)
      if (delta > 0) steps++
      phase = next
      times.add(base.dataset.fieldTime)
    }
    return { max, steps, fields: times.size }
  })
  expect(measurements.steps).toBeGreaterThan(15)
  expect(measurements.max).toBeLessThan(0.035)
  expect(measurements.fields).toBeGreaterThan(1)
})

test('预计算触发内存保护后自动重新排帧，首末时刻与再次播放仍准确', async ({ page: p }) => {
  // Exercise the real cancellation, reduced grid and playback clock without
  // actually allocating a gigabyte in a browser test.
  await p.addInitScript(() => {
    Object.defineProperty(navigator, 'deviceMemory', { value: 8 })
    Object.defineProperty(navigator, 'maxTouchPoints', { value: 0 })
    window.Worker = new Proxy(Worker, {
      construct(C, args) {
        const lane = Reflect.construct(C, args) as Worker
        lane.addEventListener('message', ({ data }) => {
          if (data.kind === 'frame') data.frame.bytes = 32 * 1024 ** 2
        })
        return lane
      },
    })
  })
  await p.goto('/?lang=zh#workbench')
  await preset(p, '呼吸源汇')
  await p.getByRole('radio', { name: '变密度', exact: true }).check()
  await button(p, '播放').click()
  await expect(button(p, '清除帧缓存')).toContainText('自适应缓存 27 帧', { timeout: 20000 })
  await button(p, '暂停').click()
  const clock = p.getByLabel('时间轴 t')
  await clock.press('End')
  await expect(p.locator('canvas[data-field-time]')).toHaveAttribute('data-field-time', '10')
  await clock.press('Home')
  await expect(p.locator('canvas[data-field-time]')).toHaveAttribute('data-field-time', '0')
  await button(p, '播放').click()
  await expect
    .poll(async () => Number(await p.locator('canvas[data-field-time]').getAttribute('data-field-time')))
    .toBeGreaterThan(0)
  await expect(button(p, '清除帧缓存')).toContainText('27 帧')
})

test('新工作台默认暗色，光迹换到浅色保留轨道、相位和导出墨色', async ({ page: p }) => {
  const errors: string[] = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await p.goto('/?lang=zh#workbench')
  await expect(p.locator('main')).toHaveAttribute('data-theme', 'dark')
  await preset(p, '三维电偶极子')
  await p.getByRole('radio', { name: '光迹', exact: true }).check()
  const gl = p.locator('canvas[data-light-phase]')
  await expect(gl).toBeVisible()
  await p.locator('[data-stage=refined]').waitFor()
  await button(p, '暂停光迹').click()
  const held = await gl.getAttribute('data-light-phase')
  const segments = await gl.getAttribute('data-global-segments')
  expect(Number(segments)).toBeGreaterThan(1000)
  await p.getByRole('combobox', { name: '主题', exact: true }).click()
  await p.getByRole('option', { name: '工业浅色', exact: true }).click()
  await p.locator('html[data-theme-wave]').waitFor({ state: 'detached' })
  await expect(gl).toHaveAttribute('data-global-segments', segments!)
  await expect(gl).toHaveAttribute('data-light-phase', held!)
  await button(p, '播放光迹').click()
  await expect.poll(() => gl.getAttribute('data-light-phase')).not.toBe(held)
  await showDipoleTraces(p)
  await expect(p.locator('main')).toHaveAttribute('data-theme', 'default')
  await expect(p.locator('[data-rays]')).toBeVisible()
  await button(p, '导出').click()
  await panel(p).getByRole('button', { name: /SVG/ }).first().click()
  const vector = (await capture(p, 'SVG', 'day')).toString()
  expect(vector).toContain('mask="url(#light-nibs)"')
  expect(vector).toContain('#2848bc')
  expect(vector).toContain('#d44a08')
  expect(vector).not.toMatch(/<image|foreignObject|data:image|NaN|Infinity|<script/i)
  expect(errors).toEqual([])
})

test('三维粒子 · 超采样和纯画面 · 大任务可继续和取消 · 60 Hz 逐帧编码', async ({ page: p }) => {
  test.setTimeout(60000)
  await p.goto('/?lang=zh#examples')
  await p.locator('.field-sample').nth(1).click()
  const cloud = p.locator('[data-flow-particles]')
  await expect.poll(async () => Number(await cloud.getAttribute('data-tail-segments'))).toBeGreaterThan(7000)
  await button(p, '导出').click()
  await button(p, '1280').click()
  await panel(p)
    .getByRole('checkbox', { name: /精细抗锯齿/ })
    .check()
  await panel(p)
    .getByRole('checkbox', { name: /纯画面/ })
    .check()
  const still = await capture(p, 'PNG', 'spiral-clean')
  expect(still.readUInt32BE(16)).toBe(1280)
  expect(still.length).toBeGreaterThan(100000)
  await panel(p)
    .getByRole('button', { name: /APNG 无损/ })
    .click()
  await button(p, '4K').click()
  await button(p, '60 fps').click()
  await button(p, '导出 APNG').click()
  const warning = p.getByRole('dialog', { name: '导出任务较大' })
  await expect(warning).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(warning).not.toBeVisible()
  await expect(panel(p)).toBeVisible()
  const native = await cloud.evaluate((el) => (el as HTMLCanvasElement).width)
  await button(p, '导出 APNG').click()
  await button(p, '仍然导出').click()
  await expect(button(p, '取消生成')).toBeVisible()
  await button(p, '取消生成').click()
  await expect.poll(() => cloud.evaluate((el) => (el as HTMLCanvasElement).width)).toBe(native)
  await button(p, '640').click()
  await button(p, '2 秒').click()
  const png = await capture(p, 'APNG', 'spiral-60')
  let count = 0
  for (let i = 8; i < png.length; i += png.readUInt32BE(i) + 12) {
    const kind = png.toString('ascii', i + 4, i + 8)
    if (kind === 'acTL') expect(png.readUInt32BE(i + 8)).toBe(120)
    if (kind === 'fcTL') {
      expect(png.readUInt16BE(i + 28) * 60).toBe(png.readUInt16BE(i + 30))
      count++
    }
  }
  expect(count).toBe(120)
  const at = Number(await cloud.getAttribute('data-particle-frame'))
  await expect.poll(async () => Number(await cloud.getAttribute('data-particle-frame'))).toBeGreaterThan(at)
})

for (const three of [false, true]) {
  test((three ? '三维' : '二维') + '含时粒子按 1/60 秒等待新场，编码完恢复实时播放', async ({ page: p }) => {
    test.setTimeout(55000)
    await p.goto('/?lang=zh#workbench')
    await preset(p, three ? '含时扭转场' : '呼吸源汇')
    await p.getByRole('radio', { name: '流动粒子', exact: true }).check()
    await button(p, '播放').click()
    const layer = p.locator(three ? '[data-flow-particles]' : '.tracer-layer')
    await expect.poll(async () => Number(await layer.getAttribute('data-field-time'))).toBeGreaterThan(0.1)
    await button(p, '导出').click()
    await panel(p)
      .getByRole('button', { name: /APNG 无损/ })
      .click()
    for (const n of ['2 秒', '640', '60 fps']) await button(p, n).click()
    await layer.evaluate((el) => {
      const changes: number[] = []
      const watch = new MutationObserver(() => changes.push(+(el.getAttribute('data-field-time') || 0)))
      watch.observe(el, { attributes: true, attributeFilter: ['data-field-time'] })
      Object.assign(el, { changes })
    })
    const bytes = await capture(p, 'APNG', three ? 'twist-60' : 'breath-60')
    expect(bytes.readUInt32BE(bytes.indexOf('acTL') + 4)).toBe(120)
    const times = await layer.evaluate((el) => (el as HTMLElement & { changes: number[] }).changes)
    let run = 0,
      best = 0
    for (let i = 1; i < times.length; i++) {
      run = Math.abs(((times[i] - times[i - 1] + 10) % 10) - 1 / 60) < 1e-7 ? run + 1 : 0
      best = Math.max(best, run)
    }
    expect(best).toBeGreaterThanOrEqual(118)
    const after = await layer.getAttribute('data-field-time')
    await expect.poll(() => layer.getAttribute('data-field-time')).not.toBe(after)
  })
}

test('三维含时场的 SVG 下载与预览逐字节一致，保存不会刷新已选时刻', async ({page: p}) => {
  await p.goto('/?lang=zh#workbench')
  await preset(p, '含时扭转场')
  await button(p, '播放').click()
  const gl = p.locator('.volume-plot canvas[data-field-time]')
  await expect.poll(async () => Number(await gl.getAttribute('data-field-time'))).toBeGreaterThan(.1)
  await button(p, '导出').click()
  await panel(p).getByRole('button', { name: /SVG/ }).first().click()
  await button(p, '1280').click()
  const image = panel(p).locator('img')
  const proof = await image.evaluate(async (el: HTMLImageElement) => (await fetch(el.src)).text())
  const time = Number(proof.match(/data-field-time="([^"]+)"/)?.[1])
  expect(time).toBeGreaterThan(0)
  await expect.poll(async () => Number(await gl.getAttribute('data-field-time'))).toBeGreaterThan(time + .35)
  for (let n = 0; n < 2; n++) {
    const saved = await capture(p, 'SVG', 'twist')
    expect(saved.equals(Buffer.from(proof))).toBe(true)
  }
})

test('纯画面预览中热力图与光迹只缩放一次', async ({page: p}) => {
  await p.goto('/?lang=zh#workbench')
  await showDipoleTraces(p)
  await p.getByRole('combobox', { name: '背景标量', exact: true }).click()
  await p.getByRole('option', { name: '模长 |F|', exact: true }).click()
  await expect(p.getByLabel('热力图', { exact: true })).toBeChecked()
  await expect(p.locator('[data-rays]')).toBeVisible()
  await button(p, '导出').click()
  await panel(p).getByRole('checkbox', { name: /纯画面/ }).check()
  const aligned = await panel(p).locator('.proof canvas').evaluate((el: HTMLCanvasElement) => {
    const ctx = el.getContext('2d')!
    const original = ctx.drawImage
    return new Promise<boolean>((resolve) => {
      ctx.drawImage = function (...args: Parameters<typeof original>) {
        if (args[0] instanceof HTMLCanvasElement && args[0].hasAttribute('data-rays')) {
          resolve(ctx.getTransform().isIdentity)
          ctx.drawImage = original
        }
        original.apply(ctx, args)
      } as typeof original
    })
  })
  expect(aligned).toBe(true)
})

test('GIF 首帧为空白时，实际解码后续帧仍能看到新增颜色', async ({page}) => {
  const encoder = (await readdir('dist/assets')).find((f) => /^motion\.worker-.*\.js$/.test(f))!
  await page.goto('/#workbench')
  const colors = await page.evaluate(async (path) => {
    const worker = new Worker('/assets/' + path, { type: 'module' })
    try {
      const file = await new Promise<Blob>((resolve, reject) => {
        const send = (index: number) => {
          const pixels = new Uint8Array(8 * 8 * 4)
          for (let i = 0; i < pixels.length; i += 4)
            pixels.set(index && i < 128 ? [255, 0, 0, 255] : [0, 0, 0, 255], i)
          worker.postMessage({pixels: pixels.buffer, width: 8, height: 8, index, next: index+1,
            frames: 3, seconds: 1, format: 'GIF'})
        }
        worker.onmessage = ({data}) => data.error ? reject(Error(data.error)) : data.file ? resolve(data.file) : send(data.done)
        worker.onerror = (e) => reject(Error(e.message))
        send(0)
      })
      // Decode each full-frame image with the browser, preserving global
      // and local tables but avoiding playback timing and ImageDecoder support.
      const b = new Uint8Array(await file.arrayBuffer())
      const header = 13 + 3 * (1 << ((b[10] & 7) + 1))
      const red: number[] = []
      const ctx = document.createElement('canvas').getContext('2d')!
      for (let i = header; i < b.length && b[i] !== 59;) {
        const begin = i, marker = b[i++]
        if (marker === 33) i++
        else if (marker === 44) {
          const flags = b[i + 8]
          i += 9
          if (flags & 128) i += 3 * (1 << ((flags & 7) + 1))
          i++
        } else throw Error('Invalid GIF block')
        while (b[i]) i += b[i] + 1
        i++
        if (marker !== 44) continue
        const img = new Image()
        img.src = URL.createObjectURL(new Blob([b.slice(0, header), b.slice(begin, i), new Uint8Array([59])], {type:'image/gif'}))
        await img.decode()
        ctx.drawImage(img, 0, 0)
        red.push(ctx.getImageData(1, 1, 1, 1).data[0])
        URL.revokeObjectURL(img.src)
      }
      return red
    } finally { worker.terminate() }
  }, encoder)
  expect(colors).toEqual([0, 255, 255])
})
