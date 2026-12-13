import { Op } from './bytecode'

// Conservative handoff points leave room for squares and cubes in
// derivative coefficients before 1e±308. They never change the primal
// domain. Keep powers at zero, constant 0/1 powers, and invalid variable
// exponents in the ordinary branch, which owns their derivative semantics.
export function needsScaling(op: Op, u: number, w: number, v: number, varyingExponent: number) {
  switch (op) {
    case Op.Cube:
    case Op.Fourth:
      return u !== 0 && Math.abs(u) < 1e-100
    case Op.Power:
      if (u === 0 || (varyingExponent ? u < 0 : w === 0 || w === 1)) return false
      return (
        Math.abs(u) < 1e-80 ||
        Math.abs(u) > 1e80 ||
        Math.abs(w) > 1e80 ||
        Math.abs(v) < 1e-210 ||
        Math.abs(v) > 1e210
      )
    case Op.Atan:
    case Op.Asinh:
    case Op.Acosh:
      return Math.abs(u) > 1e90
    case Op.Tanh:
      return Math.abs(u) > 300
    case Op.Exp:
      return u < -600
    default:
      return false
  }
}

// Extreme compositions can have a representable derivative even when the
// outer derivative is not a binary64 number (e.g. asinh(1e240*x) at x=1).
// Keep a separate binary exponent just for these chain-rule coefficients.
// Normal-sized arguments still follow the inlined rules in dual.ts.
function exponent(x: number) {
  return Math.min(1023, Math.floor(Math.log2(Math.abs(x))))
}

class Factor {
  private m = 0
  private e = 0

  copy(other: Factor) {
    this.m = other.m
    this.e = other.e
    return this
  }

  set(x: number) {
    this.e = x === 0 ? 0 : exponent(x)
    this.m = x / 2 ** this.e
    return this
  }

  mul(x: number) {
    if (x === 0 || this.m === 0) return this.set(0)
    const e = exponent(x)
    this.m *= x / 2 ** e
    this.e += e
    return this
  }

  div(x: number) {
    const e = exponent(x)
    this.m /= x / 2 ** e
    this.e -= e
    return this
  }

  eighthPower() {
    this.m *= this.m
    this.m *= this.m
    this.m *= this.m
    this.e *= 8
    return this
  }

  apply(x: number, y = 1) {
    if (this.m === 0 || x === 0 || y === 0) return 0
    const i = exponent(x),
      j = y === 1 ? 0 : exponent(y)
    const v = this.m * (x / 2 ** i) * (y / 2 ** j)
    const e = this.e + i + j
    // Do only the last rounding at subnormal scale.
    if (e < -1022) return v * 2 ** (e + 1022) * 2 ** -1022
    if (e > 1023) return v * 2 ** (e - 1023) * 2 ** 1023
    return v * 2 ** e
  }
}

// All factors belong to the binding, never to a sampled point. A primal
// domain fault is already terminal before any of these rules can be used.
export function bindScaledRule(
  n: number,
  g: Float64Array,
  h: Float64Array,
  weight: Float64Array,
  active: Uint8Array,
) {
  const value = new Factor(),
    da = new Factor(),
    db = new Factor()
  const daa = new Factor(),
    dab = new Factor(),
    dbb = new Factor()
  const nn = n * n
  return function apply(op: Op, s: number, a: number, b: number, u: number, w: number, v: number) {
    const variable = op === Op.Power && active[b] !== 0
    switch (op) {
      case Op.Cube:
        da.set(3).mul(u).mul(u)
        daa.set(6).mul(u)
        break
      case Op.Fourth:
        da.set(4).mul(u).mul(u).mul(u)
        daa.set(12).mul(u).mul(u)
        break
      case Op.Power:
        // u^w may have underflowed. Split w by an exact power of two
        // before forming a coefficient, preserving the signed integer case.
        if (Math.abs(v) >= 2 ** -1022) value.set(v)
        else {
          value.set(Math.abs(u) ** (w / 8)).eighthPower()
          if (u < 0 && w % 2 !== 0) value.mul(-1)
        }
        da.copy(value).mul(w).div(u)
        daa
          .copy(da)
          .mul(w - 1)
          .div(u)
        if (variable) {
          const log = Math.log(u)
          db.copy(value).mul(log)
          dbb.copy(db).mul(log)
          dab
            .copy(value)
            .mul(1 + w * log)
            .div(u)
        }
        break
      case Op.Exp:
        da.set(Math.exp(u / 8)).eighthPower()
        daa.copy(da)
        break
      case Op.Tanh:
        // For |u| > 300, 1 + exp(-2|u|) rounds to one.
        da.set(Math.exp(-Math.abs(u) / 4))
          .eighthPower()
          .mul(4)
        daa.copy(da).mul(-2 * v)
        break
      case Op.Atan:
        // Here |u| > 1e90. Adding or subtracting 1 from u² has no
        // representable effect. Never form the square itself.
        da.set(1).div(u).div(u)
        daa.copy(da).mul(-2).div(u)
        break
      case Op.Asinh:
      case Op.Acosh:
        da.set(1).div(Math.abs(u))
        daa.copy(da).mul(-1).div(u)
        break
      default:
        throw Error('不支持的尺度变换')
    }
    const ga = a * n,
      gb = b * n,
      gs = s * n
    for (let i = 0; i < n; i++) {
      const d = da.apply(g[ga + i]) + (variable ? db.apply(g[gb + i]) : 0)
      if (!Number.isFinite(d)) return false
      g[gs + i] = d
      if (weight.length)
        weight[gs + i] =
          Math.abs(da.apply(weight[ga + i])) + (variable ? Math.abs(db.apply(weight[gb + i])) : 0)
    }
    if (h.length) {
      for (let i = 0; i < n; i++)
        for (let j = i; j < n; j++) {
          const ij = i * n + j
          let d = da.apply(h[a * nn + ij]) + daa.apply(g[ga + i], g[ga + j])
          if (variable) {
            d += db.apply(h[b * nn + ij]) + dbb.apply(g[gb + i], g[gb + j])
            d += dab.apply(g[ga + i], g[gb + j]) + dab.apply(g[gb + i], g[ga + j])
          }
          if (!Number.isFinite(d)) return false
          h[s * nn + ij] = h[s * nn + j * n + i] = d
        }
    }
    return true
  }
}
