import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, normalize, relative, resolve } from 'node:path'
import ts from 'typescript'
import { expect, it } from 'vitest'

const levels = [
  ['contracts'], ['math/language'], ['math/binding'], ['math/evaluate'], ['field'],
  ['workers', 'scene', 'render', 'platform'], ['editor'], ['app'], ['main.tsx'],
]
const pure = ['contracts','math/language','math/binding','math/evaluate','field']
const root = resolve('src')
function layer(file: string) {
  return levels.flat().find(name => file === name || file.startsWith(name+'/')) ?? ''
}
function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? files(path) : /\.tsx?$/.test(path) ? [path] : []
  })
}
it('NO_EVAL：应用与 Worker 源码不构造或执行任意脚本',()=>{
  for(const path of files(root)) expect(readFileSync(path,'utf8'),path).not.toMatch(/\beval\s*\(|\b(?:new\s+)?Function\s*\(/)
})
it('共享契约无依赖，纯层隔离，模块向下引用且文件图无环', () => {
  const paths = files(root).map(path => relative(root, path).replaceAll('\\','/'))
  const graph = new Map<string,string[]>()
  for (const file of paths) {
    const source = readFileSync(join(root,file),'utf8')
    const from = layer(file)
    expect(from, file).not.toBe('')
    const refs = ts.preProcessFile(source,true,true).importedFiles.map(ref => ref.fileName)
    for (const match of source.matchAll(/new URL\(['"](\.[^'"]+)['"],\s*import\.meta\.url\)/g)) refs.push(match[1])
    const edges: string[] = []
    for (const ref of refs) {
      expect(from, file+' imports '+ref).not.toBe('contracts')
      if (ref.endsWith('.css') && !pure.includes(from)) continue
      if (!ref.startsWith('.')) {
        expect(pure.includes(from),file+' imports '+ref).toBe(false)
        continue
      }
      const base = normalize(join(dirname(file),ref)).replaceAll('\\','/')
      const target = [base,base+'.ts',base+'.tsx',base+'/index.ts'].find(path => paths.includes(path))
      expect(target, file+' imports '+ref).toBeTruthy()
      const to = layer(target!)
      const rank = (name: string) => levels.findIndex(group => group.includes(name))
      expect(to===from || rank(to)<rank(from),file+' → '+target).toBe(true)
      expect(from==='render' && (to==='workers'||to.startsWith('math/')),file+' → '+target).toBe(false)
      edges.push(target!)
    }
    graph.set(file,edges)
  }
  const visited = new Set<string>()
  function visit(file: string, stack: string[]) {
    expect(stack.includes(file), [...stack,file].join(' → ')).toBe(false)
    if (visited.has(file)) return
    for (const next of graph.get(file) ?? []) visit(next,[...stack,file])
    visited.add(file)
  }
  for (const file of paths) visit(file,[])
})
