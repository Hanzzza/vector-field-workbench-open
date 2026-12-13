import type { PlotStyle } from '../contracts'
import { colorAt } from './scales'

// Both the path and its key use the same stops. Daylight uses absorbent
// inks on white rather than adding pale light to an already bright canvas.
const rgb = (s: string) => [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16))
const night = ['4373bc', '399eda', '27cac8', '30e7b3', '80ed83', 'dfef4c', 'ffdf48'].map(rgb)
const day = ['2848bc', '126adc', '0081af', '008375', '338343', 'aa6600', 'd44a08'].map(rgb)
const spectrum = ['4373bc', '2468ed', '168cfb', '03bbfe', '03e2ee', '50eab1', 'ffae25', 'ffdf48'].map(rgb)
// Particle colour represents local speed, never distance from the eye.
const particles = ['3573e4', '237cf7', '10baff', '13e3e1', '21dfbd', 'ffbb36', 'ffe475', 'fff08a'].map(rgb)
export function particleInk(t: number, theme: PlotStyle['theme']) {
  return theme === 'dark' ? interpolate(particles, t) : lightInk(t, theme)
}
export function spatialInk(t: number, theme: PlotStyle['theme']) {
  return theme === 'dark' ? interpolate(spectrum, t) : lightInk(t, theme)
}
export function lightInk(t: number, theme: PlotStyle['theme'] = 'dark') {
  if (theme === 'paper') return colorAt(t, theme)
  return interpolate(theme === 'dark' ? night : day, t)
}
function interpolate(stops: number[][], t: number) {
  const u = Math.max(0, Math.min(1, t)) * (stops.length - 1),
    i = Math.min(stops.length - 2, Math.floor(u))
  return (
    '#' +
    stops[i]
      .map((v, j) =>
        Math.round(v + (stops[i + 1][j] - v) * (u - i))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}
