// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import type { FlowConfig, FlowLine, GridAxis, PlaneAxes, Program, SampleRequest, XY } from '../contracts'
import { referenceUnit, spacing } from './density'
import { integrate, type VectorAt } from './streamline'

type Phase = { slope: number; shift: number; fn: string }
type Term = { a: number; b: number; c: number; x?: Phase; y?: Phase }
function scalar(c: number): Term {
  return { a: 0, b: 0, c }
}

// Prove the period from the instruction tree, not from coincidences on
// a grid. Only separable products of two affine harmonics qualify. Extra
// spatial terms, divisions by variables, definitions, coordinate changes
// and nonmatching phases all take the general streamline path.
function product(code: Program, request: SampleRequest) {
  const stack: Term[] = []
  const factor = (q: Term) => !q.x && !q.y && !q.a && !q.b
  const scale = (q: Term, k: number) => ({ ...q, a: q.a * k, b: q.b * k, c: q.c * k })
  for (const op of code) {
    switch (op.op) {
      case 'literal':
        stack.push(scalar(op.value))
        break
      case 'symbol':
        stack.push(
          scalar(
            op.name === 't'
              ? (request.environment?.time ?? 0)
              : (request.environment?.values[op.name] ?? NaN),
          ),
        )
        break
      case 'axis':
        if (op.axis > 1) return
        stack.push({ a: +(op.axis === 0), b: +(op.axis === 1), c: 0 })
        break
      case 'negate':
        stack.push(scale(stack.pop()!, -1))
        break
      case 'call': {
        const v = stack.pop()!
        if ((op.name !== 'sin' && op.name !== 'cos') || v.x || v.y || !!v.a === !!v.b) return
        const q = scalar(1)
        q[v.a ? 'x' : 'y'] = { slope: v.a || v.b, shift: v.c, fn: op.name }
        stack.push(q)
        break
      }
      case '+':
      case '-': {
        const v = stack.pop()!,
          u = stack.pop()!,
          k = op.op === '+' ? 1 : -1
        if (u.x || u.y || v.x || v.y) return
        stack.push({ a: u.a + k * v.a, b: u.b + k * v.b, c: u.c + k * v.c })
        break
      }
      case '*':
      case '/': {
        const v = stack.pop()!,
          u = stack.pop()!
        if (factor(v)) stack.push(scale(u, op.op === '*' ? v.c : 1 / v.c))
        else if (op.op === '/') return
        else if (factor(u)) stack.push(scale(v, u.c))
        else if (!u.a && !u.b && !v.a && !v.b && !(u.x && v.x) && !(u.y && v.y))
          stack.push({ ...scalar(u.c * v.c), x: u.x || v.x, y: u.y || v.y })
        else return
        break
      }
      default:
        return
    }
  }
  const q = stack[0]
  if (q.x && q.y && Number.isFinite(q.c) && q.c) return { x: q.x, y: q.y, c: q.c }
}

function matched(p: Phase, q: Phase) {
  return p.fn !== q.fn && p.slope === q.slope && p.shift === q.shift && Number.isFinite(p.shift)
}
function cell(edge: Phase, bounds: GridAxis) {
  const size = Math.PI / Math.abs(edge.slope)
  const origin = ((edge.fn === 'sin' ? 0 : Math.PI / 2) - edge.shift) / edge.slope
  const center = (bounds.min + bounds.max) / 2
  // Translate by whole periods only. A one-cell shift reverses the arrows.
  const x = origin + 2 * size * Math.round(((center - origin) / size - 1) / 2)
  return { size, x, count: (bounds.max - bounds.min) / size }
}
function harmonicPair(request: SampleRequest) {
  const env = request.environment
  const model = env?.model
  if (
    env?.definitions.length ||
    model?.potential ||
    model?.polar ||
    (model?.coordinates && model.coordinates !== 'cartesian')
  )
    return
  const p = product(request.programs[0], request),
    q = product(request.programs[1], request)
  if (!p || !q || !matched(p.x, q.x) || !matched(p.y, q.y)) return
  return { p, q }
}

// A literal zero vertical component and cancelling diagonal derivatives
// prove a stack of identical, divergence-free cells. Never assume this from
// samples alone: even a tiny vertical drift makes these open spatial curves.
export function vortexLattice(request: SampleRequest) {
  const { axes, programs } = request
  const r = programs[2]
  if (axes.length !== 3 || r?.length !== 1 || r[0].op !== 'literal' || r[0].value !== 0) return
  const pair = harmonicPair(request)
  if (!pair) return
  const { p, q } = pair
  const dx = p.c * p.x.slope * (p.x.fn === 'sin' ? 1 : -1)
  const dy = q.c * q.y.slope * (q.y.fn === 'sin' ? 1 : -1)
  if (!Number.isFinite(dx) || !dx || dx !== -dy) return
  const x = cell(p.x, axes[0]),
    y = cell(q.y, axes[1])
  if (![x, y].every((a) => a.count >= 1 && a.count <= 32 && Math.abs(a.x / a.size) < 1e7)) return
  return [x, y] as const
}

export function periodicCells(request: SampleRequest) {
  const { axes, flow } = request
  if (flow?.mode !== 'densityB' || axes.length !== 2) return
  const pair = harmonicPair(request)
  if (!pair) return
  const { p, q } = pair
  const focus = request.visibleAxes ?? axes
  const a = cell(p.x, focus[0]),
    b = cell(q.y, focus[1])
  const unit = referenceUnit(axes, flow)
  // Do not alias subpixel or under-resolved patterns into spurious motion.
  if (
    !(
      a.count >= 4 &&
      b.count >= 4 &&
      a.count * b.count >= 80 &&
      Math.min(a.size, b.size) / unit >= 3 &&
      Math.max(a.size, b.size) / unit < 126 &&
      Number.isFinite(a.x + b.x) &&
      Math.max(Math.abs(a.x / a.size), Math.abs(b.x / b.size)) < 1e7
    )
  )
    return
  return { x: a.x, y: b.x, w: a.size, h: b.size, cells: Math.round(a.count * b.count) }
}

export type PeriodicCells = NonNullable<ReturnType<typeof periodicCells>>

// Trace four distinct, oriented vortex families on the fundamental
// rectangle. Each path must actually close inside its own cell. Never
// seal a numerical gap or make up a velocity at a saddle.
export function periodicLines(axes: PlaneAxes, at: VectorAt, c: FlowConfig, M: number, cell: PeriodicCells) {
  const { x, y, w, h } = cell
  const pixels = Math.min(w, h) / referenceUnit(axes, c)
  const lines: FlowLine[] = []
  // At thumbnail scale the spacing of the full-size vector view would
  // leave one isolated outline. Resolve the nested circulation, not only
  // the streamline nearest the separatrix. Thin cells get fewer tracks.
  const pitch = spacing(0.8 * M, M, c)
  const layers = Math.max(1, Math.min(12, Math.round(pixels / Math.max(4, 1.75 * Math.sqrt(pitch)))))
  for (let i = 0; i < 2; i++)
    for (let j = 0; j < 2; j++) {
      const u = x + i * w,
        v = y + j * h
      const box: PlaneAxes = [
        { min: u, max: u + w, count: 5 },
        { min: v, max: v + h, count: 5 },
      ]
      for (let k = 0; k < layers; k++) {
        // Denser near the fast-moving boundary. Do not seed the stagnation point.
        const gap =
          layers === 1
            ? Math.max(0.12, Math.min(0.21, 1.75 / pixels))
            : ((0.46 / layers) * Math.pow(k + 0.52, 1.08)) / Math.pow(layers, 0.08)
        const anchor: XY = [u + gap * w, v + h / 2]
        const path = integrate(at, box, anchor, { relativeTolerance: 4e-7, budget: 768 })
        if (!path.closed || path.points.length < 8 || path.points.at(-1) !== anchor) return
        lines.push({ ...path, anchor })
      }
    }
  return {
    lines,
    tile: { x, y, width: 2 * w, height: 2 * h, instances: cell.cells * layers },
    attempts: lines.length,
    capped: false,
  }
}
