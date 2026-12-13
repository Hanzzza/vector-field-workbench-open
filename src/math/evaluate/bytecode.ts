import type { Environment, Fault, Program, Reason } from '../../contracts'
import { functions } from '../language/functions'

// The wire format keeps source spans and names. Only the binder walks it.
// Each numeric instruction writes its own slot, so no operand stack or
// temporary results are needed in the spatial loop.
export enum Op {
  Negate = 1,
  Add,
  Subtract,
  Multiply,
  Divide,
  Power,
  Square,
  Cube,
  Fourth,
  Sin,
  Cos,
  Tan,
  Asin,
  Acos,
  Atan,
  Sinh,
  Cosh,
  Tanh,
  Asinh,
  Acosh,
  Atanh,
  Exp,
  Ln,
  Log,
  Log10,
  Sqrt,
  Abs,
  AngleSin,
  AngleCos,
  AngleTan,
  SinPi,
  CosPi,
  TanPi,
}

// A written pi has symbolic provenance. Reduce the multiplier first, before
// multiplying the small remainder by pi. There is no proximity threshold:
// adjacent binary64 multipliers remain distinct, even at a pole.
export function turnInto(op: Op, values: Float64Array, source: number, out: Float64Array, slot: number) {
  const factor = values[source]
  const halfTurns = Math.round(factor * 2)
  const remainder = Math.PI * (factor - halfTurns * 0.5)
  if (op === Op.TanPi) {
    if (!(halfTurns & 1)) out[slot] = Math.tan(remainder)
    else if (remainder === 0) out[slot] = NaN
    else out[slot] = -1 / Math.tan(remainder)
    return
  }
  const quadrant = ((halfTurns & 3) + (op === Op.CosPi ? 1 : 0)) & 3
  const value = quadrant & 1 ? Math.cos(remainder) : Math.sin(remainder)
  out[slot] = quadrant < 2 ? value : -value
}
const names = [
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'sinh',
  'cosh',
  'tanh',
  'asinh',
  'acosh',
  'atanh',
  'exp',
  'ln',
  'log',
  'log10',
  'sqrt',
  'abs',
]
const codes = new Map<string, Op>(names.map((name, i) => [name, Op.Sin + i]))
const binary = { '+': Op.Add, '-': Op.Subtract, '*': Op.Multiply, '/': Op.Divide, '^': Op.Power }
const enum Phase {
  Input,
  Constant,
  Frame,
  Point,
}

interface SourceMap {
  program: Program
  slots: number[]
  result: number
}

export function bindPrograms(programs: readonly Program[], environment?: Environment, angles?: Float64Array) {
  const lastAngle = !angles ? 0 : environment?.model?.coordinates === 'spherical' ? 2 : 1
  const initial = [0, 0, 0],
    phase = [Phase.Point, Phase.Point, Phase.Point]
  const code: number[] = [0, 0, 0],
    left = [0, 0, 0],
    right = [0, 0, 0]
  const definitions = new Map<string, SourceMap>()
  const constants = new Map<number, number>(),
    symbols = new Map<string, number>()
  const common = new Map<string, number>()
  let pi = -1,
    negativePi = -1
  // Slot of the unrounded multiplier in a direct pi product. Preserve
  // the original argument as lhs, including its domain and overflow checks.
  const turns = new Map<number, number>()
  const functionsByCode: ((x: number) => number)[] = []
  const domains: (((x: number) => boolean) | undefined)[] = []
  const reasons: (Reason | undefined)[] = []
  function emit(op: number, a: number, b: number, kind: Phase, value = 0) {
    const dest = code.length
    code.push(op)
    initial.push(value)
    left.push(a)
    right.push(b)
    phase.push(kind)
    return dest
  }
  function constant(value: number) {
    // Map treats -0 and 0 as one key. Preserve signed zero.
    const known = Object.is(value, -0) ? undefined : constants.get(value)
    if (known !== undefined) return known
    const slot = emit(0, 0, 0, Phase.Constant, value)
    if (!Object.is(value, -0)) constants.set(value, slot)
    return slot
  }
  function inverted(factor: number) {
    if (!code[factor] && phase[factor] === Phase.Constant) return constant(-initial[factor])
    return emit(Op.Negate, factor, factor, phase[factor])
  }
  function bind(program: Program): SourceMap {
    const stack: number[] = [],
      slots: number[] = []
    for (const ins of program) {
      let slot: number | undefined
      if (ins.op === 'literal') {
        if (ins.pi && ins.value === Math.PI) {
          if (pi < 0) {
            pi = emit(0, 0, 0, Phase.Constant, Math.PI)
            turns.set(pi, constant(1))
          }
          slot = pi
        } else slot = constant(ins.value)
      } else if (ins.op === 'axis') slot = ins.axis
      else if (ins.op === 'symbol') {
        slot = definitions.get(ins.name)?.result ?? symbols.get(ins.name)
        if (slot === undefined) {
          slot = emit(0, 0, 0, Phase.Frame)
          symbols.set(ins.name, slot)
        }
      } else {
        const unary = ins.op === 'negate' || ins.op === 'call'
        let b = stack.pop()!
        const a = unary ? b : stack.pop()!
        if (a === undefined || b === undefined) throw Error('操作数不足。')
        let op: Op
        if (ins.op === 'call') {
          const id = codes.get(ins.name),
            fn = functions.get(ins.name)
          if (id === undefined || !fn) throw Error('未注册的函数 ' + ins.name)
          op = id
          // Use the original unit direction for direct functions of a chart
          // angle. Rounding atan2 to π can lose an entire transverse component.
          // The second axis of cylindrical charts is angular, the third is z.
          if (a > 0 && a <= lastAngle) {
            if (op === Op.Sin) op = Op.AngleSin
            else if (op === Op.Cos) op = Op.AngleCos
            else if (op === Op.Tan) op = Op.AngleTan
          }
          const factor = turns.get(a)
          if (factor !== undefined && (op === Op.Sin || op === Op.Cos || op === Op.Tan)) {
            op = op === Op.Sin ? Op.SinPi : op === Op.Cos ? Op.CosPi : Op.TanPi
            b = factor
          }
          functionsByCode[op] = fn.calc
          domains[op] = fn.domain
          reasons[op] = fn.reason
        } else if (ins.op === 'negate') op = Op.Negate
        else {
          op = binary[ins.op]
          if (op === Op.Power && !code[b] && phase[b] === Phase.Constant) {
            if (initial[b] === 2) op = Op.Square
            if (initial[b] === 3) op = Op.Cube
            if (initial[b] === 4) op = Op.Fourth
          }
        }
        // Share exactly identical subtrees only. In particular x/x, x^0 and
        // sqrt(x^2) must still evaluate every operand and its domain checks.
        const key = op + ':' + a + ':' + b
        slot = common.get(key)
        if (slot === undefined) {
          slot = emit(op, a, b, Math.max(phase[a], phase[b]))
          common.set(key, slot)
          if (op === Op.Multiply && (a === pi || b === pi)) turns.set(slot, a === pi ? b : a)
          else if (op === Op.Multiply && (a === negativePi || b === negativePi))
            turns.set(slot, inverted(a === negativePi ? b : a))
          if (
            op === Op.Divide &&
            (a === pi || a === negativePi) &&
            !code[b] &&
            phase[b] === Phase.Constant &&
            Math.abs(initial[b]) === 2
          )
            turns.set(slot, constant((a === pi ? 1 : -1) / initial[b]))
          if (op === Op.Negate) {
            if (a === pi) negativePi = slot
            const multiplier = turns.get(a)
            if (multiplier !== undefined) turns.set(slot, inverted(multiplier))
          }
        }
      }
      slots.push(slot)
      stack.push(slot)
    }
    if (stack.length !== 1) throw Error('无效的标量表达式。')
    return { program, slots, result: stack[0] }
  }
  for (const d of environment?.definitions ?? []) definitions.set(d.name, bind(d.program))
  const sources = programs.map(bind)
  // Stable phase order preserves dependencies. All leaves come first, then
  // constant folds, then one batch per snapshot, then per-position operations.
  const permutation = code.map((_, i) => i)
  const rank = (i: number) => (code[i] ? phase[i] : Phase.Input)
  permutation.sort((a, b) => rank(a) - rank(b))
  const index = new Uint32Array(code.length)
  permutation.forEach((old, i) => {
    index[old] = i
  })
  const ops = Uint8Array.from(permutation, (i) => code[i])
  const lhs = Uint32Array.from(permutation, (i) => index[left[i]])
  const rhs = Uint32Array.from(permutation, (i) => index[right[i]])
  const values = Float64Array.from(permutation, (i) => initial[i])
  const outputs = Uint32Array.from(sources, (s) => index[s.result])
  let first = 0
  while (first < ops.length && !ops[first]) first++
  let frame = first
  while (frame < ops.length && phase[permutation[frame]] === Phase.Constant) frame++
  let spatial = frame
  while (spatial < ops.length && phase[permutation[spatial]] === Phase.Frame) spatial++
  const params = [...symbols.keys()]
  const slots = Uint32Array.from(symbols.values(), (slot) => index[slot])

  function execute(start: number, end: number) {
    for (let i = start; i < end; i++) {
      const op = ops[i],
        a = values[lhs[i]],
        b = values[rhs[i]]
      switch (op) {
        case Op.Add:
          values[i] = a + b
          break
        case Op.Subtract:
          values[i] = a - b
          break
        case Op.Multiply:
          values[i] = a * b
          break
        case Op.Divide:
          values[i] = a / b
          break
        case Op.Negate:
          values[i] = -a
          break
        case Op.Square:
          values[i] = a * a
          break
        case Op.Cube:
          values[i] = a * a * a
          break
        case Op.Fourth:
          values[i] = a * a * (a * a)
          break
        // Invalid slots carry NaN. NaN ** 0 would mask its cause.
        case Op.Power:
          values[i] = Number.isNaN(a) ? NaN : a ** b
          break
        case Op.SinPi:
        case Op.CosPi:
        case Op.TanPi:
          if (Number.isFinite(a)) turnInto(op, values, rhs[i], values, i)
          else values[i] = NaN
          break
        case Op.AngleSin:
          values[i] = angles![2 * lhs[i]]
          break
        case Op.AngleCos:
          values[i] = angles![2 * lhs[i] + 1]
          break
        case Op.AngleTan:
          values[i] = angles![2 * lhs[i]] / angles![2 * lhs[i] + 1]
          break
        // Distinct call sites keep the bound unary functions monomorphic.
        case Op.Sin:
          values[i] = functionsByCode[Op.Sin](a)
          break
        case Op.Cos:
          values[i] = functionsByCode[Op.Cos](a)
          break
        case Op.Tan:
          if (!domains[Op.Tan]!(a)) values[i] = NaN
          else values[i] = functionsByCode[Op.Tan](a)
          break
        case Op.Asin:
          if (!domains[Op.Asin]!(a)) values[i] = NaN
          else values[i] = functionsByCode[Op.Asin](a)
          break
        case Op.Acos:
          if (!domains[Op.Acos]!(a)) values[i] = NaN
          else values[i] = functionsByCode[Op.Acos](a)
          break
        case Op.Atan:
          values[i] = functionsByCode[Op.Atan](a)
          break
        case Op.Sinh:
          values[i] = functionsByCode[Op.Sinh](a)
          break
        case Op.Cosh:
          values[i] = functionsByCode[Op.Cosh](a)
          break
        case Op.Tanh:
          values[i] = functionsByCode[Op.Tanh](a)
          break
        case Op.Asinh:
          values[i] = functionsByCode[Op.Asinh](a)
          break
        case Op.Acosh:
          if (!domains[Op.Acosh]!(a)) values[i] = NaN
          else values[i] = functionsByCode[Op.Acosh](a)
          break
        case Op.Atanh:
          if (!domains[Op.Atanh]!(a)) values[i] = NaN
          else values[i] = functionsByCode[Op.Atanh](a)
          break
        case Op.Exp:
          values[i] = functionsByCode[Op.Exp](a)
          break
        case Op.Ln:
          if (!domains[Op.Ln]!(a)) values[i] = NaN
          else values[i] = functionsByCode[Op.Ln](a)
          break
        case Op.Log:
          if (!domains[Op.Log]!(a)) values[i] = NaN
          else values[i] = functionsByCode[Op.Log](a)
          break
        case Op.Log10:
          if (!domains[Op.Log10]!(a)) values[i] = NaN
          else values[i] = functionsByCode[Op.Log10](a)
          break
        case Op.Sqrt:
          if (!domains[Op.Sqrt]!(a)) values[i] = NaN
          else values[i] = functionsByCode[Op.Sqrt](a)
          break
        case Op.Abs:
          values[i] = functionsByCode[Op.Abs](a)
          break
        default:
          throw Error('无法识别的数值指令')
      }
      if (!Number.isFinite(values[i])) values[i] = NaN
    }
  }
  let initialized = false
  function setEnvironment(env?: Environment) {
    let changed = !initialized
    for (let i = 0; i < slots.length; i++) {
      const name = params[i],
        v = name === 't' ? env?.time : env?.values[name]
      if (typeof v !== 'number' || !Number.isFinite(v)) {
        initialized = false
        throw Error('未绑定有限标量 ' + name)
      }
      const slot = slots[i]
      if (!Object.is(values[slot], v)) changed = true
      values[slot] = v
    }
    if (changed) execute(frame, spatial)
    initialized = true
  }
  execute(first, frame)
  setEnvironment(environment)
  // The first three registers are the spatial input. Both numeric and
  // derivative plans can consume them without passing boxed coordinates.
  function executePoint() {
    execute(spatial, ops.length)
  }
  function run(x: number, y: number, z: number) {
    values[0] = x
    values[1] = y
    values[2] = z
    executePoint()
  }

  // Walk only the failing component in original RPN order. Shared slots may
  // have different source spans in two components, or nest in a definition.
  function fault(component: number, derivativeIssues?: Uint8Array): Fault {
    function explain(source: SourceMap): Fault {
      for (let i = 0; i < source.slots.length; i++) {
        const s = index[source.slots[i]]
        if (Number.isFinite(values[s])) continue
        const ins = source.program[i]
        if (ins.op === 'symbol') {
          const def = definitions.get(ins.name)
          if (def) {
            const cause = explain(def)
            return {
              ...cause,
              definition: cause.definition ?? ins.name,
              trace: [ins.name, ...(cause.trace ?? [])],
            }
          }
        }
        const a = values[lhs[s]],
          b = values[rhs[s]],
          op = ops[s]
        let reason: Reason = 'nonfinite'
        if (derivativeIssues?.[s] === 1) reason = 'nondifferentiable'
        else if ((op === Op.Divide && b === 0) || (op === Op.Power && a === 0 && b < 0))
          reason = 'division-by-zero'
        else if (op === Op.Power && a < 0 && !Number.isInteger(b)) reason = 'power-domain'
        else if (op === Op.TanPi) {
          if (!Number.isInteger(b) && Number.isInteger(b * 2)) reason = 'tangent-pole'
        } else if (op === Op.AngleTan) {
          if (angles![2 * lhs[s] + 1] === 0) reason = 'tangent-pole'
        } else if (op >= Op.Sin && domains[op] && !domains[op]!(a)) reason = reasons[op]!
        const span = 'source' in ins ? ins.source : { start: 0, end: 0 }
        const trace = 'references' in ins ? ins.references?.filter((n) => definitions.has(n)) : undefined
        return trace?.length ? { reason, span, trace } : { reason, span }
      }
      return { reason: 'nonfinite', span: { start: 0, end: 0 } }
    }
    return explain(sources[component])
  }
  return { ops, lhs, rhs, values, outputs, spatial, run, executePoint, setEnvironment, fault, angles }
}
export type Tape = ReturnType<typeof bindPrograms>
