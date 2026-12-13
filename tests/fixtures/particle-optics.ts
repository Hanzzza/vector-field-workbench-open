import * as T from 'three'
import { particleMaterial, particleUniforms, ribbonGeometry } from '../../src/render/particle-material'

// Render isolated tracers through the production shaders. Read the physical framebuffer
// at each projected point/strip so colour variation in a preset cannot confound depth.
export function measureOptics(ortho: boolean) {
  const glr = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
  const w = 500,
    h = 340,
    dpr = 2
  glr.setPixelRatio(dpr)
  glr.setSize(w, h, false)
  const scene = new T.Scene()
  scene.background = new T.Color(0)
  const camera = ortho
    ? new T.OrthographicCamera(-2.4, 2.4, 1.632, -1.632, 0.01, 20)
    : new T.PerspectiveCamera(38, w / h, 0.01, 20)
  camera.position.set(0, 0, 5.5)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld()
  const u = particleUniforms()
  u.pixelRatio.value = dpr
  u.cssHeight.value = h
  const geometry = new T.BufferGeometry(),
    xyz = [-0.7, 0.55, 0.96, 0.7, 0.55, -0.96]
  geometry.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
  geometry.setAttribute('ink', new T.Float32BufferAttribute(Array(8).fill(1), 4))
  const heads = new T.Points(geometry, particleMaterial(u, false))
  scene.add(heads)
  const strips = ribbonGeometry(2)
  for (let i = 0; i < 2; i++) {
    const x = xyz[3 * i],
      z = xyz[3 * i + 2]
    strips.getAttribute('startPoint').setXYZ(i, x - 0.35, -0.44, z)
    strips.getAttribute('endPoint').setXYZ(i, x + 0.35, -0.44, z)
    strips.getAttribute('ink').setXYZW(i, 1, 1, 1, 1)
    strips.getAttribute('pastInk').setXYZ(i, 1, 1, 1)
    strips.getAttribute('life').setX(i, 1)
  }
  strips.instanceCount = 2
  const tails = new T.Mesh(strips, particleMaterial(u, true))
  tails.frustumCulled = false
  scene.add(tails)
  glr.render(scene, camera)
  const gl = glr.getContext(),
    pixels = new Uint8Array(w * h * dpr * dpr * 4)
  gl.readPixels(0, 0, w * dpr, h * dpr, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
  const sample = (x: number, y: number, z: number) => {
    const p = new T.Vector3(x, y, z).project(camera)
    const px = Math.round(((p.x + 1) * w * dpr) / 2 - 0.5),
      py = Math.round(((p.y + 1) * h * dpr) / 2 - 0.5)
    let width = 0,
      peak = 0
    for (let j = -14; j <= 14; j++) {
      const intensity = pixels[4 * ((py + j) * w * dpr + px)]
      if (intensity > 8) width++
      peak = Math.max(peak, intensity)
    }
    return { diameter: width / dpr, peak }
  }
  const result = {
    heads: [sample(-0.7, 0.55, 0.96), sample(0.7, 0.55, -0.96)],
    tails: [sample(-0.7, -0.44, 0.96), sample(0.7, -0.44, -0.96)],
  }
  heads.material.dispose()
  tails.material.dispose()
  geometry.dispose()
  strips.dispose()
  glr.dispose()
  glr.forceContextLoss()
  return result
}
