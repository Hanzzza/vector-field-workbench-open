// Independent analytic zeros, chart cuts, linear Cartesian potentials and
// bilinear edge cases. All measurements are off the benchmark clock.
import { buildSync } from 'esbuild'
import { resolve, join } from 'node:path'
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const dest = mkdtempSync(join(tmpdir(), 'vf-check-'))
const output = process.env.V8_EVIDENCE ?? '../output/v8-screenshots/verification'

function describe(lines, expected) {
  let length = 0,
    oblique = 0,
    maxMidpointResidual = 0,
    duplicates = 0,
    degenerate = 0,
    leftEdge = 0,
    leftLength = 0
  const keys = new Set()
  for (const { a, b, level } of lines) {
    const [x, y] = a,
      [u, v] = b
    const d = Math.hypot(u - x, v - y)
    length += d
    if (Math.abs(x - u) > 1e-12 && Math.abs(y - v) > 1e-12) oblique++
    if (x === -2 && u === -2) {
      leftEdge++
      leftLength += d
    }
    if (d < 1e-12) degenerate++
    const key = [a.join(','), b.join(',')].sort().join(':') + '@' + level
    if (keys.has(key)) duplicates++
    keys.add(key)
    const residual = Math.abs(expected((x + u) / 2, (y + v) / 2) - level)
    assert.ok(Number.isFinite(residual))
    maxMidpointResidual = Math.max(maxMidpointResidual, residual)
  }
  return {
    length,
    segments: lines.length,
    oblique,
    maxMidpointResidual,
    duplicates,
    degenerate,
    leftEdge,
    leftLength,
  }
}
async function check(root) {
  const version = JSON.parse(readFileSync(resolve(root, 'package.json'))).version
  const outfile = join(dest, version + '.mjs')
  buildSync({
    stdin: {
      contents: `
      export { fieldDocument, defaultSettings } from './src/scene/defaults'
      export { presets } from './src/scene/presets'
      export { analyze } from './src/math/binding/document'
      export { compileField } from './src/math/evaluate/program'
      export { fieldEvaluator } from './src/field/calculus'
      export { exactVelocity } from './src/field/velocity'
      export { background,marchingSquares } from './src/field/background'
      export { grid } from './src/field/sample'
    `,
      resolveDir: resolve(root),
    },
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile,
  })
  const {
    fieldDocument,
    defaultSettings,
    presets,
    analyze,
    compileField,
    background,
    marchingSquares,
    grid,
    fieldEvaluator,
    exactVelocity,
  } = await import(outfile)
  function field(doc, time = 0) {
    const result = analyze(doc)
    assert.deepEqual(result.issues, [])
    const { programs, model, definitions } = compileField(result)
    const environment = { model, definitions, values: {}, time }
    return {
      at: fieldEvaluator(programs, environment),
      velocity: exactVelocity(programs, environment),
      programs,
      environment,
    }
  }
  function potential(coordinates, formula) {
    const d = fieldDocument()
    d.kind = 'potential'
    d.coordinates = coordinates
    if (coordinates !== 'polar') d.lock = '3d'
    d.potential.text = formula
    return field(d)
  }
  const radii = [1e-4, 1e-10, 1e-20, 1e-60, 1e-150]
  const out = new Float64Array(3)
  const sphere = {
    radii,
    azimuths: 81,
    points: 0,
    faults: 0,
    peakHessian: 0,
    peakGradient: 0,
    peakVelocity: 0,
  }
  for (const [axis, f] of ['r*sin(theta)*cos(phi)', 'r*sin(theta)*sin(phi)', 'r*cos(theta)'].entries()) {
    const { at, velocity } = potential('spherical', f)
    for (const rho of radii)
      for (let j = 0; j < sphere.azimuths; j++) {
        const p = [rho * Math.cos(j), rho * Math.sin(j), -2 + (j % 6) / 10]
        const value = at.value(p),
          jet = at.differential(p)
        sphere.points++
        if (!velocity(...p, out) || jet.error || !value.values.every(Number.isFinite)) {
          sphere.faults++
          continue
        }
        for (let k = 0; k < 3; k++) {
          const target = k === axis ? 1 : 0
          sphere.peakGradient = Math.max(sphere.peakGradient, Math.abs(value.values[k] - target))
          sphere.peakVelocity = Math.max(sphere.peakVelocity, Math.abs(out[k] - target))
        }
        sphere.peakHessian = Math.max(sphere.peakHessian, ...jet.jacobian.flat().map(Math.abs))
      }
  }
  const p = [1e-20, 0, -2]
  const f = potential('spherical', 'r*sin(theta)*cos(phi)')
  sphere.xCoordinate = { point: p, expected: p[0], observed: f.at.value(p).potential }
  const cut = { periodic: 0, falseRejections: 0, discontinuous: 0, falseAcceptances: 0 }
  for (const k of [
    1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15, 19, 23, 33, 37, 67, 99, 100, 113, 128, 200,
  ]) {
    for (const fn of ['sin', 'cos', 'tan']) {
      const { at, velocity } = potential('polar', '1e8*r*' + fn + '(' + k + '*theta)')
      cut.periodic++
      if (
        !velocity(-1, 0, 0, out) ||
        !at.value([-1, 0]).values.every(Number.isFinite) ||
        at.differential([-1, 0]).error
      )
        cut.falseRejections++
    }
  }
  for (const chart of ['polar', 'cylindrical', 'spherical'])
    for (const form of ['1e-15*q', '1e-15*q^2', 'sin(q/2)', 'cos(q/2)', 'abs(q)', 'atan(q)']) {
      const { at, velocity } = potential(chart, form.replaceAll('q', chart === 'spherical' ? 'phi' : 'theta'))
      const point = chart === 'polar' ? [-1, 0] : [-1, 0, 2]
      cut.discontinuous++
      if (
        velocity(-1, 0, 2, out) ||
        at.value(point).values.every(Number.isFinite) ||
        !at.differential(point).error
      )
        cut.falseAcceptances++
    }
  const draft = presets.find((f) => f.name === '行波涡旋').draft
  const { at, velocity } = field(draft)
  const wave = { points: 0, exact: 0, peak: 0 }
  for (let i = -4; i <= 4; i++)
    for (let j = -4; j <= 4; j++) {
      if ((i - j) % 2) continue
      const p = [i / 2, j / 2]
      assert.ok(velocity(...p, 0, out))
      const m = Math.max(Math.hypot(...at.value(p).values), Math.hypot(out[0], out[1]))
      wave.points++
      wave.peak = Math.max(wave.peak, m)
      if (!m) wave.exact++
    }
  wave.adjacent = [-Number.EPSILON / 2, Number.EPSILON].map((delta) => {
    const x = 1 + delta
    const observed = at.value([x, 2]).values[0]
    return { x, observed, expected: -Math.sin(Math.PI * delta) }
  })
  const time = 1.375
  const { programs, environment } = field(draft, time)
  const layer = background({
    programs,
    axes: grid,
    environment,
    analysisSettings: { ...defaultSettings().analysis, source: 'curl', levels: 11 },
  })
  wave.curlContours = describe(
    layer.lines.filter((l) => l.level === 0),
    (x, y) => 2 * Math.PI * Math.sin(Math.PI * (x - 0.6 * time)) * Math.sin(Math.PI * y),
  )
  wave.allCurlSegments = layer.lines.length
  const a = { min: -1, max: 1, count: 5 }
  const contour = (fn) =>
    describe(
      marchingSquares(
        [a, a],
        Float64Array.from({ length: 25 }, (_, k) => fn(((k % 5) - 2) / 2, (Math.floor(k / 5) - 2) / 2)),
        [0],
      ),
      fn,
    )
  const axis = { min: -2, max: 2, count: 321 }
  const data = Float64Array.from(
    { length: 321 ** 2 },
    (_, i) => Math.sin((i % 321) / 45) * Math.cos(Math.floor(i / 321) / 48),
  )
  const lines = marchingSquares(
    [axis, axis],
    data,
    Array.from({ length: 15 }, (_, i) => (i - 7) / 8),
  )
  const zero = describe(
    lines.filter((l) => l.level === 0),
    (x, y) => Math.sin(((x + 2) * 80) / 45) * Math.cos(((y + 2) * 80) / 48),
  )
  return {
    version,
    sphere,
    cut,
    wave,
    contours: {
      saddle: contour((x, y) => x * y),
      ridge: contour((x) => -x * x),
      trench: contour((x) => x * x),
      total321: lines.length,
      zero321: zero,
    },
  }
}
try {
  const before = await check(process.argv[2]),
    after = await check('.')
  const text = JSON.stringify({ before, after }, null, 2) + '\n'
  writeFileSync(join(output, 'boundaries.json'), text)
  console.log(text)
  assert.equal(before.version, '0.6.0')
  assert.equal(after.version, '0.7.0')
  const { sphere, cut, wave, contours } = after
  assert.ok(
    !sphere.faults && !sphere.peakHessian && sphere.peakGradient < 2e-15 && sphere.peakVelocity < 2e-15,
  )
  assert.equal(sphere.xCoordinate.observed, sphere.xCoordinate.expected)
  assert.ok(!cut.falseAcceptances && !cut.falseRejections)
  assert.equal(wave.points, wave.exact)
  for (const v of wave.adjacent) assert.equal(v.observed, v.expected)
  assert.ok(Math.abs(wave.curlContours.length - 36) < 1e-10)
  assert.equal(contours.saddle.length, 4)
  assert.equal(contours.ridge.length, 2)
  assert.equal(contours.trench.length, 2)
  for (const c of [contours.zero321, contours.saddle, contours.ridge, contours.trench, wave.curlContours]) {
    assert.ok(!c.oblique && !c.duplicates && !c.degenerate)
  }
  assert.equal(contours.zero321.leftLength, 4)
  assert.equal(contours.zero321.leftEdge, 320)
} finally {
  rmSync(dest, { recursive: true })
}
