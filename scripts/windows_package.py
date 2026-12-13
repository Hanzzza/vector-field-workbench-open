# SPDX-FileCopyrightText: 2026 Hanzzza
# SPDX-License-Identifier: GPL-3.0-only
"""Files placed next to dist in the end-user ZIP. Windows PowerShell 5.1 needs a BOM."""
from pathlib import Path

MIME = {
    'html': 'text/html', 'js': 'text/javascript', 'mjs': 'text/javascript', 'css': 'text/css',
    'svg': 'image/svg+xml', 'png': 'image/png', 'woff2': 'font/woff2', 'json': 'application/json',
    'webmanifest': 'application/manifest+json', 'zip': 'application/zip', 'txt': 'text/plain',
}


def launchers():
    files = {}
    for ext, encoding in [('bat', 'ascii'), ('ps1', 'utf-8-sig')]:
        name = 'start-windows.' + ext
        script = (Path(__file__).parent / 'windows' / name).read_text(encoding='utf-8-sig')
        files[name] = script.replace('\n', '\r\n').encode(encoding)
        assert b'\n' not in files[name].replace(b'\r\n', b'')
        assert 'SPDX-License-Identifier: GPL-3.0-only' in script
    for ext, mime in MIME.items():
        assert f"'.{ext}' = '{mime}" in script
    assert '[Net.IPAddress]::Loopback' in script and 'Start-Process $url' in script
    assert '@(49139, 0)' in script and '$listener.LocalEndpoint.Port' in script
    return files
