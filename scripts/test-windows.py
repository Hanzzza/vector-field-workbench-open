# SPDX-FileCopyrightText: 2026 Hanzzza
# SPDX-License-Identifier: GPL-3.0-only
"""Run the packaged launcher against a real build, with a competing server and a nested extraction."""
import http.client
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
from windows_package import launchers, MIME


def request(port, path, method='GET', host=None):
    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=5)
    try:
        conn.request(method, path, headers={'Host': host} if host else {})
        r = conn.getresponse()
        return r.status, r.getheader('Content-Type').split(';')[0], r.read()
    finally:
        conn.close()


with tempfile.TemporaryDirectory() as temp, socket.socket() as occupied:
    work = Path(temp) / 'Work & Study (中文)' / 'Workbench'
    root = work / 'nested' / 'nested' / 'dist'
    shutil.copytree('dist', root)
    for name, data in launchers().items():
        (work / name).write_bytes(data)
    (root / 'check.mjs').write_bytes(b'export default 1')
    (root / 'check.json').write_bytes(b'{}')
    (work / 'outside.js').write_bytes(b'private')
    try:
        occupied.bind(('127.0.0.1', 49139))
        occupied.listen()
    except OSError:  # already occupied on this host
        pass
    cmd = (['cmd.exe', '/d', '/c', 'start-windows.bat'] if os.name == 'nt'
           else ['pwsh', '-NoProfile', '-NonInteractive', '-File', 'start-windows.ps1'])
    proc = subprocess.Popen(cmd, cwd=work, env={**os.environ, 'VF_TEST_NO_BROWSER': '1'},
                            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    try:
        url = proc.stdout.readline()
        if b'http://127.0.0.1:' not in url:
            proc.wait(timeout=8)
            raise RuntimeError((url + proc.stdout.read()).decode('utf-8', errors='replace')[:900])
        port = int(url.split(b':')[-1].split(b'/')[0])
        assert 0 < port < 65536 and port != 49139
        assert request(port, '/') == (200, 'text/html', (root / 'index.html').read_bytes())
        with socket.create_connection(('127.0.0.1', port), timeout=4):  # idle preconnect
            assert request(port, '/sw.js?test=1', 'HEAD') == (200, 'text/javascript', b'')
        files = [p for p in root.rglob('*') if p.is_file()]
        for f in files:
            assert request(port, '/' + f.relative_to(root).as_posix()) == (
                200, MIME[f.suffix[1:]], f.read_bytes()), f.name
        for path in ['/%2e%2e/outside.js', '/../outside.js', '/missing.js', '/start-windows.ps1']:
            assert request(port, path)[0] == 404
        assert request(port, '/', host='example.invalid')[0] == 400
        assert request(port, '/', method='POST')[0] == 400
        print(f'PASS {os.name}: nested Unicode path, port {port}, idle preconnect, {len(files)} files, MIME, HEAD, host and traversal')
    finally:
        if proc.poll() is None:
            if os.name == 'nt':
                subprocess.run(['taskkill', '/PID', str(proc.pid), '/T', '/F'], check=True)
            else:
                proc.kill()
        proc.wait(timeout=10)
        if proc.returncode and proc.returncode not in (-9, 1):
            print(proc.stdout.read().decode('utf-8', errors='replace')[-500:])
