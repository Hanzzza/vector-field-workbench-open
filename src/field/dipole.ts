// The opening scene uses the same charges (+1 at x=.5, -1 at x=-.5) as
// the workbench dipole. Axial symmetry lets us integrate just one meridian.
export type MeridianPoint = { x: number; r: number; s: number }
export type Filament = { points: MeridianPoint[]; angle: number; phase: number; light: number }

function backwards(x: number, r: number) {
  const a = ((x - 0.5) ** 2 + r * r) ** -1.5
  const b = ((x + 0.5) ** 2 + r * r) ** -1.5
  const dx = (x + 0.5) * b - (x - 0.5) * a,
    dr = r * (b - a)
  const scale = 1 / Math.hypot(dx, dr)
  return [dx * scale, dr * scale]
}

export function dipoleMeridian(radius: number): MeridianPoint[] {
  let x = 0,
    r = radius,
    s = 0
  const half: MeridianPoint[] = [{ x, r, s }]
  for (let i = 0; i < 144; ++i) {
    const distance = Math.hypot(x - 0.5, r)
    if (distance < 0.002) break
    const h = Math.min(0.022 + radius * 0.036, distance * 0.16)
    const [a, b] = backwards(x, r)
    const [c, d] = backwards(x + (h * a) / 2, r + (h * b) / 2)
    const [e, f] = backwards(x + (h * c) / 2, r + (h * d) / 2)
    const [g, j] = backwards(x + h * e, r + h * f)
    x += (h * (a + 2 * (c + e) + g)) / 6
    r += (h * (b + 2 * (d + f) + j)) / 6
    s += h
    half.push({ x, r, s })
  }
  const outbound = half
    .slice(1)
    .reverse()
    .map((p) => ({ x: p.x, r: p.r, s: s - p.s }))
  return outbound.concat(half.map((p) => ({ x: -p.x, r: p.r, s: s + p.s })))
}

export function filaments(count: number): Filament[] {
  let seed = 387
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  return Array.from({ length: count }, (_, i) => {
    const radius = 0.028 + 2.22 * ((i + random()) / count) ** 1.47
    return {
      points: dipoleMeridian(radius),
      angle: i * 2.399963 + random() * 0.14,
      phase: random(),
      light: 0.17 + 0.83 * random() ** 2,
    }
  })
}
