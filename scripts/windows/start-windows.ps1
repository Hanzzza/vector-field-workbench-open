# SPDX-FileCopyrightText: 2026 Hanzzza
# SPDX-License-Identifier: GPL-3.0-only
# Windows PowerShell 5.1. Serve only the packaged files on IPv4 loopback.
$ErrorActionPreference = 'Stop'
$types = @{
    '.html' = 'text/html; charset=utf-8'; '.css' = 'text/css; charset=utf-8'
    '.js' = 'text/javascript; charset=utf-8'; '.mjs' = 'text/javascript; charset=utf-8'
    '.json' = 'application/json'; '.webmanifest' = 'application/manifest+json'
    '.woff2' = 'font/woff2'; '.svg' = 'image/svg+xml'; '.png' = 'image/png'
    '.webp' = 'image/webp'; '.zip' = 'application/zip'; '.txt' = 'text/plain; charset=utf-8'
}
function Get-OrdinaryChildren([string]$Directory) {
    Get-ChildItem -LiteralPath $Directory | Where-Object {
        -not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint)
    }
}
# Resolve relative to the launcher, even if Explorer chose a different working directory.
$folders = @($PSScriptRoot)
$root = $null
for ($depth = 0; $depth -le 3; $depth++) {
    $found = @()
    $children = @()
    foreach ($folder in $folders) {
        foreach ($item in Get-OrdinaryChildren $folder) {
            if (-not $item.PSIsContainer) { continue }
            if ($item.Name -eq 'dist' -and
                [IO.File]::Exists((Join-Path $item.FullName 'index.html')) -and
                [IO.File]::Exists((Join-Path $item.FullName 'sw.js')) -and
                [IO.File]::Exists((Join-Path $item.FullName 'manifest.webmanifest'))) {
                $found += $item.FullName
            } else { $children += $item.FullName }
        }
    }
    if ($found.Count -gt 1) { throw 'Multiple Web packages found. Extract one release into a new folder.' }
    if ($found.Count -eq 1) { $root = $found[0]; break }
    if ($children.Count -gt 24) { break }
    $folders = $children
}
if (-not $root) { throw 'Missing dist. Use Extract All on the Web ZIP and keep both launchers together.' }

# Map URLs to files before accepting requests. No request text becomes a filesystem path.
$files = @{}
function Register-Assets([string]$Directory, [string]$Prefix) {
    foreach ($item in Get-OrdinaryChildren $Directory) {
        $url = $Prefix + $item.Name
        if ($item.PSIsContainer) {
            if ($url -in '/assets','/vendor','/vendor/mathlive','/vendor/mathlive/fonts') {
                Register-Assets $item.FullName ($url + '/')
            }
        } elseif ($types.ContainsKey($item.Extension)) {
            $files[$url] = $item
        }
    }
}
Register-Assets $root '/'
$files['/'] = $files['/index.html']
if (-not $files['/']) { throw 'Missing index.html.' }

# Prefer a stable origin for returning users. Bind directly, never probe-and-release.
# If the preferred port is occupied or reserved, Windows selects one atomically.
$listener = $null
foreach ($preferred in @(49139, 0)) {
    $candidate = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, $preferred)
    $candidate.ExclusiveAddressUse = $true
    try { $candidate.Start(); $listener = $candidate; break }
    catch [Net.Sockets.SocketException] { $candidate.Stop() }
}
if (-not $listener) { throw 'Local server unavailable. Open open-workbench.html instead.' }
$port = $listener.LocalEndpoint.Port
$origin = "http://127.0.0.1:$port"
$ascii = [Text.Encoding]::ASCII
function Send-Asset($Client, [string]$Request) {
    $stream = $Client.GetStream()
    $status = '400 Bad Request'
    $mime = 'text/plain'
    $body = [byte[]]@()
    $head = $false
    $lines = $Request.Split([string[]]@("`r`n"), [StringSplitOptions]::None)
    if (($lines -contains "Host: 127.0.0.1:$port") -and
        ($lines[0] -cmatch '^(GET|HEAD) (/[^?\s]*)(?:\?\S*)? HTTP/1\.[01]$')) {
        $head = $Matches[1] -eq 'HEAD'
        $asset = $files[$Matches[2]]
        $status = '404 Not Found'
        if ($asset) {
            $body = [IO.File]::ReadAllBytes($asset.FullName)
            $mime = $types[$asset.Extension]
            $status = '200 OK'
        }
    }
    $header = @("HTTP/1.1 $status", "Content-Type: $mime", "Content-Length: $($body.Length)",
        'X-Content-Type-Options: nosniff', 'Cache-Control: no-cache', 'Connection: close', '', '') -join "`r`n"
    $bytes = $ascii.GetBytes($header)
    $stream.Write($bytes, 0, $bytes.Length)
    if (-not $head) { $stream.Write($body, 0, $body.Length) }
}

$pending = [Collections.ArrayList]::new()
try {
    $url = "$origin/#workbench"
    Write-Host "Vector Field Workbench   $url"
    Write-Host 'Keep this window open. Close it to stop the local server.'
    Write-Host '保持此窗口开启即可使用，关闭窗口即停止本地服务。'
    if (-not $env:VF_TEST_NO_BROWSER) {
        try { Start-Process $url } catch { Write-Host "Open $url in your browser." }
    }
    # A browser may speculatively open idle connections. Read only available
    # bytes, with bounded headers, connections, timeouts and no keep-alive.
    $buffer = [byte[]]::new(8192)
    while ($true) {
        if (-not $pending.Count -or ($pending.Count -lt 32 -and $listener.Pending())) {
            $client = $listener.AcceptTcpClient()
            $client.SendTimeout = 5000
            [void]$pending.Add(@{ socket=$client; text=''; untilTime=[DateTime]::UtcNow.AddSeconds(4) })
        }
        for ($i = $pending.Count - 1; $i -ge 0; $i--) {
            $entry = $pending[$i]
            $client = $entry.socket
            try {
                if ($client.Available) {
                    $count = $client.GetStream().Read($buffer, 0, $buffer.Length)
                    $entry.text += $ascii.GetString($buffer, 0, $count)
                }
                if ($entry.text.Length -le 16384 -and [DateTime]::UtcNow -lt $entry.untilTime) {
                    if (-not $entry.text.Contains("`r`n`r`n")) { continue }
                    Send-Asset $client $entry.text
                }
            } catch [IO.IOException] { } catch [Net.Sockets.SocketException] { }
            $client.Close()
            $pending.RemoveAt($i)
        }
        if ($pending.Count -and -not $listener.Pending()) { Start-Sleep -Milliseconds 8 }
    }
} finally {
    $listener.Stop()
    foreach ($entry in $pending) { $entry.socket.Close() }
}
