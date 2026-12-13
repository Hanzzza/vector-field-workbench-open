import type { Reason } from '../../contracts'

interface UnaryFunction {
  arity: 1
  calc: (x: number) => number
  domain?: (x: number) => boolean
  reason?: Reason
}
function unary(
  calc: UnaryFunction['calc'],
  domain?: UnaryFunction['domain'],
  reason?: Reason,
): UnaryFunction {
  return { arity: 1, calc, domain, reason }
}
const unit = (x: number) => Math.abs(x) <= 1
// Recognize the representable half-turn exactly. Nearby finite inputs remain valid.
const tangentDomain = (x: number) => Math.abs(x % Math.PI) !== Math.PI / 2
const positive = (x: number) => x > 0
export const functions = new Map<string, UnaryFunction>(
  Object.entries({
    sin: unary(Math.sin),
    cos: unary(Math.cos),
    tan: unary(Math.tan, tangentDomain, 'tangent-pole'),
    asin: unary(Math.asin, unit, 'inverse-trig-domain'),
    acos: unary(Math.acos, unit, 'inverse-trig-domain'),
    atan: unary(Math.atan),
    sinh: unary(Math.sinh),
    cosh: unary(Math.cosh),
    tanh: unary(Math.tanh),
    asinh: unary(Math.asinh),
    acosh: unary(Math.acosh, (x) => x >= 1, 'inverse-hyperbolic-domain'),
    atanh: unary(Math.atanh, (x) => Math.abs(x) < 1, 'inverse-hyperbolic-domain'),
    exp: unary(Math.exp),
    ln: unary(Math.log, positive, 'nonpositive-log'),
    log: unary(Math.log, positive, 'nonpositive-log'),
    log10: unary(Math.log10, positive, 'nonpositive-log'),
    sqrt: unary(Math.sqrt, (x) => x >= 0, 'negative-root'),
    abs: unary(Math.abs),
  }),
)
export const aliases = new Map([
  ['arcsin', 'asin'],
  ['arccos', 'acos'],
  ['arctan', 'atan'],
])
export const reserved = new Set(['x', 'y', 'z', 't', 'e', 'pi', ...functions.keys(), ...aliases.keys()])
export const reasonText: Record<Reason, string> = {
  nondifferentiable: '不可导',
  'coordinate-singularity': '坐标奇点，无定义',
  'power-domain': '负底数的非整数幂超出实数求值域',
  'tangent-pole': '正切极点',
  'division-by-zero': '除零',
  'negative-root': '负数开方',
  'nonpositive-log': '非正数取对数',
  'inverse-trig-domain': '反三角函数越界',
  'inverse-hyperbolic-domain': '反双曲函数越界',
  nonfinite: '溢出或非有限实数',
}
