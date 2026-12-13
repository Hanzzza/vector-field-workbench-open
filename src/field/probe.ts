import type { Axes, Coordinates, Environment, Program, PointError } from '../contracts'
import { fieldEvaluator } from './calculus'
// Reuse the tape and the derivative workspaces while the pointer moves.
export function probeReader(programs: Axes<Program>, environment?: Environment) {
  const at = fieldEvaluator(programs, environment)
  return (point: Coordinates) => {
    const { values, faults, potential } = at.value(point)
    const magnitude = Math.hypot(...values)
    const error: PointError | undefined =
      faults.find(Boolean) ??
      (!Number.isFinite(magnitude)
        ? { reason: 'nonfinite', component: -1, span: { start: 0, end: 0 } }
        : undefined)
    return { values, magnitude, error, potential, differential: error ? { error } : at.differential(point) }
  }
}
export function probe(programs: Axes<Program>, point: Coordinates, environment?: Environment) {
  return probeReader(programs, environment)(point)
}
