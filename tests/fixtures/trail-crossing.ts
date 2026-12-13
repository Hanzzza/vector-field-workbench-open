import * as T from 'three'
import { DepthMaterial } from '../../src/render/depth'
import { StreamRibbons } from '../../src/render/stream-ribbons'
import type { SpatialStroke } from '../../src/render/volume-figure'

// A horizontal red filament at +z and a vertical blue one at -z. Their
// projections intersect precisely at the centre of the odd-sized buffer.
export function measureCrossing(ortho: boolean) {
  const renderer = new T.WebGLRenderer({ antialias: true })
  const side = 257
  renderer.setSize(side, side)
  const scene = new T.Scene()
  const camera = ortho
    ? new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 20)
    : new T.PerspectiveCamera(38, 1, 0.01, 20)
  const depth = new DepthMaterial()
  depth.half.value.set(1, 1, 1)
  depth.core.value = 0
  depth.falloff.value = 0.48
  const ribbons = new StreamRibbons(depth, { pixelRatio: { value: 1 }, cssHeight: { value: side } })
  ribbons.material.uniforms.night.value = ribbons.material.uniforms.pulse.value = 1
  scene.add(ribbons)
  const red: SpatialStroke = { kind: 'global', color: '#ff0000', a: [-0.8, 0, 0.18], b: [0.8, 0, 0.18] }
  const blue: SpatialStroke = { kind: 'global', color: '#0000ff', a: [0, -0.8, -0.18], b: [0, 0.8, -0.18] }
  const ctx = renderer.getContext()
  const draw = (eye: number, list?: SpatialStroke[]) => {
    camera.position.z = eye
    camera.lookAt(0, 0, 0)
    if (list) ribbons.update(list, 1.25, true)
    ribbons.prepareDepth(renderer, camera)
    renderer.render(scene, camera)
    const px = new Uint8Array(4)
    ctx.readPixels(128, 128, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, px)
    return Array.from(px.slice(0, 3))
  }
  try {
    const isolated = draw(3, [blue])
    const front = draw(3, [blue, red])
    const pass = renderer.info.render.frame
    const repeat = draw(3)
    const repeatPasses = renderer.info.render.frame - pass
    const flipped = draw(-3)
    const reordered = draw(3, [red, blue])
    depth.nearClip.value = 0.5
    ribbons.invalidateDepth()
    const clipped = draw(3)
    return { ortho, isolated, front, repeat, repeatPasses, flipped, reordered, clipped }
  } finally {
    ribbons.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  }
}
