// Capture the original published build. No CSS or runtime overrides.
// Keep the same viewport, fields, modes, themes and pointer positions as v8.spec.ts.
import { chromium, webkit, expect } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { digest, extract, serveArchive } from './release-archive.mjs'

const root = process.env.V8_EVIDENCE ?? '../output/v8-screenshots'
const target = join(root, 'reference-0.6.0')
const { host, url } = await serveArchive(await extract('0.6.0'))
const rows = []
try {
  for (const [name, engine] of Object.entries({ chromium, webkit })) {
    const browser = await engine.launch(name === 'chromium' ? { channel: name } : {})
    try {
      const path = join(target, name)
      await mkdir(path, { recursive: true })
      const size = (width) => ({ width, height: 900 })
      const p = await browser.newPage({ viewport: size(1440) })
      p.setDefaultTimeout(12000)
      const combo = (label) => p.getByRole('combobox', { name: label, exact: true })
      const button = (label) => p.getByRole('button', { name: label, exact: true })
      const ready = () => p.getByText('已完成采样', { exact: true }).waitFor()
      const idle = () => p.waitForTimeout(380)
      const pick = async (label, id) => {
        await combo(label).click()
        const list = p.getByRole('listbox')
        await (
          label === '经典场预设'
            ? list.getByRole('option', { name: id, exact: true })
            : list.locator('[data-value=' + JSON.stringify(id) + ']')
        ).click()
      }
      const preset = async (label) => {
        await pick('经典场预设', label)
        await idle()
        await ready()
      }
      const tab = async (i) => {
        await p.locator('.rail-tabs button').nth(i).click()
        await idle()
        await p.mouse.move(4, 4)
      }
      const capture = async (state) => {
        await p.evaluate(async () => {
          await document.fonts.ready
        })
        await idle()
        const geometry = await p.evaluate(() => {
          const rect = (sel) => {
            const r = document.querySelector(sel)?.getBoundingClientRect()
            return r ? [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 10) / 10) : null
          }
          return {
            viewport: [innerWidth, innerHeight],
            plot: rect('.plot,.volume-plot'),
            first: rect('#rail-0 [data-source] .source-editor'),
            modes: rect('.display-modes'),
            probe: rect('.probe'),
          }
        })
        const sha256 = digest(await p.screenshot({ path: join(path, state + '.png'), fullPage: true }))
        rows.push({ engine: name, version: browser.version(), name: state, ...geometry, sha256 })
        console.log(name, state, geometry.plot, geometry.first, geometry.modes)
      }
      const reset = async () => {
        await p.setViewportSize(size(1440))
        await p.goto(url)
        await expect(p.locator('.edition')).toHaveText('VF // 0.6')
        await p.getByText('离线就绪', { exact: true }).waitFor()
        await ready()
        await p.mouse.move(4, 4)
        await idle()
      }
      await reset()
      await capture('01-light')
      const chooser = combo('经典场预设')
      await chooser.click()
      await p.getByRole('option', { name: '三维点源', exact: true }).hover()
      await expect(p.locator('[role=option][data-active=true]')).toHaveText('三维点源')
      await capture('02-preset')
      await p.keyboard.press('Escape')
      await button('进入专注输入').click()
      await capture('03-focus')
      await p.keyboard.press('Escape')
      await tab(1)
      await p.locator('summary', { hasText: '采样范围与箭头样式' }).click()
      await capture('04-drawer')
      await reset()
      await button('3D 空间').click()
      await p.getByLabel('三维轨道视图').waitFor()
      await button('等轴').click()
      await p.setViewportSize(size(1024))
      await p.mouse.move(4, 4)
      await capture('05-narrow-space')
      await p.setViewportSize(size(1440))
      await preset('三维螺旋场')
      await capture('06-space')
      await reset()
      await p.mouse.move(1106, 374)
      await capture('07-local-vector')
      await p.setViewportSize(size(1024))
      await idle()
      await p.mouse.move(772, 322)
      await capture('08-narrow')
      await reset()
      await preset('行波涡旋')
      await p.getByRole('radio', { name: '流线', exact: true }).check()
      await ready()
      await button('播放').click()
      await expect(button('清除帧缓存')).toContainText('已缓存 60 帧', { timeout: 45000 })
      await button('暂停').click()
      await p.getByRole('slider', { name: '时间轴 t' }).press('Home')
      await tab(0)
      await capture('09-time')
      await p.setViewportSize(size(1024))
      await ready()
      await capture('14-narrow-time')
      await reset()
      await pick('主题', 'paper')
      await preset('抛物势与等势线')
      await p.getByLabel('热力图', { exact: true }).uncheck()
      await ready()
      await tab(0)
      await capture('10-paper')
      await p.setViewportSize(size(1024))
      await p.getByLabel('热力图', { exact: true }).check()
      await ready()
      await tab(0)
      await capture('15-narrow-potential')
      await reset()
      await pick('主题', 'dark')
      await preset('电偶极子')
      await p.getByRole('radio', { name: '流线', exact: true }).check()
      await pick('流线配色', 'viridis')
      await pick('背景标量', 'magnitude')
      await p.locator('[data-stage=refined]').waitFor()
      await expect(p.locator('.plot canvas').first()).toHaveAttribute('data-background', 'magnitude')
      await tab(0)
      await capture('11-dipole')
      await button('进入专注输入').click()
      await capture('12-focus-dark')
      await button('退出专注输入').click()
      await idle()
      await chooser.click()
      await p.getByRole('option', { name: '电偶极子', exact: true }).hover()
      await capture('13-dark-preset')
    } finally {
      await browser.close()
    }
  }
  await writeFile(join(target, 'layout.json'), JSON.stringify(rows, null, 2) + '\n')
} finally {
  host.close()
  host.closeAllConnections()
}
