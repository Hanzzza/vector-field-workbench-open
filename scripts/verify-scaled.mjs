// Run from the app with the archived 0.6.0 source directory as the argument.
// The independent Python reference receives the exact input doubles.
import { buildSync } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'

const folder = process.env.V8_EVIDENCE ?? '../output/v8-screenshots/verification'
const temp = mkdtempSync(join(tmpdir(), 'vf-scaled-'))
const inputs = []
for (const s of [1e-310, 1e-260, 1e-220, 1e-160, 1e-90, 1e90, 1e160, 1e220, 1e260, 1e308])
  for (const power of [0.125, 0.25, 0.5, 0.875, 0.1])
    inputs.push({ fn: 'power', s, power, text: '(' + s + '*x)^y', point: [1, power] })
for (const fn of ['asinh', 'acosh', 'atan']) {
  for (const scale of [1e100, 1e120, 1e160, 1e200, 1e240, 1e300])
    for (const s of fn === 'acosh' ? [scale] : [scale, -scale])
      inputs.push({ fn, s, text: fn + '(' + s + '*(x-2*y))', point: [1, 0] })
}
for (const s of [1e150, 1e200, 1e240, 1e285]) {
  for (const u of [325, -400, 600, 720, 800, 900]) {
    inputs.push({ fn: 'tanh', s, u, text: 'tanh(' + u + '+' + s + '*(x-2*y))', point: [0, 0] })
    inputs.push({
      fn: 'exp',
      s,
      u: -2 * Math.abs(u),
      text: 'exp(' + -2 * Math.abs(u) + '+' + s + '*(x-2*y))',
      point: [0, 0],
    })
  }
}
for (const power of [3, 4])
  for (const c of [1e-105, 1e-150, -1e-180, 1e-210]) {
    for (const s of [1e140, 1e200])
      inputs.push({
        fn: 'integer',
        s,
        c,
        power,
        text: '(' + c + '+' + s + '*(x-2*y))^' + power,
        point: [0, 0],
      })
  }

async function run(root) {
  const version = JSON.parse(readFileSync(join(root, 'package.json'))).version
  const destination = join(temp, version + '.mjs')
  buildSync({
    stdin: {
      contents: `
    export {fieldDocument} from './src/scene/defaults'
    export {analyze} from './src/math/binding/document'
    export {compileField} from './src/math/evaluate/program'
    export {fieldEvaluator} from './src/field/calculus'
    export {exactVelocity} from './src/field/velocity'`,
      resolveDir: resolve(root),
    },
    outfile: destination,
    bundle: true,
    format: 'esm',
    platform: 'node',
  })
  const { fieldDocument, analyze, compileField, fieldEvaluator, exactVelocity } = await import(destination)
  const results = inputs.map(({ text, point }) => {
    const doc = fieldDocument()
    doc.kind = 'potential'
    doc.potential.text = text
    const analysis = analyze(doc)
    assert.deepEqual(analysis.issues, [])
    const { programs, definitions, model } = compileField(analysis)
    const env = { definitions, model, values: {}, time: 0 }
    const f = fieldEvaluator(programs, env)
    const d = f.differential(point),
      value = f.value(point).values
    const gradient = new Float64Array(3)
    const success = exactVelocity(programs, env)(...point, 0, gradient)
    if (version === '0.7.0') {
      assert.ok(success, text)
      assert.deepEqual(Array.from(gradient).slice(0, 2), value)
    }
    return { fault: d.error?.reason ?? null, gradient: value, hessian: d.jacobian?.flat() ?? null }
  })
  return [version, results]
}
try {
  const measurements = Object.fromEntries([await run(process.argv[2]), await run('.')])
  const experiment = { inputs, measurements }
  const report = JSON.parse(
    execFileSync('python3', ['scripts/scaled-reference.py'], {
      input: JSON.stringify(experiment),
      encoding: 'utf8',
    }),
  )
  console.log(JSON.stringify(report.summary, null, 2))
  writeFileSync(join(folder, 'scaled.json'), JSON.stringify({ ...experiment, ...report }, null, 2) + '\n')
  assert.equal(report.summary['0.7.0'].passed, inputs.length)
} finally {
  rmSync(temp, { force: true, recursive: true })
}
