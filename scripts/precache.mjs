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
const assets = {}
for (const path of await list('')) {
  if (path !== 'sw.js' && !/^vector-field-workbench-source-[\d.]+\.zip$/.test(path)) assets[path] = digest(await readFile(join(dist, path)))
}
const template = await readFile(new URL('./service-worker.js', import.meta.url), 'utf8')
const version = digest(template + JSON.stringify(assets)).slice(0, 20)
await writeFile(join(dist,'sw.js'), template.replace('__PRECACHE_FILES__',JSON.stringify(assets))
  .replace('__PRECACHE_VERSION__',version))
console.log('Precache ' + Object.keys(assets).length + ' verified assets · ' + version)
