// Supplement the frozen-input pool timing with the whole UI at 1440 × 900.
// Each playback gets a fresh browser context and a verified local ZIP. Alternate
// the order of the releases. The timer starts at the real trusted click event
// and stops in a MutationObserver when the 60-frame cache badge is committed.
import { chromium, webkit, expect } from '@playwright/test'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { digest, extract, serveArchive } from './release-archive.mjs'
const folder = process.env.V8_EVIDENCE ?? '../output/v8-screenshots/verification'
const fixed = JSON.parse(await readFile(join(folder, 'sequence-inputs.json')))
const versions = ['0.6.0', '0.7.0']
const quick = process.argv.includes('--smoke')
const trialCount = quick ? 1 : 3
const archives = {}
const raw = []
const viewport = { width: 1440, height: 900 }
const median = (arr) => arr.slice().sort((a, b) => a - b)[Math.floor(arr.length / 2)]
const eq = async (browser, engine, index, version, pass) => {
  const { name, mode, spec } = fixed[index]
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 })
  try {
    const p = await ctx.newPage()
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    const url = archives[version].url
    ctx.on('request', (r) => {
      if (/^https?:/.test(r.url()) && !r.url().startsWith(url)) errors.push(r.url())
    })
    const button = (name) => p.getByRole('button', { name, exact: true })
    const ready = () =>
      expect(p.locator('.hud-sampling [role=status]')).toHaveText('已完成采样', { timeout: 20000 })
    await p.goto(url)
    await p.getByText('离线就绪', { exact: true }).waitFor()
    await expect(p.locator('.edition')).toHaveText('VF // ' + version.slice(0, 3))
    await ready()
    await p.getByRole('combobox', { name: '经典场预设' }).click()
    await p.getByRole('option', { name, exact: true }).click()
    await p.getByRole('navigation', { name: '控制栏分区' }).getByRole('button', { name: /02/ }).click()
    await p.getByRole('radio', { name: mode, exact: true }).check()
    await ready()
    await p.waitForTimeout(300)
    await ready()
    await button('播放').evaluate((el) => {
      const data = (window.comparison = { lanes: 0, spec: null, startedAt: 0, readyAt: 0 })
      const send = Worker.prototype.postMessage
      Worker.prototype.postMessage = function (msg, ...args) {
        if (msg.kind === 'init' && msg.spec?.count) {
          data.lanes++
          data.spec ??= msg.spec
        }
        return send.call(this, msg, ...args)
      }
      el.addEventListener(
        'click',
        (e) => {
          if (!e.isTrusted) return
          data.startedAt = performance.now()
          const panel = el.closest('.hud-timeline')
          const observer = new MutationObserver(() => {
            const badge = panel.querySelector('button[aria-label="清除帧缓存"]')
            if (!badge?.textContent.includes('已缓存 60 帧')) return
            data.readyAt = performance.now()
            observer.disconnect()
          })
          observer.observe(panel, { subtree: true, childList: true, characterData: true })
        },
        { capture: true, once: true },
      )
    })
    await button('播放').click()
    await expect(button('清除帧缓存')).toContainText('已缓存 60 帧', { timeout: 90000 })
    await p.waitForFunction(() => window.comparison.readyAt > 0, {}, { timeout: 3000 })
    await button('暂停').click()
    const { lanes, spec: live, startedAt, readyAt } = await p.evaluate(() => window.comparison)
    assert.ok(lanes >= 2 && startedAt > 0 && readyAt > startedAt)
    assert.deepEqual(errors, [])
    for (const key of ['count', 'mode', 'interval', 'style', 'manualColor'])
      assert.deepEqual(live[key], spec[key], key)
    // Both presets must still compile to the same expression. V8 also retains
    // a source marker for symbolic pi, which is absent from the old wire.
    const strip = (o) => JSON.parse(JSON.stringify(o, (k, v) => (k === 'pi' ? undefined : v)))
    assert.deepEqual(strip(live.request.programs), spec.request.programs)
    const hash = digest(JSON.stringify(live.request.programs))
    const ms = readyAt - startedAt
    const record = {
      engine,
      browserVersion: browser.version(),
      index,
      name,
      mode,
      pass,
      version,
      lanes,
      ms,
      canvas: [live.view.width, live.view.height],
      dpr: live.view.dpr,
      domain: live.request.axes,
      programSHA256: hash,
      matchedPresets: true,
      errors,
    }
    raw.push(record)
    console.log(engine, pass, index, version, lanes, record.canvas.join('×'), ms.toFixed(1) + ' ms')
  } finally {
    await ctx.close()
  }
}
try {
  for (const version of versions) archives[version] = await serveArchive(await extract(version))
  const summary = []
  for (const [engine, api] of Object.entries({ chromium, webkit })) {
    const browser = await api.launch(engine === 'chromium' ? { channel: 'chromium' } : {})
    try {
      for (let i = 0; i < fixed.length; i++) {
        if (quick && (i === 1 || i === 3)) continue
        for (let k = 0; k < trialCount; k++)
          for (const v of [(i + k) % 2, 1 - ((i + k) % 2)]) {
            await eq(browser, engine, i, versions[v], k + 1)
          }
        const pair = versions.map((version) => {
          const rows = raw.filter((r) => r.engine === engine && r.version === version && r.index === i)
          assert.equal(rows.length, trialCount)
          const { canvas, domain, lanes, programSHA256 } = rows[0]
          for (const row of rows) {
            assert.deepEqual(row.canvas, canvas)
            assert.deepEqual(row.domain, domain)
            assert.equal(row.lanes, lanes)
            assert.equal(row.programSHA256, programSHA256)
          }
          const times = rows.map((r) => r.ms)
          return { version, canvas, lanes, times, ms: median(times) }
        })
        assert.equal(pair[0].lanes, pair[1].lanes)
        const { name, mode } = fixed[i]
        summary.push({ engine, index: i, name, mode, pair, speedup: pair[0].ms / pair[1].ms })
      }
    } finally {
      await browser.close()
    }
  }
  await writeFile(
    join(folder, quick ? 'click-smoke.json' : 'click-cache.json'),
    JSON.stringify(
      {
        viewport,
        method:
          'Trusted click event to cache badge DOM commit, production ZIP, fresh context, median of alternating runs',
        summary,
        raw,
      },
      null,
      2,
    ) + '\n',
  )
} finally {
  for (const { host } of Object.values(archives)) {
    host.close()
    host.closeAllConnections()
  }
}
