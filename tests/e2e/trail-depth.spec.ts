import { test, expect } from '@playwright/test'
import { build } from 'vite'
import type { measureCrossing } from '../fixtures/trail-crossing'

test('光迹遮挡随视角反转，绘制顺序不影响交叉点，剖切露出背层', async ({ page }) => {
  const built = await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      lib: { entry: 'tests/fixtures/trail-crossing.ts', formats: ['iife'], name: 'crossing' },
    },
  })
  const fixture = Array.isArray(built) ? built[0] : built
  if (!('output' in fixture)) throw Error('缺少光迹验证模块')
  await page.addScriptTag({ content: fixture.output.find((chunk) => chunk.type === 'chunk')!.code })
  const pairs = await page.evaluate(() => {
    const fixture = window as unknown as { crossing: { measureCrossing: typeof measureCrossing } }
    return [false, true].map((ortho) => fixture.crossing.measureCrossing(ortho))
  })
  console.log('TRAIL_DEPTH', JSON.stringify(pairs))
  for (const { isolated, front, flipped, reordered, repeat, repeatPasses, clipped } of pairs) {
    expect(isolated[2]).toBeGreaterThan(10)
    expect(front[0]).toBeGreaterThan(4 * front[2])
    expect(front[2]).toBeLessThan(isolated[2] * 0.35)
    expect(flipped[2]).toBeGreaterThan(4 * flipped[0])
    expect(reordered).toEqual(front)
    expect(clipped).toEqual(isolated)
    expect(repeat).toEqual(front)
    expect(repeatPasses).toBe(1)
  }
})
