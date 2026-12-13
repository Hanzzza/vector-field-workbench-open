// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
import { opticalDepth } from './optical-depth'
import { filaments, type Filament } from '../field/dipole'
import { softwareGL } from './screen-budget'
import type { Camera, FilmPose, FilmRequest } from './film-types'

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
  vec2 ndc = screen + normal * (strand.x * 7.0 * size) / resolution;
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
  float d = abs(track.x) * 3.5;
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


// Context creation, shader linking and numerical integration can all stall a cold driver.
// Only one pose is in flight. The page owns the clock, input and visibility.
let surface: OffscreenCanvas
let renderer: ReturnType<typeof webgl>
self.onmessage = ({ data }: MessageEvent<FilmRequest>) => {
  if ('surface' in data) {
    surface = data.surface
    const gl = surface.getContext('webgl2', {
      alpha: false, antialias: false, depth: false, powerPreference: 'default',
    })
    if (!gl || softwareGL(gl)) {
      gl?.getExtension('WEBGL_lose_context')?.loseContext()
      self.postMessage('fallback')
      return
    }
    surface.addEventListener('webglcontextlost', () => self.postMessage('fallback'), {once:true})
    renderer = webgl(gl, filaments(376))
    self.postMessage('ready')
    return
  }
  const { view, pose, w, h, width, height } = data
  if (surface.width !== width || surface.height !== height) {
    surface.width = width
    surface.height = height
  }
  renderer.render(view, pose, w, h)
  self.postMessage('drawn')
}
