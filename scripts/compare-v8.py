"""Validate the archived benchmark pair and export unrounded measurements to CSV.

Run from the application root after the two tagged Web archives, the baseline
source archive and both raw measurements have been placed in the output tree.
"""
from hashlib import sha256
import csv
import json
import math
from pathlib import Path
from statistics import median
import tarfile
import zipfile

OUT = Path('../output')
ROOT = OUT / 'v8-screenshots' / 'verification'
BASE = ROOT / 'baseline-0.6.0.json'
CANDIDATE = ROOT / 'candidate-0.7.0.json'
INPUTS = ROOT / 'sequence-inputs.json'
original = json.loads(BASE.read_bytes())
current = json.loads(CANDIDATE.read_bytes())


def snapshot(files):
    # Match run.mjs exactly. Include each file's relative path and a NUL.
    digest = sha256()
    for path, body in sorted(files):
        digest.update((path + '\0').encode())
        digest.update(body)
    return digest.hexdigest()


def tree(path):
    return snapshot((p.as_posix(), p.read_bytes()) for p in Path(path).rglob('*')
                    if p.is_file() and not p.name.startswith('.'))


def check_pair():
    assert sha256(BASE.read_bytes()).hexdigest() == '74f06b080ddd27dfbbbda8b758b28d18943352bebe222749fef0e49b2ba59554'
    assert original['version'] == '0.6.0' and current['version'] == '0.7.0'
    assert original['at'] < current['at']
    for key in ['machine', 'suiteSha256', 'methodology']:
        assert original[key] == current[key], key
    with tarfile.open(ROOT / 'source-0.6.0.tar.gz') as source:
        digest = snapshot((e.name, source.extractfile(e).read()) for e in source
                          if e.isfile() and e.name.startswith('src/') and not Path(e.name).name.startswith('.'))
        assert digest == original['srcSha256']
    # The timed 0.7.0 engine predates the theme transition. Verify the measured
    # tree against its own archive, then link it to the shipped numerical code.
    timed = ROOT / 'pre-wave'
    with tarfile.open(timed / 'source-0.7.0.tar.gz') as source:
        # Validate the exact timed suite, before the display-name change.
        assert original['suiteSha256'] == snapshot((e.name, source.extractfile(e).read()) for e in source
            if e.isfile() and e.name.startswith('scripts/bench-v8/') and not Path(e.name).name.startswith('.'))
        for path in Path('scripts/bench-v8').rglob('*'):
            if path.is_file() and not path.name.startswith('.'):
                expected = source.extractfile(path.as_posix()).read()
                if path.name == 'numerics.ts':
                    expected = expected.replace("'电偶极子'".encode(), "'电偶极子（三维截面）'".encode())
                assert path.read_bytes() == expected, path
        src = {e.name: source.extractfile(e).read() for e in source
               if e.isfile() and e.name.startswith('src/') and not Path(e.name).name.startswith('.')}
        assert current['srcSha256'] == snapshot(src.items())
        for folder in ['src/contracts', 'src/math', 'src/field', 'src/workers']:
            assert tree(folder) == snapshot((k, v) for k, v in src.items() if k.startswith(folder + '/'))
    for data in (original, current):
        archive = (OUT if data is original else timed) / ('vector-field-workbench-web-' + data['version'] + '.zip')
        digest = sha256(archive.read_bytes()).hexdigest()
        assert digest == Path(str(archive) + '.sha256').read_text().split()[0]
        with zipfile.ZipFile(archive) as release:
            dist = [(f, release.read(f)) for f in release.namelist()
                    if f.startswith('dist/') and not f.endswith('/') and not Path(f).name.startswith('.')]
            assert data['distSha256'] == snapshot(dist)
            assert 'dist/assets/' + data['browser']['workerFile'] in dict(dist)
            if data is current:
                workers = [(k, v) for k, v in dist if '.worker-' in k and k.endswith('.js')]
                assert len(workers) == 2
                for k, v in workers:
                    assert Path(k).read_bytes() == v, k
                    print('Identical measured and shipped worker', k, sha256(v).hexdigest())
        assert data['browser']['inputsSha256'] == sha256(INPUTS.read_bytes()).hexdigest()
        print(data['version'], 'archive', digest, 'src', data['srcSha256'], 'dist', data['distSha256'])
    print('Same machine, protocol, suite and input. SHA-256 verified for archived source, both distributions and both workers.')


def ticks(runs, ms, expected):
    assert len(runs) == expected
    assert all(math.isfinite(x) and x > 0 for x in runs)
    assert ms == median(runs)
    return runs


def source_measurements():
    assert list(original['cpu']) == list(current['cpu']) and len(current['cpu']) == 16
    for metric, left in original['cpu'].items():
        right = current['cpu'][metric]
        before, after = (ticks(row['samplesMs'], row['ms'], 7) for row in (left, right))
        yield ('node', metric, 1, before, after, left['checksum'], right['checksum'])
    suite = json.loads(INPUTS.read_text())
    assert len(suite) == 4 and all(s['spec']['count'] == 60 for s in suite)
    for data in [original, current]:
        assert len(data['browser']['results']) == len(suite) * 2
    for i, (left, right) in enumerate(zip(original['browser']['results'], current['browser']['results'])):
        for key in ['engine', 'version', 'name', 'mode']:
            assert left[key] == right[key], key
        item = suite[i % 4]
        assert left['engine'] == ('chromium' if i < 4 else 'webkit')
        assert (item['name'], item['mode']) == (left['name'], left['mode'])
        dimension = len(item['spec']['request']['axes'])
        lanes = left['trials'][0]['threads']
        times, totals = [], []
        for row in (left, right):
            trials = row['trials']
            times.append(ticks([r['ms'] for r in trials], row['ms'], 3))
            totals.append(trials[0]['checks'])
            for r in trials:
                assert r['threads'] == lanes and lanes > 1
                assert r['checks'] > 0 and r['checks'] == trials[0]['checks']
                assert r['maxTimeError'] == 0 and 0 <= r['maxError'] <= 1e-11
                assert r['bitmapFrames'] == (60 if dimension == 2 else 0)
                assert 0 < r['bytes'] <= 320 * 2**20
                assert r['scale'] == left['trials'][0]['scale']
                seq = r['geometry']
                assert len(seq) == 60 and min(seq) > 0 and seq == trials[0]['geometry']
                if item['mode'] == '变密度':
                    assert seq == left['trials'][0]['geometry']
        yield (left['engine'], left['name'] + ' / ' + left['mode'], lanes, *times, *totals)


def verify_science():
    a, b = (o['accuracy'] for o in (original, current))
    assert a['poisson'] == b['poisson']
    boundary = json.loads((ROOT / 'boundaries.json').read_text())
    increments = []
    for row, score, data in ((boundary['before'], a, original), (boundary['after'], b, current)):
        shape = row['contours']
        assert shape['total321'] == score['contour']['segments'] == data['cpu']['marching321']['checksum']
        assert row['wave']['allCurlSegments'] == data['cpu']['curl141']['checksum']
        increments.append((shape['total321'] - shape['zero321']['leftEdge'],
                           row['wave']['allCurlSegments'] - row['wave']['curlContours']['segments']))
    assert increments[0] == increments[1]  # Extra segments accounted for by the corrected zero sets.
    assert boundary['after']['contours']['zero321']['leftEdge'] == 320
    assert boundary['after']['wave']['exact'] == 41
    assert a['contour']['maxContourError'] == b['contour']['maxContourError']
    assert a['circle']['segments'] == b['circle']['segments']
    assert b['circle']['calls'] == b['circle']['segments'] * 6 + 1
    assert a['pathSteps'] == b['pathSteps']
    assert b['circle']['closed'] and b['circle']['gap'] == 0
    assert b['circle']['drift'] < a['circle']['drift']
    assert b['dipole']['symmetry'] == 0 and b['dipole']['turnDegrees'] < 0.05
    assert b['boundary2D'] == b['boundary3D'] == 0
    assert b['pathEndpoint'] < a['pathEndpoint'] and b['helixError'] < a['helixError']
    assert b['particleHitTimeError'] < a['particleHitTimeError']
    assert b['vectorError'] < 1e-14 and b['scalarError'] < 1e-14
    proof = json.loads((ROOT / 'geometry.json').read_text())
    wave = proof['recompiledWave']['summary']
    assert wave['count'] == 60 * 256 and wave['meanTurnsOverOne'] == 0
    assert wave['meanFineCoverage'] == proof['current'][1]['summary']['meanFineCoverage']
    for old, new in zip(proof['base'], proof['current']):
        sa, sb = old['summary'], new['summary']
        assert len(old['frames']) == len(new['frames']) == 60
        assert sb['crossings'] == sb['maxFaceGap'] == 0
        if 'densityHash' in sb:
            assert sb['densityHash'] == sa['densityHash']
        else:
            assert sb['peakInvariantSpread'] < sa['peakInvariantSpread']
            assert all(x['count'] == y['count'] for x, y in zip(old['frames'], new['frames']))
            if sb['dim'] == 2:
                assert sb['meanTurnsOverOne'] == 0
                assert sb['meanFineCoverage'] >= sa['meanFineCoverage']
    print('Paired results checked. Raw point counts, cache sizes and all repetitions are in both measurement files.')


if __name__ == '__main__':
    check_pair()
    measurements = list(source_measurements())
    verify_science()
    with (ROOT / 'comparison.csv').open('w', encoding='utf-8-sig', newline='') as dest:
        writer = csv.writer(dest)
        writer.writerow(['运行环境', '项目', '线程', '旧版中位数 ms', '新版中位数 ms', '加速倍数',
                         '耗时降幅 %', '旧版校验值或检查点数', '新版校验值或检查点数',
                         '旧版各轮 ms', '新版各轮 ms'])
        for env, name, lanes, before, after, a, b in measurements:
            old, new = median(before), median(after)
            writer.writerow([env, name, lanes, old, new, old / new, (1 - new / old) * 100,
                             a, b, json.dumps(before), json.dumps(after)])
            print(f'{env:9} {name:20} {old:10.3f} ms → {new:10.3f} ms  {old/new:.2f}×')
