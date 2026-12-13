// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { openSource } from '../fixtures/equations'
import { expect, test, type Page } from '@playwright/test'
import { gzipSync } from 'node:zlib'
import { exhibit } from '../../src/scene/exhibits'
import { serializeScene } from '../../src/scene/exchange'

test.use({ viewport: { width: 1440, height: 900 } })
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const plot = (p: Page) => p.locator('.plot canvas[data-distribution]').first()
const enOnly = async (p: Page) => {
  const text = await p.locator('body').innerText()
  expect(text.replaceAll('中文', '')).not.toMatch(/\p{Script=Han}/u)
}

test('an English film on a fresh visit, click or Esc ends just the intro, field remains playable', async ({
  page: p,
}) => {
  await p.goto('/')
  await expect(p.locator('html')).toHaveAttribute('lang', 'en')
  await expect(button(p, 'Skip intro')).toBeVisible()
  // The first paint uses Canvas2D. On fast hardware WebGL then takes over
  // in a new canvas. Measure their shared, stable viewport across the handoff.
  const movie = p.locator('.film-stage')
  await expect(movie.locator('canvas[data-quality]')).toBeVisible()
  const early = await movie.screenshot()
  expect(early.byteLength).toBeGreaterThan(50_000)
  await p.waitForTimeout(210)
  expect(early.equals(await movie.screenshot())).toBe(false)
  await button(p, 'Skip intro').click()
  const film = p.locator('.film')
  await expect(film).toHaveAttribute('data-intro', 'false')
  await expect(p.locator('#film-title')).toContainText('Vector fields')
  await expect(button(p, 'Open workbench')).toBeVisible()
  await expect(p.locator('.workspace')).toHaveCount(0)
  await button(p, 'Replay intro').click()
  await expect(film).toHaveAttribute('data-intro', 'true')
  await p.keyboard.press('Escape')
  await expect(button(p, 'Replay intro')).toBeVisible()
  await button(p, 'Pause field animation').click()
  await expect(button(p, 'Resume field animation')).toBeVisible()
  // Compare the field itself, excluding keyboard focus rings and hover controls.
  const detail = () => p.screenshot({ clip: { x: 788, y: 240, width: 570, height: 448 } })
  const still = await detail()
  expect(still.equals(await detail())).toBe(true)
  await p.mouse.move(1110, 410)
  await p.mouse.down()
  await p.mouse.move(920, 580, { steps: 8 })
  await p.mouse.up()
  await expect.poll(async () => still.equals(await detail())).toBe(false)
  await p.locator('.film-orbit').press('Home')
  await expect.poll(async () => still.equals(await detail())).toBe(true)
  await enOnly(p)
})

test('rotation lab reads the actual point and opens the chosen display in the workbench', async ({
  page: p,
}) => {
  await p.goto('/#guide')
  const target = p.locator('.field-grid')
  await target.press('Home')
  const meters = p.locator('.lab-meters>div')
  await expect(meters.last()).toContainText('0.00')
  await target.press('Shift+ArrowRight')
  await expect(meters.nth(1)).toContainText('(0.00, 0.50)')
  await p.getByRole('button', { name: /Follow a particle/ }).click()
  const particle = p.locator('.lab-particle')
  await expect(particle).toBeVisible()
  const center = await particle.evaluate((el) => {
    const g = el as SVGGElement
    const m = g.ownerSVGElement!.getScreenCTM()!.inverse().multiply(g.getScreenCTM()!)
    return Math.hypot(m.e, m.f)
  })
  expect(center).toBeLessThan(0.01)
  await button(p, 'Open this field').click()
  await expect(plot(p)).toHaveAttribute('data-distribution', 'particles')
  await expect(p.getByTestId('probe-values')).toContainText('(0, 0.5)')
  await enOnly(p)
  await p.locator('.brand').click()
  await p.getByRole('button', { name: /Trace a streamline/ }).click()
  await button(p, 'Open this field').click()
  await expect(plot(p)).toHaveAttribute('data-distribution', 'densityB')
  await expect(p.getByText('Sampled', { exact: true })).toBeVisible()
  await enOnly(p)
})

test('switch languages in either direction, persist after reload and leave the document and working copy intact', async ({
  page: p,
}) => {
  await p.goto('/')
  await button(p, '中文').click()
  await button(p, '跳过片头').click()
  await expect(p.locator('html')).toHaveAttribute('lang', 'zh-CN')
  await expect(p.locator('.start-work')).toHaveText('进入工作台')
  await p.reload()
  await button(p, '跳过片头').click()
  await p.locator('.start-work').click()
  await expect(p.getByText('已完成采样', { exact: true })).toBeVisible()
  await button(p, 'Switch to English').click()
  await expect(p.locator('html')).toHaveAttribute('lang', 'en')
  const source = await openSource(p)
  await source.fill('sin(x')
  await expect(p.locator('.diagnostic').first()).toContainText('Missing closing')
  await button(p, '切换到中文').click()
  await expect(p.locator('.diagnostic').first()).toContainText('缺少')
  await p.locator('.brand').click()
  await expect(p.locator('.film')).toHaveAttribute('data-intro', 'false')
  await p.locator('.start-work').click()
  await expect(source).toHaveText('sin(x')
  await button(p, 'Switch to English').click()
  await p.locator('.diagnostic button').first().click()
  await expect(source).toHaveText('sin(x)')
  await button(p, 'Edit math').first().click()
  const editable = p.locator('.formula[data-editing=true] math-field').first()
  await editable.evaluate((el) => {
    ;(el as HTMLElement & { value: string }).value = 'x^3+4'
  })
  const latex = await editable.evaluate((el) => (el as HTMLElement & { value: string }).value)
  expect(latex).toContain('4')
  await p.locator('.brand').click()
  await p.locator('.start-work').click()
  await expect(editable).toHaveJSProperty('value', latex)
  await p.locator('.formula[data-editing=true]').getByText('Cancel', { exact: true }).click()
  await expect(await openSource(p)).toHaveText('sin(x)')
  await expect(p.getByText('Sampled', { exact: true })).toBeVisible()
  await enOnly(p)
  await p.locator('.export-top').click()
  await expect(p.getByRole('dialog', { name: 'Export studio' })).toBeVisible()
  await enOnly(p)
  await p.reload()
  await expect(p.locator('.mast')).toBeVisible()
  await expect(p.locator('html')).toHaveAttribute('lang', 'en')
})

test('gallery launches real fields, including an editable 3D dipole after hiding and resuming WebGL', async ({
  page: p,
}) => {
  const errors: string[] = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (msg) => {
    if (msg.type() === 'error' && msg.text().includes('WebGL')) errors.push(msg.text())
  })
  await p.goto('/#examples')
  const tile = p.locator('.field-sample')
  await expect(tile).toHaveCount(3)
  await tile.first().click()
  await expect(p.locator('.hud-timeline')).toBeVisible()
  await expect(p.getByText('Sampled', { exact: true })).toBeVisible()
  await enOnly(p)
  await p.locator('.brand').click()
  await button(p, 'Electric dipole').click()
  const gl = p.locator('.volume-plot canvas').first()
  await expect(gl).toBeVisible()
  await expect(gl).toHaveAttribute('data-ribbons', /^[1-9]/)
  await expect(p.locator('[data-stage=refined]')).toBeVisible()
  await expect(p.locator('.light-status small')).toContainText('384')
  expect(Number(await gl.getAttribute('data-ribbons'))).toBeGreaterThan(16000)
  await enOnly(p)
  await p.locator('.brand').click()
  await p.locator('.start-work').click()
  await expect(gl).toBeVisible()
  const phase = await gl.getAttribute('data-light-phase')
  await expect.poll(() => gl.getAttribute('data-light-phase')).not.toBe(phase)
  await button(p, '切换到中文').click()
  await expect(p.getByText('三维电偶极子', { exact: true }).first()).toBeVisible()
  await expect(button(p, '2 个定义')).toBeVisible()
  await expect(p.locator('[data-source=P] .eq-read')).toHaveAttribute('aria-label', 'P 公式')
  await button(p, 'Switch to English').click()
  await expect(button(p, '2 definitions')).toBeVisible()
  await expect(p.locator('[data-source=P] .eq-read')).toHaveAttribute('aria-label', 'P formula')
  await button(p, '切换到中文').click()
  await p.locator('.brand').click()
  await tile.nth(1).click()
  await expect(gl).toHaveAttribute('data-flow-particles', /^[1-9]/)
  await p.locator('.brand').click()
  await tile.last().click()
  await expect(plot(p)).toHaveAttribute('data-distribution', 'light')
  expect(errors).toEqual([])
})

test('smaller screens, reduced motion and a Canvas-only browser keep the same navigation', async ({
  page: p,
}) => {
  await p.setViewportSize({ width: 390, height: 844 })
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await p.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      value: function (...args: unknown[]) {
        if (args[0] === 'webgl2') return null
        return Reflect.apply(original, this, args)
      },
    })
  })
  await p.goto('/')
  await expect(p.locator('.film')).toHaveAttribute('data-intro', 'false')
  await expect(button(p, 'Resume field animation')).toBeVisible()
  const canvas = p.locator('.film-stage canvas')
  expect(await canvas.evaluate((el: HTMLCanvasElement) => !!el.getContext('2d'))).toBe(true)
  expect((await canvas.screenshot()).byteLength).toBeGreaterThan(25_000)
  for (const width of [320, 390, 768, 900, 1024, 1440]) {
    await p.setViewportSize({ width, height: 844 })
    const bounds = await p.evaluate(() => [
      document.documentElement.scrollWidth,
      window.innerWidth,
      document.querySelector('.start-work')!.getBoundingClientRect().bottom,
    ])
    expect(bounds[0]).toBe(bounds[1])
    expect(bounds[2]).toBeLessThan(844)
  }
  for (const [width, height] of [
    [568, 320],
    [667, 375],
    [844, 390],
    [1024, 576],
  ]) {
    await p.setViewportSize({ width, height })
    await expect(p.locator('.start-work')).toBeInViewport({ ratio: 1 })
    await expect(p.locator('.film-replay')).toBeInViewport({ ratio: 1 })
    const bottom = await p.locator('.film-actions').evaluate((e) => e.getBoundingClientRect().bottom)
    const controls = await p.locator('.film-caption').evaluate((e) => e.getBoundingClientRect().top)
    expect(bottom).toBeLessThanOrEqual(controls)
  }
  await p.setViewportSize({ width: 390, height: 844 })
  await p.locator('.start-work').click()
  await expect(p.locator('.change-language')).toBeInViewport()
  await button(p, '切换到中文').click()
  await expect(button(p, 'Switch to English')).toBeInViewport()
})

test('a shared scene link skips the opening and restores its content without changing the language', async ({
  page: p,
}) => {
  const token = gzipSync(serializeScene(exhibit('saddle'))).toString('base64url')
  await p.goto('/#scene=' + token)
  await expect(plot(p)).toHaveAttribute('data-distribution', 'light')
  await expect(p.locator('.film')).toHaveCount(0)
  await enOnly(p)
  await p.goto('/#scene=broken')
  await expect(p.locator('.startup-notice')).toContainText('Could not open link')
  await expect(plot(p)).toHaveAttribute('data-distribution', 'light')
  await enOnly(p)
})

test('the intro starts with sound when allowed and remembers a deliberate mute', async ({ page: p }) => {
  // Replay supplies the user activation for both engines. No sound control has been touched.
  await p.addInitScript(() => {
    const native = AudioContext.prototype.resume
    const start = AudioBufferSourceNode.prototype.start
    Object.assign(window, { requests: 0, notes: 0 })
    AudioContext.prototype.resume = function () {
      Reflect.set(window, 'requests', Reflect.get(window, 'requests') + 1)
      return native.call(this)
    }
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.context instanceof AudioContext) {
        this.disconnect()
        Reflect.set(window, 'notes', Reflect.get(window, 'notes') + 1)
      }
      return start.apply(this, args)
    }
  })
  await p.goto('/#home')
  await button(p, 'Replay intro').click()
  await expect.poll(() => p.evaluate(() => Reflect.get(window, 'notes'))).toBe(1)
  expect(await p.evaluate(() => Reflect.get(window, 'requests'))).toBe(1)
  await button(p, 'Mute intro').click()
  await expect(button(p, 'Unmute intro')).toBeVisible()
  await button(p, 'Unmute intro').click()
  await expect.poll(() => p.evaluate(() => Reflect.get(window, 'notes'))).toBe(2)
  await button(p, 'Skip intro').click()
  await expect(button(p, 'Open workbench')).toBeVisible()
  expect(await p.evaluate(() => localStorage.getItem('vf-intro-muted'))).toBe('0')
})

test('a stalled automatic sound request retires, and an explicit replay produces one stereo cue', async ({
  page: p,
}) => {
  await p.addInitScript(() => {
    const resume = AudioContext.prototype.resume
    let first = true
    AudioContext.prototype.resume = function () {
      if (!first) return resume.call(this)
      first = false
      return new Promise<void>(() => {}) // a browser waiting for activation
    }
    const meter = { starts: 0, closed: 0, duration: 0, peak: 0, channels: 0 }
    Object.assign(window, { meter })
    const original = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.context instanceof AudioContext && this.buffer) {
        // Monitor the real score, but keep this automated run inaudible.
        this.disconnect()
        meter.starts++
        meter.duration = this.buffer.duration
        meter.channels = this.buffer.numberOfChannels
        for (const x of this.buffer.getChannelData(0)) meter.peak = Math.max(Math.abs(x), meter.peak)
      }
      return original.apply(this, args)
    }
    const close = AudioContext.prototype.close
    AudioContext.prototype.close = function () {
      meter.closed++
      return close.call(this)
    }
  })
  await p.goto('/')
  const read = () =>
    p.evaluate(
      () =>
        (
          window as typeof window & {
            meter: { starts: number; closed: number; duration: number; peak: number; channels: number }
          }
        ).meter,
    )
  await expect(button(p, 'Play with sound')).toBeVisible()
  await expect.poll(async () => (await read()).closed).toBe(1)
  expect((await read()).starts).toBe(0)
  await button(p, 'Play with sound').click()
  await expect(button(p, 'Mute intro')).toBeVisible()
  await expect.poll(async () => (await read()).starts).toBe(1)
  const m = await read()
  expect(m.duration).toBeCloseTo(6.4, 2)
  expect(m.channels).toBe(2)
  expect(m.peak).toBeGreaterThan(0.1)
  expect(m.peak).toBeLessThan(0.7)
  await button(p, 'Mute intro').click()
  await expect.poll(async () => (await read()).closed).toBe(2)
  await p.reload()
  await expect(button(p, 'Unmute intro')).toBeVisible()
  await expect(p.locator('.film')).toHaveAttribute('data-intro', 'false', { timeout: 13000 })
  expect((await read()).closed).toBe(0)
  expect((await read()).starts).toBe(0)
  await expect(button(p, 'Replay intro with sound')).toBeVisible()
  await expect(button(p, 'Open workbench')).toBeVisible()
})

test('the secondary action teaches in place and a malformed link from the cover leaves edits intact', async ({
  page: p,
}) => {
  await p.goto('/#home')
  await p.getByRole('link', { name: 'Try a field', exact: true }).click()
  await expect(p.getByRole('heading', { name: 'Read a field.' })).toBeInViewport()
  for (const tile of await p.locator('.field-sample canvas').all()) {
    const painted = await tile.evaluate((c: HTMLCanvasElement) => {
      const pixels = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
      let count = 0
      for (let i = 0; i < pixels.length; i += 64)
        if (Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) > 120) count++
      return count
    })
    expect(painted).toBeGreaterThan(80)
  }
  await button(p, 'Open this field').click()
  const source = await openSource(p)
  await source.fill('3*x+7')
  await expect(p.getByTestId('probe-values')).toContainText('10.3')
  await p.locator('.brand').click()
  await expect(p.locator('.film')).toBeVisible()
  await p.evaluate(() => {
    location.hash = 'scene=damaged-link'
  })
  await expect(p.locator('.startup-notice')).toContainText('Kept your current scene')
  await expect(source).toHaveText('3*x+7')
  await enOnly(p)
})

test('switching from a slice to a new 3D example restores the live view', async ({ page: p }) => {
  await p.goto('/')
  await button(p, 'Skip intro').click()
  await button(p, 'Electric dipole').click()
  await button(p, 'Open 2D slice').click()
  await expect(p.locator('.volume-plot')).toBeHidden()
  await expect(p.locator('.slice-map')).toBeVisible()
  await p.locator('.brand').click()
  await p.locator('.field-sample').nth(1).click()
  await expect(p.locator('.volume-plot canvas[data-flow-particles]')).toBeVisible()
  await expect(p.locator('.slice-map')).toHaveCount(0)
  await expect(button(p, 'Open 2D slice')).toBeVisible()
})

test('touching the origin and selecting 3D at 320 px keep the expected point and language', async ({ page: p }) => {
  await p.setViewportSize({ width: 390, height: 844 })
  await p.goto('/#guide')
  const grid = p.locator('.field-grid')
  await grid.scrollIntoViewIfNeeded()
  const box = (await grid.boundingBox())!
  await p.mouse.click(Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2))
  await button(p, 'Open this field').click()
  await expect(p.getByTestId('probe-values')).toContainText('(0, 0)')
  await p.setViewportSize({ width: 320, height: 780 })
  for (const lang of ['en', 'zh-CN']) {
    if (lang === 'zh-CN') await button(p, '切换到中文').click()
    const dims = p.locator('.dimensions button')
    await dims.last().click()
    await expect(dims.last()).toHaveAttribute('aria-pressed', 'true')
    await expect(p.locator('html')).toHaveAttribute('lang', lang)
    await dims.first().click()
    await expect(dims.first()).toHaveAttribute('aria-pressed', 'true')
  }
})
