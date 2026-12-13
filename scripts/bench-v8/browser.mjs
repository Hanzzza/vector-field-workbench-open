// Run from the app root. Each run starts a private local server and new browser.
import { createServer } from 'node:http'
import { readFileSync, existsSync, readdirSync, writeFileSync, statSync } from 'node:fs'
import { resolve, extname, join } from 'node:path'
import { chromium, webkit } from '@playwright/test'
import { buildSync } from 'esbuild'
import { createHash } from 'node:crypto'
const folder = process.env.V8_EVIDENCE ?? '../output/v8-screenshots/verification'
const cases = [
  ['呼吸源汇','变密度'], ['行波涡旋','流线'], ['含时扭转场','变密度'], ['含时扭转场','全局流线']
]
const mime = {'.html':'text/html; charset=utf-8', '.js':'text/javascript', '.css':'text/css', '.png':'image/png', '.svg':'image/svg+xml', '.woff2':'font/woff2', '.webmanifest':'application/manifest+json'}
const dist = resolve('dist')
const input = join(folder,'sequence-inputs.json')
async function host() {
  const server = createServer((req,res) => {
    const pathname = new URL(req.url,'http://127.0.0.1').pathname
    if (pathname === '/benchmark.html') {
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
      return res.end('<!doctype html><title>VF benchmark</title>')
    }
    const file = resolve(dist,'.' + (pathname === '/' ? '/index.html' : pathname))
    if (!file.startsWith(dist + '/') || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404)
      return res.end()
    }
    res.writeHead(200,{'Content-Type':mime[extname(file)] ?? 'application/octet-stream'})
    res.end(readFileSync(file))
  })
  await new Promise((resolve,reject)=>server.on('error',reject).listen(0,'127.0.0.1',resolve))
  return {server,url:'http://127.0.0.1:'+server.address().port}
}
async function capture() {
  if (JSON.parse(readFileSync('package.json')).version !== '0.6.0' || existsSync(input)) throw Error('Capture once from clean 0.6.0 only')
  const {server,url} = await host()
  const browser = await chromium.launch({channel:'chromium'})
  try {
    const snapshots = []
    for (const [name,mode] of cases) {
      const page = await browser.newPage({viewport:{width:1440,height:900},serviceWorkers:'block'})
      await page.addInitScript(() => {
        const original = Worker.prototype.postMessage
        Worker.prototype.postMessage = function(message,...args){
          if(message.kind === 'init' && message.spec) window.snapshot = message.spec
          return original.call(this,message,...args)
        }
      })
      await page.goto(url)
      await page.getByLabel('经典场预设').click()
      await page.getByRole('option',{name,exact:true}).click()
      await page.getByRole('navigation',{name:'控制栏分区'}).getByRole('button',{name:/02/}).click()
      await page.getByRole('radio',{name:mode,exact:true}).check()
      await page.waitForFunction(()=>document.querySelector('.hud-sampling [role=status]')?.textContent.includes('已完成采样'))
      await page.getByRole('button',{name:'播放',exact:true}).click()
      await page.waitForFunction(()=>window.snapshot?.count===60)
      const spec = await page.evaluate(()=>window.snapshot)
      snapshots.push({name,mode,spec})
      console.log(name,mode,spec.view.width,spec.view.height,spec.request.axes,spec.request.flow?.mode)
      await page.close()
    }
    writeFileSync(input,JSON.stringify(snapshots,null,2)+'\n')
  } finally { await browser.close(); server.close() }
}
if (process.argv[2] === '--capture') await capture()

export async function measureBrowser(repeats=3) {
  const fixed = readFileSync(input)
  const workerFile = readdirSync('dist/assets').find(f=>/^sequence\.worker-.*\.js$/.test(f))
  if (!workerFile) throw Error('Build production worker first')
  const bundle = buildSync({entryPoints:['scripts/bench-v8/worker-benchmark.ts'],platform:'browser',bundle:true,format:'iife',globalName:'vfBench',write:false}).outputFiles[0].text
  const {server,url} = await host()
  const results = []
  try {
    for (const engine of [chromium,webkit]) {
      const browser = await engine.launch(engine===chromium ? {channel:'chromium'} : {})
      try {
        const page = await browser.newPage({viewport:{width:1440,height:900},serviceWorkers:'block'})
        await page.goto(url+'/benchmark.html')
        await page.addScriptTag({content:bundle})
        for(const {name,mode,spec} of JSON.parse(fixed)) {
          const trials = []
          for(let i=0;i<repeats;i++) {
            const res = await page.evaluate(([url,spec])=>window.vfBench.run(url,spec),[url+'/assets/'+workerFile,spec])
            const {ms,bytes,maxError,threads,geometry} = res
            console.log(engine.name(),name,mode,i+1,ms.toFixed(1)+' ms',threads+' workers',Math.min(...geometry)+'…'+Math.max(...geometry),bytes,maxError)
            if(!Number.isFinite(maxError) || maxError>1e-11 || bytes > 320*1024**2 || threads < 2 || geometry.length!==60 || Math.min(...geometry)<=0) throw Error('Incomplete or inaccurate sequence')
            if(i>0 && JSON.stringify(geometry)!==JSON.stringify(trials[0].geometry)) throw Error('Non-deterministic geometry')
            trials.push(res)
          }
          results.push({engine:engine.name(),version:browser.version(),name,mode,ms:trials.map(t=>t.ms).sort((a,b)=>a-b)[Math.floor(repeats/2)],trials})
        }
      } finally { await browser.close() }
    }
    return {workerFile,inputsSha256:createHash('sha256').update(fixed).digest('hex'),results}
  } finally { server.close() }
}
