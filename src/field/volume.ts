import type { PlaneAxes, SampleRequest, SampleBatch, VolumeAxes, XYZ, XY } from '../contracts'
import { exactVelocity } from './velocity'
import { sampleVolumeDensity } from './volume-density'
import { fieldEvaluator } from './calculus'
import { planeFlow } from './flow'
import { normalIndex, planeIndices } from './space'
import { vortexLattice } from './periodic-cells'
import { integrate3, globalStreamlines } from './streamline3'

export function addVolume(
  req: SampleRequest,
  batch: SampleBatch,
  place = globalStreamlines,
  resident?: ReturnType<typeof exactVelocity>,
) {
  if (!req.volume || req.axes.length !== 3) return
  const axes: VolumeAxes = req.axes,
    { slice, seeds } = req.volume

  if (req.volume.densityEnabled && req.volume.density) {
    batch.density3 = sampleVolumeDensity(
      axes,
      resident ?? exactVelocity(req.programs, req.environment),
      req.volume.density,
      req.frozenVolumeM,
      req.scalarPreview,
    )
  }
  function velocity(run: ReturnType<typeof exactVelocity>) {
    const out = new Float64Array(3),
      v: [number, number, number] = [0, 0, 0]
    return (p: XYZ) => {
      if (run(p[0], p[1], p[2], out)) {
        v[0] = out[0]
        v[1] = out[1]
        v[2] = out[2]
      } else v[0] = v[1] = v[2] = NaN
      return v
    }
  }
  batch.lines3 = seeds.map((s) => {
    const env = { definitions: [], values: {}, ...req.environment, time: s.time }
    return integrate3(velocity(exactVelocity(req.programs, env)), axes, s.point)
  })
  if (req.volume.globalLines) {
    batch.global3 = place(
      velocity(resident ?? exactVelocity(req.programs, req.environment)),
      axes,
      req.volume.globalLines,
      [],
      req.flow?.light3,
      vortexLattice(req),
    )
  }
  if (slice.axis === 'off') return
  const time = req.environment?.time ?? 0,
    at = fieldEvaluator(req.programs, req.environment),
    [i, j] = planeIndices(slice)
  const plane: PlaneAxes = [axes[i], axes[j]],
    [a, b] = plane,
    n = a.count * b.count
  const result: SampleBatch = {
    id: req.id,
    components: [new Float64Array(n), new Float64Array(n)],
    magnitudes: new Float64Array(n),
    status: new Uint8Array(n),
    errors: new Map(),
  }
  // A slice uses the same physical velocity and diagnostics as the full
  // volume. Reuse one lifted point and only build faults on invalid samples.
  const position = new Float64Array(3),
    v = at.result.vector
  position[normalIndex(slice)] = slice.value
  function read(x: number, y: number) {
    position[i] = x
    position[j] = y
    return at.valueInto(position[0], position[1], position[2])
  }
  for (let k = 0; k < n; k++) {
    const x = a.min + (a.max - a.min) * ((k % a.count) / (a.count - 1)),
      y = b.min + (b.max - b.min) * (Math.floor(k / a.count) / (b.count - 1))
    let error = read(x, y) ? undefined : at.readValue().faults.find(Boolean)
    if (!error && !Number.isFinite(Math.hypot(v[0], v[1], v[2])))
      error = { reason: 'nonfinite', component: -1, span: { start: 0, end: 0 } }
    result.components[0][k] = v[i]
    result.components[1][k] = v[j]
    result.magnitudes[k] = error ? NaN : Math.hypot(v[i], v[j])
    if (error) {
      result.status[k] = error.reason === 'division-by-zero' ? 1 : 2
      result.errors.set(k, error)
    }
  }
  if (req.flow && slice.mode !== 'grid') {
    const cfg = { ...req.flow, mode: slice.mode, seeds: [] }
    result.flow = planeFlow(
      plane,
      cfg,
      () => {
        const tangent: [number, number] = [0, 0]
        return (p: XY) => {
          if (read(p[0], p[1]) && Number.isFinite(Math.hypot(v[0], v[1], v[2]))) {
            tangent[0] = v[i]
            tangent[1] = v[j]
          } else tangent[0] = tangent[1] = NaN
          return tangent
        }
      },
      time,
      req.frozenM,
    )
  }
  batch.slice = { axes: plane, batch: result, plane: slice }
}
