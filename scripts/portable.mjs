// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
// A single document with no HTTP origin, sibling imports or server dependency.
import { build } from 'vite'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'

const icon = 'data:image/svg+xml;base64,' + (await readFile('public/favicon.svg')).toString('base64')
const workers = new Set()
const bundle = await build({
  configFile: false,
  publicDir: false,
  logLevel: 'error',
  worker: { format: 'iife' },
  plugins: [
    {
      name: 'portable-workers',
      enforce: 'pre',
      transform(code, id) {
        if (!id.includes('/src/') || !/\.[tj]sx?$/.test(id)) return
        const imports = []
        // Preserve real DedicatedWorker semantics. Vite embeds the production
        // worker bundle as a Blob, and revokes its URL inside the new worker.
        const source = code.replace(
          /new Worker\(\s*new URL\(['"]([^'"]+\.worker\.ts)['"],\s*import\.meta\.url\),\s*\{\s*type:\s*['"]module['"]\s*\}\s*\)/g,
          (_, path) => {
            const name = 'PortableWorker' + imports.length
            imports.push('import ' + name + ' from ' + JSON.stringify(path + '?worker&inline'))
            workers.add(path.split('/').pop())
            return 'new ' + name + '()'
          },
        )
        if (imports.length) return imports.join('\n') + '\n' + source
      },
    },
  ],
  build: {
    target: 'es2022',
    write: false,
    modulePreload: false,
    cssCodeSplit: false,
    rollupOptions: { input: resolve('src/main.tsx'), output: { format: 'iife', inlineDynamicImports: true } },
  },
})
assert.deepEqual([...workers].sort(), [
  'film.worker.ts',
  'motion.worker.ts',
  'sample.worker.ts',
  'sequence.worker.ts',
])
assert.equal(bundle.output.length, 2, 'Portable build must not need external chunks')
const js = bundle.output.find((f) => f.type === 'chunk').code
const css = bundle.output.find((f) => f.fileName.endsWith('.css')).source
const fonts = (await readFile('public/vendor/mathlive/static.css', 'utf8')).replace(
  /url\(([\w-]+\.woff2)\)/g,
  (_, f) =>
    'url(data:font/woff2;base64,' + readFileSync('public/vendor/mathlive/' + f).toString('base64') + ')',
)
assert.equal(fonts.match(/data:font\/woff2/g)?.length, 20)
const html = [
  '<!doctype html><html lang="en"><head><meta charset="utf-8">',
  '<!-- SPDX-License-Identifier: GPL-3.0-only. See LICENSE, NOTICE and dist/legal.html. -->',
  '<meta name="viewport" content="width=device-width,initial-scale=1">',
  '<title>Vector Field Workbench</title><link rel="icon" type="image/svg+xml" href="' + icon + '">',
  '<style>:root{--ML__static-fonts:1}body{background:#0b1016;color:#eef5ff}',
  fonts,
  css,
  '</style></head><body><div id="root">',
  '<p>Opening workbench… · 正在打开工作台…</p></div>',
  // Give MathLive a real currentScript.src even in a single document.
  // All fonts are statically embedded, with no JS font path resolution.
  '<script src="data:text/javascript;charset=utf-8;base64,' +
    Buffer.from(js).toString('base64') +
    '"></script></body></html>',
].join('\n')
assert.doesNotMatch(js, /\b(?:ev[a]l|new\s+Function)\b/)
await mkdir('artifacts', { recursive: true })
await writeFile('artifacts/open-workbench.html', html)
console.log(
  'Portable HTML',
  Buffer.byteLength(html),
  'bytes,',
  workers.size,
  'bundled workers, 20 embedded fonts',
)
