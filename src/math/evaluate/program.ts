import { bindPrograms, type Tape } from './bytecode'
import type { Axes, Coordinates, Environment, Fault, Instruction, Node, Program } from '../../contracts'
import { functions } from '../language/functions'
import { walk, type Analysis } from '../binding/document'

export function compile(root: Node): Program {
  const instructions: Instruction[] = []
  function names(node: Node) {
    const names = new Set<string>()
    walk(node, (n) => {
      if (n.kind === 'symbol') names.add(n.name)
    })
    return names.size ? [...names] : undefined
  }
  function visit(node: Node) {
    switch (node.kind) {
      case 'constant':
        instructions.push(
          node.name === 'pi' ? { op: 'literal', value: Math.PI, pi: true } : { op: 'literal', value: Math.E },
        )
        break
      case 'number':
        instructions.push({ op: 'literal', value: node.value })
        break
      case 'axis':
        instructions.push({ op: 'axis', axis: node.axis })
        break
      case 'symbol':
        instructions.push({ op: 'symbol', name: node.name })
        break
      case 'negate':
        visit(node.child)
        instructions.push({ op: 'negate' })
        break
      case 'call':
        if (!functions.has(node.name)) throw new Error('未注册的函数。')
        visit(node.child)
        instructions.push({
          op: 'call',
          name: node.name,
          source: node.span,
          references: names(node.child),
        })
        break
      case 'binary': {
        visit(node.left)
        visit(node.right)
        const source = node.op === '/' ? node.right : node
        instructions.push({ op: node.op, source: source.span, references: names(source) })
        break
      }
    }
  }
  visit(root)
  return instructions
}
export function compileField(analysis: Analysis) {
  if (analysis.issues.length || (!analysis.potential && analysis.components.length !== analysis.dimension))
    throw new Error('草稿尚未通过绑定。')
  const potential = analysis.potential ? compile(analysis.potential) : undefined
  const programs = (potential
    ? Array.from({ length: analysis.dimension }, () => potential)
    : analysis.components.map(compile)) as unknown as Axes<Program>
  const definitions = analysis.definitions.map((d) => ({
    name: d.name,
    span: d.span,
    program: compile(d.node),
  }))
  return {
    programs,
    definitions,
    model:
      potential || (analysis.coordinates && analysis.coordinates !== 'cartesian')
        ? { potential, polar: analysis.polar, coordinates: analysis.coordinates }
        : undefined,
  }
}
export type ScalarResult = { value: number } | Fault

// Public one-off scalar evaluation. Grid and trajectory loops own their plans
// directly and never materialize ScalarResult objects at valid points.
// The scalar API can be called repeatedly with the same compiled definitions
// and a mutable frame. Refresh parameters by value (including signed zero).
const scalarPlans = new WeakMap<Program, { plan: Tape; definitions?: Environment['definitions'] }>()
export function evaluate(
  program: Program,
  point: Coordinates,
  _stack?: Float64Array,
  env?: Environment,
): ScalarResult {
  const cached = scalarPlans.get(program)
  let plan: Tape
  if (cached && cached.definitions === env?.definitions) {
    plan = cached.plan
    if (env) plan.setEnvironment(env)
  } else {
    plan = bindPrograms([program], env)
    scalarPlans.set(program, { plan, definitions: env?.definitions })
  }
  plan.run(point[0], point[1], point[2] ?? 0)
  const value = plan.values[plan.outputs[0]]
  return Number.isFinite(value) ? { value } : plan.fault(0)
}
export function workspace(programs: Axes<Program>, env?: Environment) {
  return new Float64Array(
    Math.max(...programs.map((p) => p.length), ...(env?.definitions.map((d) => d.program.length) ?? [])),
  )
}
