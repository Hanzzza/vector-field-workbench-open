import type { Matrix4 } from 'three'
import type { VolumeFigure } from './volume-figure'

// Project only the rotational part of the view transform. Even if the origin
// leaves the frame or the volume is panned, this stays a world-axis reference.
// It belongs to the live viewport controls, never the exported illustration.
export function orientation(
  ctx: CanvasRenderingContext2D,
  f: VolumeFigure,
  view: Matrix4,
  w: number,
  h: number,
) {
  if (w < 420 || h < 300 || f.style.theme === 'paper') return
  const r = view.elements,
    x = w - 55,
    y = h - 55
  ctx.save()
  ctx.translate(x, y)
  ctx.fillStyle = f.theme.background
  ctx.strokeStyle = f.theme.grid
  ctx.globalAlpha = 0.92
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.arc(0, 0, 43, 0, 2 * Math.PI)
  ctx.fill()
  ctx.stroke()
  ctx.globalAlpha = 1
  ctx.lineCap = 'round'
  ctx.font = '600 11px ui-monospace, monospace'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  // Draw the far side first, to disambiguate nearly coincident axes.
  const order = [0, 1, 2].sort((a, b) => r[4 * a + 2] - r[4 * b + 2])
  for (const i of order) {
    const dx = r[4 * i],
      dy = -r[4 * i + 1]
    ctx.strokeStyle = f.axisStrokes[i].color
    ctx.lineWidth = 1.6
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(27 * dx, 27 * dy)
    ctx.stroke()
    ctx.setLineDash([2, 3])
    ctx.globalAlpha = 0.55
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(-24 * dx, -24 * dy)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.globalAlpha = 1
  }
  for (const i of order) {
    const px = r[4 * i] * 32,
      py = -r[4 * i + 1] * 32
    ctx.fillStyle = f.theme.background
    ctx.strokeStyle = f.axisStrokes[i].color
    ctx.lineWidth = 1.3
    ctx.beginPath()
    ctx.arc(px, py, 8, 0, 2 * Math.PI)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = f.axisStrokes[i].color
    ctx.fillText('XYZ'[i], px, py + 0.5)
  }
  ctx.restore()
}
