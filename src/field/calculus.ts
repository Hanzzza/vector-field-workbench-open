import type { Axes, Coordinates, Environment, PointError, Program } from '../contracts'
import { bindPrograms } from '../math/evaluate/bytecode'
import { bindDual } from '../math/evaluate/dual'
import { chartPosition, chartBasis, applyBasis } from './coordinates'

export interface FieldValue {
  values: number[]
  faults: (PointError | undefined)[]
  potential?: number
}
export type Differential =
  | { div: number; curl: number | number[]; jacobian: number[][] }
  | { error: PointError }

const tolerance = 32 * Number.EPSILON
const zeroSpan = { start: 0, end: 0 }
const enum Issue {
  None,
  Expression,
  Origin,
  Axis,
  Seam,
  Overflow,
}
type Dual = ReturnType<typeof bindDual>

// Reusable numerical outputs belong to this evaluator. Only value() and
// differential() copy them into immutable-facing results for callers like probes.
export function fieldEvaluator(programs: Axes<Program>, env?: Environment) {
  const model = env?.model,
    n = programs.length,
    nn = n * n,
    potential = model?.potential
  const chart = model?.coordinates ?? (model?.polar ? 'polar' : 'cartesian')
  const spherical = chart === 'spherical',
    curved = chart !== 'cartesian'
  const angles = curved ? new Float64Array(6) : undefined
  const tape = bindPrograms(potential ? [potential] : programs, env, angles)
  const { outputs, values } = tape
  const vector = new Float64Array(3),
    jac = new Float64Array(nn),
    curl = new Float64Array(3)
  const q = new Float64Array(3),
    B = new Float64Array(9),
    metric = new Float64Array([1, 1, 1])
  const local = new Float64Array(3),
    temp = new Float64Array(nn),
    errors = new Float64Array(nn)
  let first: Dual | undefined, second: Dual | undefined, used: Dual | undefined
  let issue: Issue = Issue.None,
    failed = -1
  const result = { vector, jac, curl, div: 0, potential: NaN }
  function fault(component = failed): PointError {
    if (issue === Issue.Expression) return { ...(used ?? tape).fault(component), component }
    if (issue === Issue.Seam) return { reason: 'nondifferentiable', component: 0, span: zeroSpan }
    if (issue === Issue.Overflow) return { reason: 'nonfinite', component: -1, span: zeroSpan }
    return {
      reason: 'coordinate-singularity',
      component: -1,
      span: zeroSpan,
      ...(n === 3 ? { singularity: issue === Issue.Axis ? 'axis' : 'origin' } : {}),
    }
  }
  function evaluateInto(differentiate: boolean) {
    const x = values[0],
      y = values[1],
      z = values[2]
    issue = Issue.None
    failed = -1
    const checkSeam = curved && x < 0 && y === 0
    if (curved) {
      if (!chartPosition(spherical, x, y, z, q)) {
        issue = x === 0 && y === 0 ? (z === 0 ? Issue.Origin : Issue.Axis) : Issue.Overflow
        vector.fill(NaN)
        return false
      }
      metric[1] = q[0]
      const rho = chartBasis(spherical, x, y, z, q[0], B, angles!)
      if (spherical) metric[2] = rho
      values[0] = q[0]
      values[1] = q[1]
      values[2] = q[2]
    }
    const dual = (used =
      differentiate && potential
        ? (second ??= bindDual(tape, n, true))
        : differentiate || potential
          ? (first ??= bindDual(tape, n, false, !potential))
          : undefined)
    if (dual) {
      failed = checkSeam ? dual.runAtSeam(q[0], q[1], q[2], spherical ? 2 : 1) : dual.executePoint()
      if (failed !== -1) {
        issue = failed === -2 ? Issue.Seam : Issue.Expression
        vector.fill(NaN)
        return false
      }
    } else tape.executePoint()
    const v = curved ? local : vector
    if (potential) {
      result.potential = values[outputs[0]]
      for (let i = 0; i < n; i++) v[i] = dual!.g[outputs[0] * n + i] / metric[i]
    } else {
      for (let i = 0; i < n; i++) {
        v[i] = values[outputs[i]]
        if (!Number.isFinite(v[i]) && failed === -1) failed = i
      }
      if (failed >= 0) issue = Issue.Expression
    }
    if (curved) {
      applyBasis(B, v[0], v[1], v[2], vector)
      if (
        failed === -1 &&
        (!Number.isFinite(vector[0]) || !Number.isFinite(vector[1]) || !Number.isFinite(vector[2]))
      ) {
        issue = Issue.Overflow
        vector.fill(NaN)
        return false
      }
    }
    return failed === -1
  }
  function readValue(): FieldValue {
    const copy = n === 2 ? [vector[0], vector[1]] : [vector[0], vector[1], vector[2]]
    if (issue === Issue.None)
      return potential
        ? { values: copy, faults: [], potential: result.potential }
        : { values: copy, faults: n === 2 ? [undefined, undefined] : [undefined, undefined, undefined] }
    if (!potential && issue === Issue.Expression) {
      const faults = programs.map((_, i) => (Number.isFinite(values[outputs[i]]) ? undefined : fault(i)))
      return { values: copy, faults }
    }
    return { values: copy, faults: Array(n).fill(fault()) }
  }
  function valueInto(x: number, y: number, z: number) {
    values[0] = x
    values[1] = y
    values[2] = z
    return evaluateInto(false)
  }
  function value(p: Coordinates): FieldValue {
    valueInto(p[0], p[1], p[2] ?? 0)
    return readValue()
  }
  function addBasisTerm(j: number, value: number) {
    jac[j] += value
    errors[j] += Math.abs(value)
  }
  // Pair just the two terms coupled by a changing local basis. A residual
  // smaller than their own roundoff must not be amplified by 1/rho. Keep
  // independent small contributions out of that cancellation budget.
  function combine(a: number, b: number) {
    const d = a + b
    return Number.isFinite(d) && Math.abs(d) <= tolerance * Math.abs(a) + tolerance * Math.abs(b) ? 0 : d
  }
  function localHessian() {
    // Orthogonal chart Hessian in physical units. Use the same expression for
    // each pair of mixed derivatives, before transforming B H B^T.
    const r = metric[1]
    jac[n] = jac[1] = combine(jac[1], -local[1]) / r
    jac[n + 1] = combine(jac[n + 1] / r, local[0]) / r
    if (spherical) {
      const rho = metric[2],
        sin = -B[7],
        cos = B[6]
      jac[6] = jac[2] = combine(jac[2], -sin * local[2]) / rho
      jac[7] = jac[5] = combine(jac[5] / r, -cos * local[2]) / rho
      const horizontal = combine(sin * local[0], cos * local[1])
      jac[8] = combine(jac[8] / rho, horizontal) / rho
    } else if (n === 3) {
      jac[7] = jac[5] = jac[5] / r
    }
    for (let j = 0; j < nn; j++) errors[j] = Math.abs(jac[j])
  }
  function localJacobian() {
    if (potential) return localHessian()
    // Convert chart derivatives to physical lengths. Propagate the absolute
    // contributions through exactly the same scale and moving-basis terms.
    addBasisTerm(1, -local[1])
    addBasisTerm(n + 1, local[0])
    if (spherical) {
      const sin = -B[7],
        cos = B[6]
      addBasisTerm(2, -sin * local[2])
      addBasisTerm(5, -cos * local[2])
      addBasisTerm(8, sin * local[0])
      addBasisTerm(8, cos * local[1])
    }
    for (let i = 0; i < n; i++)
      for (let k = 1; k < n; k++) {
        jac[i * n + k] /= metric[k]
        errors[i * n + k] /= metric[k]
      }
  }
  function toWorld() {
    // The trace is invariant under the proper orthogonal B. In 2D curl
    // is a pseudoscalar. In 3D it transforms as B curl. Contracting *before*
    // B J B^T avoids burying a weak curl under an unrelated strong dilation.
    if (n === 3) {
      const x = curl[0],
        y = curl[1],
        z = curl[2]
      for (let i = 0; i < 3; i++) {
        const a = B[i * 3] * x,
          b = B[i * 3 + 1] * y,
          c = B[i * 3 + 2] * z
        const d = a + b + c
        curl[i] =
          Math.abs(d) <= tolerance * Math.abs(a) + tolerance * Math.abs(b) + tolerance * Math.abs(c) ? 0 : d
      }
    }
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        let sum = 0
        for (let k = 0; k < n; k++) sum += B[i * 3 + k] * jac[k * n + j]
        temp[i * n + j] = sum
      }
    for (let i = 0; i < n; i++)
      for (let j = potential ? i : 0; j < n; j++) {
        let sum = 0
        for (let k = 0; k < n; k++) sum += temp[i * n + k] * B[j * 3 + k]
        jac[i * n + j] = sum
        if (potential) jac[j * n + i] = sum
        if (!Number.isFinite(sum)) return false
      }
    return true
  }
  function difference(i: number, k: number) {
    const a = i * n + k,
      b = k * n + i,
      d = jac[a] - jac[b]
    return Math.abs(d) <= errors[a] + errors[b] ? 0 : d
  }
  function differentialInto(x: number, y: number, z: number) {
    values[0] = x
    values[1] = y
    values[2] = z
    return differentiate()
  }
  function differentiate() {
    if (!evaluateInto(true)) return false
    const dual = used!
    for (let i = 0; i < n; i++)
      for (let k = 0; k < n; k++) {
        const j = i * n + k,
          offset = n * outputs[i] + k
        jac[j] = potential ? dual.h[nn * outputs[0] + j] : dual.g[offset]
        errors[j] = potential ? Math.abs(jac[j]) : dual.weight[offset]
      }
    if (curved) localJacobian()
    let jMax = 0
    for (let j = 0; j < nn; j++) {
      jMax = Math.max(jMax, Math.abs(jac[j]))
      errors[j] = tolerance * (Number.isFinite(errors[j]) ? errors[j] : Math.abs(jac[j]))
    }
    if (!Number.isFinite(jMax)) {
      issue = Issue.Overflow
      return false
    }
    let trace = 0,
      budget = 0
    for (let i = 0; i < nn; i += n + 1) {
      trace += jac[i]
      budget += errors[i]
    }
    if (!Number.isFinite(trace) && jMax > 0) {
      trace = 0
      for (let i = 0; i < nn; i += n + 1) trace += jac[i] / jMax
      trace *= jMax
    }
    result.div = Math.abs(trace) <= budget ? 0 : trace
    if (n === 2) curl[0] = difference(1, 0)
    else {
      curl[0] = difference(2, 1)
      curl[1] = difference(0, 2)
      curl[2] = difference(1, 0)
    }
    if (
      (curved && !toWorld()) ||
      !Number.isFinite(result.div) ||
      !Number.isFinite(curl[0]) ||
      !Number.isFinite(curl[1]) ||
      !Number.isFinite(curl[2])
    ) {
      issue = Issue.Overflow
      return false
    }
    return true
  }
  function differential(p: Coordinates): Differential {
    if (!differentialInto(p[0], p[1], p[2] ?? 0)) return { error: fault() }
    return {
      div: result.div,
      curl: n === 2 ? curl[0] : [curl[0], curl[1], curl[2]],
      jacobian:
        n === 2
          ? [
              [jac[0], jac[1]],
              [jac[2], jac[3]],
            ]
          : [
              [jac[0], jac[1], jac[2]],
              [jac[3], jac[4], jac[5]],
              [jac[6], jac[7], jac[8]],
            ],
    }
  }
  return {
    value,
    differential,
    readValue,
    differentialInto,
    result,
    setEnvironment: tape.setEnvironment,
    valueInto,
  }
}
