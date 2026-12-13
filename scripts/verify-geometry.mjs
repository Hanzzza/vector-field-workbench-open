// Pass a clean 0.6.0 source root as argv[2] (see handoff). Compare geometry
// independently of the timed runs so the observer cannot influence the pools.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import { buildSync } from 'esbuild'
import { createHash } from 'node:crypto'
const folder = process.env.V8_EVIDENCE ?? '../output/v8-screenshots/verification'
const entries = JSON.parse(readFileSync(join(folder, 'sequence-inputs.json')))
const dir = mkdtempSync(join(tmpdir(), 'vf-shape-'))
// Independent first integrals for the traveling wave and the twisting field.
// Estimate visible coverage by half-pixel samples in one fixed fine grid.
function checkCurves(lines, axes, dim, t) {
  const invariant =
    dim === 2
      ? (p) => (Math.sin(Math.PI * (p[0] - 0.6 * t)) * Math.sin(Math.PI * p[1])) / Math.PI
      : (p) => Math.hypot(p[0], p[1])
  const mask = dim === 2 ? new Uint8Array(1024 * 640) : undefined
  const px = 1024 / (axes[0].max - axes[0].min),
    py = 640 / (axes[1].max - axes[1].min)
  let coverage = 0,
    visibleLength = 0,
    multi = 0,
    worstTurn = 0,
    longest = 0,
    weighted = 0,
    budgetStops = 0
  const drift = []
  for (const line of lines) {
    const pts = line.points
    let xLast = 0,
      yLast = 0,
      turn = 0,
      dist = 0,
      lo = Infinity,
      hi = -Infinity
    if (line.stops.includes('budget')) budgetStops++
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i],
        v = invariant(p)
      if (!Number.isFinite(v)) throw Error('Non-finite first integral')
      lo = Math.min(lo, v)
      hi = Math.max(hi, v)
      if (!i || !mask) continue
      const a = pts[i - 1],
        x = p[0] - a[0],
        y = p[1] - a[1],
        d = Math.hypot(x, y)
      if (!d) continue
      if (xLast || yLast) turn += Math.atan2(xLast * y - yLast * x, xLast * x + yLast * y)
      xLast = x
      yLast = y
      dist += d
      const u = (a[0] - axes[0].min) * px,
        w = (a[1] - axes[1].min) * py,
        dx = x * px,
        dy = y * py
      const n = Math.max(1, Math.ceil(2 * Math.max(Math.abs(dx), Math.abs(dy))))
      for (let j = 0; j < n; j++) {
        const q = (j + 0.5) / n,
          ix = Math.floor(u + dx * q),
          iy = Math.floor(w + dy * q)
        if (ix < 0 || ix >= 1024 || iy < 0 || iy >= 640) continue
        visibleLength += d / n
        const idx = iy * 1024 + ix
        if (!mask[idx]) {
          mask[idx] = 1
          coverage++
        }
      }
    }
    const turns = Math.abs(turn) / (Math.PI * 2)
    if (turns > 1.05) multi++
    worstTurn = Math.max(worstTurn, turns)
    longest = Math.max(longest, dist)
    drift.push(hi - lo)
    weighted += hi - lo
  }
  drift.sort((a, b) => a - b)
  return {
    count: lines.length,
    budgetStops,
    driftMax: drift.at(-1),
    driftMean: weighted / lines.length,
    driftP95: drift[Math.ceil(0.95 * drift.length) - 1],
    ...(mask
      ? { visibleLength, fineCoverage: coverage, turnsOverOne: multi, turnsMax: worstTurn, longest }
      : {}),
  }
}

async function measure(root, name, recompile = false) {
  const dest = join(dir, name + '.mjs')
  buildSync({
    stdin: {
      contents: `
      export {sequenceScale, sequenceEvaluator} from './src/field/sequence'
      export {presets} from './src/scene/presets'
      export {analyze} from './src/math/binding/document'
      export {compileField} from './src/math/evaluate/program'
    `,
      resolveDir: resolve(root),
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: dest,
  })
  const { sequenceScale, sequenceEvaluator, presets, analyze, compileField } = await import(dest)
  const runs = []
  for (const { spec, mode, name: preset } of structuredClone(entries)) {
    if (recompile) {
      if (preset !== '行波涡旋') continue
      // The 0.6.0 wire format had no marker for a written symbolic pi.
      // Test the current parser on the same formula AND the untouched capture.
      const draft = presets.find((p) => p.name === preset).draft
      const { programs } = compileField(analyze(draft))
      const plain = programs.map((list) => list.map(({ pi, ...ins }) => ins))
      if (JSON.stringify(plain) !== JSON.stringify(spec.request.programs))
        throw Error('Preset changed beyond pi metadata')
      spec.request.programs = programs
    }
    const scale = sequenceScale(spec),
      compute = sequenceEvaluator(spec)
    const axes = spec.request.visibleAxes ?? spec.request.axes,
      dim = axes.length
    const bins = dim === 2 ? [32, 20] : [10, 10, 10]
    const frames = []
    const sha = createHash('sha256')
    for (let k = 0; k < 60; k++) {
      const batch = compute(k, scale)
      const cells = new Set()
      const tally = (p) => {
        // Check every vertex in the integration box, even if it is in
        // the pan buffer beyond the smaller visible coverage domain.
        for (let j = 0; j < dim; j++) {
          const { min, max } = spec.request.axes[j]
          if (!(p[j] >= min && p[j] <= max)) {
            crossings++
            break
          }
        }
        let idx = 0
        for (let j = 0; j < dim; j++) {
          const x = (p[j] - axes[j].min) / (axes[j].max - axes[j].min)
          if (x < 0 || x > 1) return
          idx = idx * bins[j] + Math.min(bins[j] - 1, Math.floor(x * bins[j]))
        }
        cells.add(idx)
      }
      const lines = batch.global3 ?? batch.flow?.lines
      let length = 0,
        segments = 0,
        tiny = 0,
        endpoints = 0,
        maxFaceGap = 0,
        boundaries = 0,
        crossings = 0
      if (lines?.length) {
        for (const line of lines) {
          for (let i = 0; i < line.points.length; i++) {
            const p = line.points[i]
            tally(p)
            if (i === 0 || i === line.points.length - 1) {
              endpoints++
              const face = Math.min(
                ...p.map((x, j) => Math.min(x - spec.request.axes[j].min, spec.request.axes[j].max - x)),
              )
              if (line.stops[i === 0 ? 0 : 1] === 'boundary') {
                maxFaceGap = Math.max(maxFaceGap, face)
                boundaries++
              }
            }
            if (i) {
              const d = Math.hypot(...p.map((x, j) => x - line.points[i - 1][j]))
              length += d
              segments++
              if (d < (0.01 * (axes[0].max - axes[0].min)) / axes[0].count) tiny++
            }
          }
        }
        const detail = checkCurves(lines, axes, dim, (10 * k) / 59)
        frames.push({
          ...detail,
          k,
          length,
          segments,
          tiny,
          endpoints,
          maxFaceGap,
          boundaries,
          crossings,
          cells: cells.size,
        })
      } else {
        if (dim === 2)
          for (const a of batch.flow.arrows) {
            tally(a.point)
            sha.update(Float64Array.of(...a.point, ...a.direction, a.spacing))
          }
        else {
          const points = batch.density3.samples
          for (let i = 0; i < points.length; i += 8) tally(points.subarray(i, i + 3))
          sha.update(points)
        }
        frames.push({ k, cells: cells.size, crossings })
      }
    }
    const mean = (key) => frames.reduce((s, f) => s + (f[key] ?? 0), 0) / 60
    const summary = {
      dim,
      mode,
      meanCells: mean('cells'),
      totalCells: bins.reduce((a, b) => a * b),
      meanLength: mean('length'),
      ...(frames[0].count
        ? {
            count: frames.reduce((s, f) => s + f.count, 0),
            peakInvariantSpread: Math.max(...frames.map((f) => f.driftMax)),
            meanInvariantSpread: mean('driftMean'),
            meanFrameP95Spread: mean('driftP95'),
            meanCurveBudgetStops: mean('budgetStops'),
            ...(dim === 2
              ? {
                  meanFineCoverage: mean('fineCoverage'),
                  meanVisibleLength: mean('visibleLength'),
                  meanTurnsOverOne: mean('turnsOverOne'),
                  turnsMax: Math.max(...frames.map((f) => f.turnsMax)),
                  longest: Math.max(...frames.map((f) => f.longest)),
                }
              : {}),
          }
        : {}),
      meanSegments: mean('segments'),
      meanTiny: mean('tiny'),
      meanBoundaries: mean('boundaries'),
      maxFaceGap: Math.max(...frames.map((f) => f.maxFaceGap ?? 0)),
      crossings: frames.reduce((a, b) => a + (b.crossings ?? 0), 0),
      densityHash: mode === '变密度' ? sha.digest('hex') : undefined,
    }
    if (summary.crossings) throw Error('geometry outside integration domain')
    console.log(name, JSON.stringify(summary))
    runs.push({ summary, frames })
  }
  return runs
}
try {
  const base = await measure(process.argv[2], 'baseline'),
    current = await measure('.', 'current'),
    recompiledWave = (await measure('.', 'recompiled', true))[0]
  for (let i = 0; i < 4; i++)
    if (base[i].summary.densityHash !== current[i].summary.densityHash)
      throw Error('different density input or geometry')
  writeFileSync(
    join(folder, 'geometry.json'),
    JSON.stringify({ base, current, recompiledWave }, null, 2) + '\n',
  )
} finally {
  rmSync(dir, { recursive: true })
}
