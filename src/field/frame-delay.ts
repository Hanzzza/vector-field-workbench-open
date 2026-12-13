// Round cumulative timestamps so GIF centisecond rounding never drifts.
export function frameDelay(index: number, frames: number, seconds: number, units: number, next = index + 1) {
  const at = (n: number) => Math.round((n * seconds * units) / frames)
  return at(next) - at(index)
}
