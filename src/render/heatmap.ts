import type { ScalarGrid, PlotStyle } from '../contracts'
import { scalarColor, signedFraction, type scalarFigure } from './analysis'

type Layer = NonNullable<ReturnType<typeof scalarFigure>>
type Rect = { x: number; y: number; width: number; height: number }
const cache = new WeakMap<
  ScalarGrid,
  { key: string; width: number; height: number; tiles: Map<string, HTMLCanvasElement | OffscreenCanvas> }
>()
const tile = 192
/** All four corners participate in the validity mask, including at grid edges. */
export function bilinear(a: number, b: number, c: number, d: number, x: number, y: number) {
  return (a * (1 - x) + b * x) * (1 - y) + (c * (1 - x) + d * x) * y
}
export function heatmap(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  layer: Layer,
  clip: Rect,
  fit: number,
  theme: PlotStyle['theme'],
  moving: boolean,
) {
  const { grid, xs, ys } = layer
  if (!grid.heat) return
  const x0 = xs[0],
    y0 = ys[ys.length - 1],
    w = xs[xs.length - 1] - x0,
    h = ys[0] - y0
  if (!(w > 0 && h > 0)) return
  let width = Math.max(1, Math.round(w * fit)),
    height = Math.max(1, Math.round(h * fit))
  const key = layer.paletteKey
  let entry = cache.get(grid)
  // Reproject already interpolated tiles during wheel motion. The settled frame and
  // every export are rasterized at their own exact device resolution.
  if (moving && entry?.key === key && width / entry.width >= 0.7 && width / entry.width <= 1.45) {
    width = entry.width
    height = entry.height
  }
  if (!entry || entry.key !== key || entry.width !== width || entry.height !== height) {
    entry = { key, width, height, tiles: new Map() }
    cache.set(grid, entry)
  }
  const ix = Math.max(0, Math.floor(((clip.x - x0) * width) / w / tile)),
    iy = Math.max(0, Math.floor(((clip.y - y0) * height) / h / tile))
  const ex = Math.min(width, ((clip.x + clip.width - x0) * width) / w),
    ey = Math.min(height, ((clip.y + clip.height - y0) * height) / h)
  const n = xs.length,
    m = ys.length,
    values = grid.values
  let lut: Uint32Array | undefined
  ctx.imageSmoothingEnabled = false
  for (let j = iy; j * tile < ey; j++)
    for (let i = ix; i * tile < ex; i++) {
      const k = i + ',' + j,
        left = i * tile,
        top = j * tile
      let surface = entry.tiles.get(k)
      if (!surface) {
        if (!lut)
          lut = Uint32Array.from({ length: 512 }, (_, u) => {
            const rgb = parseInt(scalarColor(u / 511, layer.signed, theme).slice(1), 16)
            return (255 << 24) | ((rgb & 255) << 16) | (rgb & 0xff00) | (rgb >> 16)
          })
        surface =
          typeof document === 'undefined' ? new OffscreenCanvas(1, 1) : document.createElement('canvas')
        surface.width = Math.min(tile, width - left)
        surface.height = Math.min(tile, height - top)
        const c = surface.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
          image = c.createImageData(surface.width, surface.height)
        const pixels = new Uint32Array(image.data.buffer)
        // During playback keep the native device resolution. Reuse the
        // horizontal fractions across scanlines, and interpolate the grid
        // columns vertically only once per row instead of once per pixel.
        const sw = surface.width,
          sh = surface.height
        const cols = new Uint16Array(sw)
        const tx = new Float64Array(sw)
        for (let x = 0; x < sw; x++) {
          const u = ((left + x + 0.5) * (n - 1)) / width
          cols[x] = Math.floor(u)
          tx[x] = u - cols[x]
        }
        const vertical = new Float64Array(n)
        const signed = layer.signed,
          single = layer.single,
          inner = layer.inner,
          span = layer.max - inner || 1
        for (let y = 0; y < sh; y++) {
          const gy = (1 - (top + y + 0.5) / height) * (m - 1)
          const row = Math.floor(gy),
            fy = gy - row,
            base = row * n
          for (let col = cols[0]; col <= cols[sw - 1] + 1; col++)
            vertical[col] = values[base + col] * (1 - fy) + values[base + col + n] * fy
          for (let x = 0; x < sw; x++) {
            const col = cols[x],
              t = tx[x]
            const v = vertical[col] * (1 - t) + vertical[col + 1] * t
            // NaN still propagates through even a zero-weight corner.
            if (!Number.isFinite(v)) continue
            const u = single ? 0.5 : signed ? signedFraction(v, inner, span) : layer.fraction(v)
            pixels[y * sw + x] = lut[Math.round(511 * Math.min(1, Math.max(0, u)))]
          }
        }
        c.putImageData(image, 0, 0)
        if (entry.tiles.size >= 384) entry.tiles.delete(entry.tiles.keys().next().value!)
        entry.tiles.set(k, surface)
      }
      ctx.drawImage(
        surface,
        x0 + (left * w) / width,
        y0 + (top * h) / height,
        (surface.width * w) / width,
        (surface.height * h) / height,
      )
    }
}
