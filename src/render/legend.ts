/** Labels only. Sampling, colour mapping and the point probe retain full precision. */
export function compact(value: number) {
  if (!value) return '0'
  const magnitude = Math.abs(value)
  if (magnitude >= 1000 || magnitude < 0.01)
    return value.toExponential(1).replace(/\.0e/, 'e').replace('e+', 'e')
  return String(Number(Number(value.toPrecision(3)).toFixed(2)))
}
export function legendTicks(min: number, max: number, width: number, log = false, inner = 0) {
  const signed = min < 0 && min === -max
  const ticks = (n: number) => {
    const result = Array.from({ length: n }, (_, i) => {
      const u = n === 1 ? 0.5 : i / (n - 1),
        x = u * 2 - 1
      const value =
        i === 0
          ? min
          : i === n - 1
            ? max
            : signed
              ? Math.sign(x) * (inner + Math.abs(x) * (max - inner))
              : log && min > 0
                ? Math.exp((1 - u) * Math.log(min) + u * Math.log(max))
                : min * (1 - u) + max * u
      return { u, value, text: compact(value) }
    })
    // Narrow ranges need differences from a baseline to avoid repeated labels.
    const offset = new Set(result.map((t) => t.text)).size < n
    if (offset) for (const tick of result) tick.text = compact(tick.value - min)
    return { ticks: result, offset: offset ? min : undefined }
  }
  if (min === max) return ticks(1)
  for (const n of signed ? [5] : [5, 4]) {
    const group = ticks(n)
    if (group.ticks.every((t) => t.text.length * 7.6 + 6 <= width / (n - 1))) return group
  }
  return ticks(3)
}
