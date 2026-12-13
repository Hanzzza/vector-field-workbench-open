import { heatmap } from './heatmap'
import { particleColor } from './analysis'
import type { Figure } from './figure'
import { traceGlyph, type FieldGeometry } from './field'

const cache = new WeakMap<FieldGeometry, Map<string, Path2D>>()
function paths(field: FieldGeometry) {
  let groups = cache.get(field)
  if (groups) return groups
  groups = new Map()
  for (const g of field.glyphs) {
    let path = groups.get(g.color)
    if (!path) {
      path = new Path2D()
      groups.set(g.color, path)
    }
    traceGlyph(path, g)
  }
  cache.set(field, groups)
  return groups
}
function strokeField(c: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, f: Figure) {
  c.lineJoin = 'round'
  c.lineCap = 'round'
  c.lineWidth = f.style.width / f.scale
  const groups = paths(f.field)
  if (groups.size && f.casings.length) {
    const all = new Path2D()
    for (const path of groups.values()) all.addPath(path)
    for (const casing of f.casings) {
      c.lineWidth = casing.width / f.scale
      c.strokeStyle = casing.color
      c.stroke(all)
    }
  }
  for (const [color, path] of groups) {
    c.lineWidth = f.style.width / f.scale
    c.strokeStyle = color
    c.stroke(path)
  }
}
// Keep one overscanned transparent field layer during camera gestures. Axes,
// labels and keys stay native-resolution; a settled frame repaints the paths.
interface Layer {
  image: HTMLCanvasElement
  ox: number
  oy: number
  scale: number
  resolution: number
}
const layers = new WeakMap<FieldGeometry, Layer>()
function drawCachedField(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  f: Figure,
  fit: number,
) {
  let layer = layers.get(f.field)
  const r = f.clip
  let ratio = layer ? f.scale / layer.scale : 1
  let x = layer ? f.ox - layer.ox * ratio : 0,
    y = layer ? f.oy - layer.oy * ratio : 0
  if (
    !layer ||
    ratio < 0.8 ||
    ratio > 1.25 ||
    x > r.x ||
    y > r.y ||
    x + (layer.image.width / layer.resolution) * ratio < r.x + r.width ||
    y + (layer.image.height / layer.resolution) * ratio < r.y + r.height
  ) {
    const image = document.createElement('canvas'),
      w = f.w * 1.5,
      h = f.h * 1.5
    const resolution = Math.min(fit, Math.sqrt(8_000_000 / (w * h)))
    image.width = Math.ceil(w * resolution)
    image.height = Math.ceil(h * resolution)
    x = -f.w * 0.25
    y = -f.h * 0.25
    ratio = 1
    const ox = f.ox - x,
      oy = f.oy - y
    const c = image.getContext('2d')!
    c.setTransform(resolution * f.scale, 0, 0, resolution * f.scale, ox * resolution, oy * resolution)
    strokeField(c, f)
    layer = { image, ox, oy, scale: f.scale, resolution }
    layers.set(f.field, layer)
  }
  ctx.drawImage(
    layer.image,
    x,
    y,
    (layer.image.width / layer.resolution) * ratio,
    (layer.image.height / layer.resolution) * ratio,
  )
}
export function paint(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  f: Figure,
  width: number,
  height: number,
  interaction = false,
) {
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const c = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  if (!c) throw new Error('无法创建二维画布')
  c.setTransform(1, 0, 0, 1, 0, 0)
  c.fillStyle = f.theme.background
  c.fillRect(0, 0, width, height)
  const fit = Math.min(width / f.w, height / f.h)
  c.setTransform(fit, 0, 0, fit, (width - fit * f.w) / 2, (height - fit * f.h) / 2)
  if (f.scalar) {
    c.save()
    const r = f.clip
    c.beginPath()
    c.rect(r.x, r.y, r.width, r.height)
    c.clip()
    heatmap(c, f.scalar, r, fit, f.style.theme, interaction)
    c.restore()
  }
  for (const l of f.lines) {
    c.strokeStyle = l.color
    c.lineWidth = l.width
    c.beginPath()
    c.moveTo(l.x, l.y)
    c.lineTo(l.tx, l.ty)
    c.stroke()
  }
  c.save()
  const r = f.clip
  c.beginPath()
  c.rect(r.x, r.y, r.width, r.height)
  c.clip()
  if (f.scalar) {
    c.lineCap = 'round'
    c.beginPath()
    for (const s of f.scalar.lines) {
      c.moveTo(...s.a)
      c.lineTo(...s.b)
    }
    if (f.overlay.halo) {
      c.strokeStyle = f.overlay.contourHalo ?? f.overlay.halo
      c.lineWidth = 2.65
      c.stroke()
    }
    c.strokeStyle = f.overlay.contour
    c.lineWidth = 1.25
    c.stroke()
  }
  c.save()
  if (interaction) drawCachedField(c, f, fit)
  else {
    c.translate(f.ox, f.oy)
    c.scale(f.scale, f.scale)
    strokeField(c, f)
  }
  c.restore()
  c.lineCap = 'round'
  c.strokeStyle = f.theme.stream
  const lineWidth = f.field.flow?.mode === 'densityB' ? 1.4 : Math.max(1.65, f.style.width)
  c.lineWidth = lineWidth
  c.lineJoin = 'round'
  // Batch opaque paths once per colour. Faded runs share the same
  // arc-length opacity and casing in Canvas, PNG and vector exports.
  const runs = new Map<string, Path2D>()
  const fades = new Map<number, Map<string, Path2D>>()
  function bucket(color: string, opacity = 1) {
    let group = runs
    if (opacity !== 1) {
      const faded = fades.get(opacity)
      if (faded) group = faded
      else fades.set(opacity, (group = new Map()))
    }
    let path = group.get(color)
    if (!path) group.set(color, (path = new Path2D()))
    return path
  }
  const halo = f.overlay.halo && f.curves.length ? new Path2D() : undefined
  const rims = new Map<number, Path2D>()
  function add(path: Path2D, points: readonly (readonly [number, number])[]) {
    path.moveTo(...points[0])
    for (let j = 1; j < points.length; j++) path.lineTo(...points[j])
  }
  for (const line of f.curves) {
    for (const run of line.runs) {
      if (!run.opacity) continue
      add(bucket(run.color, run.opacity), run.points)
      if (halo) {
        if (run.opacity === 1) add(halo, run.points)
        else {
          let rim = rims.get(run.opacity)
          if (!rim) rims.set(run.opacity, (rim = new Path2D()))
          add(rim, run.points)
        }
      }
    }
    for (const mark of line.marks) {
      traceGlyph(bucket(mark.color), mark)
      if (halo) traceGlyph(halo, mark)
    }
  }
  if (halo) {
    c.strokeStyle = f.overlay.halo!
    c.lineWidth = lineWidth + 2.2
    c.stroke(halo)
    for (const [opacity, rim] of rims) {
      c.globalAlpha = opacity
      c.stroke(rim)
    }
    c.lineWidth = lineWidth
  }
  function drawGroup(group: Map<string, Path2D>, opacity: number) {
    c!.globalAlpha = opacity
    for (const [color, path] of group) {
      c!.strokeStyle = color
      c!.stroke(path)
    }
  }
  for (const [opacity, group] of fades) drawGroup(group, opacity)
  drawGroup(runs, 1)
  c.strokeStyle = particleColor
  c.fillStyle = particleColor
  c.lineWidth = 2.7
  for (const trail of f.particles) {
    c.beginPath()
    trail.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
    c.stroke()
    c.beginPath()
    c.arc(...trail[trail.length - 1], 4, 0, Math.PI * 2)
    c.fill()
  }
  c.restore()
  // Adjacent fractional fillRects blend the paper through their edges.
  // Snap the shared edges, including the output letterbox, only for keys.
  if (f.swatches.length) {
    const left = (width - fit * f.w) / 2,
      top = (height - fit * f.h) / 2
    c.save()
    c.setTransform(1, 0, 0, 1, 0, 0)
    for (const s of f.swatches) {
      const x = Math.round(left + fit * s.x),
        y = Math.round(top + fit * s.y)
      const x1 = Math.round(left + fit * (s.x + s.width)),
        y1 = Math.round(top + fit * (s.y + s.height))
      c.fillStyle = s.color
      c.fillRect(x, y, x1 - x, Math.max(1, y1 - y))
    }
    c.restore()
  }
  for (const g of f.key) {
    c.beginPath()
    traceGlyph(c, g)
    c.strokeStyle = g.color
    c.lineWidth = f.style.width
    c.stroke()
  }
  c.fillStyle = f.theme.ink
  c.font = f.fontSize + 'px system-ui,sans-serif'
  for (const l of f.labels) {
    c.textAlign = l.anchor === 'middle' ? 'center' : l.anchor
    c.fillText(l.text, l.x, l.y)
  }
  // Later passes (e.g. particle overlays) draw in output pixels.
  c.resetTransform()
}
