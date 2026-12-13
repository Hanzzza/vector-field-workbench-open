import { openSource } from '../fixtures/equations'
import { choose } from '../fixtures/choose'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { build } from 'vite'
import { preset, grid } from '../fixtures/mvpb-browser'

test.use({ viewport: { width: 1440, height: 900 }, trace: 'off' })
const radio = (page: Page, name: string) => page.getByRole('radio', { name, exact: true })
const volume = (page: Page) => page.getByLabel('三维轨道视图')
const theme = (page: Page) => page.getByLabel('主题', { exact: true })
const rail = (page: Page, n: number) =>
  page
    .getByRole('navigation', { name: '控制栏分区' })
    .getByRole('button', { name: ['表达式','显示','分析'][n-1],exact:true })
    .click()
async function evidence(page: Page, info: TestInfo, name: string) {
  if (!process.env.V6_EVIDENCE) return
  const dir = join(process.env.V6_EVIDENCE, info.project.name)
  await mkdir(dir, { recursive: true })
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  expect(
    await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]),
  ).toEqual([1440, 900])
  if (!name.startsWith('04-')) {
    await page.evaluate(async () => {
      for (const el of document.querySelectorAll('.display-modes,.rail-tabs')) {
        await Promise.all(
          el
            .getAnimations({ subtree: true })
            .filter((a) => a.playState === 'running')
            .map((a) => a.finished.catch(() => {})),
        )
      }
    })
  }
  await page.screenshot({ path: join(dir, name + '.png'), fullPage: true })
}
test('实际 GPU 像素、粒子专属模式、可选参考箭头与 2000 条三维丝带帧率', async ({
  page,
  context,
  browser,
}, info) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.goto('/?lang=zh#workbench')
  await preset(page, '三维螺旋场')
  await rail(page, 2)
  const gl = volume(page)
  await expect(gl).toHaveAttribute('data-instances', '2197')
  await evidence(page, info, '02-3d-mode-switch-and-density')
  await page.getByLabel('箭头密度', { exact: true }).fill('10')
  await expect(gl).toHaveAttribute('data-instances', '1000')
  await radio(page, '变密度').check()
  const summary = page.getByTestId('volume-density-summary'),
    knob = page.getByLabel('整体密度', { exact: true })
  await knob.fill('0.5')
  const settled = () => expect(page.getByText('已完成采样', { exact: true })).toBeVisible()
  await settled()
  const sparse = parseInt(await summary.innerText())
  await knob.fill('2')
  await expect.poll(async () => parseInt(await summary.innerText())).toBeGreaterThan(sparse)
  await radio(page, '流动粒子').check()
  await settled()
  await expect(page.getByRole('checkbox', { name: '3D 流动粒子', exact: true })).toHaveCount(0)
  const overlay = page.getByLabel('叠加参考箭头')
  await expect(overlay).not.toBeChecked()
  await expect(gl).toHaveAttribute('data-instances', '0')
  await overlay.check()
  await expect(gl).toHaveAttribute('data-instances', '1000')
  await overlay.uncheck()
  await choose(theme(page), 'dark')
  const center = (await gl.boundingBox())!
  await page.mouse.move(center.x + center.width / 2, center.y + center.height / 2)
  await page.mouse.wheel(0, -120)
  await page.mouse.move(810, 45)
  await expect.poll(async () => Number(await gl.getAttribute('data-tail-segments'))).toBeGreaterThan(15000)
  const metrics = await gl.evaluate(async (el) => {
    let prev = 0,
      last = '',
      warm = 0
    const dt: number[] = []
    while (dt.length < 100) {
      const now = await new Promise<number>(requestAnimationFrame)
      if (last === el.dataset.particleFrame) continue
      if (warm++ > 20) dt.push(now - prev)
      prev = now
      last = el.dataset.particleFrame!
    }
    const fps = (1000 * dt.length) / dt.reduce((a, b) => a + b, 0)
    dt.sort((a, b) => a - b)
    return {
      fps,
      p50: dt[49],
      p95: dt[94],
      segments: Number(el.dataset.tailSegments),
      heads: Number(el.dataset.flowParticles),
    }
  })
  console.log('V6_RIBBON_FPS', info.project.name, browser.version(), JSON.stringify(metrics))
  expect(metrics.p95).toBeLessThanOrEqual(20)
  expect(metrics.fps).toBeGreaterThan(57)
  await evidence(page, info, '01-3d-particles-perspective-depth')
  const built = await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      lib: { entry: 'tests/fixtures/particle-optics.ts', formats: ['iife'], name: 'optics' },
    },
  })
  const fixture = Array.isArray(built) ? built[0] : built
  if (!('output' in fixture)) throw Error('缺少着色器验证模块')
  const isolated = await context.newPage()
  await isolated.addScriptTag({ content: fixture.output.find((chunk) => chunk.type === 'chunk')!.code })
  const results = await isolated.evaluate(() =>
    [false, true].map((ortho) => (window as any).optics.measureOptics(ortho)),
  )
  console.log('V6_OPTICS', info.project.name, JSON.stringify(results))
  for (const result of results)
    for (const pair of [result.heads, result.tails]) {
      expect(pair[0].diameter).toBeGreaterThan(pair[1].diameter)
      expect(pair[0].peak).toBeGreaterThan(pair[1].peak)
      expect(pair[1].peak).toBeGreaterThan(0)
    }
  await isolated.close()
  expect(errors).toEqual([])
})
test('二维一级密度、时变预设和共享时间条；二维及三维粒子随最新提交时刻运动', async ({ page }, info) => {
  await page.goto('/?lang=zh#workbench')
  await preset(page, '行波涡旋')
  await rail(page, 2)
  const knob = page.getByLabel('箭头密度', { exact: true })
  await knob.fill('45')
  await expect(grid(page)).toContainText('45 × 45')
  await radio(page, '变密度').check()
  const relative = page.getByLabel('整体密度', { exact: true })
  await relative.fill('0.5')
  await expect(page.getByText('已完成采样', { exact: true })).toBeVisible()
  const summary = page.getByTestId('density-summary'),
    sparse = parseInt(await summary.innerText())
  await relative.fill('2')
  await expect.poll(async () => parseInt(await summary.innerText())).toBeGreaterThan(sparse)
  await radio(page, '流线').check()
  await expect(page.locator('.plot canvas').first()).toHaveAttribute('data-distribution', 'densityB')
  await radio(page, '箭头网格').check()
  const time = page.getByRole('slider', { name: '时间轴 t' }),
    hud = page.getByRole('group', { name: '场时间控制' })
  await time.fill('1.25')
  await expect(hud.locator('output')).toHaveText('t = 1.25 s')
  await expect(page.getByText('已完成采样', { exact: true })).toBeVisible()
  await evidence(page, info, '03-2d-time-varying-hud')
  expect(
    await page
      .locator('.probe')
      .last()
      .evaluate((e) => e.getBoundingClientRect().bottom),
  ).toBeLessThanOrEqual(900)
  await page.setViewportSize({ width: 1024, height: 900 })
  expect(
    await page
      .locator('.probe')
      .last()
      .evaluate((e) => e.getBoundingClientRect().bottom),
  ).toBeLessThanOrEqual(900)
  await page.setViewportSize({ width: 1440, height: 900 })
  for (const dim of [2, 3]) {
    if (dim === 3) await preset(page, '含时扭转场')
    await radio(page, '流动粒子').check()
    const layer = dim === 2 ? page.getByLabel('二维流动粒子尾迹') : volume(page)
    await hud.getByRole('button', { name: '归零' }).click()
    await expect(layer).toHaveAttribute('data-field-time', '0')
    const plan = await page.getByRole('region', { name: '采样结果' }).getAttribute('data-plan-id')
    await choose(hud.getByLabel('播放倍速'), '2')
    await hud.getByRole('button', { name: '播放', exact: true }).click()
    await expect.poll(async () => Number(await layer.getAttribute('data-field-time'))).toBeGreaterThan(0.3)
    await hud.getByRole('button', { name: '暂停', exact: true }).click()
    await time.fill('2.5')
    await expect(layer).toHaveAttribute('data-field-time', '2.5')
    await expect(page.getByRole('region', { name: '采样结果' })).toHaveAttribute('data-plan-id', plan!)
    await hud.getByRole('button', { name: '归零' }).click()
    await expect(layer).toHaveAttribute('data-field-time', '0')
  }
})
test('分段滑板、源码焦点轨、提交脉冲与真实按下回弹，出版和减少动效', async ({ page }, info) => {
  await page.goto('/?lang=zh#workbench')
  await rail(page, 2)
  const plate = page.getByRole('radiogroup', { name: '分布方式' })
  const motion = await plate.evaluate(async (el) => {
    const sample = async (node: Element, pseudo: string | null, duration: number) => {
      const out: number[][] = [],
        start = performance.now()
      while (performance.now() - start < duration) {
        const now = await new Promise<number>(requestAnimationFrame)
        const m = new DOMMatrix(
          getComputedStyle(node, pseudo).transform === 'none' ? '' : getComputedStyle(node, pseudo).transform,
        )
        out.push([Math.round(now - start), +m.a.toFixed(4), +m.d.toFixed(4), +m.e.toFixed(2)])
      }
      return out
    }
    ;(el.querySelectorAll('input')[1] as HTMLInputElement).click()
    return sample(el, '::before', 230)
  })
  expect(new Set(motion.map((v) => v[3])).size).toBeGreaterThan(3)
  await radio(page, '箭头网格').check()
  await rail(page, 1)
  const p = await openSource(page),
    slot = p.locator('xpath=ancestor::*[contains(@class,"source-slot")][1]')
  await p.blur()
  await page.waitForTimeout(180)
  const focus = await slot.evaluate(async (el) => {
    const values: number[][] = [],
      start = performance.now()
    el.querySelector<HTMLElement>('[contenteditable]')!.focus()
    while (performance.now() - start < 210) {
      const now = await new Promise<number>(requestAnimationFrame)
      values.push([
        Math.round(now - start),
        +new DOMMatrix(getComputedStyle(el, '::before').transform).d.toFixed(4),
      ])
    }
    return values
  })
  expect(new Set(focus.map((v) => v[1])).size).toBeGreaterThan(3)
  await p.fill('-y+0.2*x')
  await expect(slot.locator('.commit-pulse')).toHaveCount(1)
  await expect(page.locator('.hud-main .commit-pulse')).toHaveCount(1)
  const button = page.getByRole('button', { name: '复制分享链接', exact: true })
  await button.hover()
  await evidence(page, info, '04-left-rail-tactile-focus')
  const box = (await button.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await button.evaluate((el) => {
    ;(window as any).pressFrames = []
    const monitor = (key: string) => {
      const start = performance.now()
      function frame(now: number) {
        const transform = getComputedStyle(el).transform
        const scale = transform === 'none' ? 1 : new DOMMatrix(transform).a
        ;(window as any).pressFrames.push([key, Math.round(now - start), +scale.toFixed(4)])
        if (now - start < 190) requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    }
    el.addEventListener('pointerdown', () => monitor('down'), { once: true })
    el.addEventListener('pointerup', () => monitor('up'), { once: true })
  })
  await page.mouse.down()
  await page.waitForTimeout(215)
  await page.mouse.up()
  await page.waitForTimeout(215)
  const press = await page.evaluate(() => (window as any).pressFrames as [string, number, number][])
  expect(Math.min(...press.filter((v) => v[0] === 'down').map((v) => v[2]))).toBeCloseTo(0.965, 2)
  expect(press.at(-1)![2]).toBeCloseTo(1, 2)
  if (process.env.V6_EVIDENCE) {
    const dir = join(process.env.V6_EVIDENCE, info.project.name)
    await mkdir(dir, { recursive: true })
    await writeFile(
      join(dir, 'motion.log'),
      JSON.stringify(
        { plateMsScaleXYTranslationX: motion, focusMsScaleY: focus, buttonPhaseMsScaleX: press },
        null,
        2,
      ),
    )
  }
  await page.keyboard.press('Escape')
  await choose(theme(page), 'paper')
  await expect(slot).toHaveCSS('position', 'relative')
  expect(await slot.evaluate((el) => getComputedStyle(el, '::before').display)).toBe('none')
  await page.mouse.move(810, 40)
  await evidence(page, info, '05-paper-publication')
  await choose(theme(page), 'default')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  expect(
    await plate.evaluate((el) => parseFloat(getComputedStyle(el, '::before').transitionDuration)),
  ).toBeLessThan(0.002)
  expect(
    await slot.evaluate((el) => parseFloat(getComputedStyle(el, '::before').transitionDuration)),
  ).toBeLessThan(0.002)
})

test('实际尾迹顶点随 t 变号；同一时变速度计划不重编译', async ({ page }, info) => {
  // Observe only submitted geometry. The counters never alter a vertex or clock.
  await page.addInitScript(() => {
    const state = { dim: 0, positive: 0, negative: 0 }
    Object.assign(window, { tracerObservation: state })
    function count(dx: number) {
      if (dx > 1e-6) state.positive++
      if (dx < -1e-6) state.negative++
    }
    const prev = new WeakMap<Path2D, number>()
    const move = Path2D.prototype.moveTo,
      line = Path2D.prototype.lineTo
    Path2D.prototype.moveTo = function (x, y) {
      if (state.dim === 2) prev.set(this, x)
      return move.call(this, x, y)
    }
    Path2D.prototype.lineTo = function (x, y) {
      if (state.dim === 2) {
        const old = prev.get(this)
        if (old !== undefined) count(x - old)
        prev.set(this, x)
      }
      return line.call(this, x, y)
    }
    const proto = WebGL2RenderingContext.prototype
    proto.bufferSubData = new Proxy(proto.bufferSubData, {
      apply(fn, self, args) {
        const data = args[2]
        if (state.dim === 3 && data instanceof Float32Array && data.length === 2000 * 11 * 3) {
          // Consecutive vertices on an aged ribbon run from its head to its tail.
          // Exclude transitions between unrelated ribbons by matching both transverse coordinates.
          for (let j = 0; j < 3000; j += 3)
            if (data[j + 1] === data[j + 4] && data[j + 2] === data[j + 5]) count(data[j] - data[j + 3])
        }
        return Reflect.apply(fn, self, args)
      },
    })
  })
  await page.goto('/?lang=zh#workbench')
  for (const dimension of [2, 3]) {
    if (dimension === 3) await preset(page, '三维螺旋场')
    await (await openSource(page)).fill('cos(t)')
    await (await openSource(page, 'Q')).fill('0')
    if (dimension === 3) await (await openSource(page, 'R')).fill('0')
    await radio(page, '流动粒子').check()
    const hud = page.getByRole('group', { name: '场时间控制' }),
      layer = dimension === 2 ? page.getByLabel('二维流动粒子尾迹') : volume(page)
    for (const [t, sign] of [
      [0, 1],
      [3, -1],
    ]) {
      await hud.getByRole('slider').fill(String(t))
      await expect(layer).toHaveAttribute('data-field-time', String(t))
      await hud.getByRole('button', { name: '播放', exact: true }).click()
      await expect
        .poll(async () => Number(await layer.getAttribute('data-field-time')))
        .toBeGreaterThan(t + 0.4)
      const obs = await page.evaluate(async (dim) => {
        const s = (window as any).tracerObservation
        Object.assign(s, { dim, positive: 0, negative: 0 })
        await new Promise((resolve) => setTimeout(resolve, 120))
        s.dim = 0
        return { positive: s.positive, negative: s.negative }
      }, dimension)
      expect(obs.positive + obs.negative).toBeGreaterThan(200)
      expect((sign === 1 ? obs.positive : obs.negative) / (obs.positive + obs.negative)).toBeGreaterThan(0.97)
      console.log('V6_TRACER_DIRECTION', info.project.name, dimension, t, JSON.stringify(obs))
      await hud.getByRole('button', { name: '暂停', exact: true }).click()
    }
  }
})
