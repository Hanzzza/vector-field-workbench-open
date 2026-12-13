// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { readFile, readdir, mkdtemp, rm } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const types = {
  html: 'text/html',
  js: 'text/javascript',
  css: 'text/css',
  webmanifest: 'application/manifest+json',
  woff2: 'font/woff2',
  png: 'image/png',
  svg: 'image/svg+xml',
  zip: 'application/zip',
}
export async function extract(version) {
  const dir = await mkdtemp(join(tmpdir(), 'vf-offline-'))
  try {
    const zip = 'artifacts/vector-field-workbench-web-' + version + '.zip'
    const sha = digest(await readFile(zip))
    assert.equal(sha, (await readFile(zip + '.sha256', 'utf8')).trim().split(/\s+/)[0])
    execFileSync('python3', ['-m', 'zipfile', '-e', zip, join(dir, version)])
    const root = join(dir, version, 'dist'),
      files = new Map()
    for (const rel of await readdir(root, { recursive: true, withFileTypes: true })) {
      if (!rel.isFile()) continue
      const path = join(rel.parentPath, rel.name),
        url = path.slice(root.length)
      const bytes = await readFile(path)
      if (version === '0.9.0') assert.ok(bytes.equals(await readFile('dist' + url)), url)
      files.set(url, { bytes, type: types[rel.name.split('.').pop()] ?? 'text/plain' })
    }
    console.log(JSON.stringify({ version, sha, files: files.size }))
    return files
  } finally {
    await rm(dir, { force: true, recursive: true })
  }
}
export async function serveArchive(files) {
  let requests = 0
  const host = createServer((req, res) => {
    requests++
    const file = files.get(req.url === '/' ? '/index.html' : req.url)
    if (!file) {
      res.writeHead(404)
      res.end()
      return
    }
    res.writeHead(200, { 'content-type': file.type, 'cache-control': 'no-store' })
    res.end(file.bytes)
  })
  await new Promise((resolve) => host.listen(0, '127.0.0.1', resolve))
  const url = 'http://127.0.0.1:' + host.address().port + '/'
  return {
    host,
    url,
    get requests() {
      return requests
    },
    update(archive) {
      files = archive
    },
  }
}
