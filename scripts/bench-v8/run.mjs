import { readFileSync, writeFileSync, existsSync, readdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { cpus,totalmem,platform,arch,release,tmpdir } from 'node:os'
import { buildSync } from 'esbuild'
import { createHash } from 'node:crypto'
import { measureBrowser } from './browser.mjs'
const root=process.env.V8_EVIDENCE ?? '../output/v8-screenshots/verification'
const version=JSON.parse(readFileSync('package.json')).version
const args=process.argv.slice(2)
const file=join(root,args.find(a=>a.endsWith('.json')) ?? (version==='0.6.0'?'baseline-':'candidate-')+version+'.json')
if(existsSync(file) && file.endsWith('baseline-0.6.0.json'))throw Error('Baseline already archived. Supply a separate output filename.')
const digest=paths=>{
 const h=createHash('sha256')
 for(const f of paths.sort()) h.update(f+'\0').update(readFileSync(f))
 return h.digest('hex')
}
const source=d=>readdirSync(d,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()&&!e.name.startsWith('.')).map(e=>join(e.parentPath,e.name))
const result={version,at:new Date().toISOString(),machine:{cpu:cpus()[0].model,cores:cpus().length,ram:totalmem(),node:process.version,platform:platform(),arch:arch(),release:release()},
  srcSha256:digest(source('src')),distSha256:digest(source('dist')),suiteSha256:digest(source('scripts/bench-v8')),
  methodology:'CPU median of 7 runs after 2 warm-ups. Browser median of 3 independent pools on a fixed production worker input. Full geometry verified after each timed interval.'}
const temp=mkdtempSync(join(tmpdir(),'vf-measure-'))
try{
  const outfile=join(temp,'numerics.mjs')
  buildSync({entryPoints:['scripts/bench-v8/numerics.ts'],bundle:true,platform:'node',format:'esm',outfile})
  const driver=await import(outfile)
  if(!args.includes('--accuracy')) result.cpu=driver.measureCPU()
  if(driver.accuracy) {result.accuracy=driver.accuracy();console.log(JSON.stringify(result.accuracy,null,2))}
  if(!args.includes('--cpu') && !args.includes('--accuracy')){
    result.browser=await measureBrowser()
    if(result.browser.results.length!==8||!result.accuracy)throw Error('Incomplete results')
  }
  writeFileSync(file,JSON.stringify(result,null,2)+'\n')
}finally{rmSync(temp,{recursive:true})}
