import type { XYZ, SampleBatch } from '../contracts'
import type { cubeFrame } from './space'

// Require real convergent endpoints inside the volume, with a large growth in
// |F|. Never place a flare at an arbitrary seed, a box face or a field zero.
export function concentrations(lines: SampleBatch['global3'], frame: ReturnType<typeof cubeFrame>) {
  const clusters: { p: XYZ; n: number }[] = []
  for (const { points, magnitudes, stops } of lines ?? []) {
    if (points.length < 4 || stops.includes('closed')) continue
    const mid = magnitudes[Math.floor(points.length / 2)]
    for (let side = 0; side < 2; side++) {
      const i = side === 0 ? 0 : points.length - 1
      if (
        stops[side] === 'boundary' ||
        stops[side] === 'budget' ||
        !Number.isFinite(magnitudes[i]) ||
        !(magnitudes[i] > 32 * mid)
      )
        continue
      const p = frame.local(points[i])
      const cluster = clusters.find(
        (c) => (c.p[0] - p[0]) ** 2 + (c.p[1] - p[1]) ** 2 + (c.p[2] - p[2]) ** 2 < 0.002 ** 2,
      )
      if (!cluster) clusters.push({ p, n: 1 })
      else {
        const [x, y, z] = cluster.p
        const n = ++cluster.n
        cluster.p = [x + (p[0] - x) / n, y + (p[1] - y) / n, z + (p[2] - z) / n]
      }
    }
  }
  return clusters
    .filter((c) => c.n >= 6)
    .sort((a, b) => b.n - a.n)
    .slice(0, 16)
}
