import { expect, type Page } from '@playwright/test'

// Independent oracle for the rotation preset, using only the two downloaded files.
export async function verifyRotationExport(page: Page, xml: string, png: Buffer) {
  const result = await page.evaluate(
    async ({ xml, base64 }) => {
      const bitmap = new Image()
      bitmap.src = 'data:image/png;base64,' + base64
      await bitmap.decode()
      const canvas = document.createElement('canvas')
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(bitmap, 0, 0)
      const raster = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      const root = new DOMParser().parseFromString(xml, 'image/svg+xml')
      const nums = (s: string) =>
        Array.from(s.matchAll(/[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?/gi), (m) => Number(m[0]))
      const path = (e: Element) => nums(e.getAttribute('d')!)
      const [tx, ty, scale] = nums(root.querySelector('g[transform]')!.getAttribute('transform')!)
      const clip = root.querySelector('clipPath rect')!
      const [l, t, w, h] = ['x', 'y', 'width', 'height'].map((k) => Number(clip.getAttribute(k)))
      const zero = path(root.querySelector('[data-kind="zero"]')!),
        cx = zero[0],
        cy = zero[3]
      let minDot = 1,
        hits = 0,
        checked = 0,
        marks = 0
      for (const el of root.querySelectorAll('[data-kind="streamline"],[data-kind="direction"]')) {
        const p = path(el),
          color = el
            .getAttribute('stroke')!
            .slice(1)
            .match(/../g)!
            .map((s) => parseInt(s, 16))
        if (el.getAttribute('data-kind') === 'direction') {
          const [x, y, X, Y] = p,
            dx = X - x,
            dy = Y - y,
            fx = (Y + y) / 2 - cy,
            fy = cx - (X + x) / 2
          minDot = Math.min(minDot, (fx * dx + fy * dy) / (Math.hypot(dx, dy) * Math.hypot(fx, fy)))
          marks++
        }
        const commands = el.getAttribute('d')!.match(/[ML]/g)!
        for (let i = 2; i < p.length; i += 2) {
          if (commands[i / 2] !== 'L') continue
          const x = (p[i - 2] + p[i]) / 2,
            y = (p[i - 1] + p[i + 1]) / 2
          if (x <= l + 1 || x >= l + w - 1 || y <= t + 1 || y >= t + h - 1) continue
          const px = Math.round(tx + scale * x),
            py = Math.round(ty + scale * y)
          const found = [
            [0, 0],
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ].some(([u, v]) => {
            const k = ((py + v) * canvas.width + px + u) * 4
            return color.every((channel, j) => Math.abs(raster[k + j] - channel) <= 12)
          })
          checked++
          if (found) hits++
        }
      }
      return { checked, hits, marks, minDot }
    },
    { xml, base64: png.toString('base64') },
  )
  console.log('V1A_EXPORT', JSON.stringify(result))
  expect(result.marks).toBeGreaterThan(10)
  expect(result.minDot).toBeGreaterThanOrEqual(0.99)
  expect(result.checked).toBeGreaterThan(500)
  expect(result.hits).toBe(result.checked)
}
