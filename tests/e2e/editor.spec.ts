import { openSource } from '../fixtures/equations'
import { expect, test } from '@playwright/test'
import { brokenFraction, fixedFraction } from '../fixtures/fields'

test('生产 Worker、本地字体、修复/撤销，以及跨框重做', async ({ page, baseURL }) => {
  const external: string[] = [], failures: string[] = [], fontURLs: string[] = []
  const origin = new URL(baseURL!).origin
  await page.addInitScript(() => {
    let requests = 0
    Worker.prototype.postMessage = new Proxy(Worker.prototype.postMessage, {
      apply(send, worker, args) {
        document.documentElement.dataset.sampleRequests = String(++requests)
        return Reflect.apply(send, worker, args)
      },
    })
  })
  page.on('requestfailed', req => failures.push(req.url()+' '+req.failure()?.errorText))
  page.on('request', req => {
    if (req.url().startsWith('http') && new URL(req.url()).origin !== origin) external.push(req.url())
  })
  page.on('response', res => {
    if (res.status() >= 400) failures.push(res.status()+' '+res.url())
    if (res.url().endsWith('.woff2') && res.ok()) fontURLs.push(res.url())
  })
  page.on('pageerror', e => failures.push(e.message))
  page.on('console', m => { if (m.type() === 'error') failures.push(m.text()) })
  const worker = page.waitForEvent('worker')
  await page.goto('/?lang=zh#workbench')
  expect((await worker).url()).toContain('sample.worker')
  await expect(page.getByText('已完成采样')).toBeVisible()
  await expect(page.getByText('1089', { exact: true })).toBeVisible()
  const P = await openSource(page, 'P')
  await P.fill(brokenFraction.text)
  await expect(page.getByText('[10, 10)', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '补全 }' }).click()
  await expect(P).toHaveText(fixedFraction)
  await expect(page.getByText('33', { exact: true })).toBeVisible()
  const sampledRequests = await page.locator('html').getAttribute('data-sample-requests')
  expect(Number(sampledRequests)).toBeGreaterThan(0)
  const Q = await openSource(page,'Q')
  await Q.focus()
  await page.keyboard.press('Control+z')
  await expect(P).toHaveText(brokenFraction.text)
  await expect(page.getByText('当前草稿待修复')).toBeVisible()
  await expect(page.locator('.snapshot')).toContainText(fixedFraction)
  await expect(page.locator('html')).toHaveAttribute('data-sample-requests', sampledRequests!)
  await expect(page.getByText('33', { exact: true })).toBeVisible()
  await page.keyboard.press('Control+Shift+z')
  await expect(P).toHaveText(fixedFraction)
  await expect.poll(() => fontURLs.length).toBeGreaterThan(0)
  expect(external).toEqual([])
  expect(failures).toEqual([])
})

test('MathLive 仅在应用时写回，陈旧工作副本不能写回', async ({ page }) => {
  await page.goto('/?lang=zh#workbench')
  const panel = page.getByRole('region', { name: 'P 分量' })
  const edit = panel.getByRole('button', { name: '编辑公式' })
  const revision = await page.locator('main').getAttribute('data-draft-revision')
  await edit.click()
  const field = panel.locator('math-field')
  await field.evaluate(element => { (element as HTMLElement & {value:string}).value = 'x+1' })
  await expect(page.locator('main')).toHaveAttribute('data-draft-revision', revision!)
  await panel.getByRole('button', { name: '应用' }).click()
  const P = await openSource(page)
  await expect(P).toHaveText('x+1')
  await expect(panel).toHaveAttribute('data-dialect', 'latex')
  await page.getByRole('button', { name: '撤销' }).click()
  await expect(P).toHaveText('-y')
  await expect(panel).toHaveAttribute('data-dialect', 'text')
  await edit.click()
  await (await openSource(page, 'Q')).fill('y')
  await expect(panel.getByRole('button', { name:'应用' })).toBeDisabled()
  await panel.getByRole('button', { name:'取消' }).click()
  await expect(await openSource(page)).toHaveText('-y')
})
