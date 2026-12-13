import * as T from 'three'

export function particleUniforms() {
  return {
    halfExtent: { value: new T.Vector3(1, 1, 1) },
    pixelRatio: { value: 1 },
    night: { value: 1 },
    trailPhase: { value: 1 },
    cssHeight: { value: 700 },
  }
}
const depth = `
uniform vec3 halfExtent;
uniform float pixelRatio, cssHeight, night;
varying vec4 vInk;
vec2 depthCue(vec3 positionView) {
  vec3 towardEye = vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2]);
  float halfDepth = max(dot(abs(towardEye),halfExtent),1e-5);
  float nearFraction = smoothstep(-halfDepth, halfDepth, positionView.z - viewMatrix[3].z);
  float parallel = projectionMatrix[3][3];
  float optical = mix(5.5 / max(0.01,-positionView.z),1.0,parallel);
  float size = mix(mix(0.43,1.48,nearFraction),mix(0.61,1.26,nearFraction),parallel);
  return vec2(clamp(4.4 * optical * size,2.0,8.5), mix(0.31,1.0,nearFraction));
}
`
export function particleMaterial(
  uniforms: ReturnType<typeof particleUniforms>,
  ribbon: boolean,
  depthOnly = false,
) {
  return new T.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: depthOnly,
    colorWrite: !depthOnly,
    toneMapped: false,
    side: T.DoubleSide,
    forceSinglePass: true,
    vertexShader:
      depth +
      (ribbon
        ? `
      attribute vec3 startPoint, endPoint;
      attribute vec4 ink;
      attribute float life;
      attribute vec3 pastInk;
      uniform float trailPhase;
      varying float edge;
      void main() {
        vec3 a = (modelViewMatrix * vec4(startPoint,1.)).xyz;
        vec3 b = (modelViewMatrix * vec4(endPoint,1.)).xyz;
        bool perspective = projectionMatrix[2][3] < 0.;
        if (perspective) {
          if (min(a.z,b.z) >= -0.01) { gl_Position=vec4(2.,2.,2.,1.); return; }
          if (a.z > -0.01) a = mix(a,b,(-0.01-a.z)/(b.z-a.z));
          if (b.z > -0.01) b = mix(b,a,(-0.01-b.z)/(a.z-b.z));
        }
        vec3 p = mix(a,b,position.x);
        float pz=projectionMatrix[2][3], pw=projectionMatrix[3][3];
        vec2 d = b.xy/(pz*b.z+pw)-a.xy/(pz*a.z+pw);
        vec2 normal = vec2(-d.y,d.x) / max(length(d),1e-8);
        vec2 cue = depthCue(p);
        // The live segment starts at the current head. Move the fade
        // continuously along the ring between two history writes.
        float taper = clamp(life+(1.-trailPhase-position.x)/11.,0.,1.);
        float halfWidth = max(.65,cue.x*(.13+.29*taper)) * (1.+night);
        p.xy += normal * position.y * halfWidth * 2. * (pz*p.z+pw) / (cssHeight * projectionMatrix[1][1]);
        gl_Position = projectionMatrix * vec4(p,1.);
        edge = position.y;
        vInk = vec4(mix(ink.rgb,pastInk,position.x), ink.a * pow(taper,.82) * smoothstep(0.,.14,taper) * cue.y);
      }`
        : `
      attribute vec4 ink;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position,1.);
        vec2 cue = depthCue(mv.xyz);
        gl_PointSize = cue.x * pixelRatio * (1.+1.6*night);
        gl_Position = projectionMatrix * mv;
        vInk = vec4(ink.rgb, ink.a * cue.y);
      }`),
    fragmentShader:
      `varying vec4 vInk;
      uniform float night;
      ` +
      (ribbon ? 'varying float edge;' : '') +
      `
      void main() {
        // Evaluate coverage in CSS space and composite the optical core in
        // display space. Only the solid centre has a depth footprint.
        vec3 dye = linearToOutputTexel(vec4(vInk.rgb,1.)).rgb;
        float alpha = vInk.a;
        ` +
      (ribbon
        ? `
        float r = abs(edge)*(1.+night);
        float aa = min(.48,fwidth(r)*.48);
        float core = 1.-smoothstep(.52-aa,.82+aa,r);
        alpha *= core + night * .16 * exp(-r*r) * (1.-core);
        `
        : `
        float r = length(2.*gl_PointCoord-1.)*(1.+1.6*night);
        float aa = clamp(fwidth(r)*.58,.13,.55);
        float body = 1.-smoothstep(.81-aa, .86+aa, r);
        float core = 1.-smoothstep(.56-aa*.5,.69+aa*.5,r);
        dye = mix(dye,vec3(.96,.99,1.),core*night);
        alpha = mix(alpha, sqrt(alpha),night*core);
        alpha *= body + night * .23 * exp(-.8*r*r) * (1.-body);
        ` + (depthOnly ? 'if (r > .55 || alpha < .53) discard;' : '')) +
      `
        if (alpha < .004) discard;
        gl_FragColor = vec4(dye,alpha);
      }`,
  })
}

export function ribbonGeometry(capacity: number) {
  const geom = new T.InstancedBufferGeometry()
  geom.setAttribute('position', new T.Float32BufferAttribute([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0], 3))
  geom.setIndex([0, 2, 1, 2, 3, 1])
  for (const [name, size] of [
    ['startPoint', 3],
    ['endPoint', 3],
    ['ink', 4],
    ['pastInk', 3],
    ['life', 1],
  ] as const)
    geom.setAttribute(
      name,
      new T.InstancedBufferAttribute(new Float32Array(capacity * size), size).setUsage(T.DynamicDrawUsage),
    )
  geom.instanceCount = 0
  return geom
}
