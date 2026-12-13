"""Analytic first and second derivatives on the exact binary inputs."""
import json
import math
import sys

import mpmath as mp

mp.mp.dps = 100
data = json.load(sys.stdin)

def reference(t):
    fn, a = t['fn'], mp.mpf(t['s'])
    if fn == 'power':
        b = mp.mpf(t['power'])
        v, ln = a ** b, mp.log(a)
        xy = v * (1 + b * ln)
        return [v*b, v*ln, v*b*(b-1), xy, xy, v*ln*ln]
    if fn == 'asinh':
        r = mp.sqrt(a*a+1)
        g, h = a/r, -(a/r)**3
    elif fn == 'acosh':
        r = mp.sqrt(a*a-1)
        g, h = a/r, -(a/r)**3
    elif fn == 'atan':
        g, h = a/(a*a+1), -2*a**3/(1+a*a)**2
    elif fn == 'tanh':
        r = mp.cosh(t['u'])
        g, h = a/r**2, -2*a*a*mp.tanh(t['u'])/r**2
    elif fn == 'exp':
        g = a*mp.exp(t['u'])
        h = a*g
    elif fn == 'integer':
        b, z = t['power'], mp.mpf(t['c'])
        g, h = b*z**(b-1)*a, b*(b-1)*z**(b-2)*a*a
    else:
        raise ValueError(fn)
    return [g, -2*g, h, -2*h, -2*h, 4*h]

reference64 = [list(map(float, reference(t))) for t in data['inputs']]
assert all(math.isfinite(x) for r in reference64 for x in r)
out = {}
for version, rows in data['measurements'].items():
    faults = []
    wrong = []
    max_normal = max_ulp = 0
    for k, (row, expected) in enumerate(zip(rows, reference64)):
        if row['fault']:
            faults.append(k)
            continue
        success = True
        for observed, wanted in zip(row['gradient'] + row['hessian'], expected):
            assert observed is not None and math.isfinite(observed)
            delta = abs(observed - wanted)
            if abs(wanted) >= sys.float_info.min:
                max_normal = max(max_normal, delta/abs(wanted))
                success &= delta <= 8e-15*abs(wanted)
            else:
                # Allow at most one least subnormal rounding unit.
                max_ulp = max(max_ulp, delta/math.ulp(0.))
                success &= delta <= math.ulp(0.)
        if not success:
            wrong.append(k)
    out[version] = dict(count=len(rows), passed=len(rows)-len(faults)-len(wrong),
                        faultIndices=faults, mismatchIndices=wrong, maxNormalRelative=max_normal,
                        maxSubnormalUlp=max_ulp)
print(json.dumps(dict(decimalDigits=mp.mp.dps, mpmath=mp.__version__, reference64=reference64, summary=out),
                 allow_nan=False))
