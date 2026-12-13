// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.

export function softwareGL(gl: WebGLRenderingContext | WebGL2RenderingContext) {
  // This hint may be masked. Keep it local and also measure frame times.
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  const name = gl.getParameter(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)
  return /SwiftShader|Basic Render Driver|llvmpipe|softpipe|\bWARP\b|software rasterizer/i.test(name)
}

// Limit display buffers only. Camera, mathematical sampling and export use CSS or output units.
export function screenRatio(w: number, h: number, dpr: number, pixels: number, cap = 2) {
  return Math.min(dpr || 1, cap, Math.sqrt(pixels / Math.max(1, w * h)))
}

export class FilmBudget {
  // Only step down during one visit. Avoid repeated FBO allocation near a threshold.
  private slow = 0
  private samples = 0
  private settling = 0
  tier = 0
  observe(ms: number) {
    if (!ms || ms < 0 || ms > 1000) {
      this.slow = this.samples = 0
      return
    }
    if (this.tier >= 3) return
    if (this.settling > 0) {
      this.settling--
      return
    }
    if (ms > 30) this.slow++
    if (++this.samples < 7 && !(this.slow >= 4 && ms > 55)) return
    if (this.slow >= Math.min(5, this.samples)) {
      this.tier++
      this.settling = 3
    }
    this.slow = this.samples = 0
  }
}
