// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { openSource } from '../fixtures/equations'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { mkdir, writeFile, appendFile } from 'node:fs/promises'
import { join } from 'node:path'
import { bytes, download, openDetails, preset, trackWorkers } from '../fixtures/mvpb-browser'
import { choose } from '../fixtures/choose'
import { measureOrbit } from '../fixtures/volume-orbit'

const root = process.env.V8_EVIDENCE
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const combo = (p: Page, name: string) => p.getByRole('combobox', { name, exact: true })
const ready = (p: Page) => p.getByText('已完成采样', { exact: true }).waitFor()
const plane = (p: Page) => p.locator('.plot canvas').first()
const volume = (p: Page) => p.getByLabel('三维轨道视图')
const sent = (p: Page) => p.evaluate(() => Number(document.documentElement.dataset.sent ?? 0))
const viewport = (p: Page, width: number) => p.setViewportSize({ width, height: 900 })
const settle = async (p: Page) => {
  await p.evaluate(() => document.fonts.ready)
  await p.waitForTimeout(330)
}
async function begin(p: Page) {
  await viewport(p, 1440)
  await trackWorkers(p)
  await p.goto('/?lang=zh#workbench')
  await ready(p)
}
async function rail(p: Page) {
  await p.locator('.rail-tabs button').nth(1).click()
  await settle(p)
}
async function mode(p: Page, name: string) {
  await p.getByRole('radio', { name, exact: true }).check()
  await ready(p)
  await settle(p)
}
async function log(i: TestInfo, name: string, measurement: object) {
  const data = JSON.stringify({ engine: i.project.name, name, ...measurement })
  console.log('V8_FEEDBACK ' + data)
  if (root) {
    const dest = join(root, 'verification')
    await mkdir(dest, { recursive: true })
    await appendFile(join(dest, 'feedback.log'), data + '\n')
  }
}
async function save(i: TestInfo, name: string, data: Buffer | string) {
  if (!root) return
  const dest = join(root, 'verification', i.project.name)
  await mkdir(dest, { recursive: true })
  await writeFile(join(dest, name), data)
}
async function shot(p: Page, i: TestInfo, name: string) {
  await settle(p)
  const layout = await p.evaluate(() => {
    const el = document.querySelector<HTMLElement>('.equation-rail')!
    const markup = el.querySelector<HTMLElement>('.ML__latex')!
    const a = markup.getBoundingClientRect(),
      b = el.getBoundingClientRect()
    return {
      viewport: [innerWidth, innerHeight],
      doc: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
      math: [a.width, a.height],
      top: a.top - b.top,
      bottom: b.bottom - a.bottom,
      scroll: el.scrollWidth - el.clientWidth,
      head: document.querySelector('.hud-main')!.getBoundingClientRect().height,
    }
  })
  expect(layout.doc).toEqual(layout.viewport)
  expect(Math.min(layout.top, layout.bottom)).toBeGreaterThanOrEqual(0)
  expect(layout.head).toBe(44)
  if (name.startsWith('16') || name.startsWith('17') || name.startsWith('18'))
    expect(layout.scroll).toBeLessThanOrEqual(1)
  await log(i, name, layout)
  if (root) {
    const dest = join(root, i.project.name)
    await mkdir(dest, { recursive: true })
    await p.screenshot({ path: join(dest, name + '.png'), fullPage: true })
  }
}
async function exportSvg(p: Page, three = false) {

  const data = (await bytes(await download(p, '导出 SVG'))).toString()
  expect(data).not.toMatch(/<image\b|data:image|foreignObject|NaN|Infinity/i)
  return data
}
async function colourEvidence(p: Page, xml: string, raster?: Buffer) {
  const evidence = await plane(p).evaluate(
    async (node, { xml, encoded }) => {
      const d = new DOMParser().parseFromString(xml, 'image/svg+xml')
      if (d.querySelector('parsererror')) throw Error('invalid vector document')
      const c = node as HTMLCanvasElement
      const arrows = Array.from(d.querySelectorAll<SVGPathElement>('path[data-kind="arrow"]'))
      const labels = Array.from(d.querySelectorAll('text')).filter((l) => Number(l.getAttribute('y')) < 64)
      const measurable = document.createElement('canvas').getContext('2d')!
      measurable.font = '12px system-ui,sans-serif'
      const rects = labels.map((l) => {
        const w = measurable.measureText(l.textContent!).width
        let x = Number(l.getAttribute('x'))
        if (l.getAttribute('text-anchor') === 'end') x -= w
        if (l.getAttribute('text-anchor') === 'middle') x -= w/2
        return { x, x1: x + w, y: Number(l.getAttribute('y')) }
      })
      const overlaps = rects.some((r, i) =>
        rects.some((s, j) => j > i && Math.abs(r.y - s.y) < 11.5 && r.x1 > s.x && r.x < s.x1),
      )
      const scale = d.querySelector('g[data-kind=scales]')!
      const swatches = Array.from(scale.querySelectorAll('rect'))
      const key = Array.from(d.querySelectorAll('path:not([data-kind])[stroke]')).filter((q) => {
        const pair = q.getAttribute('d')?.match(/^M([^ ]+) ([^ ]+) L([^ ]+) ([^ ]+)/)
        return pair && +pair[2] < 50 && +pair[2] >= 20 && +pair[2] === +pair[4]
      })
      const fit = c.width / c.clientWidth
      const live = c.getContext('2d')!.getImageData(0, 0, c.width, c.height)
      let image: ImageData | undefined
      if (encoded) {
        const img = new Image()
        img.src = 'data:image/png;base64,' + encoded
        await img.decode()
        const ref = document.createElement('canvas')
        ref.width = img.width
        ref.height = img.height
        const ctx = ref.getContext('2d')!
        ctx.drawImage(img, 0, 0)
        image = ctx.getImageData(0, 0, img.width, img.height)
      }
      const matches = (data: ImageData, x: number, y: number, rgb: number[], tol: number) => {
        const k = Math.min(data.width / c.clientWidth, data.height / c.clientHeight)
        const j = Math.floor(y * k + (data.height - k * c.clientHeight) / 2),
          i = Math.floor(x * k + (data.width - k * c.clientWidth) / 2)
        const l = Math.ceil(3 * k)
        for (let v = j - l; v <= j + l; v++)
          for (let u = i - l; u <= i + l; u++) {
            const at = 4 * (v * data.width + u)
            if (rgb.every((value, ch) => Math.abs(value - data.data[at + ch]) <= tol)) return true
          }
        return false
      }
      const clip = JSON.parse(c.dataset.plotClip!)
      let total = 0,
        seen = 0,
        png = 0
      const colours = new Set<string>(),
        mapped = new Set<string>()
      for (const arrow of arrows) {
        const ink = arrow.parentElement!.getAttribute('stroke')!
        const rgb = ink
          .slice(1)
          .match(/.{2}/g)!
          .map((a) => parseInt(a, 16))
        const [x1, y1, x2, y2] = arrow
          .getAttribute('d')!
          .match(/[-+]?\d*\.?\d+(?:e[-+]?\d+)?/gi)!
          .map(Number)
        const x = (x1 + x2) / 2,
          y = (y1 + y2) / 2
        if (x < clip.x + 6 || x > clip.x + clip.width - 6 || y < clip.y + 6 || y > clip.y + clip.height - 6)
          continue
        total++
        colours.add(ink)
        if (matches(live, x, y, rgb, 32)) {
          seen++
          mapped.add(ink)
        }
        if (image && matches(image, x, y, rgb, 3)) png++
      }
      return {
        total,
        seen,
        png,
        liveColors: mapped.size,
        colors: colours.size,
        swatches: swatches.length,
        fit,
        overlaps,
        keyColors: new Set(key.map((k) => k.getAttribute('stroke'))).size,
        halo: d.querySelectorAll('path[data-kind=glyph-halo]').length,
      }
    },
    { xml, encoded: raster?.toString('base64') },
  )
  expect(evidence.total).toBeGreaterThan(65)
  expect(evidence.overlaps).toBe(false)
  expect(evidence.seen / evidence.total).toBeGreaterThan(0.78)
  if (raster) expect(evidence.png / evidence.total).toBeGreaterThan(0.95)
  return evidence
}
test('面密度按局部场强着色，图例与双护套及 4K 文件一致', async ({ page: p }, i) => {
  await begin(p)
  await preset(p, '电偶极子（三维截面）')
  await rail(p)
  await mode(p, '变密度')
  await expect(combo(p, '配色')).toContainText('渐变 · 局部场强')
  await expect(combo(p, '色标映射')).toBeVisible()
  await expect(combo(p, '色标范围')).toBeVisible()
  await expect(button(p, '重定标')).toBeVisible()
  const before = await sent(p)
  await shot(p, i, '16-density-color')
  const xml = await exportSvg(p)
  const png = await bytes(await download(p, '导出 PNG'))
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([3840, 2160])
  const measurements = await colourEvidence(p, xml, png)
  expect(measurements.liveColors).toBeGreaterThan(20)
  expect(measurements.keyColors).toBe(3)
  expect(measurements.swatches).toBe(32)
  await save(i, 'density.svg', xml)
  await save(i, 'density-4k.png', png)
  await choose(combo(p, '配色'), 'solid')
  const solid = await colourEvidence(p, await exportSvg(p))
  expect([solid.colors, solid.swatches, solid.keyColors]).toEqual([1, 0, 1])
  await choose(combo(p, '配色'), 'viridis')
  await choose(combo(p, '色标映射'), 'log')
  await expect(plane(p)).toHaveAttribute('data-color-scale', 'log')
  await button(p, '重定标').click()
  expect(await sent(p)).toBe(before)
  await rail(p)
  await button(p, '2 个定义').click()
  await expect(p.locator('.formula-sheet .math-row')).toHaveCount(3)
  await expect(p.locator('.formula-sheet [data-latex*="sqrt"]')).toHaveCount(2)
  await expect(p.locator('.equation-rail .ML__mfrac')).toHaveCount(4)
  await shot(p, i, '17-notation')
  await p.keyboard.press('Escape')
  await expect(p.locator('.formula-sheet')).toBeHidden()
  await choose(combo(p, '主题'), 'dark')
  await choose(combo(p, '背景标量'), 'magnitude')
  await expect(plane(p)).toHaveAttribute('data-background', 'magnitude')
  await ready(p)
  await viewport(p, 1024)
  await rail(p)
  await shot(p, i, '18-density-heat-narrow')
  const heatXml = await exportSvg(p)
  expect(heatXml).toContain('高对比叠绘')
  const heat = await colourEvidence(p, heatXml)
  expect(heat.swatches).toBe(32)
  expect(heat.halo).toBeGreaterThanOrEqual(heat.colors * 2)
  expect(heat.liveColors).toBeGreaterThan(15)
  await save(i, 'density-heat.svg', heatXml)
  await log(i, 'density', { measurements, solid, heat, styleSamples: 0 })
})
test('有效公式适配根号、长整式与势函数，错误草稿只标记旧快照', async ({ page: p }, i) => {
  await begin(p)
  await viewport(p, 1024)
  await preset(p, '抛物势与等势线')
  const rail = p.locator('.equation-rail')
  await expect(rail.locator('.stage-math')).toHaveAttribute('data-latex', /\\nabla\\Phi/)
  await preset(p, '点源（三维截面）')
  await (await openSource(p)).fill(
    'sqrt(1+sqrt(x^2+y^2))/(1+x^2)+sin(pi*x)*cos(pi*y)+sqrt(x^2+1)/(1+y^2)+cos(3*pi*x)*sin(5*pi*y)+sin(x+y)+cos(x-y)',
  )
  await ready(p)
  await settle(p)
  const details = await rail.evaluate((el) => {
    const rect = el.getBoundingClientRect()
    const m = el.querySelector('.ML__latex')!.getBoundingClientRect()
    const scroll = el.scrollWidth - el.clientWidth
    el.scrollLeft = el.scrollWidth
    return {
      font: parseFloat(getComputedStyle(el.querySelector('.stage-math')!).fontSize),
      scroll,
      end: el.scrollLeft,
      height: m.height,
      above: m.top - rect.top,
      below: rect.bottom - m.bottom,
    }
  })
  expect(details.scroll).toBeGreaterThan(20)
  expect(details.end).toBeGreaterThan(0)
  expect(Math.min(details.above, details.below)).toBeGreaterThanOrEqual(0)
  // Opening the sheet must not send a line break back to the previous editor.
  const equation = await rail.getAttribute('aria-label')
  await expect((await openSource(p)).locator('.cm-line')).toHaveCount(1)
  await rail.focus()
  await expect(rail).toBeFocused()
  await rail.press('Enter')
  await expect(p.locator('.formula-sheet .math-row').first()).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(p.locator('.formula-sheet')).toBeHidden()
  await expect((await openSource(p)).locator('.cm-line')).toHaveCount(1)
  await expect(rail).toHaveAttribute('aria-label', equation!)
  const html = await rail.innerHTML()
  await (await openSource(p)).fill('sqrt(')
  await expect(p.locator('.snapshot .stale-label')).toHaveText('保留的有效表达式')
  expect(await rail.innerHTML()).toEqual(html)
  await (await openSource(p)).fill('-y')
  await ready(p)
  await expect(p.locator('.stale-label')).toHaveCount(0)
  await log(i, 'long-equation', details)
})

async function watchEquation(p: Page) {
  await settle(p)
  await p.evaluate(() => {
    const host = document.querySelector<HTMLElement>('.snapshot')!
    const node = host.querySelector<HTMLElement>('.stage-math')!
    const result = { mutations: 0, stale: 0, replaced: 0, positions: [] as number[][], clock: [] as string[] }
    const take = () => {
      const r = node.getBoundingClientRect()
      const inner = node.querySelector('.ML__latex')!.getBoundingClientRect()
      result.positions.push([r.x, r.y, r.width, r.height, inner.x, inner.y, inner.width, inner.height])
      result.clock.push(document.querySelector('.hud-timeline output,.parameter .reading')?.textContent ?? '')
      if (document.querySelector('.snapshot .stale-label')) result.stale++
      if (document.querySelector('.snapshot .stage-math') !== node) result.replaced++
    }
    const m = new MutationObserver((records) => {
      result.mutations += records.length
    })
    m.observe(host, { attributes: true, subtree: true, childList: true, characterData: true })
    let frame = 0
    const tick = () => {
      take()
      frame = requestAnimationFrame(tick)
    }
    tick()
    Object.assign(window, {
      endWatch: () => {
        cancelAnimationFrame(frame)
        take()
        result.mutations += m.takeRecords().length
        m.disconnect()
        return result
      },
    })
  })
}
async function readEquation(p: Page, i: TestInfo, name: string) {
  const r = await p.evaluate(() =>
    (
      window as unknown as {
        endWatch: () => {
          mutations: number
          stale: number
          replaced: number
          positions: number[][]
          clock: string[]
        }
      }
    ).endWatch(),
  )
  const metrics = r.positions[0].map((_, index) => {
    const values = r.positions.map((x) => x[index])
    return Math.max(...values) - Math.min(...values)
  })
  const stats = {
    frames: r.positions.length,
    states: new Set(r.clock).size,
    mutations: r.mutations,
    stale: r.stale,
    replaced: r.replaced,
    maxShift: Math.max(...metrics),
  }
  await save(i, name + '.json', JSON.stringify(r) + '\n')
  await log(i, name, stats)
  expect(stats.frames).toBeGreaterThan(10)
  expect(stats.states).toBeGreaterThan(2)
  expect([r.mutations, r.stale, r.replaced, ...metrics]).toEqual(Array(11).fill(0))
}
test('实时网格、粒子、参数拖动和缓存回放中公式零变更、零晃动', async ({ page: p }, i) => {
  test.setTimeout(65000)
  await begin(p)
  await preset(p, '可调剪切场')
  const slider = p.getByRole('slider', { name: 'a 滑块' })
  await slider.scrollIntoViewIfNeeded()
  const box = (await slider.boundingBox())!
  await watchEquation(p)
  await p.mouse.move(box.x + box.width * 0.57, box.y + box.height / 2)
  await p.mouse.down()
  await p.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2, { steps: 17 })
  await p.mouse.up()
  await ready(p)
  await settle(p)
  await readEquation(p, i, 'slider')
  await preset(p, '呼吸源汇')
  await rail(p)
  for (const [id, label, cache] of [
    ['live-grid', '箭头网格', false],
    ['live-particles', '流动粒子', false],
    ['cache-plane', '变密度', true],
    ['cache-space', '全局流线', true],
  ] as const) {
    if (id === 'cache-space') {
      await preset(p, '含时扭转场')
      await viewport(p, 1024)
      await rail(p)
    }
    await mode(p, label)
    await watchEquation(p)
    await button(p, '播放').click()
    if (cache) await expect(button(p, '清除帧缓存')).toContainText('已缓存 240 帧', { timeout: 15000 })
    await expect(button(p, '暂停')).toBeVisible()
    const count = await sent(p)
    await p.evaluate(async () => {
      for (let k = 0; k < 50; k++) await new Promise(requestAnimationFrame)
    })
    if (cache) expect(await sent(p)).toBe(count)
    else expect(await sent(p)).toBeGreaterThan(count)
    await button(p, '暂停').click()
    await ready(p)
    await readEquation(p, i, id)
    if (id === 'cache-plane') {
      await p.getByLabel('时间轴 t').press('End')
      await expect(plane(p)).toHaveAttribute('data-field-time', '10')
      const xml = await exportSvg(p)
      expect(xml).toContain('data-field-time="10"')
      const png = await bytes(await download(p, '导出 PNG'))
      const archive = await colourEvidence(p, xml, png)
      expect(archive.liveColors).toBeGreaterThan(20)
      await save(i, 'cached-density.svg', xml)
      await save(i, 'cached-density-4k.png', png)
      await log(i, 'cache-pixels', archive)
      expect(await sent(p)).toBe(count)
    }
  }
})

async function projections(page: Page, xml: string, kind: 'arrow' | 'global' | 'streamline') {
  return page.evaluate(
    ({ text, kind }) => {
      const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
      if (doc.querySelector('parsererror')) throw Error('invalid projection')
      const top = doc.documentElement
      const scale = Number(top.getAttribute('data-css-scale'))
      const data = Array.from(doc.querySelectorAll('path[data-kind="' + kind + '"]'), (el) => ({
        u: Number(el.getAttribute('data-depth')),
        w: Number(el.getAttribute('stroke-width')) / scale,
        color: el.getAttribute('data-color') ?? el.getAttribute('stroke'),
      }))
      const widths = data.map((v) => v.w)
      const mean = (rows: typeof data) => rows.reduce((sum, r) => sum + r.w, 0) / rows.length
      const byDepth = data.slice().sort((x, y) => x.u - y.u)
      const k = Math.ceil(data.length / 10)
      const min = Math.min(...widths),
        max = Math.max(...widths)
      return {
        projection: top.getAttribute('data-projection'),
        paths: data.length,
        cones: doc.querySelectorAll('[data-kind="direction-cone"]').length,
        scaleCount: doc.querySelectorAll('[data-kind=scale] rect').length,
        colors: new Set(data.map((x) => x.color)).size,
        min,
        max,
        near: mean(byDepth.slice(-k)),
        far: mean(byDepth.slice(0, k)),
      }
    },
    { text: xml, kind },
  )
}
async function orbitSample(p: Page, i: TestInfo, name: string) {
  const el = volume(p)
  await ready(p)
  await settle(p)
  const posts = await sent(p)
  const before = Number(await el.getAttribute('data-mesh-builds'))
  const { frames, gpu } = await measureOrbit(p, el)
  const sorted = frames.slice().sort((a, b) => a - b)
  const fps = 60000 / frames.reduce((a, b) => a + b, 0)
  const meshes = Number(await el.getAttribute('data-mesh-builds')) - before
  const result = await el.evaluate((c) => {
    const g = (c as HTMLCanvasElement).getContext('webgl2')!
    return {
      instances: Number(c.getAttribute('data-instances')),
      ribbons: Number(c.getAttribute('data-ribbons')),
      glError: g.getError(),
      ribbonInstances: Number(document.documentElement.dataset.ribbonInstances ?? 0),
    }
  })
  const workerDelta = (await sent(p)) - posts
  await log(i, name, { ...result, fps, gpu, p50: sorted[29], p95: sorted[56], workerDelta, meshes, frames })
  expect([meshes, workerDelta, result.glError]).toEqual([0, 0, 0])
  if (name === 'orbit-lines') {
    expect(result.ribbons).toBeGreaterThan(500)
    expect(result.ribbonInstances).toEqual(result.ribbons)
  }
  expect(sorted[56]).toBeLessThanOrEqual(21)
  expect(fps).toBeGreaterThan(53)
}
// Playwright's screencast perturbs WebKit rAF timestamps even on a blank
// page. Keep the action trace, DOM snapshots and explicit visual checks,
// but don't continuously read out the framebuffer while timing the camera.
const orbitTest = test.extend({
  trace: { mode: 'retain-on-failure', screenshots: false },
})
orbitTest('透视三维网格和泊松箭头，21³ 与 4000 支旋转零采样', async ({ page: p }, i) => {
  test.setTimeout(50000)
  await begin(p)
  await preset(p, '三维螺旋场')
  await rail(p)
  const gl = volume(p)
  await expect(gl).toHaveAttribute('data-instances', '2197')
  await shot(p, i, '19-depth-arrows')
  await p.getByRole('slider', { name: '箭头密度', exact: true }).fill('21')
  await expect(gl).toHaveAttribute('data-instances', '9261')
  await orbitSample(p, i, 'orbit-grid')
  await button(p, '重置三维视角').click()
  await mode(p, '变密度')
  await p.getByRole('slider', { name: '整体密度' }).fill('2')
  await expect(gl).toHaveAttribute('data-instances', '4000')
  await choose(combo(p, '主题'), 'dark')
  await shot(p, i, '20-depth-density')
  await orbitSample(p, i, 'orbit-density')
  const xml = await exportSvg(p, true)
  await save(i, 'perspective-arrows.svg', xml)
  const arrow = await projections(p, xml, 'arrow')
  expect(arrow.projection).toBe('perspective')
  expect(arrow.paths).toBe(4000)
  expect(arrow.near).toBeGreaterThan(arrow.far * 1.6)
  const before = await sent(p)
  await button(p, 'XY').click()
  await settle(p)
  const technical = await projections(p, await exportSvg(p, true), 'arrow')
  expect(technical.projection).toBe('orthographic')
  expect(technical.min).toBe(technical.max)
  expect(await sent(p)).toBe(before)
  await log(i, 'arrow-projection', { arrow, technical })
})
orbitTest('透视丝带与方向锥，点击种子、全局配色、正交回退和近裁剪', async ({ page: p }, i) => {
  test.setTimeout(55000)
  const errors: string[] = []
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  p.on('pageerror', (e) => errors.push(e.message))
  await p.addInitScript(() => {
    const proto = WebGL2RenderingContext.prototype
    proto.drawElementsInstanced = new Proxy(proto.drawElementsInstanced, {
      apply(fn, ctx, args) {
        if (args[0] === ctx.TRIANGLES && args[1] === 6 && args[4] > 0)
          document.documentElement.dataset.ribbonInstances = String(args[4])
        return Reflect.apply(fn, ctx, args)
      },
    })
  })
  await begin(p)
  await preset(p, '三维螺旋场')
  const gl = volume(p)
  await button(p, '在探针处放种').click()
  await expect(gl).toHaveAttribute('data-lines', /^[1-9]/)
  await ready(p)
  const seedXml = await exportSvg(p, true)
  const seed = await projections(p, seedXml, 'streamline')
  expect(seed.max).toBeGreaterThan(seed.min)
  expect(seed.cones).toBeGreaterThan(0)
  expect(Number(await gl.getAttribute('data-ribbons'))).toBe(seed.paths)
  await save(i, 'seed-ribbons.svg', seedXml)
  await preset(p, '三维螺旋场')
  await rail(p)
  await mode(p, '全局流线')
  await expect(gl).toHaveAttribute('data-global-segments', /^[1-9]/)
  await ready(p)
  await choose(combo(p, '主题'), 'dark')
  await expect(combo(p, '配色')).toContainText('渐变 · 局部场强')
  await shot(p, i, '21-perspective-ribbons')
  await orbitSample(p, i, 'orbit-lines')
  await button(p, '重置三维视角').click()
  await settle(p)
  const before = await sent(p)
  const xml = await exportSvg(p, true)
  const colour = await projections(p, xml, 'global')
  expect(colour.projection).toBe('perspective')
  expect(colour.max).toBeGreaterThanOrEqual(2.8)
  expect(colour.max).toBeLessThanOrEqual(4.0)
  expect(colour.min).toBeLessThanOrEqual(1.2)
  expect(colour.min).toBeGreaterThanOrEqual(0.8)
  expect(colour.near).toBeGreaterThan(2 * colour.far)
  expect(colour.cones).toBeGreaterThan(40)
  expect(colour.colors).toBeGreaterThan(12)
  expect(colour.scaleCount).toBe(32)
  await save(i, 'global-ribbons.svg', xml)
  await viewport(p, 1024)
  await rail(p)
  await shot(p, i, '22-perspective-narrow')
  await choose(combo(p, '配色'), 'solid')
  const flat = await projections(p, await exportSvg(p, true), 'global')
  expect(flat.colors).toBe(1)
  expect(flat.scaleCount).toBe(0)
  await choose(combo(p, '配色'), 'viridis')
  const ortho = []
  for (const axis of ['XY', 'XZ', 'YZ']) {
    await button(p, axis).click()
    await settle(p)
    const orthoXml = await exportSvg(p, true)
    const projected = await projections(p, orthoXml, 'global')
    expect(projected.projection).toBe('orthographic')
    expect(projected.min).toBeCloseTo(1.65, 8)
    expect(projected.max).toBe(projected.min)
    ortho.push({ axis, ...projected })
    if (axis === 'XZ') {
      await save(i, 'orthographic-ribbons.svg', orthoXml)
      await rail(p)
      await shot(p, i, '23-orthographic')
    }
  }
  await openDetails(p, '深度与透明度')
  await p.getByLabel('前景剖切').fill('.42')
  const cut = await projections(p, await exportSvg(p, true), 'global')
  expect(cut.paths).toBeLessThan(ortho[2].paths)
  expect(cut.cones).toBeLessThan(ortho[2].cones)
  expect(cut.paths).toBeGreaterThan(100)
  const posts = (await sent(p)) - before
  expect(posts).toBe(0)
  expect(errors).toEqual([])
  await log(i, 'ribbon-projection', { seed, colour, flat, ortho, cut, posts })
})
