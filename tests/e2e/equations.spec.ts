// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { test, expect, type Page, type Locator } from '@playwright/test'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { preset } from '../fixtures/mvpb-browser'
import { choose } from '../fixtures/choose'
import { openSource } from '../fixtures/equations'

const source = (p: Page, name: string) => p.locator('[data-source="' + name + '"]')
const card = (p: Page, name: string) => p.locator('.eq-card[data-name="' + name + '"] .eq-read')
const button = (p: Page | Locator, name: string) => p.getByRole('button', { name, exact: true })
const math = (el: Locator) => el.locator('math-field')
const fillMath = (el: Locator, value: string) =>
  math(el).evaluate((m, s) => {
    ;(m as HTMLElement & { value: string }).value = s
  }, value)
async function shot(page: Page, name: string) {
  const dest = process.env.V82_EVIDENCE
  if (!dest) return
  const folder = join(dest, test.info().project.name)
  await mkdir(folder, { recursive: true })
  await page.screenshot({ path: join(folder, name + '.png'), fullPage: true })
}
async function settled(p: Page) {
  await p.evaluate(async () => {
    await document.fonts.ready
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  })
  await p.waitForTimeout(230)
}
test.use({ viewport: { width: 1440, height: 900 } })
test('公式内的括号高亮和文字选区跟随工作台主题，独立于系统外观', async ({ page: p }) => {
  await p.goto('/?lang=zh#workbench')
  const theme = p.getByRole('combobox', { name: '主题', exact: true })
  const q = source(p, 'Q')
  const field = math(q)
  // MathLive draws a separate background behind a group with a collapsed caret.
  // Composite the actual overlay over its input well, including translucent CSS colors.
  async function checkContrast(layer: string, glyph: string, minimum: number) {
    await expect(field.locator(layer).first()).toBeVisible()
    const ratio = await field.evaluate((el, { layer, glyph }) => {
      const ctx = document.createElement('canvas').getContext('2d')!
      const luminance = (color: string) => {
        ctx.fillStyle = color
        ctx.fillRect(0, 0, 1, 1)
        const [r, g, b] = Array.from(ctx.getImageData(0, 0, 1, 1).data, (byte) => {
          const c = byte / 255
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
        })
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      const style = (selector: string) => getComputedStyle(el.shadowRoot!.querySelector(selector)!)
      luminance(getComputedStyle(el.closest('.math-slot')!).backgroundColor)
      const background = luminance(style(layer).backgroundColor)
      const text = luminance(style(glyph).color)
      return (Math.max(text, background) + 0.05) / (Math.min(text, background) + 0.05)
    }, { layer, glyph })
    expect(ratio).toBeGreaterThanOrEqual(minimum)
  }
  for (const colorScheme of ['light', 'dark'] as const) {
    await p.emulateMedia({ colorScheme })
    for (const mode of ['dark', 'default', 'paper']) {
      if ((await theme.getAttribute('data-value')) !== mode) await choose(theme, mode)
      await card(p, 'Q').dblclick()
      await fillMath(q, '2\\cdot\\left(x+k\\cdot y\\cdot z\\right)')
      await field.press('End')
      await field.press('ArrowLeft')
      await checkContrast('.ML__contains-highlight', '.ML__mathit', 7)
      await checkContrast('.ML__contains-highlight', '.ML__open', 4.5)
      await field.press('Shift+ArrowLeft')
      await checkContrast('.ML__selection', '.ML__selected', 7)
      await button(q, '取消').click()
    }
  }
})

test('公式和每条定义均为排版卡片，三主题和窄屏保持可读，双击原地编辑根式', async ({ page: p }) => {
  test.setTimeout(55000)
  const errors: string[] = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto('/?lang=zh#workbench')
  await preset(p, '三维电偶极子')
  await expect(p.getByLabel('三维轨道视图')).toHaveAttribute('data-instances', '2197')
  const defs = source(p, 'definitions')
  const theme = p.getByRole('combobox', { name: '主题', exact: true })
  for (const width of [1440, 1024]) {
    await p.setViewportSize({ width, height: 900 })
    for (const color of ['dark', 'default', 'paper']) {
      if ((await theme.getAttribute('data-value')) !== color) await choose(theme, color)
      await p.mouse.move(2, 2)
      await settled(p)
      await expect(p.locator('.equation-panel .eq-read .ML__latex')).toHaveCount(5)
      await expect(p.locator('.equation-panel :is([role=combobox],.source-editor,math-field)')).toHaveCount(0)
      await expect(defs.locator('.eq-math')).toHaveCount(2)
      await expect(defs.locator('.eq-math').first()).toHaveAttribute('data-latex', /sqrt/)
      expect(
        await p.locator('.eq-body').evaluateAll((rows) => rows.map((r) => r.scrollWidth - r.clientWidth)),
      ).toEqual([0, 0, 0, 0, 0])
      expect(
        await p.locator('.probe').evaluate((el) => el.getBoundingClientRect().bottom),
      ).toBeLessThanOrEqual(900)
      expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      await shot(p, '01-equations-' + width + '-' + color)
    }
    await choose(theme, 'dark')
    await card(p, 'u').dblclick()
    await expect(defs.locator('input.definition-name')).toHaveValue('u')
    await expect(math(defs)).toBeVisible()
    await settled(p)
    const bounds = await math(defs).evaluate((m) => {
      const line = m.shadowRoot!.querySelector('[part=content]')!
      return { cropped: line.scrollWidth - line.clientWidth, left: line.scrollLeft }
    })
    expect(bounds.cropped).toBeLessThanOrEqual(1)
    expect(bounds.left).toBe(0)
    await shot(p, '02-mathlive-definition-' + width)
    await button(defs, '取消').click()
    await expect(card(p, 'u')).toBeFocused()
  }
  expect(errors).toEqual([])
})
test('定义可新增、逐条改名并同步所有引用，一步撤销，删除前提示使用情况', async ({ page: p }) => {
  await p.goto('/?lang=zh#workbench')
  await preset(p, '三维电偶极子')
  const defs = source(p, 'definitions')
  await card(p, 'u').press('Enter')
  await defs.locator('.definition-name').fill('v')
  await button(defs, '应用').click()
  await expect(defs.getByRole('alert')).toContainText('已被使用')
  await expect(defs.locator('.definition-name')).toBeFocused()
  await defs.locator('.definition-name').fill('radius')
  await button(defs, '应用').click()
  await expect(card(p, 'radius')).toBeVisible()
  for (const name of ['P', 'Q', 'R'])
    await expect(card(p, name).locator('.eq-math')).toHaveAttribute('data-latex', /radius/)
  await expect(p.locator('.diagnostic')).toHaveCount(0)
  await button(p, '撤销').click()
  await expect(card(p, 'u')).toBeVisible()
  for (const name of ['P', 'Q', 'R'])
    await expect(card(p, name).locator('.eq-math')).not.toHaveAttribute('data-latex', /radius/)
  await button(p, '重做').click()
  await card(p, 'radius').hover()
  await button(defs, '删除定义 radius').click()
  await expect(defs.getByRole('alert')).toContainText('仍有公式引用')
  await button(defs, '取消').click()
  const add = button(defs, '新增定义')
  await expect(add.locator('svg[data-glyph=plus][aria-hidden=true]')).toBeVisible()
  await expect(add).not.toContainText('+')
  await add.click()
  await expect(defs.locator('.definition-name')).toBeFocused()
  await defs.locator('.definition-name').fill('aux')
  await defs.locator('.definition-name').press('Enter')
  await fillMath(defs, '\\sqrt{x^{2}+y^{2}}')
  await button(defs, '应用').click()
  await expect(card(p, 'aux').locator('.eq-math')).toHaveAttribute('data-latex', /sqrt/)
  await card(p, 'aux').hover()
  await button(defs, '删除定义 aux').click()
  await expect(card(p, 'aux')).toHaveCount(0)
  const code = await openSource(p, '中间变量定义')
  await expect(code).toContainText('radius')
  await expect(code).not.toContainText('aux')
  await code.fill('radius = x^10\n\nv = \\sqrt{radius^2+y^2}')
  await expect(defs.locator('.diagnostic')).toHaveCount(0)
  await code.press('Control+Enter')
  await expect(card(p, 'radius').locator('.eq-math')).toHaveAttribute('data-latex', 'x^{10}')
  await expect(card(p, 'v').locator('.eq-math')).toHaveAttribute('data-latex', /sqrt/)
})
test('损坏的粘贴不会被补写或隐藏，支持原文修复与跨框撤销，整式和势函数均可直接编辑', async ({ page: p }) => {
  await p.goto('/?lang=zh#workbench')
  const P = source(p, 'P')
  await card(p, 'P').dblclick()
  await math(P).evaluate((m) => {
    const data = new DataTransfer()
    data.setData('text/plain', '\\frac{x}{y')
    const paste = new Event('paste', { bubbles: true, cancelable: true, composed: true })
    Object.defineProperty(paste, 'clipboardData', { value: data })
    m.dispatchEvent(paste)
  })
  await expect(P.locator('.diagnostic')).toContainText('[10, 10)')
  const editor = await openSource(p)
  await expect(editor).toHaveText('\\frac{x}{y')
  await expect(button(P, '完成')).toBeDisabled()
  await button(P, '补全 }').click()
  await editor.press('Enter')
  await expect(card(p, 'P').locator('.ML__mfrac')).toHaveCount(1)
  await card(p, 'Q').focus()
  await p.keyboard.press('Control+z')
  await expect(P.locator('.diagnostic')).toContainText('[10, 10)')
  await expect(editor).toHaveText('\\frac{x}{y')
  await button(p, '重做').click()
  const code = await openSource(p)
  await code.fill('x^10')
  await expect(P).toHaveAttribute('data-dialect', 'text')
  await button(P, '完成').click()
  await expect(card(p, 'P').locator('.eq-math')).toHaveAttribute('data-latex', 'x^{10}')
  await button(p, '切换到单行整式').click()
  await card(p, 'F').dblclick()
  await expect(math(source(p, 'vector'))).toBeVisible()
  await fillMath(source(p, 'vector'), '\\langle x,y\\rangle')
  await button(source(p, 'vector'), '应用').click()
  await expect(card(p, 'F')).toBeVisible()
  await choose(p.getByLabel('场的输入'), 'potential')
  await card(p, 'Φ').press('Enter')
  await expect(math(source(p, 'potential'))).toBeVisible()
  await button(source(p, 'potential'), '取消').click()
  await expect(card(p, 'Φ')).toBeVisible()
  await shot(p, '03-potential')
})
test('清空 R 切回自动二维时保持可见，长式在窄屏不截断，英语界面支持触屏', async ({ browser }) => {
  const p = await browser.newPage({ hasTouch: true, viewport: { width: 1024, height: 900 } })
  try {
    await p.goto('/?lang=zh#workbench')
    await button(p, '3D 空间').click()
    const R = await openSource(p, 'R')
    await R.fill('')
    await expect(R).toBeVisible()
    await R.fill('z')
    await R.press('Enter')
    await expect(card(p, 'R')).toBeVisible()
    await preset(p, '行波涡旋')
    await button(p, 'Switch to English').click()
    await settled(p)
    await expect(p.locator('html')).toHaveAttribute('lang', 'en')
    expect(
      await p.locator('.eq-body').evaluateAll((rs) => rs.map((r) => r.scrollWidth - r.clientWidth)),
    ).toEqual([0, 0])
    await shot(p, '04-narrow-english')
    await card(p, 'Q').tap()
    const Q = source(p, 'Q')
    await expect(math(Q)).toBeVisible()
    await expect(button(Q, 'Apply')).toBeEnabled()
    await expect(button(Q, 'Source')).toBeEnabled()
    await expect(Q).not.toContainText(/[\u4e00-\u9fff]/)
    await button(Q, 'Cancel').click()
  } finally {
    await p.close()
  }
})
test('逐键输入分式并提交，工具栏根式可包住选区，取消不改变结果', async ({ page: p }) => {
  await p.goto('/?lang=zh#workbench')
  const P = source(p, 'P')
  const errors: string[] = []
  p.on('pageerror', (e) => errors.push(e.message))
  const select = () =>
    math(P).evaluate((m) => {
      ;(m as HTMLElement & { select: () => void }).select()
    })
  await card(p, 'P').dblclick()
  await select()
  await p.keyboard.type('1/2', { delay: 35 })
  await button(P, '应用').click()
  await expect(card(p, 'P').locator('.ML__mfrac')).toHaveCount(1)
  await card(p, 'P').dblclick()
  await select()
  await button(P, '平方根').click()
  await expect
    .poll(() => math(P).evaluate((m) => (m as HTMLElement & { value: string }).value))
    .toMatch(/\\sqrt.*\\frac/)
  await p.keyboard.press('Escape')
  await expect(card(p, 'P').locator('.eq-math')).toHaveAttribute('data-latex', /frac/)
  await expect(card(p, 'P').locator('.eq-math')).not.toHaveAttribute('data-latex', /sqrt/)
  await card(p, 'P').press('Enter')
  await select()
  await button(P, '绝对值').click()
  await button(P, '应用').click()
  await expect(card(p, 'P').locator('.eq-math')).toHaveAttribute('data-latex', /lvert.*frac.*rvert/)
  await card(p, 'Q').press('Enter')
  await expect(math(source(p, 'Q'))).toBeVisible()
  await p.keyboard.press('Escape')
  await expect(card(p, 'Q')).toBeFocused()
  expect(errors).toEqual([])
})
