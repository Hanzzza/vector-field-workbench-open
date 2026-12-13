"""Recompute layout and motion summaries from browser observations; validate offline exports."""
from pathlib import Path
from hashlib import sha256
import csv
import json
import math
import os
import re
import struct
import xml.etree.ElementTree as ET

ROOT = Path(os.environ.get('V8_EVIDENCE', '../output/v8-screenshots'))
D = ROOT / 'verification'


def lines(file):
    return [json.loads(s) for s in (D / file).read_text().splitlines() if s.strip()]


def audit(engine):
    records = [r for r in lines('motion.log') if r['engine'] == engine]
    wave = {r['name'][11:]: r for r in records if r['name'].startswith('theme-wave-')}
    records = [r for r in records if not r['name'].startswith('theme-wave-')]
    assert set(wave) == {'2d', '3d', 'cache', 'rapid', 'quiet'}
    assert all(r['workerDelta'] == 0 and not r['errors'] for r in wave.values())
    assert wave['cache']['framesRetained'] == 60 and wave['quiet']['transitions'] == 0
    assert [r['interruptions'] for r in wave['rapid']['timings']] == [1, 1, 0]
    for key in ('2d', '3d'):
        row = wave[key]
        assert not row['menuAtCapture'] and row['syncDraws'] > 0 and row['tracks'] == 3
        assert row['duration'] == 500 and row['interruptions'] == 0
        t = row['samples']
        gaps = sorted(b - a for a, b in zip(t, t[1:]))
        assert min(gaps) > 0 and abs(row['fps'] - 1000 * len(gaps) / (t[-1] - t[0])) < .006
        assert abs(row['p95'] - gaps[math.ceil(.95 * len(gaps)) - 1]) < .006
        shot = row['shot']
        assert shot['hits'] / shot['tested'] > .95 and shot['observedSpan'] > 60 and shot['offset95'] <= 1
        assert all(s['agree'] / s['total'] > .99 and s['ink'] > 60 for s in shot['sides'])
        image = (ROOT / engine / (shot['file'] + '.png')).read_bytes()
        assert shot['size'] == list(struct.unpack('>II', image[16:24])) == [1440, 900]
        shot['sha256'] = sha256(image).hexdigest()
        print(engine, key, 'wave', row['fps'], 'fps, p95', row['p95'], 'ms, radius span', shot['observedSpan'])
    by_name = {r['name']: r for r in records}
    assert len(records) == len(by_name) == 45
    assert sum(r['engine'] == engine for r in lines('motion.log')) == 50
    files = {}
    measures = []
    old = json.loads((ROOT / 'reference-0.6.0/layout.json').read_text())
    for row in records:
        name = row['name']
        if 'viewport' in row:
            image = (ROOT / engine / (name + '.png')).read_bytes()
            assert image[:8] == b'\x89PNG\r\n\x1a\n'
            assert row['viewport'] == row['document'] == list(struct.unpack('>II', image[16:24]))
            assert row['croppedMath'] == 0 and not row['overflow']
            ref = next(r for r in old if r['engine'] == engine and r['name'] == name)
            assert ref['viewport'] == row['viewport']
            files[name] = dict(sha256=sha256(image).hexdigest(), size=row['viewport'],
                               heights=[ref['plot'][3], row['plot'][3]],
                               first=[ref['first'][1], row['first'][1]],
                               modes=[ref['modes'][1], row['modes'][1]])
        if 'frames' in row and 'metric' in row:
            frames = row['frames']
            active = [j for j in range(1, len(frames)) if frames[j][1] != frames[j-1][1]]
            intervals = sorted(frames[j][0] - frames[j-1][0] for j in range(active[0], active[-1] + 1))
            for p in [50, 95]:
                rank = math.ceil(p * len(intervals) / 100) - 1
                assert abs(row['p' + str(p)] - intervals[rank]) < 0.006
            assert len(set(f[1] for f in frames)) == row['positions'] > 2
            if name.startswith('drawer'):
                assert abs(abs(frames[0][2] - frames[-1][2]) - 90) < 0.01
            required = int(name in ['dimension3', 'dimension2', 'distribution'])
            assert row['workerDelta'] == row['geometryDelta'] == required
            if not required:
                assert row['resize'] == int(name in ['collapse', 'expand'])
            measures.append({k: row[k] for k in ('engine', 'name', 'positions', 'p50', 'p95', 'max',
                                                   'workerDelta', 'geometryDelta', 'resize')})
        if name.startswith('export-'):
            assert row['errors'] == 0 and row['paths'] > 1000
    assert len(files) == 15 and len(measures) == 16
    for pair in [('01-light', '03-focus'), ('11-dipole', '12-focus-dark')]:
        assert by_name[pair[0]]['plot'] == by_name[pair[1]]['plot']
    contrast = {}
    for key in ('paper', 'reduced-light', 'reduced-dark'):
        r = by_name[key]
        contrast[key] = min(r['ratios'].values())
        assert len(r['ratios']) == 14 and contrast[key] >= 17
        assert not r['animations'] and r['maxDuration'] == r['workerDelta'] == 0
    reads = []
    for r in records:
        if 'jitter' not in r:
            continue
        assert max(map(abs, r['jitter'])) == r['workerDelta'] == r['overflow'] == 0
        assert r['maxPointError'] < 0.001 and r['maxAngleError'] < 1e-9
        if r['name'].startswith('hover'):
            assert not r['redrawn'] and r['distinct'] == 36
        reads.append({k: r[k] for k in ('name','count','jitter','workerDelta','maxPointError','maxAngleError')})
    assert len(reads) == 5
    gaps = by_name['exponents']['results']
    space = min(min(row['gaps']) for row in gaps)
    assert len(gaps) == 38 and space >= 0
    widths = {row['width'] for row in gaps}
    assert len(widths) == 19 and {row['dim'] for row in gaps} == {2, 3}
    for dim in (2, 3):
        assert {r['width'] for r in gaps if r['dim'] == dim} == widths
    assert by_name['color-strip']['colors'] == by_name['color-strip-3d']['colors'] == 32
    assert by_name['v5-import']['invalidWorkerDelta'] == by_name['v5-import']['frameChangeWorkerDelta'] == 0
    installs = [row for row in lines('offline.log') if row.get('engine') == engine]
    assert {row['upgrade'] for row in installs} == {True, False}
    for row in installs:
        assert row['offline'] and row['newTabAfterShutdown'] and row['navigationSW']
        assert not row['errors'] and not row['requestsAfterShutdown'] and row['assetHashes'] == 36
        assert row['offlineMath']
        if row['upgrade']:
            assert row['restoredDraft'] == ['7*x+', 'x+123', '125%', '(7, 1)']
            continue
        assert row['reload'] and row['offlineSequence'] == 60 and row['offlineWave']
        assert row['offlineFractions'] == 4 and row['definitions'] == 2
        for dim, label in [('2d','planeSVG'),('3d','spaceSVG')]:
            raw = (D / (engine + '-offline-' + dim + '.svg')).read_bytes()
            assert sha256(raw).hexdigest() == row[label]['sha256']
            assert not re.search(br'<image\b|data:image|foreignObject', raw, re.I)
            root = ET.fromstring(raw)
            tags = [e.tag.split('}')[-1] for e in root.iter()]
            assert 'image' not in tags and 'foreignObject' not in tags and 'path' in tags
            print(engine, dim, 'paths', tags.count('path'), 'bytes', len(raw))
    print(engine, len(files), 'paired views,', len(measures), 'motions, contrast', contrast,
          'minimum spare width', space, 'px')
    return dict(layout=files, animations=measures, contrast=contrast, readouts=reads, reserve=space, wave=wave)


if __name__ == '__main__':
    results = {engine: audit(engine) for engine in ('chromium', 'webkit')}
    (D / 'ui-summary.json').write_text(json.dumps(results, indent=2, ensure_ascii=False) + '\n')
    with (D / 'motion.csv').open('w', encoding='utf-8-sig', newline='') as f:
        writer = csv.DictWriter(f, list(results['chromium']['animations'][0]))
        writer.writeheader()
        for item in results.values():
            writer.writerows(item['animations'])
