// SPDX-License-Identifier: GPL-3.0-only
// A self-contained page works offline, without a CDN, external fonts or scripts.
import { execFileSync } from 'node:child_process'
import { readFile, realpath, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = (path) => readFile(join(root, path), 'utf8')
const escape = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

export async function writeNotices(dir, includeSource = false) {
  const { version } = JSON.parse(await read('package.json'))
  const archive = `vector-field-workbench-source-${version}.zip`
  // Never collect the working directory or include a parent repository by accident.
  if (includeSource) {
    const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
    if (await realpath(git('rev-parse', '--show-toplevel')) !== await realpath(root))
      throw new Error('Build a release only from the project repository root.')
    if (git('status', '--porcelain', '--untracked-files=normal'))
      throw new Error('Review and commit the release files before archiving. For a local build, use npm run build.')
    const commit = git('rev-parse', 'HEAD')
    const paths = git('ls-tree', '-r', '-z', '--name-only', commit).split('\0')
    const unsafe = paths.find(p => /(^|\/)(\.env(\..*)?|\.npmrc|\.git|node_modules|dist|target|artifacts|output|id_rsa|id_ed25519|.*\.(?:key|p12|pem|pfx|p8|jks|log|zip))($|\/)/i.test(p))
    if (unsafe) throw new Error('Review excluded file before archiving: ' + unsafe)
    git('archive', '--format=zip', '--prefix=vector-field-workbench-' + version + '/', '--output=' + join(dir, archive), commit)
  }

  const source = includeSource
    ? `<a download href="./${archive}">↓ Download source ZIP · 下载对应源码</a>`
    : '<p>Local build · See the project root for source. 本地构建的源码在项目根目录中。</p>'
  const template = await read('scripts/notices.html')
  const data = {
    VERSION: escape(version), SOURCE: source,
    GPL: escape(await read('LICENSE')), NOTICE: escape(await read('NOTICE')),
    THIRD_PARTY: escape(await read('THIRD_PARTY_LICENSES.md')),
  }
  await writeFile(join(dir, 'legal.html'), template.replace(/{{(\w+)}}/g, (_, key) => data[key]))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await writeNotices(join(root, 'public'))
}
