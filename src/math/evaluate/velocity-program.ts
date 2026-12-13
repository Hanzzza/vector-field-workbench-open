import type { Axes, Environment, Program } from '../../contracts'
import { bindPrograms } from './bytecode'
import { bindDual } from './dual'

// Both entry points use the same registers. The sampling adapter needs
// a success bit. The standalone numerical API also returns the potential
// (or the first component) and reports faults as NaN.
export function velocityProgram(programs: Axes<Program>, environment?: Environment, angles?: Float64Array) {
  const potential = environment?.model?.potential,
    n = programs.length
  const tape = bindPrograms(potential ? [potential] : programs, environment, angles)
  const { values, outputs, setEnvironment } = tape
  const dual = potential ? bindDual(tape, n, false) : undefined
  function write(out: Float64Array, seam?: 1 | 2) {
    if (out.length < n) return false
    if (dual) {
      if ((seam ? dual.runAtSeam(values[0], values[1], values[2], seam) : dual.executePoint()) !== -1)
        return false
      const base = outputs[0] * n
      out[0] = dual.g[base]
      out[1] = dual.g[base + 1]
      if (out.length > 2) out[2] = n === 3 ? dual.g[base + 2] : 0
    } else {
      tape.executePoint()
      out[0] = values[outputs[0]]
      out[1] = values[outputs[1]]
      if (out.length > 2) out[2] = n === 3 ? values[outputs[2]] : 0
      if (!Number.isFinite(out[1]) || (n === 3 && !Number.isFinite(out[2]))) return false
    }
    return Number.isFinite(values[outputs[0]])
  }
  function into(x: number, y: number, z: number, out: Float64Array, seam?: 1 | 2) {
    values[0] = x
    values[1] = y
    values[2] = z
    return write(out, seam)
  }
  function run(x: number, y: number, z: number, out: Float64Array, seam?: 1 | 2) {
    return into(x, y, z, out, seam) ? values[outputs[0]] : NaN
  }
  return Object.assign(run, { setEnvironment, into })
}
