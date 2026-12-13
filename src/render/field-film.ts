import { opticalDepth } from './optical-depth'
import type { XYZ } from '../contracts'
import { filaments, type Filament } from '../field/dipole'

export const introSeconds = 6.4
export type FilmPose = { time: number; intro: number; yaw: number; roll: number }
interface Camera {
  basis: Float32Array
  // In CSS pixels, positive y up
  origin: number[]
  scale: number
  distance: number
}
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

const camera = `
precision highp float;
uniform mat3 basis;
uniform vec2 origin, resolution;
uniform float scale, distanceToEye, time;
vec2 project(vec3 p) {
  vec2 xy = origin + p.xy * scale / (1.0 - p.z/distanceToEye);
  return xy * 2.0 / resolution - 1.0;
}
`

// Two vertices per station. Expand in screen space, preserving a sub-pixel
// centreline in the far field and a soft, wider wake on the camera side.
const threadVertex = `#version 300 es
${camera}
layout(location=0) in vec3 position;
layout(location=1) in vec3 tangent;
layout(location=2) in vec4 strand;
out vec4 track;
out vec3 dye;
out float depthKey;
void main() {
  vec3 p = basis * position;
  vec2 screen = project(p);
  vec2 dir = (project(p + basis * tangent * .002) - screen) * resolution;
  vec2 normal = vec2(-dir.y,dir.x)/max(length(dir), .00001);
  float depth = smoothstep(-1.05,1.05,p.z);
  float w = 1.0 - p.z/distanceToEye;
  float size = (.76 + depth * .52) * (.71 + strand.w * .54) * clamp(1./w,.78,1.38);
  // The opening uses a hand-built perspective camera. Retain its actual
  // homogeneous w so depth and arc length interpolate in world space.
  depthKey = .5 + .2*p.z;
  vec2 ndc = screen + normal * (strand.x * 9.0 * size) / resolution;
  gl_Position = vec4(ndc*w, -.10*p.z, w);
  float r = length(vec3(abs(position.x)-.5,position.yz));
  float fade = (0.16 + .9 * depth) * (1.0 - smoothstep(1.2,2.4,length(position)));
  float heat = exp(-r*2.8);
  vec3 cold = mix(vec3(.085,.22,.98),vec3(.01,.87,1.),smoothstep(.00,.32,heat));
  vec3 hot = mix(vec3(.15,1.,.87),vec3(1.,.63,.08),smoothstep(.30,.69,heat));
  dye = mix(cold,hot,smoothstep(.25,.48,heat));
  dye = mix(dye,vec3(1.,.79,.26),smoothstep(.72,.98,heat));
  track = vec4(strand.xy, strand.z, fade * strand.w);
}
`
const threadFragment = `#version 300 es
precision highp float;
uniform float time, intro;
in vec4 track;
in vec3 dye;
in float depthKey;
uniform bool writeFront;
${opticalDepth}
out vec4 rgb;
void main() {
  float d = abs(track.x) * 4.5;
  float energy = track.w;
  float aa = clamp(fwidth(d),.26,1.45);
  if(writeFront) {
    float feather = max(.68, .62*aa);
    float cover = (1.-smoothstep(.86-feather,.86+feather,d))*smoothstep(.015,.24,energy);
    if(cover < .012) discard;
    rgb = vec4(depthKey,cover,0.,1.);
    return;
  }
  float through = transmitted(depthKey);
  float core = through*exp(-d*d*4.7/(.78+.76*aa*aa));
  float skirt = .075*exp(-d*d*.25);
  float offset = track.y - time*(.145+.09*track.z) + track.z*8.;
  float wave = fract(offset*.81+.5)-.5;
  float wake = exp(-abs(wave)*mix(14.,440.,step(0.,wave)));
  float bead = exp(-abs(wave)*370.0);
  float flash = exp(-abs(track.y - (intro*7.6-.1))*8.)*(1.-smoothstep(.39,.82,intro));
  vec3 line = dye * (core + skirt) * (0.49 + wake*1.65 + 1.4*flash);
  vec3 head = mix(dye,vec3(1.),.83) * (bead + .10*flash)
       * (through*exp(-d*d*.64)*3.7 + exp(-d*d*.12)*.58);
  rgb = vec4((line + head) * energy, 1.);
}
`
// A single instanced billboard pass draws the two luminous poles and the
// sparse field of depth cues. Quads also work on GPUs with a small point cap.
const pointVertex = `#version 300 es
${camera}
layout(location=0) in vec4 star;
out vec2 uv;
out float kind;
void main(){
  vec3 p = basis*star.xyz;
  uv=vec2(float((gl_VertexID << 1) & 2),float(gl_VertexID & 2)) - 1.;
  kind = star.w;
  float radius = star.w>1. ? min(390.,scale*.52) : (.62+star.w*1.34)*(1.+.2*p.z);
  gl_Position=vec4(project(p) + uv * radius * 2. / resolution,0,1);
}
`
const pointFragment = `#version 300 es
precision highp float;
in vec2 uv;
in float kind;
out vec4 rgb;
void main(){
  float r = length(uv);
  if (kind<1.) {
    rgb=vec4(vec3(.52,.78,1.)*(.13+.53*kind)*exp(-r*r*3.4),1.);
  } else {
    float ray = exp(-abs(uv.y)*497.)*exp(-r*7.);
    float hot = exp(-r*96.)*2.5;
    vec3 gold = vec3(1.,.55,.082);
    rgb=vec4(gold*(exp(-r*5.65)*.24 + exp(-r*20.)*.59 + ray*.44)
      + vec3(1.,.9,.63)*hot,1.);
  }
}`

function threadData(lines: Filament[]) {
  const floats = lines.reduce((n, f) => n + f.points.length * 2 + 2, 0) * 10
  const data = new Float32Array(floats)
  let j = 0
  for (const { points, phase, light, angle } of lines) {
    const a = Math.cos(angle),
      b = Math.sin(angle)
    for (let i = 0; i < points.length; i++) {
      const p = points[i],
        prev = points[Math.max(i - 1, 0)],
        next = points[Math.min(i + 1, points.length - 1)]
      const dx = next.x - prev.x,
        dr = next.r - prev.r,
        norm = Math.hypot(dx, dr)
      // Degenerate triangles separate strips, batching every curve in a single draw.
      for (let k = i === 0 ? -1 : 0; k < (i === points.length - 1 ? 3 : 2); k++) {
        data.set(
          [
            p.x,
            p.r * a,
            p.r * b,
            dx / norm,
            (dr * a) / norm,
            (dr * b) / norm,
            k <= 0 ? -1 : 1,
            p.s,
            phase,
            light,
          ],
          j,
        )
        j += 10
      }
    }
  }
  return data
}

function webgl(gl: WebGL2RenderingContext, lines: Filament[]) {
  const dispose: (() => void)[] = []
  function pass(vert: string, frag: string, data: Float32Array, attributes: number[], sprites = false) {
    const program = gl.createProgram()!
    dispose.push(() => gl.deleteProgram(program))
    for (const [type, src] of [
      [gl.VERTEX_SHADER, vert],
      [gl.FRAGMENT_SHADER, frag],
    ] as const) {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader, src)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
      gl.deleteShader(shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(program) || 'Shader link failed')
    const vao = gl.createVertexArray(),
      buffer = gl.createBuffer()
    dispose.push(() => {
      gl.deleteBuffer(buffer)
      gl.deleteVertexArray(vao)
    })
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
    const stride = attributes.reduce((n, d) => n + d)
    let offset = 0
    attributes.forEach((size, idx) => {
      gl.enableVertexAttribArray(idx)
      gl.vertexAttribPointer(idx, size, gl.FLOAT, false, stride * 4, offset * 4)
      if (sprites) gl.vertexAttribDivisor(idx, 1)
      offset += size
    })
    const uniforms = ['basis', 'origin', 'resolution', 'scale', 'distanceToEye', 'time', 'intro'].map((s) =>
      gl.getUniformLocation(program, s),
    )
    const writeFront = gl.getUniformLocation(program, 'writeFront')
    return (view: Camera, pose: FilmPose, w: number, h: number, prepass = false) => {
      gl.useProgram(program)
      gl.uniform1i(writeFront, prepass ? 1 : 0)
      gl.bindVertexArray(vao)
      gl.uniformMatrix3fv(uniforms[0], false, view.basis)
      gl.uniform2fv(uniforms[1], view.origin)
      gl.uniform2f(uniforms[2], w, h)
      gl.uniform1f(uniforms[3], view.scale)
      gl.uniform1f(uniforms[4], view.distance)
      gl.uniform1f(uniforms[5], pose.time)
      gl.uniform1f(uniforms[6], pose.intro)
      if (sprites) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, data.length / stride)
      else gl.drawArrays(gl.TRIANGLE_STRIP, 0, data.length / stride)
    }
  }
  const dust = [0.5, 0, 0, 2, -0.5, 0, 0, 2]
  for (let i = 1; i < 1850; i++) {
    const angle = i * 137.508,
      r = 0.23 + Math.sqrt(i) * 0.066,
      z = Math.sin(i * 17.95) * 2.13
    dust.push(Math.sin(angle) * r, Math.cos(angle) * r, z, 0.5 + 0.49 * Math.sin(i * 1001.7))
  }
  const trails = pass(threadVertex, threadFragment, threadData(lines), [3, 3, 4])
  const stars = pass(pointVertex, pointFragment, new Float32Array(dust), [4], true)
  const front = gl.createFramebuffer()!
  const coverage = gl.createTexture()!
  const depth = gl.createRenderbuffer()!
  let width = 0,
    height = 0
  gl.bindTexture(gl.TEXTURE_2D, coverage)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  gl.bindTexture(gl.TEXTURE_2D, null)
  dispose.push(() => {
    gl.deleteFramebuffer(front)
    gl.deleteRenderbuffer(depth)
    gl.deleteTexture(coverage)
  })
  gl.blendFunc(gl.ONE, gl.ONE)
  return {
    render(view: Camera, pose: FilmPose, w: number, h: number) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, front)
      if (width !== gl.drawingBufferWidth || height !== gl.drawingBufferHeight) {
        width = gl.drawingBufferWidth
        height = gl.drawingBufferHeight
        gl.bindTexture(gl.TEXTURE_2D, coverage)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, width, height, 0, gl.RG, gl.UNSIGNED_BYTE, null)
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, coverage, 0)
        gl.bindRenderbuffer(gl.RENDERBUFFER, depth)
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, width, height)
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth)
      }
      gl.viewport(0, 0, width, height)
      gl.bindTexture(gl.TEXTURE_2D, null)
      gl.disable(gl.BLEND)
      gl.enable(gl.DEPTH_TEST)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      trails(view, pose, w, h, true)

      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.disable(gl.DEPTH_TEST)
      gl.enable(gl.BLEND)
      gl.bindTexture(gl.TEXTURE_2D, coverage)
      gl.clearColor(0.021, 0.038, 0.061, 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
      trails(view, pose, w, h)
      stars(view, pose, w, h)
    },
    dispose: () => {
      dispose.forEach((f) => f())
      if (!gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
  }
}

// Reuse the true 3D curves if WebGL is unavailable. Compute the bead's
// location within its segment so the reduced line count never quantizes motion.
function canvas2d(canvas: HTMLCanvasElement, lines: Filament[]) {
  const ctx = canvas.getContext('2d')!
  const paths = lines.map(({ points, angle, light, phase }) => {
    const a = Math.cos(angle),
      b = Math.sin(angle)
    return {
      light,
      phase,
      nodes: points.map(({ x, r, s }) => {
        const heat = Math.exp(-2.8 * Math.hypot(Math.abs(x) - 0.5, r))
        const dye = heat > 0.55 ? '#ffb834' : heat > 0.34 ? '#39ffc8' : heat > 0.11 ? '#00cfff' : '#295cff'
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
      ctx.globalCompositeOperation = 'lighter'
      ctx.lineCap = 'round'
      for (const { nodes, phase, light } of paths) {
        let px = 0,
          py = 0
        const head = pose.time * (0.145 + 0.09 * phase) - phase * 8
        ctx.lineWidth = 0.65 + light * 0.67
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
            ctx.globalAlpha = Math.min(1, opacity * (0.65 + 2 * Math.exp(-12 * delta)))
            ctx.strokeStyle = dye
            ctx.beginPath()
            ctx.moveTo(px, py)
            ctx.lineTo(X, Y)
            ctx.stroke()
            const t = delta / (s - start)
            if (t < 1) {
              ctx.globalAlpha = Math.min(1, opacity * 2.3)
              const radius = 3 + 2 * light
              ctx.drawImage(
                bead,
                px + (X - px) * t - radius,
                py + (Y - py) * t - radius,
                2 * radius,
                2 * radius,
              )
            }
          }
          px = X
          py = Y
        }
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
  let canvas = document.createElement('canvas')
  const lines = filaments(376)
  function prepare(accelerated: boolean) {
    host.replaceChildren(canvas)
    if (accelerated) {
      const gl = canvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        depth: false,
        powerPreference: 'low-power',
      })
      if (gl) {
        try {
          const renderer = webgl(gl, lines)
          canvas.addEventListener('webglcontextlost', fallback, { once: true })
          return renderer
        } catch {
          gl.getExtension('WEBGL_lose_context')?.loseContext()
          canvas = document.createElement('canvas')
          host.replaceChildren(canvas)
        }
      }
    }
    return canvas2d(
      canvas,
      lines.filter((_, i) => i % 2 === 0),
    )
  }
  let draw = prepare(true)
  let last: FilmPose | undefined
  let tall = false
  function fallback() {
    draw.dispose()
    canvas = document.createElement('canvas')
    draw = prepare(false)
    if (last) render(last)
  }
  function render(pose: FilmPose) {
    last = pose
    const w = host.clientWidth,
      h = host.clientHeight
    if (!w || !h) return
    const dpr = Math.min(2, devicePixelRatio || 1, Math.sqrt(5_300_000 / (w * h)))
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      tall = getComputedStyle(host).getPropertyValue('--stacked').trim() === '1'
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
    }
    draw.render(filmCamera(w, h, pose, tall), pose, w, h)
  }
  return {
    render,
    dispose() {
      canvas.removeEventListener('webglcontextlost', fallback)
      draw.dispose()
      canvas.remove()
      canvas.width = canvas.height = 1
    },
  }
}
