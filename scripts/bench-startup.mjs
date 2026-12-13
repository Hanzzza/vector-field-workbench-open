// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// node scripts/bench-startup.mjs dist 3   (or pass the extracted previous site)
import { chromium } from '@playwright/test'
import { createServer } from 'node:http'
import { readdir,readFile } from 'node:fs/promises'
import { extname,join } from 'node:path'
import assert from 'node:assert/strict'
const dir=(process.argv[2]||'dist').replaceAll('\\','/').replace(/\/$/,''), trials=Number(process.argv[3]||3)
const files=new Map()
for (const name of await readdir(dir,{recursive:true, withFileTypes:true})) {
  if (!name.isFile()) continue
  const path=join(name.parentPath,name.name).replaceAll('\\','/')
  files.set(path.slice(dir.length), await readFile(path))
}
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.webmanifest':'application/manifest+json'}
const browser=await chromium.launch({channel:'chromium',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
try {
 for(let i=0;i<trials;i++) {
  let assets=0,inflight=0,peak=0
  const host=createServer((req,res)=>{
    const name=req.url==='/'?'/index.html':req.url
    const bytes=files.get(name)
    if(!bytes){res.writeHead(404).end();return}
    if(name.startsWith('/assets/'))assets++
    peak=Math.max(peak,++inflight)
    setTimeout(()=>{
      inflight--
      res.writeHead(200,{'Content-Type':types[extname(name)]||'application/octet-stream',
        'Cache-Control':name.startsWith('/assets/')?'public,max-age=86400,immutable':'no-cache'})
      res.end(bytes)
    },160)
  })
  await new Promise(r=>host.listen(0,'127.0.0.1',r))
  const page=await browser.newPage({viewport:{width:1536,height:864},deviceScaleFactor:2})
  try {
    const cdp=await page.context().newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate',{rate:4})
    await page.addInitScript(()=>{
      const m=window.metrics={frames:[],start:0}
      const reg=navigator.serviceWorker.register.bind(navigator.serviceWorker)
      navigator.serviceWorker.register=(...args)=>{m.reg=performance.now();return reg(...args)}
      navigator.serviceWorker.addEventListener('controllerchange',()=>m.offline=performance.now())
      document.addEventListener('click',e=>{if(e.target.closest('.opening-launch'))m.click=performance.now()},true)
      const native=HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext=function(...args) {
        const ctx=native.apply(this,args)
        if(ctx && !m.gpu && args[0]==='webgl2'){
          const debug=ctx.getExtension('WEBGL_debug_renderer_info')
          if(debug)m.gpu=ctx.getParameter(debug.UNMASKED_RENDERER_WEBGL)
        }
        return ctx
      }
      function step(){
        const now=performance.now(),el=document.querySelector('.opening-launch')
        if(el && !m.start && el.getBoundingClientRect().width>0) {
          m.start=now
          requestAnimationFrame(()=>m.ready=performance.now())
        }
        const film=document.querySelector('.film-stage canvas')
        if (film) {
          m.frames.push(now)
          m.resolution=[film.width,film.height]
          m.tier=film.dataset.quality||'original'
        }
        if(m.click && !m.work && document.querySelector('.plot canvas[data-distribution]'))m.work=now
        if(!m.work || !m.offline)requestAnimationFrame(step)
      }
      requestAnimationFrame(step)
    })
    await page.goto('http://127.0.0.1:'+host.address().port+'/')
    await page.waitForFunction(()=>window.metrics.ready && performance.now()-window.metrics.ready>=3600)
    await page.locator('.opening-launch').click()
    await page.waitForFunction(()=>window.metrics.work && window.metrics.offline,null,{timeout:45000})
    // New releases create the film context off-thread. Verify the actual browser
    // driver after the run, without warming its cache in advance.
    const {frames,ready,click,offline,work,reg,gpu,resolution,tier}=await page.evaluate(()=>{
      if(!window.metrics.gpu)document.createElement('canvas').getContext('webgl2')
      return window.metrics
    })
    assert.match(gpu,/swiftshader/i)
    const stamps=frames.filter(x=>x>ready+250 && x<=ready+3500)
    const deltas=stamps.slice(1).map((t,i)=>t-stamps[i]).sort((a,b)=>a-b)
    console.log(JSON.stringify({dir,i,gpu,resolution,tier,interactiveMs:Math.round(ready),
      fps:+(1000*(stamps.length-1)/(stamps.at(-1)-stamps[0])).toFixed(1),
      p95Ms:Math.round(deltas[Math.floor(.95*deltas.length)]),workbenchMs:Math.round(work-click),
      installMs:Math.round(offline-reg),offlineMs:Math.round(offline),assets,peak}))
  } finally {await page.context().close();host.close();host.closeAllConnections()}
 }
} finally {await browser.close()}
