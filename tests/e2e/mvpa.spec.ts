import { openSource } from '../fixtures/equations'
import { expect, test } from '@playwright/test'
import { benchmarkSource } from '../fixtures/mvpa'
import type { Locator, Page } from '@playwright/test'

// Select the whole CodeMirror document, including its last line, before replacing it
// with one paste transaction so Undo can restore the preceding definitions atomically.
async function replaceDefinitions(box:Locator, text:string) {
  await box.focus()
  await box.press('ControlOrMeta+a')
  await box.evaluate(el => {
    const range=document.createRange()
    range.selectNodeContents(el)
    const selection=window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)
    document.dispatchEvent(new Event('selectionchange'))
  })
  await box.evaluate((el,value)=>{
    const clipboardData=new DataTransfer()
    clipboardData.setData('text/plain',value)
    el.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}))
  },text)
  await expect.poll(()=>box.locator('.cm-line').allTextContents()).toEqual(text.split('\n'))
}
async function point(page: Page, x: number, y: number) {
  await page.getByLabel('探针 x').fill(String(x))
  await page.getByLabel('探针 y').fill(String(y))
  await page.getByRole('button', { name: '查询', exact: true }).click()
}
test('前向定义、可达参数、定义域追溯、循环保留画布', async ({ page }) => {
  await page.goto('/?lang=zh#workbench')
  const def = await openSource(page, '中间变量定义')
  await replaceDefinitions(def, 'r = sqrt(q)\nq = x^2+a*y^2\nunused = ln(-1)+k')
  await (await openSource(page, 'P')).fill('-y/r')
  await (await openSource(page, 'Q')).fill('x/r')
  await point(page, 3, 4)
  await expect(page.getByTestId('probe-values')).toContainText('(-0.8, 0.6)')
  await expect(page.getByLabel('a 滑块')).toHaveValue('1')
  await expect(page.getByLabel('k 滑块')).toHaveCount(0)
  await point(page, 0, 0)
  await expect(page.getByTestId('probe-status')).toContainText('除零 · P 源码 [3, 4) · 定义 r [0, 1)')
  await point(page, 3, 4)
  const canvas = page.locator('canvas'),
    prior = await canvas.getAttribute('data-drawn-revision')
  await replaceDefinitions(def, 'r=q\nq=r')
  await expect(page.getByText(/循环引用 r → q → r/)).toBeVisible()
  await expect(canvas).toHaveAttribute('data-drawn-revision', prior!)
  await expect(page.getByTestId('probe-values')).toContainText('(-0.8, 0.6)')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(page.getByText('已完成采样', { exact: true })).toBeVisible()
  await replaceDefinitions(def, 'r = sqrt(-x)')
  await expect(page.getByTestId('probe-status')).toContainText('负数开方 · P · 定义 r 源码 [4, 12)')
})
test('整式、基向量互换、整式修复撤销与三维原文保留', async ({ page }) => {
  await page.goto('/?lang=zh#workbench')
  const swap = page.getByRole('button', { name: '切换到单行整式' })
  await swap.click()
  const full = await openSource(page, '向量整式')
  await full.fill('F(x,y)=-y\\hat{i} + x\\hat{j}')
  await expect(page.getByTestId('probe-values')).toContainText('(-2, 1)')
  await page.getByRole('button', { name: '切换到 P/Q 分框' }).click()
  await expect((await openSource(page, 'P'))).toHaveText('-y')
  await swap.click()
  await openSource(page, 'vector')
  await full.fill('\\langle -y, \\sni(x) \\rangle')
  await page.getByRole('button', { name: '切换到 P/Q 分框' }).click()
  await expect(page.getByText(/已保留原文/)).toBeVisible()
  await page.getByRole('button', { name: '改为 sin', exact: true }).click()
  await expect(full).toHaveText('\\langle -y, \\sin(x) \\rangle')
  await expect(page.getByTestId('probe-values')).toHaveAttribute('title', /0\.8414709848/)
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(full).toHaveText('\\langle -y, \\sni(x) \\rangle')
  await full.fill('(-y, x, z)')
  await expect(page.getByTestId('sample-grid')).toContainText('13 × 13 × 13')
  await page.getByRole('button', { name: '切换到 P/Q/R 分框' }).click()
  await expect((await openSource(page, 'R'))).toHaveText('z')
})
test('歧义记忆、撤销回退、跨刷新与清除', async ({ page }) => {
  await page.goto('/?lang=zh#workbench')
  const p = await openSource(page, 'P'),
    remember = page.getByLabel('本会话记住')
  await p.fill('xy')
  await expect(remember).not.toBeChecked()
  await remember.check()
  const choose = page.getByRole('button', { name: '解释为 x × y' })
  await choose.click()
  await expect(p).toHaveText('x*y')
  await page.getByRole('button', { name: '撤销', exact: true }).click()
  await expect(remember).not.toBeChecked()
  await expect(p).toHaveText('xy')
  await expect(page.getByRole('button', { name: '清除会话记忆' })).toHaveCount(0)
  await page.getByRole('button', { name: '重做', exact: true }).click()
  await p.fill('xy+y')
  await expect(p).toHaveText('x*y+y')
  await p.fill('sin(xy)')
  await expect(choose).toBeVisible()
  await page.reload()
  await openSource(page)
  await p.fill('xy')
  await expect(p).toHaveText('x*y')
  await page.getByRole('button', { name: '清除会话记忆' }).click()
  await p.fill('xy')
  await expect(choose).toBeVisible()
  await page.getByRole('button', { name: '声明参数 xy', exact: true }).click()
  await expect(page.getByLabel('xy 滑块')).toHaveValue('1')
  await expect(p).toHaveText('xy')
})
test('滑块范围、精确值与共享时间轴只发送槽值，保留同名参数', async ({ page }) => {
  await page.addInitScript(() => {
    const native = Worker.prototype.postMessage
    Worker.prototype.postMessage = new Proxy(native, {
      apply(target, worker, args) {
        const data = args[0],
          el = document.documentElement
        const key = 'programs' in data ? 'fullPlans' : 'slotChanges'
        el.dataset[key] = String(Number(el.dataset[key] ?? 0) + 1)
        return Reflect.apply(target, worker, args)
      },
    })
  })
  await page.goto('/?lang=zh#workbench')
  await replaceDefinitions((await openSource(page, '中间变量定义')), 'q = a*t')
  await (await openSource(page, 'P')).fill('q')
  await expect(page.getByTestId('probe-values')).toContainText('(0, 1)')
  const time = page.getByRole('slider', { name: '时间轴 t' })
  const plans = await page.locator('html').getAttribute('data-full-plans')
  await expect(time).toHaveValue('0')
  const parameter = page.getByLabel('自由参数', { exact: true })
  await parameter.getByText('调节范围').click()
  await page.getByLabel('a min', { exact: true }).fill('-10')
  await page.getByLabel('a max', { exact: true }).fill('10')
  await page.getByLabel('a step', { exact: true }).fill('0.25')
  await parameter.getByRole('button', { name: '应用范围' }).click()
  const slider = page.getByLabel('a 滑块')
  await expect(slider).toHaveAttribute('max', '10')
  await page.getByLabel('a 精确值').fill('2.75')
  await parameter.getByRole('button', { name: '设置值' }).click()
  await time.press('End')
  await expect(page.getByTestId('probe-values')).toContainText('(27.5, 1)')
  await slider.press('ArrowRight')
  await expect(page.getByTestId('probe-values')).toContainText('(30, 1)')
  await page.getByRole('button', { name: '播放', exact: true }).click()
  await expect.poll(() => time.inputValue()).not.toBe('10')
  await page.getByRole('button', { name: '暂停', exact: true }).click()
  const stopped = await time.inputValue()
  await expect(page.getByText('已完成采样', { exact: true })).toBeVisible()
  await expect(time).toHaveValue(stopped)
  await expect(page.locator('html')).toHaveAttribute('data-full-plans', plans!)
  expect(Number(await page.locator('html').getAttribute('data-slot-changes'))).toBeGreaterThanOrEqual(4)
  await (await openSource(page, 'P')).fill('q+a')
  await expect(slider).toHaveValue('3')
  await page.getByLabel('参数名称').fill('speed')
  await page.getByRole('button', { name: '声明参数', exact: true }).click()
  await (await openSource(page, 'Q')).fill('speed')
  await expect(page.getByLabel('speed 滑块')).toHaveValue('1')
})
test('512 字符，从真实编辑事件到诊断及已验证候选可见', async ({ page, browser }, info) => {
  await page.goto('/?lang=zh#workbench')
  const p = await openSource(page, 'P')
  await expect(page.getByText('离线就绪', { exact: true })).toBeVisible()
  await p.evaluate((el) => {
    const main = document.querySelector('main')!
    document.addEventListener(
      'beforeinput',
      (event) => {
        if (!(event.target instanceof Node) || !el.contains(event.target)) return
        const start = performance.now()
        const observer = new MutationObserver(() => {
          observer.disconnect()
          requestAnimationFrame(() => {
            if (!main.querySelector('.diagnostic button')) return
            el.dataset.timing = String(performance.now() - start)
            el.dataset.measured = main.dataset.draftRevision
          })
        })
        observer.observe(main, { attributes: true, attributeFilter: ['data-draft-revision'] })
      },
      true,
    )
  })
  const times: number[] = []
  for (let i = 1; i <= 55; i++) {
    await p.fill(benchmarkSource(i, true))
    await page.waitForFunction(
      (rev) => document.querySelector('[data-measured]')?.getAttribute('data-measured') === String(rev),
      i,
    )
    if (i > 5) times.push(Number(await p.getAttribute('data-timing')))
  }
  times.sort((a, b) => a - b)
  console.log(
    'MVPA_BROWSER_DIAGNOSTIC',
    info.project.name,
    browser.version(),
    'N',
    times.length,
    'P50',
    times[24],
    'P95',
    times[47],
    'ms',
  )
  expect(times[47]).toBeLessThanOrEqual(80)
})
