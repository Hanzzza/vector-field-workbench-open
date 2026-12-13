import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { appendFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { choose } from '../fixtures/choose'
import { bytes, download, importText, openDetails, preset } from '../fixtures/mvpb-browser'

test.use({ viewport: { width: 1440, height: 900 } })
const evidence = process.env.V8_EVIDENCE
const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const combo = (p: Page, name: string) => p.getByRole('combobox', { name, exact: true })
const tab = (p: Page, i: number) => p.locator('.rail-tabs button').nth(i)
const ready = (p: Page) => p.getByText('已完成采样', { exact: true }).waitFor()
const idle = (p: Page) => p.waitForTimeout(335)
const drawer = (p: Page) => p.locator('summary', { hasText: '采样范围与箭头样式' })
const canvas = (p: Page) => p.locator('.plot canvas').first()

async function log(i: TestInfo, name: string, record: object) {
  if (!evidence) return
  const dest = join(evidence, 'verification')
  await mkdir(dest, { recursive: true })
  await appendFile(
    join(dest, 'motion.log'),
    JSON.stringify({ engine: i.project.name, name, ...record }) + '\n',
  )
}

async function shot(p: Page, i: TestInfo, name: string) {
  await p.evaluate(async () => {
    await document.fonts.ready
  })
  await idle(p)
  const layout = await p.evaluate(() => {
    const rect = (selector: string) => {
      const r = document.querySelector(selector)?.getBoundingClientRect()
      return r ? [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 10) / 10) : null
    }
    const croppedMath = [...document.querySelectorAll('math-field')]
      .map((el) => el.shadowRoot?.querySelector('[part=content]'))
      .filter((el) => el && el.scrollWidth > el.clientWidth + 2).length
    const elements = document.querySelectorAll<HTMLElement>(
      'button,.columns,.samples,.probe,.probe-metric,.hud-main,.mast,.model-band,.coord-number span,.preset-menu,.preview-meta,.preset-formula',
    )
    return {
      croppedMath,
      viewport: [innerWidth, innerHeight],
      document: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
      plot: rect('.plot,.volume-plot'),
      first: rect('#rail-0 [data-source] .source-editor'),
      modes: rect('.display-modes'),
      probe: rect('.probe'),
      overflow: [...elements]
        .filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2)
        .map((el) => [el.className, el.textContent?.slice(0, 20), el.scrollWidth, el.clientWidth]),
    }
  })
  await log(i, name, layout)
  expect(layout.croppedMath).toBe(0)
  expect(layout.document).toEqual(layout.viewport)
  expect(layout.overflow).toEqual([])
  if (!evidence) return
  await mkdir(join(evidence, i.project.name), { recursive: true })
  await p.screenshot({ path: join(evidence, i.project.name, name + '.png'), fullPage: true })
}

async function begin(p: Page) {
  await p.addInitScript(() => {
    Worker.prototype.postMessage = new Proxy(Worker.prototype.postMessage, {
      apply(fn, worker, args) {
        const d = document.documentElement.dataset,
          msg = args[0]
        d.sent = String(Number(d.sent ?? 0) + 1)
        if (msg.axes && msg.id !== undefined) d.samples = String(Number(d.samples ?? 0) + 1)
        return Reflect.apply(fn, worker, args)
      },
    })
  })
  await p.goto('/?lang=zh#workbench')
  await ready(p)
  await p.getByText('离线就绪', { exact: true }).waitFor()
  await idle(p)
}
const sent = (p: Page) => p.evaluate(() => Number(document.documentElement.dataset.sent ?? 0))

const effects = {
  menuY: ['.menu-rail', '', 'm42'],
  menuX: ['.menu-rail', '', 'm41'],
  navigation: ['.rail-tabs', '::after', 'm41'],
  drawerOpen: ['.controls-detail', '', 'height'],
  drawerClose: ['.controls-detail', '', 'height'],
  focus: ['.rail-edge', '', 'm41'],
  restore: ['.rail-edge', '', 'm41'],
  collapse: ['.rail-edge', '', 'm41'],
  expand: ['.rail-edge', '', 'm41'],
  dimension3: ['.dimensions', '::before', 'm41'],
  dimension2: ['.dimensions', '::before', 'm41'],
  distribution: ['.display-modes', '::before', 'm41'],
  XY: ['.volume-plot canvas', '', 'turn'],
  XZ: ['.volume-plot canvas', '', 'turn'],
  YZ: ['.volume-plot canvas', '', 'turn'],
  iso: ['.volume-plot canvas', '', 'turn'],
} as const

// Sample actual transforms (including pseudo-elements), DOM heights and camera
// interpolation on the browser clock. Include raw observations for independent audits.
async function measure(
  p: Page,
  i: TestInfo,
  name: keyof typeof effects,
  act: () => Promise<void>,
  change: 'none' | 'viewport' | 'field' = 'none',
) {
  const [selector, pseudo, metric] = effects[name]
  await p.evaluate(
    ({ selector, pseudo, metric }) => {
      const el = document.querySelector<HTMLElement>(selector)!
      const data = document.documentElement.dataset
      const sent = Number(data.sent ?? 0),
        samples = Number(data.samples ?? 0)
      const target = document.querySelector('.plot canvas,.volume-plot canvas')!
      let resize = -1
      const observer = new ResizeObserver(() => resize++)
      observer.observe(target)
      const frames: number[][] = []
      const start = performance.now()
      delete data.capture
      delete data.done
      function next(t: number) {
        const transform = (node: Element, part: string) => {
          const text = getComputedStyle(node, part || null).transform
          return text === 'none' ? new DOMMatrix() : new DOMMatrix(text)
        }
        const v =
          metric === 'turn'
            ? Number(el.dataset.turn ?? 0)
            : metric === 'height'
              ? el.getBoundingClientRect().height
              : transform(el, pseudo)[metric]
        const row = [+(t - start).toFixed(2), +v.toFixed(5)]
        if (metric === 'height') {
          const mat = transform(el.querySelector('summary')!, '::after')
          row.push(+((Math.atan2(mat.m12, mat.m11) * 180) / Math.PI).toFixed(1))
        }
        frames.push(row)
        if (!data.done || t - Number(data.done) < 375) {
          requestAnimationFrame(next)
          return
        }
        observer.disconnect()
        data.capture = JSON.stringify({
          frames,
          resize,
          workerDelta: Number(data.sent ?? 0) - sent,
          geometryDelta: Number(data.samples ?? 0) - samples,
        })
      }
      requestAnimationFrame(next)
    },
    { selector, pseudo, metric },
  )
  await act()
  await p.evaluate(() => {
    document.documentElement.dataset.done = String(performance.now())
  })
  await p.waitForFunction(() => !!document.documentElement.dataset.capture)
  const result = await p.evaluate(
    () =>
      JSON.parse(document.documentElement.dataset.capture!) as {
        frames: number[][]
        resize: number
        workerDelta: number
        geometryDelta: number
      },
  )
  const { frames, geometryDelta, workerDelta } = result
  const positions = new Set(frames.map((f) => f[1])).size
  const active = frames.map((f, j) => (j && f[1] !== frames[j - 1][1] ? j : 0)).filter(Boolean)
  const gaps = frames
    .slice(Math.max(1, active[0] ?? 0), (active.at(-1) ?? frames.length) + 1)
    .map((f, j) => +(f[0] - frames[j + Math.max(0, (active[0] ?? 1) - 1)][0]).toFixed(2))
    .sort((a, b) => a - b)
  const stats = {
    positions,
    p50: gaps[Math.ceil(gaps.length * 0.5) - 1],
    p95: gaps[Math.ceil(gaps.length * 0.95) - 1],
    max: gaps.at(-1),
  }
  await log(i, name, { ...stats, change, metric, ...result })
  console.log(
    'V8_MOTION',
    i.project.name,
    name,
    JSON.stringify({ ...stats, resize: result.resize, workerDelta, geometryDelta }),
  )
  expect(positions).toBeGreaterThan(2)
  if (metric === 'height') expect(new Set(frames.map((f) => f[2])).size).toBeGreaterThan(2)
  if (change === 'none') {
    expect(result.resize).toBe(0)
    expect(workerDelta).toBe(0)
  } else if (change === 'viewport') {
    expect(result.resize).toBe(1)
    expect(workerDelta).toBe(0)
  } else {
    expect(geometryDelta).toBe(1)
    expect(workerDelta).toBe(1)
  }
}

test('分区联动、抽屉折返、预设方向预览、专注与整栏开合', async ({ page: p }, i) => {
  test.setTimeout(55000)
  await begin(p)
  const count = await sent(p)
  await shot(p, i, '01-light')
  // A 32-colour key should contain only its assigned colours, with no
  // anti-aliased slivers of the paper showing between adjacent rectangles.
  const swatch = await canvas(p).evaluate((node) => {
    const c = node as HTMLCanvasElement
    const row = c.getContext('2d')!.getImageData(0, 4, c.width, 1).data
    const pixels = new Uint32Array(row.buffer)
    let start = 0,
      end = 0,
      run = 0
    for (let k = 0; k < pixels.length; k++) {
      if (pixels[k] === pixels[0]) {
        run = k + 1
        continue
      }
      if (k + 1 - run > end - start) {
        start = run
        end = k + 1
      }
    }
    return { start, end, colors: new Set(pixels.slice(start, end)).size }
  })
  console.log('V8_STRIP', swatch)
  await log(i, 'color-strip', swatch)
  expect(swatch.end - swatch.start).toBe(276)
  expect(swatch.colors).toBe(32)
  const presets = combo(p, '经典场预设')
  await presets.press('Enter')
  await presets.press('Home')
  await idle(p)
  await expect(p.getByRole('option')).toHaveCount(22)
  await measure(p, i, 'menuY', () => presets.press('ArrowDown'))
  await measure(p, i, 'menuX', () => presets.press('ArrowRight'))
  const title = p.locator('.preset-preview strong')
  await expect(title).toHaveText((await p.locator('[role=option][data-active=true]').textContent())!)
  expect((await p.locator('.preset-preview path').nth(1).getAttribute('d'))!.length).toBeGreaterThan(100)
  await shot(p, i, '02-preset')
  await presets.press('Escape')
  await expect(presets).toBeFocused()
  await measure(p, i, 'focus', () => button(p, '进入专注输入').click())
  await shot(p, i, '03-focus')
  await measure(p, i, 'restore', () => p.keyboard.press('Escape'))
  await measure(p, i, 'navigation', () => tab(p, 1).click())
  await expect(tab(p, 1)).toHaveAttribute('aria-current', 'location')
  const summary = drawer(p)
  await summary.scrollIntoViewIfNeeded()
  await measure(p, i, 'drawerOpen', () => summary.click())
  await shot(p, i, '04-drawer')
  await measure(p, i, 'drawerClose', () => summary.press('Enter'))
  await expect(summary.locator('..')).not.toHaveAttribute('open', '')
  await summary.press('Space')
  await p.waitForTimeout(58)
  await summary.press('Enter')
  await idle(p)
  await expect(summary.locator('..')).not.toHaveAttribute('open', '')
  await p.locator('.columns').evaluate((e) => {
    e.scrollTop = e.scrollHeight
  })
  await expect(tab(p, 2)).toHaveAttribute('aria-current', 'location')
  await tab(p, 0).click()
  await idle(p)
  await expect(tab(p, 0)).toHaveAttribute('aria-current', 'location')
  expect(await sent(p)).toBe(count)
  await measure(p, i, 'collapse', () => button(p, '收起控制栏').click(), 'viewport')
  await measure(p, i, 'expand', () => button(p, '展开控制栏').click(), 'viewport')
})

test('维度、显示模式和相机过渡，视角不重新采样', async ({ page: p }, i) => {
  test.setTimeout(55000)
  await begin(p)
  await measure(p, i, 'dimension3', () => button(p, '3D 空间').click(), 'field')
  await ready(p)
  await p.getByLabel('三维轨道视图').waitFor()
  await idle(p)
  const count = await sent(p)
  for (const name of ['XY', 'XZ', 'YZ', 'iso'] as const) {
    const control = button(p, name === 'iso' ? '等轴' : name)
    await measure(p, i, name, () => control.click())
    await expect(control).toHaveAttribute('aria-pressed', 'true')
  }
  await button(p, '3D 空间').click()
  await idle(p)
  expect(await sent(p)).toBe(count)
  await p.setViewportSize({ width: 1024, height: 900 })
  await p.mouse.move(4, 4)
  await shot(p, i, '05-narrow-space')
  await p.setViewportSize({ width: 1440, height: 900 })
  await preset(p, '三维螺旋场')
  await shot(p, i, '06-space')
  const colors = await p.locator('canvas.volume-overlay').evaluate((node) => {
    const ctx = (node as HTMLCanvasElement).getContext('2d')!
    return new Set(new Uint32Array(ctx.getImageData(14, 28, 160, 1).data.buffer)).size
  })
  await log(i, 'color-strip-3d', { colors })
  expect(colors).toBe(32)
  await measure(p, i, 'dimension2', () => button(p, '2D 平面').click(), 'field')
  await ready(p)
  await measure(
    p,
    i,
    'distribution',
    () => p.getByRole('radio', { name: '变密度', exact: true }).check(),
    'field',
  )
  await ready(p)
  const before = await sent(p)
  await p.getByRole('radio', { name: '变密度', exact: true }).click()
  await idle(p)
  expect(await sent(p)).toBe(before)
})

// Read text origins, not just the outside panel. A fixed panel width can still
// hide jitter inside individual numeric cells as signs and exponents change.
async function checkReadout(p: Page, i: TestInfo, mode: 'hover' | 'playback' | 'space') {
  const result = await p.evaluate(async (mode) => {
    const plot = document.querySelector<HTMLCanvasElement>('.plot canvas,.volume-plot canvas')!
    const box = plot.getBoundingClientRect()
    const top = document.documentElement.dataset
    const sent = Number(top.sent ?? 0)
    const before = plot.dataset.frame
    const seen = new Set<string>()
    const positions: number[][] = []
    let overflow = 0
    const excess: Record<string, number> = {}
    let maxAngleError = 0
    let maxLengthError = 0
    let maxPointError = 0
    let extraPaints = 0
    let pointer: PointerEvent | undefined
    // A task can run immediately before vsync. Begin on a paint boundary
    // and verify the actual SVG point belongs to each dispatched event.
    await new Promise(requestAnimationFrame)
    const count = mode === 'playback' ? 61 : mode === 'space' ? 6 : 36
    for (let j = 0; j < count; j++) {
      if (mode === 'space') {
        const write = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
        const input = document.querySelector<HTMLInputElement>('.coord-number input')!
        write.call(input, String(Math.sin(0.35 + j * 1.5) * 0.79))
        input.dispatchEvent(new Event('input', { bubbles: true }))
        input.form!.requestSubmit()
      }
      if (mode === 'hover') {
        const x = box.x + box.width * (0.17 + (0.65 * j) / count)
        const y = box.y + box.height * (0.5 + 0.287 * Math.sin(j * 0.38))
        pointer = new PointerEvent('pointermove', {
          bubbles: true,
          clientX: x,
          clientY: y,
          pointerType: 'mouse',
        })
        plot.dispatchEvent(pointer)
      }
      await new Promise(requestAnimationFrame)
      if (pointer) {
        const distanceFromEvent = () => {
          const location = document.querySelector<SVGGElement>('.probe-arrow')?.getScreenCTM()
          return location
            ? Math.hypot(location.e - pointer!.clientX, location.f - pointer!.clientY)
            : Infinity
        }
        let gap = distanceFromEvent()
        if (gap >= 0.06) {
          extraPaints++
          await new Promise(requestAnimationFrame)
          gap = distanceFromEvent()
        }
        if (!Number.isFinite(gap)) throw Error('探针未显示')
        maxPointError = Math.max(maxPointError, gap)
      }
      const display = document.querySelector<HTMLElement>('.probe-reading output')!
      seen.add(display.title)
      const metrics = [...document.querySelectorAll<HTMLElement>('.probe-metric')]
      if (metrics.length !== (mode === 'space' ? 8 : 5)) throw Error('缺少可导点的数值列')
      const coord = [...document.querySelectorAll<HTMLElement>('.probe .coord-number')]
      const origin = coord.map((n) => {
        const el = n.querySelector('span') ?? n.querySelector('input')!
        return el.getBoundingClientRect().left + parseFloat(getComputedStyle(el).paddingLeft)
      })
      positions.push([
        ...origin,
        ...metrics.map((n) => {
          const range = document.createRange()
          range.selectNodeContents(n.lastChild!)
          return range.getBoundingClientRect().x
        }),
      ])
      for (const n of [...metrics, ...coord]) {
        if (n.scrollWidth > n.clientWidth + 2) {
          overflow++
          excess[n.className] = n.scrollWidth - n.clientWidth
        }
      }
      if (mode === 'hover') {
        const arrow = document.querySelector<SVGGElement>('.probe-arrow')!
        const info = display.title.split('→ (')[1].split(')')[0].split(',').map(Number)
        const expected = (Math.atan2(-info[1], info[0]) * 180) / Math.PI
        const actual = Number(arrow.getAttribute('transform')!.slice(7, -1))
        const size = 12 + 42 * Math.sqrt(Math.min(1, Math.hypot(...info) / Number(plot.dataset.colorMax)))
        maxAngleError = Math.max(maxAngleError, Math.abs(actual - expected))
        maxLengthError = Math.max(maxLengthError, Math.abs(Number(arrow.dataset.size) - size))
      }
    }
    const jitter = positions[0].map((_, i) => {
      const x = positions.map((pos) => pos[i])
      return Math.max(...x) - Math.min(...x)
    })
    return {
      origins: positions[0],
      jitter,
      overflow,
      excess,
      distinct: seen.size,
      count,
      maxAngleError,
      maxLengthError,
      maxPointError,
      extraPaints,
      workerDelta: Number(top.sent ?? 0) - sent,
      redrawn: before !== plot.dataset.frame,
    }
  }, mode)
  await log(i, mode + '-' + p.viewportSize()!.width, result)
  expect(result.workerDelta).toBe(0)
  expect(result.overflow).toBe(0)
  expect(Math.max(...result.jitter)).toBe(0)
  expect(result.jitter).toHaveLength(mode === 'space' ? 11 : 7)
  if (mode === 'hover') {
    expect(result.maxAngleError).toBeLessThan(1e-10)
    expect(result.maxLengthError).toBeLessThan(1e-10)
    expect(result.maxPointError).toBeLessThan(0.06)
    expect(result.distinct).toBe(result.count)
    expect(result.redrawn).toBeFalsy()
  } else expect(result.distinct).toBeGreaterThan(4)
}

test('悬停局部向量、精确输入和序列回放的读数列稳定', async ({ page: p }, i) => {
  test.setTimeout(75000)
  await begin(p)
  await checkReadout(p, i, 'hover')
  const untouched = await canvas(p).evaluate((c) => (c as HTMLCanvasElement).toDataURL())
  await p.mouse.move(1106, 374)
  await shot(p, i, '07-local-vector')
  expect(await canvas(p).evaluate((c) => (c as HTMLCanvasElement).toDataURL())).toBe(untouched)
  await p.setViewportSize({ width: 1024, height: 900 })
  await idle(p)
  await checkReadout(p, i, 'hover')
  await p.mouse.move(772, 322)
  await shot(p, i, '08-narrow')
  await p.mouse.click(772, 322)
  await p.mouse.move(8, 8)
  await expect(p.locator('.probe-vector')).toHaveAttribute('data-locked', 'true')
  const input = p.getByLabel('探针 x', { exact: true })
  const exact = await input.inputValue()
  const values = await p.getByTestId('probe-values').getAttribute('title')
  expect(values).toContain('(' + exact + ',')
  await input.focus()
  await input.press('Enter')
  expect(await p.getByTestId('probe-values').getAttribute('title')).toBe(values)
  await button(p, '恢复悬停').click()
  await expect(p.locator('.probe-vector')).toHaveCount(0)
  await preset(p, '零场')
  await p.mouse.move(742, 388)
  await expect(p.locator('.probe-vector circle')).toHaveCount(1)
  await expect(p.locator('.probe-arrow')).toHaveCount(0)
  await preset(p, '点源（三维截面）')
  for (const name of ['探针 x', '探针 y']) await p.getByLabel(name, { exact: true }).fill('0')
  await button(p, '查询').click()
  await expect(p.locator('.probe-vector')).toHaveAttribute('data-invalid', 'true')
  await expect(p.locator('.probe-arrow')).toHaveCount(0)
  await button(p, '3D 空间').click()
  await ready(p)
  await idle(p)
  await checkReadout(p, i, 'space')
  await p.setViewportSize({ width: 1440, height: 900 })
  await preset(p, '含时扭转场')
  await idle(p)
  await checkReadout(p, i, 'space')
  await preset(p, '行波涡旋')
  await p.getByRole('radio', { name: '流线', exact: true }).check()
  await ready(p)
  await button(p, '播放').click()
  await expect(button(p, '清除帧缓存')).toHaveText(/已缓存 240 帧/, { timeout: 45000 })
  await idle(p)
  await checkReadout(p, i, 'playback')
  await button(p, '暂停').click()
  await p.getByRole('slider', { name: '时间轴 t' }).press('Home')
  await tab(p, 0).click()
  await expect(p.getByTestId('probe-values')).toHaveAttribute('title', '(1, 2) → (0, 0) · |F| = 0')
  await shot(p, i, '09-time')
  await p.setViewportSize({ width: 1024, height: 900 })
  await ready(p)
  await shot(p, i, '14-narrow-time')
})

async function quiet(p: Page, i: TestInfo, name: string) {
  const before = await sent(p)
  await tab(p, 1).click()
  await drawer(p).click()
  await expect(drawer(p).locator('..')).toHaveAttribute('open', '')
  await tab(p, 0).click()
  await combo(p, '经典场预设').press('Enter')
  await combo(p, '经典场预设').press('ArrowDown')
  const result = await p.evaluate(() => {
    const light = (color: string) => {
      const [r, g, b] = color
        .match(/[\d.]+/g)!
        .map(Number)
        .map((v) => v / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const contrast = (text: string, bg: string) => {
      const a = light(text),
        b = light(bg)
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
    }
    const ratios: Record<string, number> = {}
    for (const selector of [
      '.brand h1',
      '.group-heading h2',
      '.rail-tabs button[aria-current]',
      '.model-band label',
      '.probe-metric',
      '.metric-label',
      '.probe h3',
      '.snapshot code',
      '.preset-preview strong',
      '.preset-menu .menu-heading',
      '.coord-number input',
      '.rail-group summary',
    ]) {
      const el = document.querySelector(selector)!
      let bg = el
      while (bg.parentElement && getComputedStyle(bg).backgroundColor === 'rgba(0, 0, 0, 0)')
        bg = bg.parentElement
      ratios[selector] = contrast(getComputedStyle(el).color, getComputedStyle(bg).backgroundColor)
    }
    for (const [outer, inner] of [
      ['.dimensions', 'button[aria-pressed=true]'],
      ['.display-modes', 'input:checked + span'],
    ]) {
      const el = document.querySelector(outer)!
      ratios[outer] = contrast(
        getComputedStyle(el.querySelector(inner)!).color,
        getComputedStyle(el, '::before').backgroundColor,
      )
    }
    const ms = [
      '.rail-tabs',
      '.display-modes',
      '.rail-group summary',
      '.dimensions',
      '.menu-rail',
      '.tactical-menu',
    ].flatMap((sel) =>
      ['', '::before', '::after'].map((pseudo) => {
        const s = getComputedStyle(document.querySelector(sel)!, pseudo || null)
        return Math.max(parseFloat(s.transitionDuration), parseFloat(s.animationDuration))
      }),
    )
    return {
      ratios,
      maxDuration: Math.max(...ms),
      animations: document
        .querySelector('main')!
        .getAnimations({ subtree: true })
        .map((a) => a.playState),
    }
  })
  await log(i, name, { ...result, workerDelta: (await sent(p)) - before })
  expect(result.maxDuration).toBe(0)
  expect(result.animations).toEqual([])
  expect(Math.min(...Object.values(result.ratios)), JSON.stringify(result.ratios)).toBeGreaterThanOrEqual(17)
  await combo(p, '经典场预设').press('Escape')
  await drawer(p).click()
  await tab(p, 0).click()
  await button(p, '进入专注输入').click()
  expect(await p.locator('.rail-edge').evaluate((e) => e.getAnimations().length)).toBe(0)
  await p.keyboard.press('Escape')
  expect(await sent(p)).toBe(before)
}

test('静态出版、减少动态效果与主读数对比度', async ({ page: p }, i) => {
  await begin(p)
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await quiet(p, i, 'reduced-light')
  await choose(combo(p, '主题'), 'dark')
  await idle(p)
  await quiet(p, i, 'reduced-dark')
  await button(p, '3D 空间').click()
  await ready(p)
  await button(p, 'XY').click()
  await expect(p.locator('.volume-plot canvas').first()).not.toHaveAttribute('data-turn', /.+/)
  await button(p, '2D 平面').click()
  await ready(p)
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await choose(combo(p, '主题'), 'paper')
  await idle(p)
  await quiet(p, i, 'paper')
  await preset(p, '抛物势与等势线')
  await p.getByLabel('热力图', { exact: true }).uncheck()
  await ready(p)
  await tab(p, 0).click()
  await p.mouse.move(4, 4)
  await expect(canvas(p)).toHaveAttribute('aria-description', /势 f · 等高线 [1-9]/)
  await shot(p, i, '10-paper')
  await p.setViewportSize({ width: 1024, height: 900 })
  await p.getByLabel('热力图', { exact: true }).check()
  await ready(p)
  await tab(p, 0).click()
  await p.mouse.move(4, 4)
  await shot(p, i, '15-narrow-potential')
})

test('暗色热图和流线、方向缩略图和独立矢量导出', async ({ page: p }, i) => {
  test.setTimeout(55000)
  await begin(p)
  await choose(combo(p, '主题'), 'dark')
  await preset(p, '电偶极子（三维截面）')
  await p.getByRole('radio', { name: '流线', exact: true }).check()
  await choose(combo(p, '流线配色'), 'viridis')
  await choose(combo(p, '背景标量'), 'magnitude')
  await p.locator('[data-stage=refined]').waitFor()
  await expect(canvas(p)).toHaveAttribute('data-background', 'magnitude')
  await tab(p, 0).click()
  await p.mouse.move(4, 4)
  await shot(p, i, '11-dipole')
  await button(p, '进入专注输入').click()
  await shot(p, i, '12-focus-dark')
  await button(p, '退出专注输入').click()
  await idle(p)
  const presets = combo(p, '经典场预设')
  await presets.click()
  await presets.press('Home')
  await presets.press('ArrowDown')
  await presets.press('ArrowDown')
  await presets.press('ArrowDown')
  await expect(p.locator('.preset-preview strong')).toHaveText('电偶极子（三维截面）')
  await shot(p, i, '13-dark-preset')
  await presets.press('Escape')
  for (const dim of [2, 3]) {
    if (dim === 2) {
      await p.mouse.click(1000, 301)
      await openDetails(p, '导出图像')
    } else {
      await preset(p, '三维电偶极子')
      await ready(p)
      await openDetails(p, '三维图像导出')
    }
    const svg = (await bytes(await download(p, dim === 2 ? '导出 SVG' : '导出投影 SVG'))).toString()
    expect(svg).not.toMatch(/<image\b|data:image|foreignObject|probe-vector|probe-arrow/i)
    expect(svg).toContain('<svg')
    const elements = await p.evaluate((text) => {
      const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
      return {
        errors: doc.querySelectorAll('parsererror').length,
        paths: doc.querySelectorAll('path,polyline,polygon,line,rect').length,
      }
    }, svg)
    expect(elements.errors).toBe(0)
    expect(elements.paths).toBeGreaterThan(100)
    await log(i, 'export-' + dim, { ...elements, bytes: Buffer.byteLength(svg) })
  }
})

test('v5 记住时序分辨率，场景导入、撤销与错误文件无副作用', async ({ page: p }, i) => {
  await begin(p)
  await preset(p, '呼吸源汇')
  await p.getByRole('radio', { name: '变密度', exact: true }).check()
  await ready(p)
  const choices = combo(p, '预计算帧数')
  await expect(choices).toHaveAttribute('data-value', '240')
  await idle(p)
  const before = await sent(p)
  await choose(choices, '36')
  await idle(p)
  expect(await sent(p)).toBe(before)
  await openDetails(p, '场景文件与 LaTeX')
  const text = (await bytes(await download(p, '导出 JSON'))).toString()
  const raw = JSON.parse(text)
  expect(raw.schemaVersion).toBe(5)
  expect(raw.time.frames).toBe(36)
  expect(raw).not.toHaveProperty('cache')
  await preset(p, '三维螺旋场')
  await importText(p, text)
  await expect(choices).toHaveAttribute('data-value', '36')
  await button(p, '播放').click()
  await expect(button(p, '清除帧缓存')).toContainText('已缓存 36 帧')
  await button(p, '暂停').click()
  const plan = await p.locator('.samples').getAttribute('data-plan-id')
  const requests = await sent(p)
  await importText(p, JSON.stringify({ ...raw, time: { ...raw.time, frames: 99999 } }))
  await expect(p.locator('.scene-actions')).toContainText('time.frames')
  await expect(button(p, '清除帧缓存')).toContainText('已缓存 36 帧')
  await expect(p.locator('.samples')).toHaveAttribute('data-plan-id', plan!)
  expect(await sent(p)).toBe(requests)
  await log(i, 'v5-import', {
    version: raw.schemaVersion,
    frames: raw.time.frames,
    invalidWorkerDelta: 0,
    frameChangeWorkerDelta: 0,
  })
  await button(p, '撤销').click()
  await expect(button(p, '3D 空间')).toHaveAttribute('aria-pressed', 'true')
  await button(p, '重做').click()
  await expect(choices).toHaveAttribute('data-value', '36')
})

test('极小量、三位指数与负号保留五位有效数字，不挤占相邻读数', async ({ page: p }, i) => {
  await begin(p)
  const widths = [
    1600, 1592, 1560, 1542, 1510, 1440, 1432, 1400, 1329, 1320, 1232, 1181, 1180, 1100, 1024, 1022, 980, 920,
    820,
  ]
  const results: { dim: number; width: number; gaps: number[] }[] = []
  for (const dim of [2, 3]) {
    if (dim === 3) {
      await button(p, '3D 空间').click()
      await ready(p)
    }
    await openDetails(p, '场景文件与 LaTeX')
    const raw = JSON.parse((await bytes(await download(p, '导出 JSON'))).toString())
    raw.document.P.text = dim === 2 ? 'k*(1+x)' : 'k*(1+x+z)'
    raw.document.Q.text = 'k*(1+x+y)'
    if (dim === 3) raw.document.R.text = 'k*(1+y+z)'
    raw.document.definitions = { text: 'k=-1.234567e-123', dialect: 'text' }
    await importText(p, JSON.stringify(raw))
    await ready(p)
    await idle(p)
    for (const axis of 'xyz'.slice(0, dim)) {
      await p.getByLabel((dim === 3 ? '三维探针 ' : '探针 ') + axis, { exact: true }).fill('-1.234567e-123')
    }
    await button(p, dim === 3 ? '查询三维点' : '查询').click()
    await expect(p.locator('.probe-metric').first()).toHaveText('-1.2346e-123')
    for (const width of widths) {
      await p.setViewportSize({ width, height: 900 })
      await p.waitForTimeout(100)
      const gaps = await p.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('.probe-metric,.coord-number span')].map((n) => {
          const range = document.createRange()
          range.selectNodeContents(n.lastChild!)
          const r = n.getBoundingClientRect()
          return +(r.right - range.getBoundingClientRect().right).toFixed(2)
        }),
      )
      results.push({ dim, width, gaps })
    }
  }
  await log(i, 'exponents', { results })
  console.log(
    'V8_EXPONENTS',
    i.project.name,
    widths.length + ' widths',
    Math.min(...results.flatMap((r) => r.gaps)) + 'px reserve',
  )
  for (const row of results) {
    expect(row.gaps).toHaveLength(row.dim === 2 ? 7 : 11)
    expect(Math.min(...row.gaps), JSON.stringify(row)).toBeGreaterThanOrEqual(0)
  }
})
