import { writeNotices } from './notices.mjs'
import { createHash } from 'node:crypto'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dist = fileURLToPath(new URL('../dist/', import.meta.url))
const digest = value => createHash('sha256').update(value).digest('hex')
async function list(dir) {
  const files = await readdir(join(dist, dir), { withFileTypes: true })
  const paths = await Promise.all(files.map(file => {
    const name = dir + file.name
    return file.isDirectory() ? list(name + '/') : [name]
  }))
  return paths.flat().sort()
}
// Only explicit release builds include an on-demand download of the source.
await writeNotices(dist, process.argv.includes('--with-source'))
// Keep the accidental double-click help functional even in browsers that
// reject file-origin module and CORS stylesheet requests before running JS.
const index = join(dist, 'index.html')
const entry = (await readFile(index, 'utf8'))
  .replace(/<script type="module" crossorigin src="(\.\/assets\/index-[\w-]+\.js)"><\/script>/,
    (_, url) => `<script type="module">if(location.protocol!=='file:') import('${url}')</script>`)
  .replace('<link rel="stylesheet" crossorigin ', '<link rel="stylesheet" ')
await writeFile(index, entry)
const assets = {}
for (const path of await list('')) {
  if (path !== 'sw.js' && !/^vector-field-workbench-source-[\d.]+\.zip$/.test(path)) assets[path] = digest(await readFile(join(dist, path)))
}
const template = await readFile(new URL('./service-worker.js', import.meta.url), 'utf8')
const version = digest(template + JSON.stringify(assets)).slice(0, 20)
await writeFile(join(dist,'sw.js'), template.replace('__PRECACHE_FILES__',JSON.stringify(assets))
  .replace('__PRECACHE_VERSION__',version))
console.log('Precache ' + Object.keys(assets).length + ' verified assets · ' + version)
