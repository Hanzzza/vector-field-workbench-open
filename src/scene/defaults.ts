import type { FlowConfig, FieldDocument, VolumeDensityConfig } from '../contracts'
import type { ParameterRange, PlaneAxes, SceneSettings } from '../contracts'
import { grid } from '../field/sample'
export const defaultRange: ParameterRange = { min: -5, max: 5, step: 0.01 }
export function home([x, y]: PlaneAxes) {
  return { cx: x.min + (x.max - x.min) / 2, cy: y.min + (y.max - y.min) / 2, zoom: 1 }
}
export function defaultFlow(): FlowConfig {
  return {
    mode: 'grid',
    seeds: [],
    randomSeed: 42,
    referencePixels: 512,
    weight: 'linear',
    gamma: 1,
    lockedM: null,
    dmin: 16,
    dmax: 52,
    lineMin: 8,
    lineMax: 32,
  }
}
export function defaultVolumeDensity(): VolumeDensityConfig {
  return { minPercent: 4, maxPercent: 14, weight: 'linear', gamma: 1, randomSeed: 42, lockedM: null }
}
export function defaultVolume(): SceneSettings['volume'] {
  const axis = () => ({ min: -2, max: 2, count: 13 })
  return { axes: [axis(), axis(), axis()], slice: { axis: 'off', value: 0, mode: 'grid' }, seeds: [] }
}
export function defaultOrbit(): SceneSettings['orbit'] {
  return { eye: [3.3, 2.53, 3.74], target: [0, 0, 0] }
}
export function defaultAnalysis(): SceneSettings['analysis'] {
  return { source: 'none', heat: true, contours: true, levels: 9, particles: [] }
}
export function defaultAnimation(): SceneSettings['animation'] {
  return {
    plane: false,
    volume: false,
    playing: true,
    count: 2000,
    speed: 1,
    trail: 0.55,
    motion: 'compressed',
    color: 'viridis',
  }
}
export function defaultSettings(): SceneSettings {
  return {
    viewportMode: 'fill',
    animation: defaultAnimation(),
    analysis: defaultAnalysis(),
    axes: grid,
    volume: defaultVolume(),
    orbit: defaultOrbit(),
    flow: defaultFlow(),
    densityReference: null,
    camera: home(grid),
    style: {
      mode: 'adaptive',
      range: 'percentile',
      scale: 1,
      m0: 1,
      width: 1.25,
      anchor: 'midpoint',
      color: 'viridis',
      colorScale: 'linear',
      invalid: false,
      theme: 'dark',
    },
    reference: null,
    values: {},
    ranges: {},
    time: 0,
    playing: false,
  }
}
export function fieldDocument(p = '-y', q = 'x', definitions = ''): FieldDocument {
  return {
    potential: { text: 'x^2+y^2', dialect: 'text' },
    R: { text: '', dialect: 'text' },
    P: { text: p, dialect: 'text' },
    Q: { text: q, dialect: 'text' },
    vector: { text: '(' + p + ', ' + q + ')', dialect: 'text' },
    definitions: { text: definitions, dialect: 'text' },
    mode: 'components',
    declared: [],
    autoParameters: [],
    memory: {},
  }
}
