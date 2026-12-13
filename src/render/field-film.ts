// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
import { FilmBudget, screenRatio } from './screen-budget'
import type { XYZ } from '../contracts'
import { filaments, type Filament } from '../field/dipole'

export const introSeconds = 6.4
import type { Camera, FilmPose } from './film-types'
export type { FilmPose } from './film-types'
const ease = (p: number) => ((p = Math.max(0, Math.min(1, p))), p * p * (3 - 2 * p))

function filmBasis(pose: FilmPose) {
  const time = pose.time
  const pull = (1 - pose.intro) ** 2
  const yaw = pose.yaw + 0.37 + 0.095 * Math.sin(time * 0.17) + 1.09 * pull
  const roll = pose.roll + 0.395 + 0.035 * Math.sin(time * 0.115) - 0.91 * pull
  const spin = time * 0.036 - 1.2 * pull
  const c = Math.cos(yaw),
    s = Math.sin(yaw),
    a = Math.cos(roll),
    b = Math.sin(roll)
  const u = Math.cos(spin),
    v = Math.sin(spin)
  return new Float32Array([
    a * c,
    b * c,
    s,
    -b * u - s * a * v,
    a * u - s * b * v,
    c * v,
    b * v - s * a * u,
    -a * v - s * b * u,
    c * u,
  ])
}

// The dipole is axially symmetric. Pick a z-up workbench camera with the
// same projection of the charge axis, even after the visitor orbits the cover.
export function dipoleEye(pose: FilmPose): XYZ {
  const [right, up, depth] = filmBasis(pose)
  const x = (depth < 0 ? -1 : 1) * Math.max(0.01, Math.abs(depth))
  const h = Math.abs(x) / Math.hypot(x, up)
  const y = -right * h,
    z = (-up * h) / x
  const distance = 4.5 / Math.hypot(x, y, z)
  return [x * distance, y * distance, z * distance]
}

export function filmCamera(width: number, height: number, pose: FilmPose, tall: boolean): Camera {
  const { intro } = pose
  const lift = ease((intro - 0.12) / 0.8)
  const pull = (1 - intro) ** 2
  return {
    origin: [
      width * (tall ? 0.5 : 0.5 + 0.19 * lift) - width * 0.08 * pull,
      height * (tall ? 0.5 - 0.19 * lift : 0.512),
    ],
    scale:
      (tall ? Math.min(0.49 * width, 0.326 * height) : Math.min(0.285 * width, 0.495 * height)) *
      (1 + 2.9 * pull),
    distance: 6.7 - 3.45 * pull,
    basis: filmBasis(pose),
  }
}

// Reuse the true 3D curves if WebGL is unavailable. Compute the bead's
// location within its segment so the reduced line count never quantizes motion.
function canvas2d(canvas: HTMLCanvasElement, lines: Filament[]) {
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!
  const paths = lines.map(({ points, angle, light, phase }) => {
    const a = Math.cos(angle),
      b = Math.sin(angle)
    return {
      light,
      phase,
      nodes: points.filter((_, i) => i % 3 === 0 || i === points.length - 1).map(({ x, r, s }) => {
        const heat = Math.exp(-2.8 * Math.hypot(Math.abs(x) - 0.5, r))
        const dye = heat > 0.55 ? 3 : heat > 0.34 ? 2 : heat > 0.11 ? 1 : 0
        return { x, y: r * a, z: r * b, s, dye }
      }),
    }
  })
  // Cache a soft sprite once for each kind of light.
  function sprite(size: number, stops: [number, string][]) {
    const tile = document.createElement('canvas')
    tile.width = tile.height = 2 * size
    const brush = tile.getContext('2d')!
    const glow = brush.createRadialGradient(size, size, 0, size, size, size)
    for (const [offset, color] of stops) glow.addColorStop(offset, color)
    brush.fillStyle = glow
    brush.fillRect(0, 0, tile.width, tile.height)
    return tile
  }
  const pole = sprite(256, [
    [0, '#fffdee'],
    [0.027, '#ffdb74db'],
    [0.089, '#ff9d3968'],
    [0.32, '#ff941b18'],
    [1, '#ff951600'],
  ])
  const bead = sprite(12, [
    [0, 'white'],
    [0.17, '#fff'],
    [0.36, '#b8e8ff69'],
    [1, '#77c0ff00'],
  ])
  // Four heat bands × four depth/intensity bands. Reuse storage, draw back to front.
  const colors = ['#376dff', '#00cfff', '#39ffc8', '#ffbe43']
  const pathsByInk = Array.from({length: 16}, () => [] as number[])
  const heads: number[] = []
  return {
    render(view: Camera, pose: FilmPose, w: number, h: number) {
      const {
        basis: m,
        distance,
        scale,
        origin: [cx, cy],
      } = view
      ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0)
      ctx.globalCompositeOperation = 'source-over'
      ctx.fillStyle = '#060a10'
      ctx.fillRect(0, 0, w, h)
      for (const batch of pathsByInk) batch.length = 0
      heads.length = 0
      ctx.lineJoin = 'round'
      for (const { nodes, phase, light } of paths) {
        let px = 0,
          py = 0
        const head = pose.time * (0.145 + 0.09 * phase) - phase * 8
        for (let i = 0; i < nodes.length; i++) {
          const { x, y, z, s, dye } = nodes[i]
          const depth = m[2] * x + m[5] * y + m[8] * z
          const size = scale / (1 - depth / distance)
          const X = cx + (m[0] * x + m[3] * y + m[6] * z) * size
          const Y = h - cy - (m[1] * x + m[4] * y + m[7] * z) * size
          if (i > 0 && !((px < 0 && X < 0) || (px > w && X > w) || (py < 0 && Y < 0) || (py > h && Y > h))) {
            const start = nodes[i - 1].s
            const delta = (((((head - start) * 0.81) % 1) + 1) % 1) / 0.81
            const opacity = light * Math.max(0.14, 0.63 + depth * 0.4)
            const band = Math.min(3, Math.floor(opacity * (3 + (delta < 0.1 ? 4 : 0))))
            pathsByInk[band * 4 + dye].push(px, py, X, Y)
            const t = delta / (s - start)
            if (t < 1) heads.push(px + (X - px) * t, py + (Y - py) * t, 3 + 2 * light, Math.min(1, opacity * 3))
          }
          px = X
          py = Y
        }
      }
      pathsByInk.forEach((coords, index) => {
        if (!coords.length) return
        const band = index >> 2
        ctx.globalAlpha = 0.24 + band * 0.25
        ctx.lineWidth = 1 + band * 0.36
        ctx.strokeStyle = colors[index % 4]
        ctx.beginPath()
        for (let i = 0; i < coords.length; i += 4) {
          if (!i || coords[i] !== coords[i-2] || coords[i+1] !== coords[i-1]) ctx.moveTo(coords[i], coords[i + 1])
          ctx.lineTo(coords[i + 2], coords[i + 3])
        }
        ctx.stroke()
      })
      for (let i = 0; i < heads.length; i += 4) {
        const r = heads[i + 2]
        ctx.globalAlpha = heads[i + 3]
        ctx.drawImage(bead, heads[i] - r, heads[i + 1] - r, 2 * r, 2 * r)
      }
      ctx.globalAlpha = 1
      const r = Math.min(390, scale * 0.48)
      for (const x of [-0.5, 0.5]) {
        const k = (x * scale) / (1 - (m[2] * x) / distance)
        ctx.drawImage(pole, cx + m[0] * k - r, h - cy - m[1] * k - r, 2 * r, 2 * r)
      }
    },
    dispose() {},
  }
}

export function createFilm(host: HTMLElement) {
  const canvas = document.createElement('canvas')
  const gpu = document.createElement('canvas')
  const budget = new FilmBudget()
  const cpu = new FilmBudget()
  cpu.tier = 2
  let draw = canvas2d(canvas, filaments(96))
  let worker: Worker | undefined
  let pending = true, dirty = false, accelerated = false, tall = false
  let last: FilmPose | undefined
  let sent = 0, gap = 0
  let lastWidth = 0, lastHeight = 0
  host.replaceChildren(canvas)

  function stopWorker() {
    worker?.terminate()
    worker = undefined
    if (accelerated) {
      accelerated = false
      host.replaceChildren(canvas)
      if (last) render(last)
    }
  }
  // The projected preview remains fully interactive even when the driver is slow
  // or the browser restricts OffscreenCanvas. Never show an empty GPU surface.
  if (typeof gpu.transferControlToOffscreen === 'function' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    try {
      const surface = gpu.transferControlToOffscreen()
      worker = new Worker(new URL('./film.worker.ts', import.meta.url), { type: 'module' })
      worker.onerror = (error) => {
        error.preventDefault()
        stopWorker()
      }
      worker.onmessage = ({ data }) => {
        if (!worker) return
        if (data === 'fallback') return stopWorker()
        if (data === 'drawn' && !accelerated) {
          accelerated = true
          host.replaceChildren(gpu)
          canvas.width = canvas.height = 1
        }
        pending = false
        // Send the latest pose even if Skip or Pause interrupted a pending draw.
        if (last && dirty) submit(last)
      }
      worker.postMessage({surface}, [surface])
    } catch {
      stopWorker()
    }
  }

  function submit(pose: FilmPose) {
    if (!worker) return
    dirty = true
    if (pending) return
    const now = performance.now()
    if (accelerated) budget.observe(sent && gap ? Math.max(now - sent, gap) : 0)
    if (budget.tier >= 2) return stopWorker()
    const w = lastWidth, h = lastHeight
    const ratio = screenRatio(w, h, devicePixelRatio, budget.tier ? 1_280_000 : 3_200_000)
    gpu.dataset.quality = budget.tier ? 'balanced' : 'full'
    pending = true
    dirty = false
    sent = now
    worker.postMessage({view: filmCamera(w, h, pose, tall), pose, w, h,
      width: Math.round(w * ratio), height: Math.round(h * ratio)})
  }
  function render(pose: FilmPose, elapsed = 0) {
    last = pose
    const w = host.clientWidth, h = host.clientHeight
    if (!w || !h) return
    if (lastWidth !== w || lastHeight !== h) {
      tall = getComputedStyle(host).getPropertyValue('--stacked').trim() === '1'
      lastWidth = w
      lastHeight = h
    }
    gap = elapsed
    if (worker) {
      submit(pose)
      if (!worker) return // stopWorker already restored this pose
    }
    if (accelerated) return
    const previous = cpu.tier
    cpu.observe(elapsed)
    if (cpu.tier !== previous) draw = canvas2d(canvas, filaments(56))
    const dpr = screenRatio(w, h, devicePixelRatio, cpu.tier === 2 ? 980_000 : 540_000)
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr) || !canvas.dataset.quality) {
      canvas.dataset.quality = cpu.tier === 2 ? 'canvas' : 'compact'
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
    }
    draw.render(filmCamera(w, h, pose, tall), pose, w, h)
  }
  return {
    render,
    dispose() {
      worker?.terminate()
      worker = undefined
      gpu.remove()
      canvas.remove()
      canvas.width = canvas.height = 1
    },
  }
}
