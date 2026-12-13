import { lightInk, particleInk } from './light-ink'
import { scalarColor } from './analysis'
// Analytic gallery views. These don't start a sampling worker or import the
// workbench. The equations opened by each card live in scene/exhibits.
export type Plate = 'vortices' | 'saddle' | 'helix'
type Context = CanvasRenderingContext2D
const pi = Math.PI
const fill = '#090f18'

function dot(ctx: Context, x: number, y: number, r: number) {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, 2 * pi)
  ctx.fill()
}

// The stream function sin(π(x−0.6t))sin(πy)/π is periodic in x. Draw
// one repeat and translate the pattern rather than resampling every frame.
function waves() {
  const tile = document.createElement('canvas')
  tile.width = tile.height = 632
  const ctx = tile.getContext('2d')!
  // Canvas y increases down the page. Use the same signed curl as the
  // workbench at t=0 and scroll one precomputed two-period tile.
  const image = ctx.createImageData(632, 632)
  const colors = Array.from({ length: 513 }, (_, n) =>
    parseInt(scalarColor(n / 512, true, 'dark').slice(1), 16),
  )
  const wave = Array.from({ length: 632 }, (_, n) => Math.sin((pi * (n + 0.5)) / 316))
  for (let y = 0; y < 632; y++)
    for (let x = 0; x < 632; x++) {
      const color = colors[Math.round(256 * (1 - wave[x] * wave[y]))]
      const offset = (y * 632 + x) * 4
      image.data[offset] = color >> 16
      image.data[offset + 1] = (color >> 8) & 255
      image.data[offset + 2] = color & 255
      image.data[offset + 3] = 255
    }
  ctx.putImageData(image, 0, 0)
  ctx.scale(2, 2)
  for (let j = 0; j < 2; j++)
    for (let i = 0; i < 2; i++) {
      ctx.save()
      ctx.translate(79 + i * 158, 79 + j * 158)
      const sign = i === j
      for (let k = 1; k <= 9; k++) {
        ctx.beginPath()
        const level = k / 10
        const w = Math.acos(level) / pi
        for (const side of [1, -1]) {
          for (let n = 0; n <= 60; n++) {
            const x = w * side * Math.cos((pi * n) / 60)
            const y = (side * Math.acos(Math.min(1, level / Math.cos(pi * x)))) / pi
            ctx.lineTo(x * 158, y * 158)
          }
        }
        ctx.closePath()
        ctx.strokeStyle = 'rgba(244,250,255,.64)'
        ctx.lineWidth = 1.3
        ctx.stroke()
      }
      for (let v = -2; v <= 2; v++)
        for (let u = -2; u <= 2; u++) {
          if (u === 0 && v === 0) continue
          const x = (pi * u) / 5,
            y = (pi * v) / 5
          const dx = Math.cos(x) * Math.sin(y),
            dy = -Math.sin(x) * Math.cos(y)
          ctx.save()
          ctx.translate(u * 31.6, v * 31.6)
          ctx.rotate(Math.atan2(dy, dx) + (sign ? pi : 0))
          ctx.fillStyle = '#f2faff'
          ctx.beginPath()
          ctx.moveTo(-5, -3)
          ctx.lineTo(5, 0)
          ctx.lineTo(-5, 3)
          ctx.fill()
          ctx.restore()
        }
      ctx.restore()
    }
  const pattern = ctx.createPattern(tile, 'repeat')!
  return (c: Context, time: number) => {
    pattern.setTransform(new DOMMatrix().translate(((time * 0.6 * 158) % 316) - 79, -79).scale(0.5))
    c.fillStyle = pattern
    c.fillRect(-320, -195, 640, 390)
  }
}

const helixColors = Array.from({ length: 730 }, (_, i) =>
  particleInk((Math.hypot((24 + 132 * Math.sqrt(i / 730)) / 60, 1) - 1.11) / 1.68, 'dark'),
)
function helix(c: Context, time: number) {
  c.rotate(-0.46)
  const visible = [] as { i: number; r: number; angle: number; h: number; z: number; trail: number }[]
  for (let i = 0; i < 730; i++) {
    const r = 24 + 132 * Math.sqrt(i / 730),
      angle = i * 2.39996 + time
    const h = ((200 + 199 * Math.sin(i * 4.9) + time * 60) % 400) - 200
    visible.push({ i, r, angle, h, z: Math.sin(angle) * r, trail: 0.12 + (0.29 * (i % 17)) / 17 })
  }
  visible.sort((a, b) => a.z - b.z)
  for (const { i, r, angle, h, z, trail } of visible) {
    // x=r cos t, y=r sin t, z=t, tilted away from the page. Trace
    // points backward on the SAME helix as the head, even at small r.
    const x = r * Math.cos(angle),
      y = z * 0.48 - h * 0.88
    const t = Math.min(trail, (h + 200) / 60)
    const color = helixColors[i]
    const grad = c.createLinearGradient(
      x,
      y,
      r * Math.cos(angle - t),
      r * Math.sin(angle - t) * 0.48 - (h - 60 * t) * 0.88,
    )
    grad.addColorStop(0, color)
    grad.addColorStop(1, color + '00')
    c.globalAlpha = Math.min(1, (200 - Math.abs(h)) / 24) * Math.min(1, 0.79 + z * 0.002)
    c.strokeStyle = grad
    c.lineWidth = 2.5 + z / 125
    c.beginPath()
    for (let k = 0; k <= 6; k++) {
      const d = (t * k) / 6
      c.lineTo(r * Math.cos(angle - d), r * Math.sin(angle - d) * 0.48 - (h - 60 * d) * 0.88)
    }
    c.stroke()
    c.fillStyle = '#f0faff'
    dot(c, x, y, 1.75 + z * 0.006)
  }
}

function saddle(width: number) {
  const plate = document.createElement('canvas')
  plate.width = width
  plate.height = Math.round(width * 390 / 640)
  const c = plate.getContext('2d')!
  c.scale(width / 640, plate.height / 390)
  c.translate(320, 195)
  c.fillStyle = fill
  c.fillRect(-320, -195, 640, 390)
  c.globalCompositeOperation = 'lighter'
  // At a saddle |F| = hypot(x,y). A radial gradient therefore reproduces
  // the speed along every analytic orbit, including its turning point.
  const ink = c.createRadialGradient(0, 0, 55, 0, 0, 336)
  for (let stop = 0; stop <= 12; stop++) ink.addColorStop(stop / 12, lightInk(stop / 12, 'dark') + '88')
  const points = [] as { i: number; j: number; k: number; duration: number; start: number }[]
  // Along a saddle orbit x increases exponentially in magnitude, with xy
  // constant. Phase-wrap just outside the visible rectangle.
  for (const i of [-1, 1])
    for (const j of [-1, 1])
      for (let n = 0; n < 84; n++) {
        const k = 0.92 + Math.pow(n / 84, 2) * 65000
        const duration = Math.log((330 * 200) / k)
        const start = (duration * (Math.sin(i * 13 + j * 57 + n * 314.527) + 1)) / 2
        points.push({ i, j, k, duration, start })
        c.beginPath()
        for (let s = 0; s <= 96; s++) {
          const u = 330 * Math.exp((-duration * s) / 96)
          c.lineTo(i * u, (j * k) / u)
        }
        c.strokeStyle = ink
        c.lineWidth = 1.5
        c.stroke()
      }
  return (ctx: Context, time: number) => {
    ctx.drawImage(plate, -320, -195, 640, 390)
    ctx.fillStyle = '#befaff'
    for (const { i, j, k, duration, start } of points) {
      const u = (k / 200) * Math.exp((time + start) % duration)
      dot(ctx, i * u, (j * k) / u, 1.75)
    }
  }
}

export function exhibitPreview(canvas: HTMLCanvasElement, name: Plate) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const draw = name === 'saddle' ? saddle(canvas.width) : name === 'vortices' ? waves() : helix
  return (time: number) => {
    ctx.save()
    ctx.scale(canvas.width / 640, canvas.height / 390)
    ctx.fillStyle = fill
    ctx.fillRect(0, 0, 640, 390)
    ctx.translate(320, 195)
    draw(ctx, time)
    ctx.restore()
  }
}
