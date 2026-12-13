// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import type { XYZ, PlotStyle } from '../contracts'
import type { VolumeFigure } from './volume-figure'
import type { Material } from 'three'
import { Vector3 } from 'three'

function smooth(a: number, b: number, t: number) {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)))
  return u * u * (3 - 2 * u)
}
/** 0 is the far support plane of the axis-aligned volume, 1 the near one.
 * Using the view axis keeps the cue invariant under pan and dolly. */
export function depthFraction(p: XYZ, dir: XYZ, depth: VolumeFigure['depth']) {
  const extent = Math.max(
    1e-10,
    depth.half.reduce((sum, v, i) => sum + v * Math.abs(dir[i]), 0),
  )
  return Math.max(0, Math.min(1, 0.5 + p.reduce((sum, v, i) => sum + v * dir[i], 0) / (2 * extent)))
}
const cue = (t: number) => smooth(0.14, 0.86, t)
export const radialGain = (t: number, perspective: boolean) => (perspective ? 0.68 + 0.68 * cue(t) : 1)
export const distanceFade = (t: number, perspective: boolean) => (perspective ? 0.86 + 0.14 * cue(t) : 1)
export const penFactor = (width: number) => Math.sqrt(width / 1.25)
export const ribbonWidth = (t: number, width: number, perspective: boolean) =>
  (perspective ? 0.95 + 2.7 * cue(t) : 1.65) * penFactor(width)

// A grid can hide its own centre. Thin light trails need a readable foreground.
// Resolve at draw time so changing modes never mutates the saved depth settings.
export function depthProfile(style: PlotStyle, luminous: boolean) {
  const mode = style.depthMode ?? (luminous ? 'front-solid' : 'focus-core')
  return { mode, falloff: style.falloff ?? (mode === 'focus-core' ? 0.5 : luminous ? 0.48 : 0.78) }
}

export function depthOpacity(
  p: XYZ,
  dir: XYZ,
  eye: XYZ,
  depth: VolumeFigure['depth'],
  style: PlotStyle,
  grid: boolean,
  luminous = false,
) {
  const t = depthFraction(p, dir, depth)
  const opacity = style.opacity ?? 0.82
  const profile = depthProfile(style, luminous)
  const core = profile.mode === 'focus-core'
  const back = 1 - profile.falloff * (1 - smooth(0, core ? 0.5 : 1, t))
  const front = core ? 1 - (style.frontFade ?? 0.75) * smooth(0.5, 1, t) : 1
  const cut = 1 - (style.nearClip ?? 0)
  let a = opacity * back * front * (1 - smooth(cut, cut + 0.08, t))
  const i = depth.axis
  if (grid && i >= 0 && (p[i] - depth.plane) * (eye[i] - depth.plane) > 0)
    a = style.hideFront ? 0 : Math.min(a, opacity * 0.14634)
  return a * (grid && depth.reference ? 0.32 : 1)
}
// Interpolated projection matrices during an axial camera flight have an
// intermediate [3][3], so the extra cue eases out with perspective itself.
export const depthShader = `
uniform vec3 fieldHalf;
uniform int fieldAxis;
uniform float fieldCore, fieldFrontFade, fieldNearClip, fieldPlane, fieldOpacity, fieldFalloff, fieldFront, fieldReference;
float perspectiveWeight() { return 1.0-clamp(projectionMatrix[3][3],0.0,1.0); }
float depthFraction(vec3 p) {
  vec3 dir=vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2]);
  float extent=max(dot(abs(dir),fieldHalf),1e-10);
  return clamp(0.5+dot(p,dir)/(2.0*extent),0.0,1.0);
}
float depthCue(float u) { return smoothstep(0.14,0.86,u); }
float distanceFade(float u) { return mix(1.0,0.86+0.14*depthCue(u),perspectiveWeight()); }
float opacityAt(float u) {
  float back=mix(1.0-fieldFalloff,1.0,smoothstep(0.0,mix(1.0,0.5,fieldCore),u));
  float front=1.0-fieldCore*fieldFrontFade*smoothstep(0.5,1.0,u);
  float cut=1.0-fieldNearClip;
  return fieldOpacity*back*front*(1.0-smoothstep(cut,cut+0.08,u));
}
`
// All materials share uniforms. OrbitControls only changes the standard camera uniforms.
export class DepthMaterial {
  readonly half = { value: new Vector3(0.5, 0.5, 0.5) }
  readonly axis = { value: -1 }
  readonly plane = { value: 0 }
  readonly opacity = { value: 0.82 }
  readonly falloff = { value: 0.78 }
  readonly core = { value: 1 }
  readonly frontFade = { value: 0.75 }
  readonly nearClip = { value: 0 }
  readonly front = { value: 0.14634 }
  readonly reference = { value: 1 }
  update(fig: VolumeFigure) {
    this.half.value.fromArray(fig.depth.half)
    this.axis.value = fig.depth.axis
    this.plane.value = fig.depth.plane
    this.opacity.value = fig.style.opacity ?? 0.82
    const profile = depthProfile(fig.style, fig.luminous)
    this.core.value = profile.mode === 'front-solid' ? 0 : 1
    this.falloff.value = profile.falloff
    this.frontFade.value = fig.style.frontFade ?? 0.75
    this.nearClip.value = fig.style.nearClip ?? 0
    this.front.value = fig.style.hideFront ? 0 : 0.14634
    this.reference.value = fig.depth.reference ? 0.32 : 1
  }
  uniforms() {
    return {
      fieldHalf: this.half,
      fieldAxis: this.axis,
      fieldPlane: this.plane,
      fieldOpacity: this.opacity,
      fieldFalloff: this.falloff,
      fieldCore: this.core,
      fieldFrontFade: this.frontFade,
      fieldNearClip: this.nearClip,
      fieldFront: this.front,
      fieldReference: this.reference,
    }
  }
  apply(material: Material) {
    material.transparent = true
    material.depthWrite = false
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms())
      shader.vertexShader =
        depthShader +
        `
attribute vec3 fieldAnchor;
attribute float fieldRole;
varying float fieldAlpha, facetLight; varying vec2 markUV;
` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
#include <begin_vertex>
float u=depthFraction(fieldAnchor);
float optical=perspectiveWeight();
fieldAlpha=fieldRole>1.5 ? 1.0 : opacityAt(u);
if(fieldRole<0.5) {
  if(fieldAxis>=0 && (fieldAnchor[fieldAxis]-fieldPlane)*(cameraPosition[fieldAxis]-fieldPlane)>0.0)
    fieldAlpha=min(fieldAlpha,fieldOpacity*fieldFront);
  fieldAlpha*=fieldReference;
}
if(fieldRole<1.5) fieldAlpha*=distanceFade(u);
facetLight=1.0;
markUV=vec2(2.0);
#ifdef USE_INSTANCING
if(fieldRole<0.0){
  // Camera-facing hollow zero sample. Keep the original volume for picking.
  markUV=position.xy;
  transformed=vec3(vec3(position.xy,0.) * mat3(viewMatrix));
}
if(fieldRole>=0.0 && fieldRole<1.5 && optical>0.0) {
  // Local +Y is exactly the vector. Never scale this component.
  transformed.xz*=mix(1.0,0.68+0.68*depthCue(u),optical);
  mat3 basis=mat3(instanceMatrix);
  vec3 norm2=vec3(dot(basis[0],basis[0]),dot(basis[1],basis[1]),dot(basis[2],basis[2]));
  vec3 n=mat3(viewMatrix)*basis*(normal/max(norm2,vec3(1e-16)));
  n*=inversesqrt(max(dot(n,n),1e-14));
  float light=dot(n,vec3(-0.43,0.60,0.67));
  facetLight=mix(1.0,0.78+0.42*max(0.0,light)+0.12*pow(max(0.0,light),8.0),optical);
}
#endif
`,
        )
      shader.fragmentShader =
        'varying float fieldAlpha, facetLight; varying vec2 markUV;\n' +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          '#include <color_fragment>\n if(fieldAlpha<=0.0)discard; diffuseColor.a*=fieldAlpha; if(markUV.x<1.5){float radius=length(markUV); float aa=clamp(fwidth(radius),.05,.38); diffuseColor.a*=smoothstep(.58-aa,.58+aa,radius)*(1.-smoothstep(.88-aa,.88+aa,radius));} diffuseColor.rgb*=facetLight;',
        )
    }
  }
}
