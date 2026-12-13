// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
// Byte-check and extract real release archives. Exercise both a clean install
// and an in-place service-worker update, never touching the user's preview.
import { chromium, webkit, expect } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { digest, extract, serveArchive } from './release-archive.mjs'
const evidence = process.env.V8_EVIDENCE ?? 'artifacts'
async function check(engine, name, old, current, upgrade) {
  let files = upgrade ? old : current
  const served = await serveArchive(files)
  const { host, url } = served
  const browser = await engine.launch(name === 'chromium' ? { channel: 'chromium' } : {})
  const errors = []
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    ctx.setDefaultTimeout(15000)
    ctx.on('request', (r) => {
      if (/^https?:/.test(r.url()) && !r.url().startsWith(url)) errors.push(r.url())
    })
    ctx.on('response', (r) => {
      if (r.status() >= 400) errors.push([r.url(), r.status()])
    })
    ctx.on('page', (p) => {
      p.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text())
      })
      p.on('pageerror', (e) => errors.push(e.message))
    })
    let page = await ctx.newPage()
    const offline = async () => {
      await page.getByText('离线就绪', { exact: true }).waitFor()
      await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    }
    const button = (label) => page.getByRole('button', { name: label, exact: true })
    const textbox = () => page.getByRole('textbox', { name: 'P 源码', exact: true })
    const ready = () => page.getByText('已完成采样', { exact: true }).waitFor()
    const select = async (name, target) => {
      await page.getByRole('combobox', { name, exact: true }).click()
      const list = page.getByRole('listbox')
      await (
        typeof target === 'string'
          ? list.locator('[data-value=' + JSON.stringify(target) + ']')
          : list.getByRole('option', { name: target.label, exact: true })
      ).click()
    }
    const preset = async (label) => {
      await select('经典场预设', { label })
      await ready()
    }
    await page.goto(upgrade ? url + '#workbench' : url)
    if (!upgrade) {
      const footer = page.locator('.opening-footer .source-link')
      await expect(footer).toHaveAttribute('href', './legal.html')
      const notice = await ctx.newPage()
      await notice.goto(url + 'legal.html')
      const source = notice.getByRole('link', { name: /Download source/ })
      const [download] = await Promise.all([notice.waitForEvent('download'), source.click()])
      const bytes = await readFile(await download.path())
      assert.equal(download.suggestedFilename(), 'vector-field-workbench-source-0.9.0.zip')
      assert.ok(bytes.equals(current.get('/' + download.suggestedFilename()).bytes))
      console.log('Source verified', name, download.suggestedFilename(), digest(bytes))
      await notice.close()
    }
    if (!upgrade) {
      await expect(page.locator('html')).toHaveAttribute('lang', 'en')
      await button('中文').click()
      await page.locator('.skip-film').click()
      await page.locator('.start-work').click()
    } else {
      await button('切换到中文').click()
    }
    await offline()
    if (upgrade) {
      await expect(page.locator('.edition')).toHaveText('v0.8.1')
      await textbox().fill('7*x')
      await expect(page.getByTestId('probe-values')).toContainText('(7, 1)')
      files = current
      served.update(current)
      await page.evaluate(async () => {
        const reg = await navigator.serviceWorker.ready
        await reg.update()
      })
      await expect(button('立即更新')).toBeVisible({ timeout: 20000 })
      await button('放大视图').click()
      await textbox().fill('7*x+')
      await expect(page.getByText('当前草稿待修复', { exact: true })).toBeVisible()
      const q = page.getByRole('region', { name: 'Q 分量' }),
        work = q.locator('math-field')
      await q.getByRole('button', { name: '编辑公式' }).click()
      await work.evaluate((el) => {
        el.value = 'x+123'
      })
      await Promise.all([page.waitForEvent('domcontentloaded'), button('立即更新').click()])
      await expect(page.locator('.edition')).toHaveText('v0.9.0')
      // The 0.8.1 installation has a saved language. Verify that both the
      // preference and uncommitted edits survive update and language changes.
      await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
      await button('Switch to English').click()
      await expect(page.locator('html')).toHaveAttribute('lang', 'en')
      await button('切换到中文').click()
      await expect(textbox()).toHaveText('7*x+')
      await expect(page.getByText('视图 125%')).toBeVisible()
      await expect.poll(() => work.evaluate((el) => el.value)).toBe('x+123')
      await expect(q.getByRole('button', { name: '应用' })).toBeEnabled()
      await expect(page.getByTestId('probe-values')).toContainText('(7, 1)')
      await offline()
    }
    await expect(page.locator('.edition')).toHaveText('v0.9.0')
    const stopped = new Promise((resolve) => host.close(resolve))
    host.closeAllConnections()
    await stopped
    assert.equal(host.listening, false)
    const before = served.requests
    await ctx.setOffline(true)
    await page.close()
    page = await ctx.newPage()
    const navigation = await page.goto(url + '#workbench')
    await offline()
    await expect(page.locator('.edition')).toHaveText('v0.9.0')
    assert.equal(await page.evaluate(() => navigator.onLine), false)
    // Fetch and hash every precached resource after shutting down the server.
    const checks = await page.evaluate(
      async (paths) => {
        const result = []
        for (const path of paths) {
          const response = await fetch(path)
          const hash = await crypto.subtle.digest('SHA-256', await response.arrayBuffer())
          result.push([path, [...new Uint8Array(hash)].map((x) => x.toString(16).padStart(2, '0')).join('')])
        }
        return result
      },
      [...files.keys()].filter((k) => k !== '/sw.js' && k !== '/vector-field-workbench-source-0.9.0.zip'),
    )
    for (const [path, hash] of checks) assert.equal(hash, digest(files.get(path).bytes), path)
    await expect(page.locator('.equation-rail .ML__latex')).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    assert.ok(
      await page.evaluate(() =>
        [...document.fonts].some((f) => f.status === 'loaded' && f.family.includes('KaTeX_Math')),
      ),
    )
    const editor = page.locator('[data-source=P]')
    await editor.locator('[data-open-source]').click()
    await textbox().fill('x+y')
    await expect(page.getByTestId('probe-values')).toContainText('(3, 1)')
    await editor.getByRole('button',{ name:'编辑公式' }).click()
    await expect(editor.locator('math-field')).toBeVisible()
    await editor.getByRole('button',{ name:'取消' }).click()
    await button('快捷键帮助').click()
    await expect(page.getByRole('dialog', { name: '快捷键速查' })).toBeVisible()
    await page.keyboard.press('Escape')
    const record = {
      engine: name,
      version: browser.version(),
      upgrade,
      from: upgrade ? "0.8.1" : null,
      to: "0.9.0",
      newTabAfterShutdown: true,
      offlineMath: true,
      offline: true,
      navigationSW: navigation.fromServiceWorker(),
      assetHashes: checks.length,
      restoredDraft: upgrade ? ['7*x+', 'x+123', '125%', '(7, 1)'] : null,
    }
    if (!upgrade) {
      await preset('电偶极子（三维截面）')
      await expect(page.locator('.equation-rail .ML__mfrac')).toHaveCount(4)
      await button('2 个定义').click()
      await expect(page.locator('.formula-sheet .math-row')).toHaveCount(3)
      await expect(page.locator('.formula-sheet .math-row').last()).toBeVisible()
      await page.keyboard.press('Escape')
      record.offlineFractions = 4
      record.definitions = 2
      await select('背景标量', 'curl')
      const plot = page.locator('.plot canvas').first()
      await expect(plot).toHaveAttribute('data-background', 'curl')
      await expect(plot).toHaveAttribute('data-contours', '0')
      await expect(page.getByTestId('derivatives')).toHaveAttribute('title', /curl F = 0$/)
      await page.getByRole('radio', { name: '流线', exact: true }).check()
      await page.locator('[data-stage=refined]').waitFor()
      const dl = async (label, dimension) => {
        await page.locator('.export-top').click()
        await page.locator('.formats button', { hasText: 'SVG' }).click()
        await expect(page.getByAltText('SVG 实际导出效果')).toBeVisible()
        const [file] = await Promise.all([page.waitForEvent('download'), button(label).click()])
        const source = await readFile(await file.path(), 'utf8')
        assert.doesNotMatch(source, /<image\b|data:image|foreignObject|probe-vector/i)
        assert.match(source, /<path\b/)
        if (dimension === 3) assert.match(source, /data-kind="global"/)
        else {
          assert.match(source, /标量旋度 · 单值 0/)
          assert.match(source, /data-kind="streamline"/)
        }
        await writeFile(join(evidence, name + '-offline-' + dimension + 'd.svg'), source)
        await button('关闭导出').click()
        return { bytes: Buffer.byteLength(source), sha256: digest(source) }
      }
      await ready()
      record.planeSVG = await dl('导出 SVG', 2)
      await preset('三维螺旋场')
      const canvas = page.getByLabel('三维轨道视图')
      await expect(canvas).toHaveAttribute('data-instances', '2197')
      await button('XY').click()
      await expect(button('XY')).toHaveAttribute('aria-pressed', 'true')
      await expect(page.locator('main')).toHaveAttribute('data-theme', 'dark')
      await select('主题', 'default')
      await page.waitForFunction(() => document.getAnimations().filter(a =>
        a.effect?.pseudoElement?.includes('::view-transition-')).length === 3)
      await page.locator('html[data-theme-wave]').waitFor({ state: 'detached' })
      await expect(page.locator('main')).toHaveAttribute('data-theme', 'default')
      await expect(page.locator('.vf-wave-crest')).toHaveCount(0)
      record.offlineWave = true
      await page.getByRole('radio', { name: '全局流线', exact: true }).check()
      await page.locator('[data-stage=refined]').waitFor()
      record.spaceSVG = await dl('导出 SVG', 3)
      await page.getByRole('radio', { name: '流动粒子', exact: true }).check()
      await expect(canvas).toHaveAttribute('data-instances', '0')
      await expect
        .poll(async () => Number(await canvas.getAttribute('data-tail-segments')))
        .toBeGreaterThan(13000)
      record.ribbonSegments = Number(await canvas.getAttribute('data-tail-segments'))
      await preset('呼吸源汇')
      await page.getByRole('radio', { name: '变密度', exact: true }).check()
      await ready()
      await button('播放').click()
      await expect(button('清除帧缓存')).toContainText('已缓存 240 帧', { timeout: 40000 })
      await button('暂停').click()
      await page.getByLabel('时间轴 t').press('End')
      await expect(plot).toHaveAttribute('data-field-time', '10')
      record.offlineSequence = 240
      await page.reload()
      await offline()
      await ready()
      record.reload = true
    }
    await page.close()
    page = await ctx.newPage()
    await page.goto(url)
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN')
    await expect(page.locator('.film-stage canvas')).toBeVisible()
    await button('English').click()
    await button('Skip intro').click()
    await button('Open workbench').click()
    await expect(page.getByText('Offline ready', { exact: true })).toBeVisible()
    await expect(page.getByText('Sampled', { exact: true })).toBeVisible()
    record.offlineBilingualIntro = true
    record.requestsAfterShutdown = served.requests - before
    record.errors = errors
    console.log(JSON.stringify(record))
    assert.equal(served.requests, before)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    if (host.listening) {
      host.close()
      host.closeAllConnections()
    }
  }
}
const current = await extract('0.9.0')
const old = process.argv.includes('--upgrade') ? await extract('0.8.1') : null
for (const [name, engine] of Object.entries({ chromium, webkit })) {
  for (const upgrade of old ? [false, true] : [false]) await check(engine, name, old, current, upgrade)
}
