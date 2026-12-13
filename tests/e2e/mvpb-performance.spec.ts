import { choose } from '../fixtures/choose'
import { test, expect } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { grid, preset, setGrid, trackWorkers } from '../fixtures/mvpb-browser'
// Screen recording itself copies frames. Measure shipping behavior without tracing.
test.use({ trace: 'off' })
test('65² 实际相机帧间隔与参数到正确低密度预览延迟', async ({ page, browser }, info) => {
  await trackWorkers(page)
  await page.goto('/?lang=zh#workbench')
  await preset(page, '可调剪切场')
  await setGrid(page, 65)
  await choose(page.getByLabel('箭长模式'), 'unit')
  const plot = page.locator('canvas'),
    root = page.locator('html'),
    sent = await root.getAttribute('data-sent')
  const idle = await plot.evaluate(async () => {
    const frame = () => new Promise<number>((r) => requestAnimationFrame(r)),
      samples: number[] = []
    let previous = await frame()
    for (let i = 0; i < 65; i++) {
      const now = await frame()
      if (i >= 5) samples.push(now - previous)
      previous = now
    }
    return samples
  })
  await page.getByRole('button',{name:'查询',exact:true}).click()
  await plot.scrollIntoViewIfNeeded()
  const plotBox = (await plot.boundingBox())!
  await plot.evaluate((c) =>
    c.addEventListener(
      'pointerdown',
      (e) => c.setAttribute('data-drag-id', String((e as PointerEvent).pointerId)),
      { once: true },
    ),
  )
  await page.mouse.move(plotBox.x + plotBox.width / 2, plotBox.y + plotBox.height / 2)
  await page.mouse.down()
  const frames = await plot.evaluate(async (el) => {
    const canvas = el as HTMLCanvasElement,
      box = canvas.getBoundingClientRect(),
      cx = box.x + box.width / 2,
      cy = box.y + box.height / 2
    const intervals: number[] = [],
      frame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve))
    let last = await frame(),
      draws = Number(canvas.dataset.frame)
    // Each pair of consecutive presented frames has a different, actually drawn camera.
    for (let i = 0; i < 66; i++) {
      const pointerId = Number(canvas.dataset.dragId)
      if (i < 32)
        canvas.dispatchEvent(
          new PointerEvent('pointermove', {
            bubbles: true,
            pointerId,
            clientX: cx + 4 + i,
            clientY: cy + i / 3,
          }),
        )
      else {
        if (i === 32)
          canvas.dispatchEvent(
            new PointerEvent('pointerup', {
              bubbles: true,
              pointerId,
              clientX: cx + 35,
              clientY: cy + 10,
            }),
          )
        canvas.dispatchEvent(
          new WheelEvent('wheel', {
            bubbles: true,
            cancelable: true,
            clientX: cx + 14,
            clientY: cy - 20,
            deltaY: i % 2 ? 8 : -9,
          }),
        )
      }
      const now = await frame()
      if (Number(canvas.dataset.frame) <= draws) throw new Error('相机未绘制帧 ' + i)
      draws = Number(canvas.dataset.frame)
      if (i >= 6) intervals.push(now - last)
      last = now
    }
    return intervals
  })
  await page.mouse.up()
  await expect(root).toHaveAttribute('data-sent', sent!)
  const slider = page.getByLabel('a 滑块')
  await slider.scrollIntoViewIfNeeded()
  const box = (await slider.boundingBox())!
  const before = await plot.getAttribute('data-color-max')
  await page.mouse.move(box.x + box.width * 0.65, box.y + box.height / 2)
  await page.mouse.down()
  await expect(grid(page)).toHaveText(/33 × 33 · 交互预览/)
  const timings = await slider.evaluate(async (el) => {
    const slider = el as HTMLInputElement,
      canvas = document.querySelector('canvas')!,
      times: number[] = []
    const nativeSet = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    for (let i = 0; i < 55; i++) {
      const value = (150 + i) / 100,
        previous = canvas.dataset.drawnRevision
      const elapsed = await new Promise<number>((resolve, reject) => {
        const start = performance.now(),
          timer = setTimeout(() => {
            observer.disconnect()
            reject(new Error('没有对应新图'))
          }, 2000)
        const observer = new MutationObserver(() => {
          if (canvas.dataset.drawnRevision === previous) return
          const actual = document.querySelector('[data-testid=probe-values]')!.textContent!
          if (!actual.includes('(' + Number((2 * value).toPrecision(5)) + ', 1)')) return
          if (!document.querySelector('[data-testid=sample-grid]')!.textContent!.includes('33 × 33'))
            return
          observer.disconnect()
          clearTimeout(timer)
          requestAnimationFrame(() => resolve(performance.now() - start))
        })
        observer.observe(canvas, { attributes: true, attributeFilter: ['data-drawn-revision'] })
        nativeSet.call(slider, String(value))
        slider.dispatchEvent(new Event('input', { bubbles: true }))
      })
      if (i >= 5) times.push(elapsed)
    }
    return times
  })
  await expect(plot).toHaveAttribute('data-color-max', before!)
  await page.mouse.up()
  await expect(grid(page)).toContainText('65 × 65')
  await expect.poll(() => plot.getAttribute('data-color-max')).not.toBe(before)
  const summary = (arr: number[]) => {
    const ordered = [...arr].sort((a, b) => a - b)
    return {
      p50: ordered[Math.ceil(arr.length * 0.5) - 1],
      p95: ordered[Math.ceil(arr.length * 0.95) - 1],
      samples: arr,
    }
  }
  const record = {
    engine: info.project.name,
    version: browser.version(),
    points: 4225,
    previewPoints: 1089,
    workerRequestsDuringCamera: 0,
    idle: summary(idle),
    camera: summary(frames),
    preview: summary(timings),
  }
  console.log('MVPB_PERFORMANCE', JSON.stringify(record))
  if (process.env.MVPB_EVIDENCE) {
    await mkdir(process.env.MVPB_EVIDENCE, { recursive: true })
    await writeFile(
      join(process.env.MVPB_EVIDENCE, info.project.name + '-performance.json'),
      JSON.stringify(record, null, 2),
    )
  }
  expect(record.camera.p95).toBeLessThanOrEqual(20)
  expect(record.preview.p95).toBeLessThanOrEqual(100)
})
