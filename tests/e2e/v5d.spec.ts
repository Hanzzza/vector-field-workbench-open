import { openSource } from '../fixtures/equations'
import { choose } from '../fixtures/choose'
import { test, expect, type Page, type TestInfo } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { openDetails, preset, bytes, download, trackWorkers, importText } from '../fixtures/mvpb-browser'
import { measureOrbit } from '../fixtures/volume-orbit'

test.use({ viewport: { width: 1440, height: 900 }, trace: 'off' })
const hud = (p: Page) => p.locator('.hud-sampling [role=status]')
const canvas = (p: Page) => p.locator('.plot canvas').first()
async function capture(p: Page, info: TestInfo, name: string) {
  if (!process.env.V5D_EVIDENCE) return
  const dir = join(process.env.V5D_EVIDENCE, info.project.name)
  await mkdir(dir, { recursive: true })
  await p.mouse.move(890, 30)
  await p.evaluate(() => document.fonts.ready.then(() => undefined))
  expect(
    await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]),
  ).toEqual([1440, 900])
  await p.screenshot({ path: join(dir, name + '.png'), fullPage: true })
}
test('223.2% 电偶极子 · 热图单值零、无噪声等高线，探针完整精度同源', async ({ page }, info) => {
  await page.goto('/?lang=zh#workbench')
  await preset(page, '电偶极子（三维截面）')
  const c = canvas(page)
  await openDetails(page, '场景文件与 LaTeX')
  const scene = JSON.parse((await bytes(await download(page, '导出 JSON'))).toString())
  scene.camera = { cx: 0.08, cy: 0.1, zoom: 2.232 }
  await importText(page, JSON.stringify(scene))
  await page.locator('summary', { hasText: '场景文件与 LaTeX' }).click()
  await expect(page.getByText('视图 223.2%')).toBeVisible()
  await choose(page.getByLabel('背景标量'), 'curl')
  await expect(page.getByLabel('热力图', { exact: true })).toBeChecked()
  await expect(page.getByLabel('等高线', { exact: true })).toBeChecked()
  await expect(c).toHaveAttribute('data-background', 'curl')
  await expect(c).toHaveAttribute('data-contours', '0')
  await page.getByLabel('探针 x', { exact: true }).fill('1')
  await page.getByLabel('探针 y', { exact: true }).fill('2')
  await page.getByRole('button', { name: '查询', exact: true }).click()
  await expect(page.getByTestId('derivatives')).toHaveAttribute('title', /curl F = 0$/)
  await expect(page.getByTestId('derivatives')).toContainText('二维旋度 = 0')
  await expect(hud(page)).toHaveText('已完成采样')
  await page.getByRole('navigation', { name: '控制栏分区' }).getByRole('button', { name: /^分析$/ }).click()
  await capture(page, info, '01-dipole-curl-clean-zero')
  await openDetails(page, '导出图像')
  const svg = (await bytes(await download(page, '导出 SVG'))).toString()
  expect(svg).toContain('标量旋度 · 单值 0')
  expect(svg).not.toMatch(/data-kind="contour"|<image\b|data:image/i)
  if (process.env.V5D_EVIDENCE)
    await writeFile(join(process.env.V5D_EVIDENCE, info.project.name, 'dipole-curl.svg'), svg)
})
test('场强调制流线的 SVG 色标端点与三条密度样带均留有间隔', async ({ page }, info) => {
  await page.goto('/?lang=zh#workbench')
  await preset(page, '电偶极子（三维截面）')
  await page.getByLabel('分布方式').getByRole('radio', { name: '流线', exact: true }).check()
  await choose(page.getByLabel('流线配色'), 'viridis')
  await openDetails(page, '导出图像')
  const exported = await page.context().newPage()
  for (const width of [1440, 1024]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(hud(page)).toHaveAttribute('data-stage', 'refined')
    const xml = (await bytes(await download(page, '导出 SVG'))).toString()
    await exported.setContent(xml)
    const gaps = await exported.locator('svg').evaluate((svg) => {
      const labels = [...svg.querySelectorAll('text')]
      const box = (prefix: string) => labels.find((n) => n.textContent?.startsWith(prefix))!.getBBox()
      const ticks=labels.filter(n=>n.dataset.kind==='tick')
      const low=ticks[0].getBBox(), high=ticks.at(-1)!.getBBox()
      const bands = ['低 ', '中 ', '高 '].map(box)
      return {
        endpoints: high.x - (low.x + low.width),
        densityBands: low.x - Math.max(...bands.map((b) => b.x + b.width)),
      }
    })
    console.log('V5D_LEGEND_GAPS', info.project.name, width, gaps)
    expect(gaps.endpoints).toBeGreaterThanOrEqual(6)
    expect(gaps.densityBands).toBeGreaterThanOrEqual(6)
  }
  await exported.close()
})

for (const dim of [2, 3]) {
  test(dim + 'D 初算曲线可查询，同一编号精化增密，收敛零任务', async ({ page, browser }, info) => {
    await trackWorkers(page)
    await page.goto('/?lang=zh#workbench')
    await preset(page, dim === 2 ? '电偶极子（三维截面）' : '三维螺旋场')
    await page.getByRole('navigation', { name: '控制栏分区' }).getByRole('button', { name: /^显示$/ }).click()
    if (dim === 3) await choose(page.getByLabel('主题', { exact: true }), 'dark')
    const select = page.getByLabel(dim === 2 ? '分布方式' : '三维显示模式', { exact: true })
    await select.scrollIntoViewIfNeeded()
    await hud(page).evaluate((el) => {
      const target = el as HTMLElement,
        root = document.documentElement,
        records: object[] = []
      const start = performance.now()
      const record = () => {
        if (!target.dataset.stage || !['精化中…', '已完成采样'].includes(target.textContent!)) return
        records.push({
          exportDisabled: Array.from(document.querySelectorAll('button')).find((b) =>
            /^(导出 SVG|导出投影 SVG)$/.test(b.textContent?.trim() ?? ''),
          )?.disabled,
          stage: target.dataset.stage,
          id: target.dataset.sampleId,
          lines: Number(target.dataset.lines),
          segments: Number(target.dataset.segments),
          coverage: Number(target.dataset.coverageCells),
          compute: Number(target.dataset.computeMs),
          elapsed: performance.now() - start,
        })
        root.dataset.lineFrames = JSON.stringify(records)
      }
      new MutationObserver(record).observe(target, {
        subtree: true,
        attributes: true,
        childList: true,
        characterData: true,
      })
    })
    await select.getByRole('radio', {name:dim === 2 ? '流线' : '全局流线', exact:true}).check()
    await expect(hud(page)).toHaveText('精化中…', { timeout: 3000 })
    await expect(page.getByTestId(dim === 2 ? 'probe-values' : 'probe3-values')).toBeVisible()
    await expect(hud(page)).toHaveText('已完成采样', { timeout: 20000 })
    const records = JSON.parse((await page.locator('html').getAttribute('data-line-frames'))!)
    const a = records.find((e: { stage: string }) => e.stage === 'preview'),
      b = records.find((e: { stage: string }) => e.stage === 'refined')
    expect(a.exportDisabled).toBe(true)
    expect(b.exportDisabled).toBe(false)
    expect(a.id).toBe(b.id)
    expect(b.lines).toBeGreaterThan(a.lines)
    expect(b.coverage).toBeGreaterThan(a.coverage)
    expect(b.segments).toBeGreaterThan(a.segments)
    if (dim === 2) await choose(page.getByLabel('流线配色'), 'viridis')
    await capture(page, info, dim === 2 ? '02-2d-streamlines-refined' : '03-3d-global-streamlines-refined')
    const sent = await page.locator('html').getAttribute('data-sent')
    await page.waitForTimeout(350)
    await expect(page.locator('html')).toHaveAttribute('data-sent', sent!)
    const fps =
      dim === 3
        ? (await measureOrbit(page, page.getByLabel('三维轨道视图'))).frames.sort((a, b) => a - b)
        : []
    if (dim === 3) expect(fps[56]).toBeLessThanOrEqual(20)
    console.log(
      'V5D_REFINEMENT',
      JSON.stringify({
        engine: info.project.name,
        version: browser.version(),
        dim,
        preview: a,
        refined: b,
        p50: fps[29],
        p95: fps[56],
      }),
    )
  })
}
test('精化途中新公式与迟到终帧：旧 Worker 消息不覆盖当前画布和探针', async ({ page }) => {
  await page.addInitScript(() => {
    const post = Worker.prototype.postMessage,
      seen = new WeakSet<Worker>()
    Worker.prototype.postMessage = function (this: Worker, ...args: Parameters<typeof post>) {
      const root = document.documentElement
      if (!seen.has(this)) {
        seen.add(this)
        this.addEventListener(
          'message',
          (e) => {
            if (e.data.update && root.dataset.delayFinal === 'yes') {
              root.dataset.delayFinal = 'held'
              root.dataset.oldId = String(e.data.id)
              e.stopImmediatePropagation()
              window.addEventListener(
                'release-old-frame',
                () => this.dispatchEvent(new MessageEvent('message', { data: e.data })),
                { once: true },
              )
            }
          },
          true,
        )
      }
      if (args[0].control === 'discard') root.dataset.lastDiscard = String(args[0].id)
      return Reflect.apply(post, this, args)
    } as typeof post
  })
  await page.goto('/?lang=zh#workbench')
  await preset(page, '旋转场')
  await page.locator('html').evaluate((e) => {
    e.dataset.delayFinal = 'yes'
  })
  await page.getByLabel('分布方式').getByRole('radio', { name: '流线', exact: true }).check()
  await expect(page.locator('html')).toHaveAttribute('data-delay-final', 'held')
  const old = await page.locator('html').getAttribute('data-old-id')
  await preset(page, '匀强场')
  await expect(page.locator('html')).toHaveAttribute('data-last-discard', old!)
  const id = await hud(page).getAttribute('data-sample-id')
  await page.evaluate(() => window.dispatchEvent(new Event('release-old-frame')))
  await expect(hud(page)).toHaveAttribute('data-sample-id', id!)
  await expect(canvas(page)).toHaveAttribute('data-lines', '0')
  await expect(page.getByTestId('probe-values')).toContainText('(1, 0)')
})

test('正在补线时缩放：同一世界任务暂停并续算，完成后相机不再触发流线请求', async ({ page }) => {
  await page.addInitScript(() => {
    const original = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (this: Worker, ...args: Parameters<typeof original>) {
      const m = args[0],
        root = document.documentElement
      const ret = Reflect.apply(original, this, args)
      if (m.control) root.dataset.actions = (root.dataset.actions ?? '') + m.control + ':' + m.id + ' '
      if (m.control === 'resume' && root.dataset.exercise === 'replace') {
        root.dataset.exercise = 'replaced'
        root.dataset.obsolete = String(m.id)
        setTimeout(() => {
          document.querySelector<HTMLButtonElement>('[role=combobox][aria-label="经典场预设"]')!.click()
          requestAnimationFrame(()=>Array.from(document.querySelectorAll<HTMLElement>('[role=option]')).find(o=>o.textContent==='匀强场')!.click())
        }, 8)
      }
      if (m.control === 'resume' && root.dataset.exercise === '1') {
        root.dataset.exercise = 'done'
        setTimeout(
          () => document.querySelector<HTMLButtonElement>('button[aria-label="放大视图"]')?.click(),
          8,
        )
      }
      return ret
    } as typeof original
  })
  await page.goto('/?lang=zh#workbench')
  await preset(page, '电偶极子（三维截面）')
  await choose(page.getByLabel('采样视窗'), 'fixed')
  await expect(hud(page)).toHaveText('已完成采样')
  await page.locator('html').evaluate((e) => (e.dataset.exercise = '1'))
  await page.getByLabel('分布方式').getByRole('radio', { name: '流线', exact: true }).check()
  await expect(hud(page)).toHaveAttribute('data-stage', 'preview')
  const id = await hud(page).getAttribute('data-sample-id')
  await expect(page.locator('html')).toHaveAttribute('data-actions', new RegExp('pause:' + id))
  await expect(hud(page)).toHaveAttribute('data-stage', 'refined', { timeout: 20000 })
  await expect(hud(page)).toHaveAttribute('data-sample-id', id!)
  const actions = await page.locator('html').getAttribute('data-actions')
  expect(actions?.match(new RegExp('resume:' + id + ' ', 'g'))).toHaveLength(2)
  await page.getByRole('button', { name: '重置视图' }).click()
  await page.waitForTimeout(250)
  await expect(page.locator('html')).toHaveAttribute('data-actions', actions!)
  await page.locator('html').evaluate((e) => (e.dataset.exercise = 'replace'))
  await (await openSource(page, 'P')).fill('-y')
  await expect(page.locator('html')).toHaveAttribute('data-exercise', 'replaced')
  await expect(hud(page)).toHaveText('已完成采样')
  await expect(canvas(page)).toHaveAttribute('data-lines', '0')
  await expect(page.getByTestId('probe-values')).toContainText('(1, 0)')
  const obsolete = await page.locator('html').getAttribute('data-obsolete')
  await expect(page.locator('html')).toHaveAttribute('data-actions', new RegExp('discard:' + obsolete))
})
