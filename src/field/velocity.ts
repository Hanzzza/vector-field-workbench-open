import type { Axes, Environment, Program } from '../contracts'
import { chartPosition, chartBasis, applyBasis } from './coordinates'
import { velocityProgram } from '../math/evaluate/velocity-program'

// Write the Cartesian physical velocity into caller-owned memory.
export function exactVelocity(programs: Axes<Program>, env?: Environment) {
  const chart = env?.model?.coordinates ?? (env?.model?.polar ? 'polar' : 'cartesian')
  const angles = chart === 'cartesian' ? undefined : new Float64Array(6)
  const { into: run, setEnvironment } = velocityProgram(programs, env, angles)
  const potential = !!env?.model?.potential
  if (chart === 'cartesian') return Object.assign(run, { setEnvironment })
  const sphere = chart === 'spherical',
    B = new Float64Array(9),
    q = new Float64Array(3)
  function query(x: number, y: number, z: number, out: Float64Array) {
    if (out.length < programs.length || !chartPosition(sphere, x, y, z, q)) return false
    const r = q[0],
      theta = q[1],
      phi = q[2]
    const rho = chartBasis(sphere, x, y, z, r, B, angles!)
    const seam = potential && x < 0 && y === 0 ? (sphere ? 2 : 1) : undefined
    if (!run(r, theta, phi, out, seam)) return false
    const v = potential ? out[1] / r : out[1],
      w = potential && sphere ? out[2] / rho : out[2]
    applyBasis(B, out[0], v, programs.length === 2 ? 0 : w, out)
    return (
      Number.isFinite(out[0]) && Number.isFinite(out[1]) && (programs.length === 2 || Number.isFinite(out[2]))
    )
  }
  return Object.assign(query, { setEnvironment })
}
