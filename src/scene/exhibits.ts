import { maxLightTrails } from '../contracts'
import type { XYZ } from '../contracts'
import type { Scene } from './exchange'
import { presets } from './presets'

export type Exhibit =
  | 'dipole'
  | 'rotation'
  | 'rotation-lines'
  | 'rotation-particles'
  | 'vortices'
  | 'helix'
  | 'saddle'
export type GuidePoint = readonly [number, number]
export type ExhibitScene = Scene & { probe?: GuidePoint }
export type Launch = (name?: Exhibit, view?: { eye?: XYZ; probe?: GuidePoint }) => void
export function exhibit(name: Exhibit, view?: { eye?: XYZ; probe?: GuidePoint }): ExhibitScene {
  const keys: Record<Exhibit, string> = {
    dipole: '三维电偶极子',
    helix: '三维螺旋场',
    saddle: '鞍点',
    vortices: '行波涡旋',
    rotation: '旋转场',
    'rotation-lines': '旋转场',
    'rotation-particles': '旋转场',
  }
  const original = presets.find((p) => p.name === keys[name])!
  const { draft, settings } = structuredClone(original)
  const { animation, style, volume, analysis } = settings
  if (name === 'rotation-lines') {
    settings.flow.mode = 'densityB'
  } else if (name === 'rotation-particles') {
    animation.plane = true
  } else if (name === 'dipole') {
    animation.light3 = true
    animation.trail = 0.86
    volume.globalLines = maxLightTrails
    style.colorScale = 'log'
    // Frame the charges for the taller workbench stage. Keep the rotated
    // dipole axis, and leave saved or manually adjusted cameras alone.
    const eye = view?.eye ?? [1.62, -3.1, -2.8]
    const scale = 2.32 / Math.hypot(...eye)
    settings.orbit = { eye: [eye[0] * scale, eye[1] * scale, eye[2] * scale], target: [0, 0, 0] }
  } else if (name === 'vortices') {
    analysis.source = 'curl'
    analysis.levels = 17
    for (const axis of settings.axes) axis.count = 23
    style.scale = 0.72
    style.color = 'solid'
  } else if (name === 'helix') {
    animation.volume = true
    animation.count = 1500
    animation.trail = 0.72
    animation.speed = 1.2
    style.particlesOnly = true
    settings.orbit = { eye: [3.2, 3.8, 2.15], target: [0, 0, 0] }
  } else if (name === 'saddle') {
    animation.plane = true
    animation.light = true
    animation.trail = 0.9
  }
  return { draft, settings, probe: view?.probe }
}
