import { expect, type Locator, type Page } from '@playwright/test'

export async function measureOrbit(page: Page, gl: Locator) {
  await gl.scrollIntoViewIfNeeded()
  const sent = await page.locator('html').getAttribute('data-sent')
  await gl.evaluate((el) =>
    el.addEventListener(
      'pointerdown',
      (e) => {
        const p = e as PointerEvent
        // Anchor synthetic deltas to the hardware event. On fractional layout
        // pixels WebKit may round a mouse event and truncate a constructed one.
        el.dataset.testPointer = JSON.stringify([p.pointerId, p.clientX, p.clientY])
      },
      { once: true },
    ),
  )
  const box = (await gl.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  const rotation = await gl.evaluate(async (node) => {
    const el = node as HTMLCanvasElement,
      [pointerId, x, y] = JSON.parse(el.dataset.testPointer!) as number[],
      gl = el.getContext('webgl2')!
    const frames: number[] = [],
      next = () => new Promise<number>((r) => requestAnimationFrame(r))
    let last = await next()
    for (let i = 0; i < 66; i++) {
      const prev = Number(el.dataset.frame)
      el.dispatchEvent(
        new PointerEvent('pointermove', {
          bubbles: true,
          buttons: 1,
          pointerId,
          pointerType: 'mouse',
          clientX: Math.ceil(x) + i + 1,
          clientY: y + Math.sin(i * 0.1) * 8,
        }),
      )
      const now = await next()
      if (Number(el.dataset.frame) <= prev) throw Error('轨道没有提交新帧 ' + i)
      if (i >= 6) frames.push(now - last)
      last = now
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    return {
      frames,
      gpu: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    }
  })
  await page.mouse.up()
  await expect(page.locator('html')).toHaveAttribute('data-sent', sent!)
  return rotation
}
