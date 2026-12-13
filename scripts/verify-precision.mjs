// Supplement the fixed performance suite with an independent high-precision
// reference and chart cases. Run with the archived 0.6.0 source root as argv[2].
import { buildSync } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'

const output = process.env.V8_EVIDENCE ?? '../output/v8-screenshots/verification'
const dir = mkdtempSync(join(tmpdir(), 'vf-precision-'))
const version = (root) => JSON.parse(readFileSync(join(root, 'package.json'))).version
async function engine(root) {
  const name = version(root)
  const dest = join(dir, name + '.mjs')
  buildSync({
    stdin: {
      contents: `
      export { fieldDocument } from './src/scene/defaults'
      export { analyze } from './src/math/binding/document'
      export { compileField, evaluate, workspace } from './src/math/evaluate/program'
      export { fieldEvaluator } from './src/field/calculus'
      export { exactVelocity } from './src/field/velocity'
      export { integrate } from './src/field/streamline'
      export { integrate3 } from './src/field/streamline3'
      export { integratePath, prefix } from './src/field/pathline'
      export { grid } from './src/field/sample'
      export { defaultVolume } from './src/scene/defaults'
    `,
      resolveDir: resolve(root),
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: dest,
  })
  const {
    fieldDocument,
    analyze,
    compileField,
    evaluate,
    workspace,
    fieldEvaluator,
    integrate,
    integrate3,
    integratePath,
    prefix,
    grid,
    defaultVolume,
  } = await import(dest)
  function field(draft) {
    const analysis = analyze(draft)
    assert.deepEqual(analysis.issues, [])
    const { programs, definitions, model } = compileField(analysis)
    const env = { definitions, model, values: {}, time: 1.375 }
    const stack = workspace(programs)
    return { ...fieldEvaluator(programs, env), scalar: (p) => evaluate(programs[0], p, stack).value }
  }
  const scalar = field(fieldDocument('sin(x*y)+cos(x^2-y^2)+sqrt(1+x^4+y^4)', '0'))
  const vec = field(fieldDocument('sin(x*y)+x^3', 'cos(x*y)+y^3'))
  const potential = fieldDocument()
  potential.kind = 'potential'
  potential.potential.text = 'exp(x*y)+sin(x)-cos(y)'
  const jet = field(potential)
  const rows = []
  for (let k = 0; k < 10000; k++) {
    const p = [Math.sin(k * 0.71) * 1.3, Math.cos(k * 0.42) * 1.7]
    const { div, curl } = vec.differential(p)
    const H = jet.differential(p).jacobian
    rows.push([...p, scalar.scalar(p), ...jet.value(p).values, ...H.flat(), div, curl])
  }
  assert.ok(rows.flat().every(Number.isFinite))
  writeFileSync(join(dir, name + '.json'), JSON.stringify(rows))
  const cases = []
  for (const coordinates of ['polar', 'cylindrical', 'spherical']) {
    for (const [u, v] of [
      [1e8, 1e-15],
      [1e-15, 1e8],
    ]) {
      const spherical = coordinates === 'spherical',
        plane = coordinates === 'polar'
      const d = fieldDocument(u + '*r', spherical ? '0' : v + '*r')
      d.coordinates = coordinates
      if (!plane) {
        d.R.text = spherical ? v + '*r*sin(theta)' : '0'
        d.lock = '3d'
      }
      const at = field(d)
      let maxRelDiv = 0,
        maxRelCurl = 0,
        lost = 0
      const n = 512
      for (let k = 0; k < n; k++) {
        const a = k * ((2 * Math.PI) / n)
        const p = [1.41 * Math.cos(a), 1.41 * Math.sin(a)]
        if (!plane) p.push(0.87 * Math.cos(3 * a))
        const result = at.differential(p)
        assert.ok(!result.error)
        const curl = plane ? result.curl : result.curl[2]
        maxRelDiv = Math.max(maxRelDiv, Math.abs(result.div / (u * (spherical ? 3 : 2)) - 1))
        maxRelCurl = Math.max(maxRelCurl, Math.abs(curl / (2 * v) - 1))
        if (curl === 0 || result.div === 0) lost++
      }
      cases.push({ coordinates, u, v, n, maxRelDiv, maxRelCurl, lost })
    }
  }
  const small = fieldDocument()
  small.kind = 'potential'
  small.coordinates = 'spherical'
  small.potential.text = 'phi'
  small.lock = '3d'
  const pole = field(small)
  const horizontal = 1e-20
  const y = pole.value([horizontal, 0, -2]).values[1]
  const spiral = integrate(([x, y]) => [-y - 0.00001 * x, x - 0.00001 * y], grid, [1, 0], { budget: 600 })
  const helix = integrate3(([x, y]) => [-y, x, 0.00001], defaultVolume().axes, [1, 0, 0], 330)
  const rings = []
  for (const radius of [
    2, 1.999999, 1.9, 1, 0.5, 0.1, 0.03, 0.01, 0.003, 0.001, 0.0001, 0.00001, 1e-6, 1e-7, 1e-8, 1e-9,
  ]) {
    let closed = 0,
      maxRelativeDrift = 0,
      vertices = 0
    const starts = 24,
      stops = {}
    for (let k = 0; k < starts; k++) {
      const angle = (k * Math.PI) / 12
      const line = integrate(([x, y]) => [-y, x], grid, [radius * Math.cos(angle), radius * Math.sin(angle)])
      const key = line.stops.join('/')
      stops[key] = (stops[key] ?? 0) + 1
      if (line.closed && line.points.length > 8) closed++
      vertices += line.points.length
      for (const [x, y] of line.points)
        maxRelativeDrift = Math.max(maxRelativeDrift, Math.abs(Math.hypot(x, y) / radius - 1))
    }
    rings.push({ radius, starts, closed, maxRelativeDrift, vertices, stops })
  }
  // Evaluate between solver nodes, at the same physical times on both versions.
  // The time-dependent solid rotation also exercises a non-polynomial path.
  function evaluatePlayback(point, duration, rhs, expected, intervals) {
    const path = integratePath(rhs, grid, { point, duration, time: 0 })
    assert.equal(path.stop, 'duration')
    let maxError = 0,
      peakTime = 0,
      sumSquares = 0
    for (let i = 0; i <= intervals; i++) {
      const t = duration * (i / intervals)
      const [x, y] = prefix(path, t).at(-1)
      const [u, v] = expected(t)
      const error = Math.hypot(x - u, y - v)
      if (error > maxError) {
        maxError = error
        peakTime = t
      }
      sumSquares += error * error
    }
    return {
      duration,
      steps: path.times.length - 1,
      samples: intervals + 1,
      maxError,
      peakTime,
      rms: Math.sqrt(sumSquares / (intervals + 1)),
    }
  }
  const playback = {
    quartic: evaluatePlayback(
      [0, 0],
      1,
      (_, t) => [1, t ** 3],
      (t) => [t, t ** 4 / 4],
      128,
    ),
    vortex: evaluatePlayback(
      [1, 0],
      4.35,
      ([x, y], t) => [-y * (1 + t / 4), x * (1 + t / 4)],
      (t) => [Math.cos(t + (t * t) / 8), Math.sin(t + (t * t) / 8)],
      1024,
    ),
  }
  const extreme = []
  for (const scale of [1e-310, 1e-240, 1e240]) {
    for (const fn of ['ln', 'log10', 'sqrt']) {
      const d = fieldDocument()
      d.kind = 'potential'
      d.potential.text = fn + '(' + scale + '*(x+2*y))'
      const at = field(d)
      const answer = at.differential([1, 0]),
        gradient = at.value([1, 0]).values
      const factor = fn === 'sqrt' ? Math.sqrt(scale) / 2 : fn === 'log10' ? 1 / Math.LN10 : 1
      const second = fn === 'sqrt' ? -factor / 2 : -factor
      const row = { fn, scale, fault: answer.error?.reason ?? null }
      if (!answer.error) {
        row.gradientRelative = Math.max(...gradient.map((v, i) => Math.abs(v / factor / (i + 1) - 1)))
        row.hessianRelative = Math.max(
          ...answer.jacobian.flat().map((v, i) => Math.abs(v / second / [1, 2, 2, 4][i] - 1)),
        )
      }
      extreme.push(row)
    }
  }
  return {
    name,
    cases,
    rings,
    playback,
    extreme,
    nearPole: { horizontal, y, expected: 1 / horizontal, relativeError: Math.abs(y * horizontal - 1) },
    spiral: { closed: spiral.stops.includes('closed'), stops: spiral.stops },
    helix: { closed: helix.stops.includes('closed'), stops: helix.stops },
  }
}
try {
  const before = await engine(process.argv[2])
  const after = await engine('.')
  assert.equal(before.name, '0.6.0')
  assert.equal(after.name, '0.7.0')
  const highPrecision = JSON.parse(
    execFileSync('python3', ['scripts/precision-reference.py', dir, before.name, after.name], {
      encoding: 'utf8',
    }),
  )
  const report = { highPrecision, charts: [before, after] }
  writeFileSync(join(output, 'precision.json'), JSON.stringify(report, null, 2) + '\n')
  for (const c of after.cases) assert.ok(!c.lost && c.maxRelDiv < 5e-15 && c.maxRelCurl < 5e-15)
  for (const ring of after.rings) assert.ok(ring.closed === ring.starts && ring.maxRelativeDrift < 5e-9)
  for (const row of after.extreme)
    assert.ok(!row.fault && row.gradientRelative < 1e-12 && row.hessianRelative < 1e-12)
  assert.ok(after.playback.quartic.maxError < 1e-14)
  assert.ok(after.playback.vortex.maxError < 1e-7)
  assert.ok(after.nearPole.relativeError < 1e-14)
  assert.equal(after.spiral.closed || after.helix.closed, false)
  console.log(JSON.stringify(report, null, 2))
} finally {
  rmSync(dir, { recursive: true })
}
