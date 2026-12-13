import * as T from 'three'
import { DepthMaterial, depthShader } from './depth'
import type { concentrations } from '../field/trail-foci'

const vertex =
  depthShader +
  `
attribute vec4 spot;
varying vec2 diskUv;
varying float strength;
void main(){
  vec4 clip=projectionMatrix*modelViewMatrix*vec4(spot.xyz,1.);
  float u=depthFraction(spot.xyz);
  float extent=clamp(.14*projectionMatrix[1][1]/max(clip.w,.01),.064,.24);
  diskUv=position.xy;
  strength=opacityAt(u)*spot.w;
  clip.xy+=diskUv*vec2(projectionMatrix[0][0]/projectionMatrix[1][1],1.)*(2.*extent)*clip.w;
  gl_Position=clip;
}`

// Screen-space, additive bloom on the concentrated ends of the field.
// This pass is separate from the quantitative colour key and the SVG.
const fragment = `
uniform vec3 flareInk;
varying vec2 diskUv;
varying float strength;
void main(){
  float r=length(diskUv);
  float glow=exp(-r*5.65)*.25+exp(-r*20.)*.59;
  float streak=exp(-abs(diskUv.y)*290.)*exp(-r*7.)*.47;
  vec3 c=flareInk*(glow+streak)+vec3(1.,.95,.76)*exp(-r*83.)*2.4;
  gl_FragColor=vec4(strength*c,1.);
}`

export class TrailFlares extends T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial> {
  constructor(depth: DepthMaterial) {
    const g = new T.InstancedBufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3))
    g.setIndex([0, 1, 2, 2, 1, 3])
    g.setAttribute('spot', new T.InstancedBufferAttribute(new Float32Array(16 * 4), 4))
    super(
      g,
      new T.ShaderMaterial({
        uniforms: { ...depth.uniforms(), flareInk: { value: new T.Vector3() } },
        vertexShader: vertex,
        fragmentShader: fragment,
        transparent: true,
        blending: T.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    )
    this.visible = false
    this.frustumCulled = false
    this.renderOrder = 2
  }
  update(foci: ReturnType<typeof concentrations>, colored: boolean) {
    const attr = this.geometry.getAttribute('spot')
    this.material.uniforms.flareInk.value.fromArray(colored ? [1, 0.52, 0.06] : [0.4, 0.78, 1])
    foci.forEach(({ p, n }, i) => attr.setXYZW(i, ...p, Math.min(1.35, Math.sqrt(n / 70))))
    attr.needsUpdate = true
    this.geometry.instanceCount = foci.length
    this.visible = foci.length > 0
  }
  dispose() {
    this.geometry.dispose()
    this.material.dispose()
  }
}
