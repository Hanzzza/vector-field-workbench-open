import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'

const output = new URL('../public/vendor/mathlive/', import.meta.url)
await mkdir(output, { recursive: true })
await cp(new URL('../node_modules/mathlive/fonts/', import.meta.url), output, { recursive: true })
await cp(new URL('../node_modules/mathlive/LICENSE.txt', import.meta.url), new URL('LICENSE.txt', output))

// Static formulae and the editable fields share the same twenty offline fonts.
// Resolve the stylesheet's relative URLs beside the existing copies.
const stylesheet = await readFile(
  new URL('../node_modules/mathlive/mathlive-static.css', import.meta.url),
  'utf8',
)
await writeFile(
  new URL('static.css', output),
  stylesheet.replaceAll('url(fonts/', 'url(').replaceAll('font-display:"swap"', 'font-display:block'),
)
