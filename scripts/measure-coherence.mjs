// Run in the application directory. Optional argument is a second checkout
// (or extracted release source). Both versions use the same captured input.
import { build } from 'esbuild'
import { readFile, mkdtemp, unlink, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const root = resolve(process.argv[2] ?? '.')
const spec = JSON.parse(await readFile('tests/fixtures/wave.json', 'utf8'))
spec.count = 240
const tmp = await mkdtemp(join(tmpdir(), 'vf-iou-')),
  outfile = join(tmp, 'sequence.mjs')
await build({
  entryPoints: [join(root, 'src/field/sequence.ts')],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
})
const { sequenceEvaluator, sequenceScale, frameTime } = await import(pathToFileURL(outfile).href)
await unlink(outfile)
await rmdir(tmp)
const get = sequenceEvaluator(spec),
  scale = sequenceScale(spec)
const [xAxis, yAxis] = spec.request.visibleAxes
const step = (0.6 * (spec.interval[1] - spec.interval[0])) / (spec.count - 1)
let prev,
  closed = 0,
  curves = 0,
  short = 0,
  spacing = 0
const pairs = []
const unit = Math.max(...spec.request.axes.map((a) => a.max - a.min)) / spec.request.flow.referencePixels
for (let i = 0; i < spec.count; i++) {
  const t = frameTime(spec.interval, spec.count, i),
    flow = get(i, scale).flow
  // Both sides of each comparison see the same rectangle, excluding
  // the strip entering or leaving the viewport during one time step.
  const toPrevious = new Set(),
    toNext = new Set()
  for (const l of flow.lines) {
    curves++
    if (l.closed) closed++
    if (l.stops.includes('spacing')) spacing++
    let length = 0
    for (let j = 1; j < l.points.length; j++) {
      const [x, y] = l.points[j - 1],
        dx = l.points[j][0] - x,
        dy = l.points[j][1] - y
      const d = Math.hypot(dx, dy),
        n = Math.ceil(d * 160)
      length += d
      for (let k = 0; k < n; k++) {
        const px = x + (dx * k) / n,
          py = y + (dy * k) / n
        if (py < yAxis.min || py > yAxis.max || px < xAxis.min || px > xAxis.max) continue
        const key = Math.round((px - 0.6 * t) * 72) + 4096 * Math.round(py * 72)
        if (px >= xAxis.min + step) toPrevious.add(key)
        if (px <= xAxis.max - step) toNext.add(key)
      }
    }
    if (length / unit < 40) short++
  }
  if (prev) {
    let common = 0
    for (const p of prev) if (toPrevious.has(p)) common++
    pairs.push(common / (prev.size + toPrevious.size - common))
  }
  prev = toNext
}
const sorted = [...pairs].sort((a, b) => a - b)
console.log(
  JSON.stringify({
    version: JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version,
    frames: spec.count,
    step,
    curves,
    closed,
    short,
    spacing,
    mean: pairs.reduce((a, b) => a + b) / pairs.length,
    min: sorted[0],
    median: sorted[sorted.length >> 1],
    pairs,
  }),
)
