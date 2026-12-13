// The review page opens from disk and needs no HTTP server or external assets.
import { chromium, webkit, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { digest } from './release-archive.mjs'
import assert from 'node:assert/strict'
const base = resolve(process.env.V8_EVIDENCE ?? '../output/v8-screenshots')
const records = JSON.parse(await readFile(resolve(base, 'reference-0.6.0/layout.json')))
assert.equal(records.length, 30)
for (const row of records) {
  const png = await readFile(resolve(base, 'reference-0.6.0', row.engine, row.name + '.png'))
  assert.equal(digest(png), row.sha256)
}
for (const [name, engine] of Object.entries({ chromium, webkit })) {
  const browser = await engine.launch(name === 'chromium' ? { channel: name } : {})
  try {
    const p = await browser.newPage({ viewport: { width: 1440, height: 900 }, offline: true })
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('request', (req) => {
      if (!req.url().startsWith('file:')) errors.push(req.url())
    })
    await p.goto(pathToFileURL(resolve(base, 'index.html')).href + '#webkit/11-dipole')
    await expect(p.locator('#heading')).toHaveText('暗色偶极子')
    await expect(p.locator('nav button')).toHaveCount(15)
    let count = 0
    for (const source of ['chromium', 'webkit']) {
      await p.locator('[data-engine=' + source + ']').click()
      for (let k = 0; k < 15; k++) {
        await p.locator('nav button').nth(k).click()
        const state = await p.evaluate(async () => {
          const images = Array.from(document.images)
          await Promise.all(images.map((x) => x.decode()))
          const r = document.querySelector('figure').getBoundingClientRect()
          return {
            frame: [r.width, r.height],
            doc: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
            sources: images.map((x) => [x.getAttribute('src'), x.naturalWidth, x.naturalHeight]),
            broken: !document.querySelector('#failure').hidden,
          }
        })
        const row = records.find((r) => r.engine === source && Number(r.name.slice(0, 2)) === k + 1)
        const path = source + '/' + row.name + '.png'
        assert.deepEqual(state.sources, [
          [path, ...row.viewport],
          ['reference-0.6.0/' + path, ...row.viewport],
        ])
        assert.ok(
          state.frame[0] > 790 && Math.abs(state.frame[0] / state.frame[1] - row.viewport[0] / 900) < 0.001,
        )
        assert.deepEqual(state.doc, [1440, 900])
        assert.equal(state.broken, false)
        count += 2
      }
    }
    await p.locator('nav button').nth(0).click()
    await p.locator('[data-frac="50"]').click()
    await expect(p.locator('#range')).toHaveValue('50')
    const r = await p.locator('#range').boundingBox(),
      y = r.y + 0.5 * r.height
    await p.mouse.move(r.x + r.width * 0.5, y)
    await p.mouse.down()
    await p.mouse.move(r.x + r.width * 0.23, y, { steps: 5 })
    await p.mouse.up()
    const pct = Number(await p.locator('#range').inputValue())
    assert.ok(Math.abs(pct - 23) < 1)
    if (process.env.V8_GALLERY_SHOTS)
      await p.screenshot({ path: resolve(process.env.V8_GALLERY_SHOTS, name + '-full.png') })
    await p.keyboard.press('ArrowUp')
    await expect(p.locator('#heading')).toHaveText('窄屏势函数')
    await p.keyboard.press('1')
    await expect(p.locator('#range')).toHaveValue('100')
    await p.keyboard.press('3')
    await expect(p.locator('#range')).toHaveValue('0')
    for (const width of [1024, 840, 390]) {
      await p.setViewportSize({ width, height: 900 })
      await p.locator('nav button').nth(10).click()
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width)
      if (process.env.V8_GALLERY_SHOTS)
        await p.screenshot({ path: resolve(process.env.V8_GALLERY_SHOTS, name + '-' + width + '.png') })
    }
    assert.deepEqual(errors, [])
    console.log(
      JSON.stringify({
        name,
        version: browser.version(),
        originals: count,
        offline: true,
        drag: pct,
        checkedWidths: [1440, 1024, 840, 390],
        errors,
      }),
    )
  } finally {
    await browser.close()
  }
}
