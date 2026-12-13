"""Independent real-number references for the 10,000 binary64 input pairs."""
import json
import sys
from pathlib import Path

import mpmath
from mpmath import mp

mp.dps = 80
folder = Path(sys.argv[1])
versions = sys.argv[2:]
columns = ['scalar', 'gradient', 'gradient', *(['Hessian'] * 4), 'div', 'curl']
rows = {v: json.loads((folder / (v + '.json')).read_text()) for v in versions}
stats = {v: {key: [0, mp.zero, mp.zero] for key in columns} for v in versions}
different = {key: 0 for key in columns}
for pair in zip(*rows.values()):
    assert pair[0][:2] == pair[1][:2]
    # mp.mpf(float) widens the exact input. Recomputing x and y from the
    # integer sample index would accidentally include the input's trig error.
    x, y = map(mp.mpf, pair[0][:2])
    product = x * y
    e, c, s = mp.exp(product), mp.cos(product), mp.sin(product)
    xy = e * (1 + product)
    ref = [
        s + mp.cos(x*x-y*y) + mp.sqrt(1+x**4+y**4),
        e*y+mp.cos(x), e*x+mp.sin(y),
        e*y*y-mp.sin(x), xy, xy, e*x*x+mp.cos(y),
        y*c-x*s+3*(x*x+y*y), -y*s-x*c,
    ]
    for k, (key, want) in enumerate(zip(columns, ref), start=2):
        different[key] += pair[0][k] != pair[1][k]
        for v, row in zip(versions, pair):
            err = abs(mp.mpf(row[k]) - want)
            record = stats[v][key]
            record[0] += 1
            record[1] = max(record[1], err)
            record[2] += err * err
for version, metrics in stats.items():
    for name, (count, peak, sum2) in metrics.items():
        assert count >= 10000 and peak < mp.mpf('1e-12')
        metrics[name] = dict(count=count, maximum=float(peak), rms=float(mp.sqrt(sum2/count)))
print(json.dumps(dict(decimalDigits=mp.dps, mpmath=mpmath.__version__, changed=different, errors=stats)))
