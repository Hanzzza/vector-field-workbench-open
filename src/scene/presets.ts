import { defaultSettings, fieldDocument } from './defaults'
import type { PlotStyle } from '../contracts'

function preset(name: string, p: string, q: string, definitions = '', mode: PlotStyle['mode'] = 'adaptive') {
  const draft = fieldDocument(p, q, definitions),
    settings = defaultSettings()
  settings.style = {
    ...settings.style,
    mode,
    color: mode === 'true' ? 'solid' : 'viridis',
    invalid: !!definitions,
  }
  return { name, draft, settings }
}
const radius = 'r = sqrt(x^2+y^2)'
export const planePresets = [
  preset('旋转场', '-y', 'x'),
  preset('点源（三维截面）', 'x/r^3', 'y/r^3', radius, 'unit'),
  preset('点汇（三维截面）', '-x/r^3', '-y/r^3', radius, 'unit'),
  preset(
    '电偶极子（三维截面）',
    '(x-0.5)/u^3-(x+0.5)/v^3',
    'y/u^3-y/v^3',
    'u = sqrt((x-0.5)^2+y^2)\nv = sqrt((x+0.5)^2+y^2)',
    'log',
  ),
  preset('鞍点', 'x', '-y'),
  preset('周期涡旋', 'sin(pi*x)*cos(pi*y)', '-cos(pi*x)*sin(pi*y)'),
  preset('可调剪切场', 'a*y', '1'),
  preset('含时旋转场', 'cos(t)*x-sin(t)*y', 'sin(t)*x+cos(t)*y'),
  preset('匀强场', '1', '0'),
  preset('零场', '0', '0'),
]
function spatial(name: string, p: string, q: string, r: string, definitions = '') {
  const scene = preset(name, p, q, definitions)
  scene.draft.R = { text: r, dialect: 'text' }
  scene.draft.vector.text = '(' + [p, q, r].join(', ') + ')'
  return scene
}
export const volumePresets = [
  spatial('三维螺旋场', '-a*y', 'a*x', '1'),
  spatial('三维点源', 'x/r^3', 'y/r^3', 'z/r^3', 'r=sqrt(x^2+y^2+z^2)'),
  spatial(
    '三维电偶极子',
    '(x-0.5)/u^3-(x+0.5)/v^3',
    'y/u^3-y/v^3',
    'z/u^3-z/v^3',
    'u=sqrt((x-0.5)^2+y^2+z^2)\nv=sqrt((x+0.5)^2+y^2+z^2)',
  ),
  spatial('三维鞍点', 'x', 'y', '-2*z'),
  spatial('含时扭转场', '-y*cos(t)', 'x*cos(t)', 'sin(t)+z'),
]
// Inverse-square fields span many orders of magnitude near their poles.
for (const scene of volumePresets)
  if (scene.name === '三维点源' || scene.name === '三维电偶极子') scene.settings.style.colorScale = 'log'
const bowl = preset('抛物势与等势线', '-y', 'x', '', 'unit')
bowl.draft.kind = 'potential'
bowl.settings.analysis.source = 'potential'
const vortex = preset('极坐标旋涡', '0', 'r')
vortex.draft.coordinates = 'polar'
vortex.settings.style.invalid = true
const particles = preset('粒子轨迹与冻结流线', '1', 't')
particles.settings.time = 1.8
particles.settings.analysis.particles = [{ point: [0, 0], time: 0, duration: 2 }]
particles.settings.flow.seeds = [{ x: 0, y: 0, time: 0 }]
export const calculusPresets = [bowl, vortex, particles]
const tube = spatial('柱坐标螺旋涡管', '0', 'r', '0.65')
tube.draft.coordinates = 'cylindrical'
const source = spatial('球坐标径向点源', '1/r^2', '0', '0')
source.draft.coordinates = 'spherical'
source.settings.style = {
  ...source.settings.style,
  mode: 'unit',
  color: 'viridis',
  colorScale: 'log',
  invalid: true,
}
export const chartPresets = [tube, source]
const waves = [
  preset('行波涡旋', 'sin(pi*(x-0.6*t))*cos(pi*y)', '-cos(pi*(x-0.6*t))*sin(pi*y)'),
  preset('呼吸源汇', 'cos(t)*x-0.5*y', 'cos(t)*y+0.5*x'),
]
export const presetGroups = [
  { label: '2D 经典', items: planePresets },
  { label: '二维时变场', items: waves },
  { label: '3D 空间', items: [...volumePresets, ...chartPresets] },
  { label: '微积分与物理', items: calculusPresets },
]
export const presets = [...planePresets, ...volumePresets, ...calculusPresets, ...chartPresets, ...waves]
