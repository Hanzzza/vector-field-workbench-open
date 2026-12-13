import { choose } from './choose'
import { expect, type Page, type TestInfo, type Download } from '@playwright/test'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
export const samples = (page: Page) => page.getByRole('region', { name: '采样结果' })
export const grid = (page: Page) => page.getByTestId('sample-grid')
export const source = (page: Page) => page.getByRole('textbox', { name: 'P 源码', exact: true })
export async function openDetails(page: Page, title: string) {
  const summary = page.locator('summary', { hasText: title })
  if (!(await summary.evaluate((e) => e.parentElement!.hasAttribute('open')))) await summary.click()
}
export async function preset(page: Page, name: string) {
  await choose(page.getByLabel('经典场预设'), { label: name })
  await expect(page.getByText('已完成采样', { exact: true })).toBeVisible()
}
export async function setGrid(page: Page, n: number) {
  await openDetails(page, '采样范围与箭头样式')
  for (const a of ['x', 'y']) await page.getByLabel(a + ' count', { exact: true }).fill(String(n))
  await page.getByRole('button', { name: '应用网格' }).click()
  await expect(grid(page)).toContainText(n + ' × ' + n)
  await page.locator('summary', { hasText: '采样范围与箭头样式' }).click()
}
export async function capture(page: Page, info: TestInfo, name: string) {
  const dir = process.env.MVPB_EVIDENCE
  if (!dir) return
  await mkdir(dir, { recursive: true })
  await samples(page).screenshot({ path: join(dir, info.project.name + '-' + name + '.png') })
}
export async function download(page: Page, label: string) {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: label, exact: true }).click(),
  ])
  return file
}
export async function bytes(file: Download) {
  return readFile((await file.path())!)
}
export async function importText(page: Page, text: string) {
  await page
    .getByLabel('场景 JSON 文件')
    .setInputFiles({ name: 'test.json', mimeType: 'application/json', buffer: Buffer.from(text) })
}
export async function trackWorkers(page: Page) {
  await page.addInitScript(() => {
    Worker.prototype.postMessage = new Proxy(Worker.prototype.postMessage, {
      apply(fn, worker, args) {
        const msg = args[0],
          root = document.documentElement
        root.dataset.sent = String(Number(root.dataset.sent ?? 0) + 1)
        if (msg.axes) root.dataset.sentAxes = msg.axes.map((a: { count: number }) => a.count).join(',')
        return Reflect.apply(fn, worker, args)
      },
    })
  })
}
