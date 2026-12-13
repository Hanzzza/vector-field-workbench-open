import type { Axes, Source } from '../../src/contracts'

export const rotation: Axes<Source> = [
  { text: '-y', dialect: 'text' }, { text: 'x', dialect: 'text' },
]
export const pole: Axes<Source> = [
  { text: '1/(x^2+y^2)', dialect: 'text' }, { text: '0', dialect: 'text' },
]
export const brokenFraction: Source = { text: '\\frac{x}{y', dialect: 'latex' }
export const fixedFraction = '\\frac{x}{y}'
