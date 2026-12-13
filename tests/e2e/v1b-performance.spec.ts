import { measureOrbit } from '../fixtures/volume-orbit'
import { test, expect } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { preset, openDetails, trackWorkers } from '../fixtures/mvpb-browser'
test.use({ trace: 'off' })
test('21³ 实例三维轨道、拖动预览和松手全密度', async ({ page, browser }, info) => {
  test.setTimeout(90000)
  await trackWorkers(page)
  await page.goto('/?lang=zh#workbench')
  await preset(page, '三维螺旋场')
  const gl = page.getByLabel('三维轨道视图')
  await expect(gl).toHaveAttribute('data-instances', '2197')
  await openDetails(page, '采样范围与箭头样式')
  for (const a of 'xyz') await page.getByLabel(a + ' count', { exact: true }).fill('21')
  await page.getByRole('button', { name: '应用网格' }).click()
  await expect(gl).toHaveAttribute('data-instances', '9261')
  await page.locator('summary', { hasText: '采样范围与箭头样式' }).click()
  const rotation = await measureOrbit(page, gl)
  for (const [i, k] of [...'xyz'].entries())
    await page.getByLabel('三维探针 ' + k).fill(i === 0 ? '1' : '0')
  await page.getByRole('button', { name: '查询三维点' }).click()
  await expect(page.getByTestId('probe3-values')).toContainText('(1, 0, 0) → (0, 1, 1)')
  const timings = await page.getByLabel('a 滑块').evaluate(async (node) => {
    const slider = node as HTMLInputElement,
      canvas = document.querySelector<HTMLCanvasElement>('[aria-label="三维轨道视图"]')!
    const preview: number[] = [],
      restore: number[] = [],
      set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    const next = () => new Promise<number>((r) => requestAnimationFrame(r))
    async function until(count: number, old: string | undefined, v: number) {
      const deadline = performance.now() + 3500
      while (performance.now() < deadline) {
        const now = await next()
        if (
          canvas.dataset.drawnRevision !== old &&
          Number(canvas.dataset.instances) === count &&
          document.querySelector('[data-testid=probe3-values]')?.textContent?.includes('(0, ' + v + ', 1)')
        )
          return now
      }
      throw Error('等待对应图和探针超时 ' + count + ' ' + v)
    }
    for (let i = 0; i < 35; i++) {
      const v = (120 + i) / 100,
        old = canvas.dataset.drawnRevision,
        start = performance.now()
      slider.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
      set.call(slider, String(v))
      slider.dispatchEvent(new Event('input', { bubbles: true }))
      const first = await until(1331, old, v)
      const pre = canvas.dataset.drawnRevision,
        release = performance.now()
      slider.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
      const full = await until(9261, pre, v)
      if (i >= 5) {
        preview.push(first - start)
        restore.push(full - release)
      }
    }
    return { preview, restore }
  })
  const summary = (samples: number[]) => {
    const s = samples.slice().sort((a, b) => a - b)
    return { p50: s[Math.ceil(s.length * 0.5) - 1], p95: s[Math.ceil(s.length * 0.95) - 1], samples }
  }
  const result = {
    engine: info.project.name,
    version: browser.version(),
    gpu: rotation.gpu,
    grid: 9261,
    workerRequestsDuringOrbit: 0,
    rotation: summary(rotation.frames),
    preview: summary(timings.preview),
    restore: summary(timings.restore),
  }
  console.log('V1B_PERF', JSON.stringify(result))
  if (process.env.V1B_EVIDENCE) {
    await mkdir(process.env.V1B_EVIDENCE, { recursive: true })
    await writeFile(
      join(process.env.V1B_EVIDENCE, info.project.name + '-performance.json'),
      JSON.stringify(result, null, 2),
    )
  }
  expect(result.rotation.p95).toBeLessThanOrEqual(33.4)
  expect(result.preview.p95).toBeLessThanOrEqual(120)
  expect(result.restore.p95).toBeLessThanOrEqual(300)
})
