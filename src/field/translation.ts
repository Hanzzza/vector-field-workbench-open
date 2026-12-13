import type { SampleRequest } from '../contracts'

// Only transport a template when every x and t occurs in the same x ± c*t
// subtree. In that case F(x,y,t) = F(x - c*(t-t0),y,t0) exactly.
export function translation(req: SampleRequest) {
  const env = req.environment
  if (
    env?.definitions.length ||
    env?.model?.potential ||
    env?.model?.polar ||
    (env?.model?.coordinates && env.model.coordinates !== 'cartesian')
  )
    return 0
  let speed: number | undefined
  for (const code of req.programs)
    for (let i = 0; i < code.length; i++) {
      const x = code[i]
      if (x.op === 'symbol' && x.name === 't') return 0
      if (x.op !== 'axis' || x.axis !== 0) continue
      const a = code[i + 1],
        t = code[i + 2],
        op = code[i + 4]?.op
      if (
        a?.op !== 'literal' ||
        t?.op !== 'symbol' ||
        t.name !== 't' ||
        code[i + 3]?.op !== '*' ||
        (op !== '+' && op !== '-')
      )
        return 0
      const v = op === '-' ? a.value : -a.value
      if (speed !== undefined && speed !== v) return 0
      speed = v
      i += 4
    }
  return speed ?? 0
}
