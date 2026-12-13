import type { ColorDomain, PlotStyle } from '../contracts'
import { viridis } from './viridis'
export const themes = {
  default: {
    background: '#f9fafb',
    ink: '#20262d',
    axis: '#66717e',
    grid: '#dce1e6',
    arrow: '#314759',
    stream: '#374f6b',
    zero: '#54515e',
    invalid: '#dc2626',
  },
  dark: {
    background: '#0b1016',
    ink: '#e8edf3',
    axis: '#8b98a9',
    grid: '#25303c',
    arrow: '#89d6ee',
    stream: '#88cdea',
    zero: '#d6b2fa',
    invalid: '#f87171',
  },
  paper: {
    background: '#ffffff',
    ink: '#171717',
    axis: '#333333',
    grid: '#d7d7d7',
    arrow: '#203647',
    stream: '#263e69',
    zero: '#101010',
    invalid: '#802519',
  },
}
export { domain } from '../field/magnitude-domain'
export function colorFraction(m: number, d: ColorDomain, scale: PlotStyle['colorScale']) {
  const min = scale === 'log' ? (d.positiveMin ?? 0) : d.min
  if (d.max === min) return m < min ? 0 : m > d.max ? 1 : 0.5
  if (m <= min) return 0
  if (m >= d.max) return 1
  if (scale === 'linear') return (m - min) / (d.max - min)
  if (d.max - min < min) return Math.log1p((m - min) / min) / Math.log1p((d.max - min) / min)
  return (Math.log(m) - Math.log(min)) / (Math.log(d.max) - Math.log(min))
}
// Interpolate in linear-light RGB so luminance stays between adjacent stops.
const lightStops = ['440154', '43377b', '285583', '176d75', '1f7956', '7a7c1c', 'bc6d00'].map((hex) =>
  [0, 2, 4].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }),
)
const daylight = Array.from({ length: 256 }, (_, i) => {
  const position = (i / 255) * (lightStops.length - 1)
  const j = Math.min(lightStops.length - 2, Math.floor(position))
  return (
    '#' +
    lightStops[j]
      .map((v, k) => {
        const linear = v + (lightStops[j + 1][k] - v) * (position - j)
        const srgb = linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055
        return Math.round(srgb * 255)
          .toString(16)
          .padStart(2, '0')
      })
      .join('')
  )
})
export function colorAt(t: number, theme: PlotStyle['theme'] = 'default') {
  const clamped = Math.max(0, Math.min(1, t))
  return theme === 'dark'
    ? viridis[Math.round((0.3 + 0.7 * clamped) * 255)]
    : daylight[Math.round(clamped * 255)]
}
export function hasLengthCap(mode: PlotStyle['mode']) {
  return mode === 'adaptive' || mode === 'true'
}
export function arrowBudget(cell: number, mode: PlotStyle['mode'], scale: number) {
  // Leave rounding headroom when centered endpoints are subtracted in plotting coordinates.
  return cell * (hasLengthCap(mode) ? Math.min(0.85 * (1 - 64 * Number.EPSILON), 0.82 * scale) : 0.82 * scale)
}
function logRatio(m: number, m0: number) {
  return Number.isFinite(m / m0) ? Math.log1p(m / m0) : Math.log(m) - Math.log(m0)
}
export function mappedLength(
  m: number,
  max: number,
  L0: number,
  mode: PlotStyle['mode'],
  m0: number,
  limits = { min: 0, max },
) {
  if (m <= 0 || max === 0) return 0
  if (mode === 'unit') return L0
  if (mode === 'true') return L0 * (m / max)
  const high = limits.max || max
  if (mode === 'log') {
    const denom = logRatio(high, m0)
    const normalized = Math.min(1, denom ? logRatio(m, m0) / denom : m / high)
    return L0 * (0.12 + 0.88 * normalized)
  }
  const f = high === limits.min ? 1 : Math.max(0, Math.min(1, (m - limits.min) / (high - limits.min)))
  return L0 * (0.24 + 0.76 * f)
}
export function rangeEnds(low: number, high: number) {
  let digits = 5
  while (digits < 16 && low !== high && low.toPrecision(digits) === high.toPrecision(digits)) digits++
  return [low, high].map((value) => String(Number(value.toPrecision(digits))))
}
export function rangeLabel(d: ColorDomain) {
  if (d.min === d.max) return '单值 ' + formatNumber(d.max)
  const [low, high] = rangeEnds(d.min, d.max)
  return low + ' … ' + high
}
export function formatNumber(n: number) {
  return String(Number(n.toPrecision(5)))
}
