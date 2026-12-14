import { spatialInk, particleInk } from './light-ink'
import { Matrix4, Vector4 } from 'three'
import type { XYZ } from '../contracts'
import { particleColor } from './analysis'
import { headRadius, pathHeadRadius, type VolumeFigure } from './volume-figure'
import { depthOpacity, depthFraction, distanceFade, radialGain, ribbonWidth } from './depth'
import { colorAt } from './scales'

type Screen = [number, number, number]
export function clipSegment(a: XYZ, b: XYZ, matrix: Matrix4, w: number, h: number): [Screen, Screen] | null {
  const p = new Vector4(...a, 1).applyMatrix4(matrix),
    q = new Vector4(...b, 1).applyMatrix4(matrix)
  let lo = 0,
    hi = 1
  for (const axis of ['x', 'y', 'z'] as const)
    for (const sign of [-1, 1]) {
      const f = p.w + sign * p[axis],
        g = q.w + sign * q[axis]
      if (f < 0 && g < 0) return null
      if (f < 0) lo = Math.max(lo, f / (f - g))
      if (g < 0) hi = Math.min(hi, f / (f - g))
    }
  if (lo > hi) return null
  const point = (t: number): Screen => {
    const s = p.clone().lerp(q, t)
    return [((1 + s.x / s.w) * w) / 2, ((1 - s.y / s.w) * h) / 2, s.z / s.w]
  }
  return [point(lo), point(hi)]
}
function perspectiveProjection(m: Matrix4) {
  const e = m.elements
  return Math.hypot(e[3], e[7], e[11]) > 1e-8
}
export function drawOverlay(
  ctx: CanvasRenderingContext2D,
  f: VolumeFigure,
  m: Matrix4,
  w: number,
  h: number,
) {
  ctx.fillStyle = f.theme.ink
  ctx.font = '500 12px system-ui'
  ctx.fillText(f.legend, 14, 19, w - 28)
  // Depth is a view cue, separate from the field-strength colour key.
  if (!f.style.particlesOnly && w > ctx.measureText(f.legend).width + (f.language==='en'?230:185)) {
    const perspective = perspectiveProjection(m)
    ctx.save()
    ctx.font = '500 11px system-ui'
    ctx.textAlign = 'right'
    ctx.fillText(f.language==='en'?(perspective ? 'Perspective    Far' : 'Orthographic'):(perspective ? '透视   远' : '正交投影'), w - 95, 19)
    const x0 = w - 85,
      x1 = w - (f.language==='en'?45:35)
    const far = perspective ? 0.45 : 0.85,
      near = perspective ? 1.85 : 0.85
    ctx.beginPath()
    ctx.moveTo(x0, 15 - far)
    ctx.lineTo(x1, 15 - near)
    ctx.lineTo(x1, 15 + near)
    ctx.lineTo(x0, 15 + far)
    ctx.closePath()
    ctx.fill()
    if (perspective) ctx.fillText(f.language==='en'?'Near':'近', w - 9, 19)
    ctx.restore()
  }
  if (f.colored) {
    // Pixel boundaries differ between the live viewport and a letterboxed
    // high-resolution export. Keep both ramps free of compositing seams.
    const { a, d, e, f: top } = ctx.getTransform()
    const y = Math.round(26 * d + top),
      height = Math.max(1, Math.round(32 * d + top) - y)
    let left = Math.round(14 * a + e)
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    for (let j = 0; j < 32; j++) {
      const right = Math.round((19 + j * 5) * a + e)
      ctx.fillStyle = (f.luminous ? spatialInk : f.style.particlesOnly ? particleInk : colorAt)(f.constant ? 0.5 : j / 31, f.style.theme)
      ctx.fillRect(left, y, right - left, height)
      left = right
    }
    ctx.restore()
    ctx.save()
    ctx.fillStyle = f.theme.ink
    ctx.textAlign = 'center'
    for (const t of f.ticks) {
      const x = 14 + t.u * 160
      ctx.fillRect(x - 0.5, 32, 1, 4)
      ctx.fillText(t.text, Math.max(ctx.measureText(t.text).width / 2 + 2, x), 49)
    }
    ctx.restore()
  }
  ctx.fillStyle = f.theme.ink
  if (f.sliceLabel) ctx.fillText(f.sliceLabel, 14, h - 14, w - 130)
  ctx.save()
  ctx.lineCap = 'round'
  ctx.font = '600 14px system-ui'
  for (const axis of f.axisStrokes) {
    const line = clipSegment(axis.a, axis.b, m, w, h)
    if (!line) continue
    const [a, b] = line
    ctx.beginPath()
    ctx.moveTo(a[0], a[1])
    ctx.lineTo(b[0], b[1])
    ctx.strokeStyle = axis.color
    ctx.lineWidth = f.luminous ? 1 : 1.6
    ctx.globalAlpha = f.luminous && f.style.theme==='dark' ? .34 : 0.86
    ctx.stroke()
    ctx.globalAlpha = 1
    if (axis.label && clipSegment(axis.b, axis.b, m, w, h)) {
      ctx.lineWidth = 4
      ctx.strokeStyle = f.theme.background
      ctx.fillStyle = axis.color
      ctx.strokeText(axis.label, b[0] + 4, b[1] - 4)
      ctx.fillText(axis.label, b[0] + 4, b[1] - 4)
    }
  }
  ctx.restore()
}
export function projectedSvg(
  f: VolumeFigure,
  m: Matrix4,
  w: number,
  h: number,
  aspect: number,
  eye: XYZ = [3, 3, 3],
  viewDirection?: XYZ,
  screenWidth = 740,
) {
  const pw = Math.min(w, h * aspect),
    ph = pw / aspect,
    dx = (w - pw) / 2,
    dy = (h - ph) / 2
  const e = m.elements,
    n = Math.hypot(e[3], e[7], e[11]) || 1
  const dir: XYZ = viewDirection ?? [-e[3] / n, -e[7] / n, -e[11] / n]
  const perspective = perspectiveProjection(m),
    scale = pw / screenWidth
  const focal = (ph / 2) * Math.hypot(e[1], e[5], e[9])
  const z = (p: XYZ) => depthFraction(p, dir, f.depth)
  const opacity = (p: XYZ, grid: boolean) => {
    const value = depthOpacity(p, dir, eye, f.depth, f.style, grid, f.luminous)
    return value * distanceFade(z(p), perspective)
  }
  const items: { depth: number; xml: string }[] = [],
    labels: string[] = [],
    gradients: string[] = [],
    axesOverlay: string[] = []
  const coords = (p: Screen) => p[0] + ' ' + p[1]
  const width = Math.max(0.8, pw / 740) * f.style.width
  for (const s of f.strokes) {
    const clipped = clipSegment(s.a, s.b, m, pw, ph)
    if (!clipped) continue
    const [a, b] = clipped
    if (s.kind === 'axis') {
      axesOverlay.push(
        '<path data-kind="axis" fill="none" stroke="' +
          s.color +
          '" stroke-opacity=".86" stroke-width="' +
          1.6 * scale +
          '" stroke-linecap="round" d="M' +
          coords(a) +
          ' L' +
          coords(b) +
          '"/>',
      )
      if (s.label && clipSegment(s.b, s.b, m, pw, ph))
        labels.push(
          '<text fill="' +
            s.color +
            '" stroke="' +
            f.theme.background +
            '" stroke-width="' +
            2.5 * scale +
            '" paint-order="stroke" font-size="' +
            14 * scale +
            '" font-weight="600" x="' +
            (b[0] + 4 * scale) +
            '" y="' +
            (b[1] - 4 * scale) +
            '">' +
            s.label +
            '</text>',
        )
      continue
    }
    const flow = s.kind === 'global' || s.kind === 'streamline'
    const alpha = flow ? opacity(s.a, false) : 1
    const end = flow ? opacity(s.b, false) : 1
    const depth = flow ? (z(s.a) + z(s.b)) / 2 : 0
    const weight = flow ? ribbonWidth(depth, f.style.width, perspective) * scale : width
    if (alpha === 0 && end === 0) continue
    let stroke = s.color
    const gradient = alpha !== end && f.style.color === 'viridis'
    if (gradient) {
      const id = 'depth-' + gradients.length
      gradients.push(
        '<linearGradient gradientUnits="userSpaceOnUse" id="' +
          id +
          '" x1="' +
          a[0] +
          '" y1="' +
          a[1] +
          '" x2="' +
          b[0] +
          '" y2="' +
          b[1] +
          '"><stop stop-color="' +
          stroke +
          '" stop-opacity="' +
          alpha +
          '"/><stop offset="1" stop-color="' +
          stroke +
          '" stop-opacity="' +
          end +
          '"/></linearGradient>',
      )
      stroke = 'url(#' + id + ')'
    }
    items.push({
      depth: (a[2] + b[2]) / 2,
      xml:
        '<path data-kind="' +
        s.kind +
        '" stroke="' +
        stroke +
        '" stroke-width="' +
        weight +
        (flow ? '" data-depth="' + depth + '" data-color="' + s.color + '" stroke-linecap="round' : '') +
        '" opacity="' +
        (gradient ? 1 : (alpha + end) / 2) +
        '" d="M' +
        coords(a) +
        ' L' +
        coords(b) +
        '"/>',
    })
  }
  // The shader's light comes from the upper left. Share one object-relative
  // highlight across editable circles, with flat ink for print and no blur.
  let headFill = particleColor
  for (const point of f.pathHeads) {
    const clipped = clipSegment(point, point, m, pw, ph)
    if (!clipped) continue
    if (f.style.theme !== 'paper' && headFill === particleColor) {
      gradients.push(
        '<radialGradient id="path-head" fx="33%" fy="28%">' +
          '<stop stop-color="#fbb1d1"/><stop offset=".45" stop-color="#d73789"/>' +
          `<stop offset="1" stop-color="${particleColor}"/></radialGradient>`,
      )
      headFill = 'url(#path-head)'
    }
    const [x, y, depth] = clipped[0]
    items.push({
      depth,
      xml: `<circle data-kind="particle" cx="${x}" cy="${y}" r="${pathHeadRadius * scale}" fill="${headFill}"/>`,
    })
  }
  for (const v of f.arrows) {
    const point = v.sample ?? v.a,
      depth = z(point)
    const alpha = v.index >= 0 || v.cone ? opacity(point, v.index >= 0) : 1
    if (alpha === 0) continue
    const clipped = clipSegment(v.a, v.b, m, pw, ph)
    if (!clipped) continue
    const [a, b] = clipped,
      x = b[0] - a[0],
      y = b[1] - a[1]
    const gain = radialGain(depth, perspective)
    const length = Math.hypot(v.b[0] - v.a[0], v.b[1] - v.a[1], v.b[2] - v.a[2])
    const radius = headRadius(length, f.spacing, f.style.width, !!v.cone)
    const cameraW = Math.max(0.01, e[3] * point[0] + e[7] * point[1] + e[11] * point[2] + e[15])
    const radiusPx = (radius * gain * focal) / cameraW
    const rodWidth =
      perspective && v.index >= 0 ? Math.max(0.45 * scale, 0.74 * radiusPx) : scale * f.style.width
    if (v.cone) {
      const cone = radiusPx / Math.max(Math.hypot(x, y), 1e-7)
      const triangle =
        'M' +
        coords(b) +
        ' L' +
        (a[0] - cone * y) +
        ' ' +
        (a[1] + cone * x) +
        ' L' +
        (a[0] + cone * y) +
        ' ' +
        (a[1] - cone * x) +
        ' Z'
      items.push({
        depth: (a[2] + b[2]) / 2,
        xml:
          '<path data-kind="direction-cone" fill="' +
          v.color +
          '" data-depth="' +
          depth +
          '" opacity="' +
          alpha +
          '" d="' +
          triangle +
          '"/>',
      })
      continue
    }
    const wings = clipSegment(v.b, v.b, m, pw, ph)
      ? ' M' +
        (b[0] - 0.27 * x + 0.12 * y) +
        ' ' +
        (b[1] - 0.27 * y - 0.12 * x) +
        ' L' +
        coords(b) +
        ' L' +
        (b[0] - 0.27 * x - 0.12 * y) +
        ' ' +
        (b[1] - 0.27 * y + 0.12 * x)
      : ''
    items.push({
      depth: (a[2] + b[2]) / 2,
      xml:
        '<path ' +
        (v.densityPoint ? 'data-world="' + v.densityPoint.join(' ') + '" ' : '') +
        'data-index="' +
        v.index +
        '" data-kind="arrow" stroke="' +
        v.color +
        '" stroke-width="' +
        rodWidth +
        '" data-depth="' +
        depth +
        '" opacity="' +
        alpha +
        '" d="M' +
        coords(a) +
        ' L' +
        coords(b) +
        wings +
        '"/>',
    })
  }
  for (const mark of f.marks) {
    const alpha = mark.invalid ? 1 : opacity(mark.p, true)
    if (!alpha) continue
    const p = clipSegment(mark.p, mark.p, m, pw, ph)
    if (!p) continue
    const [x, y, z] = p[0],
      r = 2.5 * width
    items.push({
      depth: z,
      xml: mark.invalid
        ? '<path stroke="' +
          f.theme.invalid +
          '" d="M' +
          (x - r) +
          ' ' +
          (y - r) +
          ' l' +
          2 * r +
          ' ' +
          2 * r +
          ' m0 ' +
          -2 * r +
          ' l' +
          -2 * r +
          ' ' +
          2 * r +
          '"/>'
        : '<circle opacity="' +
          alpha +
          '" cx="' +
          x +
          '" cy="' +
          y +
          '" r="' +
          r +
          '" stroke="' +
          f.theme.zero +
          '"/>',
    })
  }
  items.sort((a, b) => b.depth - a.depth)
  const fs = 12 * scale
  const ramp = f.colored
    ? Array.from(
        { length: 32 },
        (_, i) =>
          '<rect x="' +
          (14 + i * 5) * scale +
          '" y="' +
          26 * scale +
          '" width="' +
          5 * scale +
          '" height="' +
          6 * scale +
          '" fill="' +
          (f.luminous ? spatialInk : f.style.particlesOnly ? particleInk : colorAt)(f.constant ? 0.5 : i / 31, f.style.theme) +
          '"/>',
      ).join('')
    : ''
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    w +
    '" height="' +
    h +
    '" viewBox="0 0 ' +
    w +
    ' ' +
    h +
    '" data-projection="' +
    (perspective ? 'perspective' : 'orthographic') +
    '" data-css-scale="' +
    scale +
    '"><title>' + (f.language==='en'?'3D vector field · Camera projection':'三维向量场 · 当前相机投影技术线图') + '</title><rect width="100%" height="100%" fill="' +
    f.theme.background +
    '"/><svg x="' +
    dx +
    '" y="' +
    dy +
    '" width="' +
    pw +
    '" height="' +
    ph +
    '" overflow="hidden"><g fill="none" stroke-width="' +
    width +
    '">' +
    '<defs>' +
    gradients.join('') +
    '</defs>' +
    items.map((x) => x.xml).join('') +
    '</g>' +
    axesOverlay.join('') +
    '<g shape-rendering="crispEdges" data-kind="scale">' +
    ramp +
    '</g>' +
    '<g font-family="sans-serif" font-size="' +
    fs +
    '" fill="' +
    f.theme.ink +
    '">' +
    f.ticks
      .map((t) => {
        const x = (14 + t.u * 160) * scale
        return (
          '<path d="M' +
          x +
          ' ' +
          32 * scale +
          'v' +
          4 * scale +
          '" stroke="' +
          f.theme.ink +
          '" stroke-width="' +
          scale +
          '"/><text data-kind="tick" x="' +
          Math.max(x, (t.text.length * 3.8 + 2) * scale) +
          '" y="' +
          49 * scale +
          '" text-anchor="middle">' +
          t.text +
          '</text>'
        )
      })
      .join('') +
    labels.join('') +
    '<text x="12" y="' +
    fs * 1.5 +
    '">' +
    f.legend +
    '</text><text x="12" y="' +
    (ph - 12) +
    '">' +
    f.sliceLabel +
    '</text></g></svg></svg>'
  )
}
