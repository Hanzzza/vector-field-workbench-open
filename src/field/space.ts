import type { Slice, VolumeAxes, XY, XYZ } from '../contracts'
export function coordinate(axes: VolumeAxes, index: number): XYZ {
  function value(i: number) {
    const a = axes[i],
      digit = index % a.count
    index = Math.floor(index / a.count)
    return a.min + (a.max - a.min) * (digit / (a.count - 1))
  }
  return [value(0), value(1), value(2)]
}
export function normalIndex(slice: Slice) {
  return 'xyz'.indexOf(slice.axis)
}
export function planeIndices(slice: Slice): [number, number] {
  return slice.axis === 'x' ? [1, 2] : slice.axis === 'y' ? [0, 2] : [0, 1]
}
export function lift(slice: Slice, [a, b]: XY): XYZ {
  return slice.axis === 'x'
    ? [slice.value, a, b]
    : slice.axis === 'y'
      ? [a, slice.value, b]
      : [a, b, slice.value]
}
export function cubeFrame(axes: VolumeAxes) {
  const span = Math.max(...axes.map((a) => a.max - a.min)) / 2
  const center = axes.map((a) => a.min + (a.max - a.min) / 2)
  const local = (p: XYZ): XYZ => [
    (p[0] - center[0]) / span,
    (p[1] - center[1]) / span,
    (p[2] - center[2]) / span,
  ]
  const world = (p: XYZ): XYZ => [center[0] + p[0] * span, center[1] + p[1] * span, center[2] + p[2] * span]
  return { local, world, span }
}
