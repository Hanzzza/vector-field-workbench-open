// The grid lives in reference pixels. Bound its footprint even for imported
// scenes with exceptionally large reference dimensions. A larger cell only
// increases the number of candidates, never the exclusion radius.
function pointNear(x: number, y: number, dx: number, dy: number, r2: number) {
  const dot = x * dx + y * dy
  if (dot <= 0) return x * x + y * y < r2
  const length2 = dx * dx + dy * dy
  if (dot >= length2) {
    x -= dx
    y -= dy
    return x * x + y * y < r2
  }
  const cross = x * dy - y * dx
  return cross * cross < r2 * length2
}
function near(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
  r: number,
) {
  // Reject disjoint bounding boxes before projecting endpoints. A point seed
  // needs just one projection. Crossing segments are always neighbours.
  if (
    Math.max(ax, bx) + r <= Math.min(cx, dx) ||
    Math.max(cx, dx) + r <= Math.min(ax, bx) ||
    Math.max(ay, by) + r <= Math.min(cy, dy) ||
    Math.max(cy, dy) + r <= Math.min(ay, by)
  )
    return false
  const u = bx - ax,
    v = by - ay,
    s = dx - cx,
    t = dy - cy,
    r2 = r * r
  if (pointNear(ax - cx, ay - cy, s, t, r2)) return true
  if (!u && !v) return false
  if (
    pointNear(bx - cx, by - cy, s, t, r2) ||
    pointNear(cx - ax, cy - ay, u, v, r2) ||
    pointNear(dx - ax, dy - ay, u, v, r2)
  )
    return true
  return (
    (u * (cy - ay) - v * (cx - ax)) * (u * (dy - ay) - v * (dx - ax)) < 0 &&
    (s * (ay - cy) - t * (ax - cx)) * (s * (by - cy) - t * (bx - cx)) < 0
  )
}
export function segmentIndex(width: number, height: number, radius: number) {
  const cell = Math.max(radius, Math.max(width, height) / 512)
  const cols = 1 + Math.floor(width / cell),
    rows = 1 + Math.floor(height / cell)
  const heads = new Uint32Array(rows * cols)
  const older: number[] = [],
    offsets: number[] = [],
    data: number[] = []
  function insert(ax: number, ay: number, bx: number, by: number, r: number) {
    const offset = data.length
    data.push(ax, ay, bx, by, r)
    const left = Math.floor(Math.min(ax, bx) / cell),
      right = Math.floor(Math.max(ax, bx) / cell)
    const top = Math.floor(Math.min(ay, by) / cell),
      bottom = Math.floor(Math.max(ay, by) / cell)
    for (let j = top; j <= bottom; j++)
      for (let i = left; i <= right; i++) {
        const id = j * cols + i
        offsets.push(offset)
        heads[id] = older.push(heads[id])
      }
  }
  function occupied(ax: number, ay: number, bx: number, by: number, r: number, threshold: number) {
    if (!Number.isFinite(r)) return true
    const margin = radius * threshold
    const left = Math.max(0, Math.floor((Math.min(ax, bx) - margin) / cell))
    const right = Math.min(cols - 1, Math.floor((Math.max(ax, bx) + margin) / cell))
    const top = Math.max(0, Math.floor((Math.min(ay, by) - margin) / cell))
    const bottom = Math.min(rows - 1, Math.floor((Math.max(ay, by) + margin) / cell))
    for (let j = top; j <= bottom; j++)
      for (let i = left; i <= right; i++) {
        for (let link = heads[j * cols + i]; link; link = older[link - 1]) {
          const o = offsets[link - 1],
            d = threshold * Math.max(r, data[o + 4])
          if (near(ax, ay, bx, by, data[o], data[o + 1], data[o + 2], data[o + 3], d)) return true
        }
      }
    return false
  }
  return { insert, occupied }
}
