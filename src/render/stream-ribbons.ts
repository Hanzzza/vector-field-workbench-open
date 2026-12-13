import { opticalDepth } from './optical-depth'
import * as T from 'three'
import { maxLightTrails } from '../contracts'
import type { SpatialStroke } from './volume-figure'
import { DepthMaterial, depthShader, penFactor } from './depth'

const vertex =
  depthShader +
  `
attribute vec3 beforePoint, startPoint, endPoint, afterPoint, ink;
uniform float cssHeight, pixelRatio, weight;
attribute vec4 ray;
#ifdef LIGHT_TRACE
attribute vec3 inkEnd;
attribute float intensity;
varying float energy, depthKey;
#endif
uniform float pulse;
varying vec2 travel;
varying vec4 lineInk;
varying vec2 border;

// Homogeneous projected chord, in a metric with square pixels. There is
// no divide by w, even when a chord passes through the near plane.
vec2 tangent(vec3 a, vec3 b) {
  float pz=projectionMatrix[2][3], pw=projectionMatrix[3][3];
  vec2 v=b.xy*(pz*a.z+pw)-a.xy*(pz*b.z+pw);
  return v*inversesqrt(max(dot(v,v),1e-18));
}
void main() {
  vec3 a=(modelViewMatrix*vec4(startPoint,1.0)).xyz;
  vec3 b=(modelViewMatrix*vec4(endPoint,1.0)).xyz;
  vec3 p=mix(a,b,position.x);
  vec3 next=(modelViewMatrix*vec4(mix(beforePoint,afterPoint,position.x),1.0)).xyz;
  vec2 current=tangent(a,b);
  vec2 adjacent=position.x<0.5 ? tangent(next,a) : tangent(b,next);
  vec2 join=current+adjacent;
  join=dot(join,join)<1e-6 ? current : normalize(join);
  // Bounded miter. Neighbours share the same joint at each projected vertex.
  vec2 side=vec2(-join.y,join.x)/max(0.60,dot(join,current));
  float u=depthFraction(mix(startPoint,endPoint,position.x));
  float diameter=weight*mix(1.65,0.95+2.7*depthCue(u),perspectiveWeight());
  #ifdef LIGHT_TRACE
  travel=vec2(mix(ray.x,ray.y,position.x),mix(ray.z,ray.w,position.x));
  // Keep the central width fixed under zoom. Scale individual filaments
  // by their actual eye-space distance relative to the field centre.
  depthKey=u;
  float focus=smoothstep(.31,.69,u);
  float lens=clamp(-modelViewMatrix[3].z/max(-p.z,.001),.62,1.54);
  float footprint=mix(.90,1.10,focus);
  footprint=mix(footprint,mix(.73,1.29,focus)*lens,perspectiveWeight());
  diameter=mix(diameter,9.0*footprint,pulse);
  #endif
  float edge=position.y*(0.5*diameter+0.55/pixelRatio);
  float w=projectionMatrix[2][3]*p.z+projectionMatrix[3][3];
  p.xy+=side*edge*(2.0*w/(cssHeight*projectionMatrix[1][1]));
  gl_Position=projectionMatrix*vec4(p,1.0);
  border=vec2(edge,0.5*diameter)*pixelRatio;
  lineInk=vec4(ink,opacityAt(u)*distanceFade(u));
  #ifdef LIGHT_TRACE
  lineInk.rgb=mix(ink,inkEnd,position.x);
  energy=intensity*mix(.32,1.58,focus);
  #endif
}
`

// Depth pass uses the identical projected joints and the same slice/clip
// masks as the colour pass. A moving glint travels on this fixed filament.
const frontFragment = `
varying vec2 border, travel;
varying vec4 lineInk;
varying float depthKey;
void main(){
  float width=border.y/4.5;
  float radius=.86*width;
  float feather=max(.68,.70*width);
  float alpha=(1.-smoothstep(radius-feather,radius+feather,abs(border.x)))
      *smoothstep(0.,.016,travel.y)*smoothstep(.015,.34,lineInk.a);
  if(alpha<.012) discard;
  gl_FragColor=vec4(depthKey,alpha,0.,1.);
}
`

const fragment = `
uniform float pulse, clockPhase, tailWidth, night, paper, pixelRatio, exposure;
#ifdef LIGHT_TRACE
varying float energy, depthKey;
${opticalDepth}
#endif
varying vec2 travel;
varying vec4 lineInk;
varying vec2 border;
void main(){
  float coverage=smoothstep(-0.55,0.55,border.y-abs(border.x));
  float alpha=lineInk.a*coverage;
  vec3 paint=lineInk.rgb;
  #ifdef LIGHT_TRACE
  if (pulse>0.5) {
    float through=transmitted(depthKey);
    float farBlur=1.-smoothstep(.265,.485,depthKey);
    float lag=fract(clockPhase-travel.x);
    // The speed is measured along the integrated curve, while the luminous
    // tip is round in screen space even on a foreshortened segment.
    float unit=clamp(length(vec2(dFdx(travel.x),dFdy(travel.x)))*pixelRatio,.0004,.032);
    float across=abs(border.x)/pixelRatio;
    float ahead=min(lag,1.0-lag)/unit;
    float radius=length(vec2(across,ahead));
    float size=border.y/(4.5*pixelRatio);
    float head=1.0-smoothstep(.85*size,2.05*size,radius);
    float glint=1.0-smoothstep(.32*size,1.12*size,radius);
    float tail=pow(max(0.,1.-lag/tailWidth),1.45);
    // Roll the leading edge through the period seam, without a hard blink.
    tail=max(tail,1.-smoothstep(.0,1.35*size,(1.-lag)/unit));
    if(night>.5){
      // An emissive curve is integrated in display space like the cover.
      // Thin gaussian thread + diffuse skirt + a broader travelling glint.
      // Smooth the thread by the pixel footprint so DPR 1 stays continuous.
      float dx=across/size;
      float aa=1./(pixelRatio*size);
      float soft=farBlur*farBlur;
      float core=exp(-dx*dx*4.7/(.78+.76*aa*aa+3.4*soft))*(1.-.55*soft);
      // Only the narrow bright centre is hidden. Scattered light remains
      // additive on both sides of a crossing, without a black cut-out.
      float skirt=.080*exp(-dx*dx*.26);
      float spot=radius/size;
      float nucleus=exp(-spot*spot*.86/(1.+1.8*soft))*(1.-.73*soft);
      float halo=exp(-spot*spot*.118);
      vec3 dye=linearToOutputTexel(vec4(paint,1.)).rgb;
      float fade=smoothstep(0.,.014,travel.y);
      float strength=coverage*lineInk.a*fade*exposure;
      float thread=through*core*(.58+tail*1.32)+skirt*(.76+tail*1.5);
      vec3 lit=dye*thread*energy;
      lit+=mix(dye,vec3(1.),.84)*(1.79*nucleus*through+.17*halo)*sqrt(energy);
      gl_FragColor=vec4(lit*strength,1.);
      return;
    }
    float width=size*(.52+.53*tail);
    float aa=.62/pixelRatio;
    float wire=1.-smoothstep(width-aa,width+aa,across);
    float haze=exp(-.55*across*across/size/size);
    float glow=exp(-.23*radius*radius/size/size);
    float inkStrength=wire*(.62+.61*tail)+(1.-paper)*(haze*(.05+.25*tail)+.48*glow);
    alpha=coverage*pow(lineInk.a,.67)*min(1.18,inkStrength+head);
    alpha=mix(alpha,max(alpha,coverage*pow(lineInk.a,.5)),head);
    alpha*=smoothstep(0.,.022,travel.y)*through*mix(1.,.46,farBlur);
    // A coloured rim keeps the white glint visible on pale backgrounds.
    // Lift the moving tail on dark canvases without washing out stationary
    // filaments. On white, concentrate the local ink just behind the glint.
    vec3 wake=mix(paint*(1.-.30*tail),paint*(1.+tail*.65)+.045*tail,night);
    vec3 lit=mix(wake,vec3(.91,1.,1.),glint);
    paint=mix(lit, mix(paint,vec3(.006,.012,.025),head*.86),paper);
  }
  #endif
  if(alpha<0.003)discard;
  gl_FragColor=vec4(paint,clamp(alpha,0.,1.));
  #include <colorspace_fragment>
}
`

const attributes = ['beforePoint', 'startPoint', 'endPoint', 'afterPoint', 'ink', 'inkEnd'] as const
function geometry(capacity: number) {
  const g = new T.InstancedBufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0], 3))
  g.setIndex([0, 2, 1, 2, 3, 1])
  for (const name of attributes)
    g.setAttribute(
      name,
      new T.InstancedBufferAttribute(new Float32Array(3 * capacity), 3).setUsage(T.DynamicDrawUsage),
    )
  g.setAttribute(
    'ray',
    new T.InstancedBufferAttribute(new Float32Array(4 * capacity), 4).setUsage(T.DynamicDrawUsage),
  )
  g.setAttribute(
    'intensity',
    new T.InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(T.DynamicDrawUsage),
  )
  g.instanceCount = 0
  return g
}
type ViewUniforms = { pixelRatio: { value: number }; cssHeight: { value: number } }

/** All field lines share a single instanced geometry. Geometry is written on a new
 * field only. Orbit and depth-control changes require no buffer upload. */
export class StreamRibbons extends T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial> {
  private front?: {
    target: T.WebGLRenderTarget
    scene: T.Scene
    mesh: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>
    projection: T.Matrix4
    view: T.Matrix4
    ratio: number
  }

  private createFront() {
    const target = new T.WebGLRenderTarget(1, 1, {
      format: T.RGFormat,
      depthBuffer: true,
      minFilter: T.NearestFilter,
      magFilter: T.NearestFilter,
      generateMipmaps: false,
    })
    const scene = new T.Scene()
    scene.background = new T.Color(0)
    const mesh = new T.Mesh(
      this.geometry,
      new T.ShaderMaterial({
        vertexShader: vertex,
        fragmentShader: frontFragment,
        defines: { LIGHT_TRACE: 1 },
        uniforms: this.material.uniforms,
        side: T.DoubleSide,
        depthWrite: true,
        toneMapped: false,
        blending: T.NoBlending,
      }),
    )
    mesh.frustumCulled = false
    scene.add(mesh)
    this.material.uniforms.filamentFront.value = target.texture
    return { target, scene, mesh, projection: new T.Matrix4(), view: new T.Matrix4(), ratio: 0 }
  }

  invalidateDepth() {
    if (this.front) this.front.ratio = 0
  }

  private releaseFront() {
    this.front?.mesh.material.dispose()
    this.front?.target.dispose()
    this.front = undefined
    this.material.uniforms.filamentFront.value = null
  }

  /** Reuse the depth pass throughout playback. Only a geometry, camera,
   * optics or framebuffer change needs a fresh visibility map. */
  prepareDepth(renderer: T.WebGLRenderer, camera: T.Camera) {
    if (!this.visible || !this.material.defines.LIGHT_TRACE || !this.material.uniforms.pulse.value) return
    const front = (this.front ??= this.createFront())
    const { width, height } = renderer.domElement
    const ratio = this.material.uniforms.pixelRatio.value
    camera.updateMatrixWorld()
    if (
      front.ratio === ratio &&
      front.target.width === width &&
      front.target.height === height &&
      front.view.equals(camera.matrixWorldInverse) &&
      front.projection.equals(camera.projectionMatrix)
    )
      return
    front.mesh.geometry = this.geometry
    front.target.setSize(width, height)
    const previous = renderer.getRenderTarget()
    renderer.setRenderTarget(front.target)
    try {
      renderer.render(front.scene, camera)
      front.view.copy(camera.matrixWorldInverse)
      front.projection.copy(camera.projectionMatrix)
      front.ratio = ratio
    } finally {
      renderer.setRenderTarget(previous)
    }
  }

  constructor(depth: DepthMaterial, view: ViewUniforms) {
    super(
      geometry(1),
      new T.ShaderMaterial({
        uniforms: {
          ...depth.uniforms(),
          pixelRatio: view.pixelRatio,
          cssHeight: view.cssHeight,
          filamentFront: { value: null },
          weight: { value: 1 },
          pulse: { value: 0 },
          clockPhase: { value: 0 },
          tailWidth: { value: 0.22 },
          exposure: { value: 1 },
          night: { value: 0 },
          paper: { value: 0 },
        },
        vertexShader: vertex,
        fragmentShader: fragment,
        depthWrite: false,
        transparent: true,
        toneMapped: false,
        side: T.DoubleSide,
        forceSinglePass: true,
      }),
    )
    this.frustumCulled = false
    this.renderOrder = 1
    this.visible = false
  }
  update(list: SpatialStroke[], width: number, luminous = false) {
    if (Boolean(this.material.defines.LIGHT_TRACE) !== luminous) {
      this.material.defines = luminous ? { LIGHT_TRACE: 1 } : {}
      this.material.needsUpdate = true
    }
    this.material.blending =
      luminous && this.material.uniforms.night.value ? T.AdditiveBlending : T.NormalBlending
    const n = list.length
    this.visible = n > 0
    if (!luminous || !n) this.releaseFront()
    else this.invalidateDepth()
    if (n > this.geometry.getAttribute('ink').count) {
      this.geometry.dispose()
      this.geometry = geometry(2 ** Math.ceil(Math.log2(n)))
    }
    this.geometry.instanceCount = n
    this.material.uniforms.weight.value = penFactor(width)
    if (!n) return
    const [before, a, b, after, ink, inkEnd] = attributes.map(
      (name) => this.geometry.getAttribute(name) as T.InstancedBufferAttribute,
    )
    const phases = this.geometry.getAttribute('ray') as T.InstancedBufferAttribute
    const intensity = this.geometry.getAttribute('intensity') as T.InstancedBufferAttribute
    let arc = 0,
      power = 1,
      count = 0
    let optics: SpatialStroke['optical']
    const c = new T.Color()
    for (let i = 0; i < n; i++) {
      const s = list[i],
        prev = list[i - 1],
        next = list[i + 1]
      // Shared tuples identify a real joint. Do not join distinct field
      // lines that happen to intersect in projection or meet at a zero.
      before.array.set(prev?.b === s.a ? prev.a : s.a, 3 * i)
      a.array.set(s.a, 3 * i)
      b.array.set(s.b, 3 * i)
      after.array.set(next?.a === s.b ? next.b : s.b, 3 * i)
      if (luminous) {
        if (prev?.b !== s.a) {
          optics = s.optical
          count++
          power = optics?.power ?? 1
          arc = 0
        }
        intensity.setX(i, power)
        const end = arc + Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1], s.b[2] - s.a[2])
        const start = optics?.start ?? 0,
          frequency = optics?.frequency ?? 1.6
        const open = optics?.closed ? undefined : optics
        phases.setXYZW(
          i,
          start + frequency * arc,
          start + frequency * end,
          open ? Math.min(arc, open.total - arc) : 1,
          open ? Math.min(end, open.total - end) : 1,
        )
        arc = end
      }
      c.set(s.color)
      ink.setXYZ(i, c.r, c.g, c.b)
      if (luminous) {
        // Reconstruct a shared vertex colour from the two incident segment
        // midpoints in linear RGB. Never bleed between unrelated curves.
        if (prev?.b === s.a) {
          const r = (inkEnd.getX(i - 1) + c.r) / 2
          const g = (inkEnd.getY(i - 1) + c.g) / 2
          const blue = (inkEnd.getZ(i - 1) + c.b) / 2
          inkEnd.setXYZ(i - 1, r, g, blue)
          ink.setXYZ(i, r, g, blue)
        }
        inkEnd.setXYZ(i, c.r, c.g, c.b)
      }
    }
    if (luminous) {
      this.material.uniforms.exposure.value = Math.min(
        2,
        1.17 * Math.sqrt(maxLightTrails / Math.max(1, count)),
      )
      intensity.clearUpdateRanges()
      intensity.addUpdateRange(0, n)
      intensity.needsUpdate = true
    }
    for (const attr of [before, a, b, after, ink, phases, inkEnd]) {
      if (!luminous && (attr === phases || attr === inkEnd)) continue
      attr.clearUpdateRanges()
      attr.addUpdateRange(0, attr.itemSize * n)
      attr.needsUpdate = true
    }
  }
  dispose() {
    this.releaseFront()
    this.geometry.dispose()
    this.material.dispose()
  }
}
