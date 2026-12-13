// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import type { Axes, Environment, MeasurePath, Program, XY } from '../contracts'
import { inputDialect } from '../math/language/dialect'
import { parse } from '../math/language/parse'
import { compile } from '../math/evaluate/program'
import { fieldEvaluator } from './calculus'
import { exactVelocity } from './velocity'

type Sample = [x: number, y: number, dx: number, dy: number]
type Path = (u: number) => Sample | undefined
export type MeasureFault = 'x' | 'y' | 'range' | 'path' | 'field' | 'resolution'
export type Measurement = {
  points: XY[]
  closed: boolean
  result:
    | {
        length: number
        circulation: number
        flux: number
        error: number
        samples: number
      }
    | { fault: MeasureFault; at?: number }
}

// Local s shadows any free parameter of the same name. Use an AD coordinate
// slot, never substitute characters in the expression (sin, sqrt, ...).
function coordinate(text: string, env?: Environment): Program | undefined {
  if (!text.trim() || text.length > 384) return
  const allowed = new Set(['s', 't', ...Object.keys(env?.values ?? {})])
  const term = parse({ text, dialect: inputDialect(text) }, { known: allowed })
  if (!term.ok) return
  const code = compile(term.node)
  if (code.some((i) => i.op === 'axis' || (i.op === 'symbol' && !allowed.has(i.name)))) return
  return code.map((i) => (i.op === 'symbol' && i.name === 's' ? { op: 'axis', axis: 0 } : i))
}

function parametrise(curve: MeasurePath, env?: Environment): Path | MeasureFault {
  const { kind, a, b, start, end } = curve
  if (kind === 'custom') {
    const du = end - start
    if (!du || !Number.isFinite(du)) return 'range'
    const x = coordinate(curve.x, env)
    if (!x) return 'x'
    const y = coordinate(curve.y, env)
    if (!y) return 'y'
    const evaluator = fieldEvaluator([x, y], {
      values: env?.values ?? {},
      time: env?.time ?? 0,
      definitions: [],
    })
    const { vector, jac } = evaluator.result
    return (u) => {
      if (!evaluator.differentialInto(u === 1 ? end : start + du * u, 0, 0)) return
      return [vector[0], vector[1], du * jac[0], du * jac[2]]
    }
  }
  const dx = b[0] - a[0],
    dy = b[1] - a[1]
  if (!(Math.hypot(dx, dy) > 0)) return 'range'
  if (kind === 'circle') {
    const tau = 2 * Math.PI
    return (u) => {
      const theta = u === 1 ? 0 : u * tau,
        c = Math.cos(theta),
        s = Math.sin(theta)
      const x = c * dx - s * dy,
        y = s * dx + c * dy
      return [a[0] + x, a[1] + y, -tau * y, tau * x]
    }
  }
  if (kind === 'segment') return (u) => [a[0] + dx * u, a[1] + dy * u, dx, dy]
  if (!dx || !dy) return 'range'
  const x = Math.min(a[0], b[0]),
    y = Math.min(a[1], b[1])
  const w = Math.abs(dx),
    h = Math.abs(dy)
  // The quadrature always splits exactly at the four corners.
  return (u) =>
    u < 0.25
      ? [x + 4 * u * w, y, 4 * w, 0]
      : u < 0.5
        ? [x + w, y + (4 * u - 1) * h, 0, 4 * h]
        : u < 0.75
          ? [x + (3 - 4 * u) * w, y + h, -4 * w, 0]
          : [x, y + (4 - 4 * u) * h, 0, -4 * h]
}

// 7-point Gauss rule embedded in the 15-point Kronrod extension.
// Abscissa, Kronrod weight, Gauss weight. Each nonzero node is reflected.
const gk = [
  [0, 0.20948214108472783, 0.4179591836734694],
  [0.20778495500789848, 0.20443294007529889, 0],
  [0.40584515137739717, 0.1903505780647854, 0.38183005050511894],
  [0.5860872354676911, 0.1690047266392679, 0],
  [0.7415311855993945, 0.14065325971552592, 0.27970539148927664],
  [0.8648644233597691, 0.10479001032225018, 0],
  [0.9491079123427585, 0.06309209262997855, 0.1294849661688697],
  [0.9914553711208126, 0.022935322010529225, 0],
] as const

export function measurePath(curve: MeasurePath, programs: Axes<Program>, env?: Environment): Measurement {
  let path: ReturnType<typeof parametrise>
  try {
    path = parametrise(curve, env)
  } catch {
    path = 'path'
  }
  if (typeof path !== 'function') return { points: [], closed: false, result: { fault: path } }
  const trace = path
  const sample = exactVelocity(programs, env)
  const v = new Float64Array(3)
  const points: XY[] = []
  let count = 0,
    length = 0,
    circ = 0,
    flux = 0,
    totalC = 0,
    totalF = 0,
    error = 0
  const sign = curve.reverse ? -1 : 1
  function fault(reason: MeasureFault, u: number) {
    const s = curve.reverse ? 1 - u : u
    return { fault: reason, at: curve.kind === 'custom' ? curve.start + (curve.end - curve.start) * s : u }
  }
  // Include endpoints, corners and regularly spaced interior probes. An
  // isolated zero denominator on a contour is not a principal-value request.
  let issue: ReturnType<typeof fault> | undefined
  const steps = curve.kind === 'custom' ? 384 : curve.kind === 'circle' ? 192 : 64
  for (let i = 0; i <= steps; i++) {
    const u = i / steps,
      p = trace(curve.reverse ? 1 - u : u)
    if (!p || !p.every(Number.isFinite)) return { points: [], closed: false, result: fault('path', u) }
    points.push([p[0], p[1]])
    if (!issue && !sample(p[0], p[1], 0, v)) issue = fault('field', u)
  }
  const first = points[0],
    last = points.at(-1)!
  const closed =
    curve.kind === 'circle' ||
    curve.kind === 'box' ||
    (curve.kind === 'custom' &&
      Math.hypot(first[0] - last[0], first[1] - last[1]) <=
        1e-10 * Math.max(...points.map(([x, y]) => Math.hypot(x - first[0], y - first[1]))))
  if (issue) return { points, closed, result: issue }

  function panel(lo: number, hi: number, level: number): typeof issue {
    const center = (lo + hi) * 0.5,
      h = (hi - lo) * 0.5
    let c = 0,
      f = 0,
      l = 0,
      gc = 0,
      gf = 0,
      gl = 0,
      ac = 0,
      af = 0
    for (const [node, w, g] of gk) {
      for (let side = node ? -1 : 1; side <= 1; side += 2) {
        const u = center + side * node * h
        if (++count > 12288) return fault('resolution', u)
        const p = trace(curve.reverse ? 1 - u : u)
        if (!p || !p.every(Number.isFinite)) return fault('path', u)
        const [x, y, dx, dy] = p
        if (!sample(x, y, 0, v)) return fault('field', u)
        const u0 = v[0] * dx,
          u1 = v[1] * dy,
          v0 = v[0] * dy,
          v1 = v[1] * dx
        const t = u0 + u1,
          n = v0 - v1,
          ds = Math.hypot(dx, dy)
        c += w * t
        f += w * n
        l += w * ds
        gc += g * t
        gf += g * n
        gl += g * ds
        ac += w * (Math.abs(u0) + Math.abs(u1))
        af += w * (Math.abs(v0) + Math.abs(v1))
      }
    }
    if (![c, f, l, gc, gf, gl, ac, af].every(Number.isFinite)) return fault('field', center)
    const dc = Math.abs(c - gc),
      df = Math.abs(f - gf),
      dl = Math.abs(l - gl)
    if (dc > 1e-9 * ac || df > 1e-9 * af || dl > 1e-9 * l) {
      if (level >= 15) return fault('resolution', center)
      return panel(lo, center, level + 1) ?? panel(center, hi, level + 1)
    }
    circ += c * h
    flux += f * h
    length += l * h
    totalC += ac * h
    totalF += af * h
    error += (dc + df) * h
  }
  const panels = curve.kind === 'custom' ? 24 : 12
  for (let i = 0; i < panels; i++) {
    const problem = panel(i / panels, (i + 1) / panels, 0)
    if (problem) return { points, closed, result: problem }
  }
  if (!length || ![length, circ, flux, totalC, totalF, error].every(Number.isFinite))
    return { points, closed, result: { fault: 'range' } }
  // Catch a highly oscillatory path that the displayed polyline would
  // otherwise misrepresent. Never present a line through a vertical asymptote.
  let chord = 0
  for (let i = 1; i < points.length; i++)
    chord += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1])
  if (Math.abs(chord - length) > 0.012 * length)
    return { points: [], closed, result: { fault: 'resolution' } }
  const clean = (x: number, scale: number) => (Math.abs(x) <= 48 * Number.EPSILON * scale ? 0 : x * sign)
  return {
    points,
    closed,
    result: {
      circulation: clean(circ, totalC),
      flux: clean(flux, totalF),
      length,
      error,
      samples: count + steps + 1,
    },
  }
}
