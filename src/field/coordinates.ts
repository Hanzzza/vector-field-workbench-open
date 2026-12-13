import type { CoordinateAdapter, Coordinates, XY, XYZ } from '../contracts'

// Both the chart adapters and the exact particle sampler use these transformations.
type WritablePoint = Float64Array | [number, number, number]
const minNormal = 2 ** -1022
// A subnormal horizontal norm can lose most of its significant bits. An
// exact power-of-two rescaling recovers the angles without changing the axis.
const up = 2 ** 54
export function chartPosition(sphere: boolean, x: number, y: number, z: number, out: WritablePoint) {
  const h = Math.hypot(x, y),
    r = sphere ? Math.hypot(h, z) : h
  if (!(h > 0 && Number.isFinite(r))) return false
  const az = Math.atan2(y, x)
  out[0] = r
  out[1] = !sphere
    ? az
    : h < minNormal && Math.abs(z) < 1
      ? Math.atan2(Math.hypot(x * up, y * up), z * up)
      : Math.atan2(h, z)
  out[2] = sphere ? az : z
  return true
}
export function rotatePhysical<T extends WritablePoint>(
  sphere: boolean,
  q: ArrayLike<number>,
  u: number,
  v: number,
  w: number,
  out: T,
): T {
  const az = sphere ? q[2] : q[1],
    co = Math.cos(az),
    si = Math.sin(az)
  const ct = sphere ? Math.cos(q[1]) : 0,
    st = sphere ? Math.sin(q[1]) : 1
  const radial = sphere ? u * st + v * ct : u,
    tangent = sphere ? w : v
  out[0] = radial * co - tangent * si
  out[1] = radial * si + tangent * co
  out[2] = sphere ? u * ct - v * st : w
  return out
}

// Components use the orthonormal physical basis. All angles are in radians.
export const polar: CoordinateAdapter<XY> = {
  name: 'polar',
  singularityAt: ([x, y]) => (x === 0 && y === 0 ? 'origin' : null),
  fromWorld: ([x, y]) => {
    const r = Math.hypot(x, y)
    return r > 0 && Number.isFinite(r) ? [r, Math.atan2(y, x)] : null
  },
  toWorld: ([r, a]) => [r * Math.cos(a), r * Math.sin(a)],
  physicalToWorld: ([, a], [u, v]) => [u * Math.cos(a) - v * Math.sin(a), u * Math.sin(a) + v * Math.cos(a)],
}
export const cylindrical: CoordinateAdapter<XYZ> = {
  name: 'cylindrical',
  singularityAt: ([x, y, z]) => (x === 0 && y === 0 ? (z === 0 ? 'origin' : 'axis') : null),
  fromWorld: ([x, y, z]) => {
    const q: [number, number, number] = [0, 0, 0]
    return chartPosition(false, x, y, z, q) ? q : null
  },
  toWorld: ([r, a, z]) => [r * Math.cos(a), r * Math.sin(a), z],
  physicalToWorld: (q, [u, v, w]) => rotatePhysical(false, q, u, v, w, [0, 0, 0]),
}
export const spherical: CoordinateAdapter<XYZ> = {
  name: 'spherical',
  singularityAt: cylindrical.singularityAt,
  fromWorld: ([x, y, z]) => {
    const q: [number, number, number] = [0, 0, 0]
    return chartPosition(true, x, y, z, q) ? q : null
  },
  toWorld: ([r, t, p]) => [r * Math.sin(t) * Math.cos(p), r * Math.sin(t) * Math.sin(p), r * Math.cos(t)],
  physicalToWorld: (q, [u, v, w]) => rotatePhysical(true, q, u, v, w, [0, 0, 0]),
}
export const cartesian: CoordinateAdapter<Coordinates> = {
  name: 'cartesian',
  singularityAt: () => null,
  fromWorld: (p) => p,
  toWorld: (q) => q,
  physicalToWorld: (_, v) => v,
}

// Physical unit basis in world axes (row major, fixed stride 3). Use the
// original horizontal distance for h_phi. Near the negative z-axis atan2
// rounds to pi and r*sin(theta) can be many orders of magnitude too large.
export function chartBasis(
  sphere: boolean,
  x: number,
  y: number,
  z: number,
  r: number,
  B: Float64Array,
  angles: Float64Array,
) {
  const rho = sphere ? Math.hypot(x, y) : r
  const tiny = rho < minNormal
  const h = tiny ? Math.hypot(x * up, y * up) : rho
  const c = (tiny ? x * up : x) / h,
    s = (tiny ? y * up : y) / h
  const az = sphere ? 4 : 2
  angles[az] = s
  angles[az + 1] = c
  if (sphere) {
    const scaled = tiny && Math.abs(z) < 1
    const height = scaled ? z * up : z
    const radius = scaled ? Math.hypot(h, height) : r
    const sin = (scaled ? h : rho) / radius,
      cos = height / radius
    angles[2] = sin
    angles[3] = cos
    B[0] = sin * c
    B[1] = cos * c
    B[2] = -s
    B[3] = sin * s
    B[4] = cos * s
    B[5] = c
    B[6] = cos
    B[7] = -sin
    B[8] = 0
  } else {
    B[0] = c
    B[1] = -s
    B[2] = 0
    B[3] = s
    B[4] = c
    B[5] = 0
    B[6] = B[7] = 0
    B[8] = 1
  }
  return rho
}
export function applyBasis(B: Float64Array, u: number, v: number, w: number, out: Float64Array) {
  out[0] = B[0] * u + B[1] * v + B[2] * w
  out[1] = B[3] * u + B[4] * v + B[5] * w
  out[2] = B[6] * u + B[7] * v + B[8] * w
}
