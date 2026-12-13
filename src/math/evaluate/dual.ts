import { Op, turnInto, type Tape } from './bytecode'
import { bindScaledRule, needsScaling } from './scaled-rule'

function derivatives(op: Op, values: Float64Array, a: number, dst: number, out: Float64Array) {
  const x = values[a],
    v = values[dst]
  switch (op) {
    case Op.Sin:
      out[0] = Math.cos(x)
      out[1] = -v
      return
    case Op.Cos:
      out[0] = -Math.sin(x)
      out[1] = -v
      return
    case Op.TanPi:
    case Op.AngleTan:
    case Op.Tan: {
      const s = 1 + v * v
      out[0] = s
      out[1] = 2 * v * s
      return
    }
    case Op.Asin:
    case Op.Acos: {
      const s = (op === Op.Asin ? 1 : -1) / Math.sqrt((1 - x) * (1 + x))
      out[0] = s
      out[1] = (x * s) / ((1 - x) * (1 + x))
      return
    }
    case Op.Atan: {
      const s = 1 / (1 + x * x)
      out[0] = s
      out[1] = -2 * (x * s) * s
      return
    }
    case Op.Sinh:
      out[0] = Math.cosh(x)
      out[1] = v
      return
    case Op.Cosh:
      out[0] = Math.sinh(x)
      out[1] = v
      return
    case Op.Tanh: {
      const ch = Math.cosh(x),
        s = 1 / ch / ch
      out[0] = s
      out[1] = -2 * s * v
      return
    }
    case Op.Asinh: {
      const d = 1 / Math.hypot(x, 1)
      out[0] = d
      out[1] = -(x * d) * d * d
      return
    }
    case Op.Acosh: {
      const d = 1 / Math.sqrt(x - 1) / Math.sqrt(x + 1)
      out[0] = d
      out[1] = -(x * d) * d * d
      return
    }
    case Op.Atanh: {
      const d = 1 / ((1 - x) * (1 + x))
      out[0] = d
      out[1] = 2 * x * d * d
      return
    }
    case Op.Exp:
      out[0] = v
      out[1] = v
      return
    case Op.Abs:
      out[0] = x === 0 ? NaN : Math.sign(x)
      out[1] = 0
      return
    default:
      throw Error('未注册导数 ' + op)
  }
}
// A second derivative contains terms f''(u)·u_i·u_j. Combine a large
// coefficient with the smaller slope first (and a small coefficient with the
// larger slope). This avoids spurious intermediate overflow/underflow even
// when the final product is well inside the binary64 range.
function curvature(coefficient: number, a: number, b: number) {
  if (a === 0 || b === 0) return 0
  const aSmaller = Math.abs(a) < Math.abs(b)
  return Math.abs(coefficient) >= 1 === aSmaller ? coefficient * a * b : coefficient * b * a
}

// Each row stores the gradient of one register. Hessian and pre-cancellation
// weights are optional, allocated once and reused across every point.
export function bindDual(tape: Tape, n: number, second: boolean, track = false) {
  const { ops, lhs, rhs, values, spatial, outputs } = tape
  const nn = n * n
  const g = new Float64Array(n * ops.length)
  const h = new Float64Array(second ? nn * ops.length : 0)
  const weight = new Float64Array(track ? g.length : 0)
  const active = new Uint8Array(ops.length)
  const issues = new Uint8Array(ops.length)
  const scaled = bindScaledRule(n, g, h, weight, active)
  const slopes = new Float64Array(2)
  for (let k = 0; k < n; k++) {
    active[k] = 1
    g[n * k + k] = 1
    if (track) weight[n * k + k] = 1
  }
  function run(x: number, y: number, z: number) {
    values[0] = x
    values[1] = y
    values[2] = z
    return executePoint()
  }
  function executePoint() {
    tape.executePoint()
    for (let s = spatial; s < ops.length; s++) {
      const op = ops[s],
        a = lhs[s],
        b = rhs[s]
      const v = values[s],
        u = values[a],
        w = values[b]
      issues[s] = 0
      if (!Number.isFinite(v) || !Number.isFinite(u) || !Number.isFinite(w)) {
        values[s] = NaN
        continue
      }
      const ga = a * n,
        gb = b * n,
        gs = s * n
      // At small/large scales the outer log or square-root derivative
      // can overflow or round to zero before it reaches the chain rule.
      // Differentiate u = exp(v), 10^v or v² implicitly using ratios.
      if (op === Op.Ln || op === Op.Log || op === Op.Log10 || op === Op.Sqrt) {
        active[s] = active[a]
        if (u === 0 && active[a]) {
          issues[s] = 1
          values[s] = NaN
          continue
        }
        const root = op === Op.Sqrt
        const divisor = active[a] ? (root ? 2 * v : u) : 1
        const scale = op === Op.Log10 ? 1 / Math.LN10 : 1
        let valid = true
        for (let i = 0; i < n; i++) {
          const d = (g[ga + i] / divisor) * scale
          g[gs + i] = d
          if (!Number.isFinite(d)) valid = false
          if (track) weight[gs + i] = (weight[ga + i] / divisor) * scale
        }
        if (second) {
          const ha = a * nn,
            hs = s * nn
          const coefficient = root ? -1 / v : op === Op.Log10 ? -Math.LN10 : -1
          for (let i = 0; i < n; i++)
            for (let j = i; j < n; j++) {
              const ij = i * n + j
              const d = (h[ha + ij] / divisor) * scale + curvature(coefficient, g[gs + i], g[gs + j])
              h[hs + ij] = h[hs + j * n + i] = d
              if (!Number.isFinite(d)) valid = false
            }
        }
        if (!valid) values[s] = NaN
        continue
      }
      let da = 1,
        db = 0,
        daa = 0,
        dab = 0,
        dbb = 0
      let enabled = active[a] || active[b]
      if (needsScaling(op, u, w, v, active[b])) {
        active[s] = enabled
        if (!scaled(op, s, a, b, u, w, v)) values[s] = NaN
        continue
      }
      switch (op) {
        case Op.Add:
          db = 1
          break
        case Op.Subtract:
          db = -1
          break
        case Op.Negate:
          da = -1
          break
        case Op.Multiply:
          da = w
          db = u
          dab = 1
          break
        case Op.Divide:
          break // Differentiate w * v = u to avoid inverse-square overflow.
        case Op.Square:
          da = 2 * u
          daa = 2
          break
        case Op.Cube:
          da = 3 * (u * u)
          daa = 6 * u
          break
        case Op.Fourth:
          da = 4 * u * u * u
          daa = 12 * (u * u)
          break
        case Op.SinPi:
          turnInto(Op.CosPi, values, b, slopes, 0)
          da = slopes[0]
          daa = -v
          break
        case Op.CosPi:
          turnInto(Op.SinPi, values, b, slopes, 0)
          da = -slopes[0]
          daa = -v
          break
        case Op.AngleSin:
          da = tape.angles![2 * a + 1]
          daa = -v
          break
        case Op.AngleCos:
          da = -tape.angles![2 * a]
          daa = -v
          break
        case Op.Power:
          if (!active[b]) {
            if (w === 0) {
              enabled = 0
              da = 0
            } else if (w !== 1) {
              if (u === 0 && !Number.isInteger(w)) da = NaN
              else {
                da = w * u ** (w - 1)
                if (second) daa = w * (w - 1) * u ** (w - 2)
              }
            }
          } else if (u === 0 && !active[a] && w > 0) {
            enabled = 0
            da = 0
          } else if (u <= 0) da = NaN
          else {
            const log = Math.log(u)
            da = active[a] ? w * u ** (w - 1) : 0
            db = v * log
            if (second) {
              daa = active[a] && w !== 0 && w !== 1 ? w * (w - 1) * u ** (w - 2) : 0
              dab = active[a] ? u ** (w - 1) * (1 + w * log) : 0
              dbb = db * log
            }
          }
          break
        default:
          if (
            op === Op.Abs &&
            u === 0 &&
            !second &&
            g[ga] === 0 &&
            g[ga + 1] === 0 &&
            (n === 2 || g[ga + 2] === 0)
          ) {
            // |g| has a zero first derivative at a stationary zero. A second
            // derivative needs a separate sign argument and is left undefined.
            da = 0
          } else {
            derivatives(op, values, a, s, slopes)
            da = slopes[0]
            daa = slopes[1]
          }
      }
      active[s] = enabled
      if (!enabled) da = db = daa = dab = dbb = 0
      if (
        !Number.isFinite(da) ||
        !Number.isFinite(db) ||
        (second && (!Number.isFinite(daa) || !Number.isFinite(dab) || !Number.isFinite(dbb)))
      ) {
        issues[s] = 1
        values[s] = NaN
        continue
      }
      let valid = true
      for (let k = 0; k < n; k++) {
        const d = op === Op.Divide ? (g[ga + k] - v * g[gb + k]) / w : da * g[ga + k] + db * g[gb + k]
        g[gs + k] = d
        if (!Number.isFinite(d)) valid = false
        if (track)
          weight[gs + k] =
            op === Op.Divide
              ? (weight[ga + k] + Math.abs(v) * weight[gb + k]) / Math.abs(w)
              : Math.abs(da) * weight[ga + k] + Math.abs(db) * weight[gb + k]
      }
      if (second) {
        // A symmetric Hessian needs only the upper triangle of the chain rule.
        const ha = a * nn,
          hb = b * nn,
          hs = s * nn
        for (let i = 0; i < n; i++)
          for (let j = i; j < n; j++) {
            const ij = i * n + j
            let d: number
            if (op === Op.Divide) {
              d = (h[ha + ij] - v * h[hb + ij] - g[gs + i] * g[gb + j] - g[gs + j] * g[gb + i]) / w
            } else {
              d = da * h[ha + ij] + db * h[hb + ij]
              // Zero coefficients must not evaluate an irrelevant product:
              // 0 * (large * large) could otherwise obscure a finite Hessian.
              if (daa) d += curvature(daa, g[ga + i], g[ga + j])
              if (dbb) d += curvature(dbb, g[gb + i], g[gb + j])
              if (dab) d += curvature(dab, g[ga + i], g[gb + j]) + curvature(dab, g[gb + i], g[ga + j])
            }
            h[hs + ij] = h[hs + j * n + i] = d
            if (!Number.isFinite(d)) valid = false
          }
      }
      if (!valid) values[s] = NaN
    }
    for (let i = 0; i < outputs.length; i++) if (!Number.isFinite(values[outputs[i]])) return i
    return -1
  }
  // On the azimuth cut compare the potential, its derivatives, and (when
  // needed) the Hessian from both sides. An absolute floor can erase a real
  // jump in a weak field. Conversely sin(k*pi) is not exactly zero in binary64.
  // In ambiguous cases measure each slot's own response two ulps inside ±π.
  // This is only a consistency check. No numerical derivatives are returned.
  const stride = outputs.length * (1 + n + (second ? nn : 0))
  const seam = tape.angles ? new Float64Array(4 * stride) : undefined
  function writeSlot(buffer: Float64Array, offset: number) {
    for (let i = 0; i < outputs.length; i++) {
      const s = outputs[i]
      buffer[offset++] = values[s]
      for (let j = 0; j < n; j++) buffer[offset++] = g[s * n + j]
      if (second) for (let j = 0; j < nn; j++) buffer[offset++] = h[s * nn + j]
    }
  }
  // Return -1 on success, -2 for a mismatch, or the failing output index.
  function runAtSeam(x: number, y: number, z: number, axis: 1 | 2) {
    const buf = seam!
    const other = axis === 1 ? run(x, -y, z) : run(x, y, -z)
    if (other === -1) writeSlot(buf, 0)
    const here = run(x, y, z)
    if (here !== -1) return here
    if (other !== -1) return -2
    writeSlot(buf, stride)
    for (let j = 0; j < stride; j++) {
      const a = buf[j],
        b = buf[stride + j]
      if (a === b) continue
      const roundoff = 2 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b))
      if (Math.abs(a - b) <= roundoff) continue
      const inside = Math.sign(axis === 1 ? y : z) * (Math.PI - 4 * Number.EPSILON)
      const pairs = tape.angles!,
        k0 = 2 * axis
      const sin = pairs[k0],
        cos = pairs[k0 + 1]
      pairs[k0] = -Math.sin(inside)
      pairs[k0 + 1] = Math.cos(inside)
      const nearOther = axis === 1 ? run(x, -inside, z) : run(x, y, -inside)
      writeSlot(buf, 2 * stride)
      pairs[k0] = -pairs[k0]
      const nearHere = axis === 1 ? run(x, inside, z) : run(x, y, inside)
      pairs[k0] = sin
      pairs[k0 + 1] = cos
      if (nearOther !== -1 || nearHere !== -1) return -2
      writeSlot(buf, 3 * stride)
      for (let k = j; k < stride; k++) {
        const left = buf[k],
          right = buf[stride + k]
        const uncertainty =
          Math.abs(buf[2 * stride + k] - left) +
          Math.abs(buf[3 * stride + k] - right) +
          2 * Number.EPSILON * Math.max(Math.abs(left), Math.abs(right))
        if (!Number.isFinite(uncertainty) || Math.abs(left - right) > uncertainty) return -2
      }
      return run(x, y, z)
    }
    return -1
  }
  return {
    g,
    h,
    weight,
    executePoint,
    runAtSeam,
    fault: (component: number) => tape.fault(component, issues),
  }
}
