import { ui } from '../platform/messages'
export function shortNumber(n: number) {
  if (!Number.isFinite(n)) return ui('无定义')
  // Re-parsing a rounded mantissa can overflow even for Number.MAX_VALUE.
  const rounded = Number(n.toPrecision(5))
  const text = String(rounded)
  if (Number.isFinite(rounded) && text.length <= 8) return text
  const [mantissa, exponent] = n.toExponential(4).split('e')
  const scientific = Number(mantissa) + 'e' + Number(exponent)
  return Number.isFinite(rounded) && text.length <= scientific.length ? text : scientific
}
export function fullProbe(point: readonly number[], values: readonly number[], magnitude: number) {
  return '(' + point.join(', ') + ') → (' + values.join(', ') + ') · |F| = ' + magnitude
}
