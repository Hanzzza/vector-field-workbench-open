// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { openSource } from '../fixtures/equations'
import { test, expect } from '@playwright/test'
import { createServer } from 'node:http'
import { readdir, readFile } from 'node:fs/promises'
import { extname,join } from 'node:path'
import type { AddressInfo } from 'node:net'

/** Independent static origin: tests can physically stop it, or serve an incomplete release. */
async function origin() {
  const assets = new Map<string, Buffer>()
  async function visit(dir: string) {
    for(const entry of await readdir(join('dist',dir),{withFileTypes:true})) {
      const name=dir+entry.name
      if(entry.isDirectory()) await visit(name+'/')
      else assets.set('/'+name,await readFile(join('dist',name)))
    }
  }
  await visit('')
  const mime: Record<string,string>={'.html':'text/html','.js':'application/javascript','.css':'text/css',
    '.woff2':'font/woff2','.webmanifest':'application/manifest+json','.png':'image/png'}
  const server=createServer((req,res)=>{
    const path=req.url==='/'?'/index.html':req.url!
    const bytes=assets.get(path)
    res.writeHead(bytes?200:404,{'Content-Type':mime[extname(path)]??'text/plain','Cache-Control':'no-store'})
    res.end(bytes)
  })
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve))
  return { assets, url:'http://localhost:'+(server.address() as AddressInfo).port,
    close: async () => { if(server.listening) await new Promise<void>(done=>{
      server.close(()=>done()); server.closeAllConnections()
    }) },
  }
}

test('服务器停机并切换离线后，重载、公式、Worker、Canvas 和探针仍工作',async({page,context})=>{
  const server=await origin()
  const failures:string[]=[]
  context.on('request',req=>{if(req.url().startsWith('http') && new URL(req.url()).origin!==server.url) failures.push(req.url())})
  context.on('response',res=>{if(res.status()>=400) failures.push(res.status()+' '+res.url())})
  page.on('pageerror',e=>failures.push(e.message))
  page.on('console',m=>{if(m.type()==='error') failures.push(m.text())})
  try {
    await page.goto(server.url + '/#workbench')
    await page.getByRole('button',{name:'切换到中文',exact:true}).click()
    await expect(page.getByText('离线就绪',{exact:true})).toBeVisible()
    const entries=await page.evaluate(async()=>{
      const key=(await caches.keys()).find(name=>name.startsWith('vector-field:'))!
      return (await (await caches.open(key)).keys()).map(req=>new URL(req.url).pathname).sort()
    })
    expect(entries).toEqual([...server.assets.keys()].filter(path=>path!=='/sw.js' && path!=='/vector-field-workbench-source-0.9.0.zip').sort())
    expect(entries.filter(path=>path.endsWith('.woff2'))).toHaveLength(20)
    expect(entries.some(path=>path.includes('/sample.worker-'))).toBe(true)
    expect(entries.some(path=>path.includes('/mathlive-'))).toBe(true)
    expect(entries.some(path=>path.includes('/codemirror-'))).toBe(true)

    await server.close()
    await context.setOffline(true)
    await page.reload({waitUntil:'domcontentloaded'})
    await expect(page.getByText('离线就绪',{exact:true})).toBeVisible()
    await expect(page.getByTestId('probe-values')).toContainText('(-2, 1)')
    await page.getByRole('button', {name:'快捷键帮助', exact:true}).click()
    const [notice] = await Promise.all([
      context.waitForEvent('page'),
      page.getByRole('link', {name:/源码与许可/}).click(),
    ])
    await expect(notice.locator('h1')).toContainText('源码与许可')
    await notice.getByText(/GPL-3.0-only ·/).click()
    await expect(notice.locator('details[open] pre')).toContainText('Version 3, 29 June 2007')
    await notice.close()
    await page.keyboard.press('Escape')
    const canvas=page.locator('canvas'), old=await canvas.evaluate(c=>(c as HTMLCanvasElement).toDataURL())
    await (await openSource(page, 'P')).fill('x*y')
    await expect(page.getByTestId('probe-values')).toContainText('(2, 1)')
    expect(await canvas.evaluate(c=>(c as HTMLCanvasElement).toDataURL())).not.toBe(old)
    const p=page.getByRole('region',{name:'P 分量'})
    await p.getByRole('button',{name:'编辑公式'}).click()
    await expect(p.locator('math-field')).toBeVisible()
    await expect.poll(()=>page.evaluate(async()=>{await document.fonts.ready
      return [...document.fonts].some(f=>f.status==='loaded' && /KaTeX/.test(f.family))
    })).toBe(true)
    expect(await p.locator('math-field').evaluate(el=>(el as HTMLElement & {value:string}).value)).toContain('x')
    expect(failures).toEqual([])
  } finally { await server.close() }
})

test('预缓存资源错版时禁止离线就绪',async({page})=>{
  const server=await origin()
  server.assets.set('/icon-512.png',Buffer.from('unexpected fallback'))
  try {
    await page.goto(server.url + '/#workbench')
    await page.getByRole('button',{name:'切换到中文',exact:true}).click()
    await expect(page.getByText('离线资源不完整')).toBeVisible()
    expect(await page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(false)
    await expect(page.getByText('离线就绪',{exact:true})).toHaveCount(0)
  } finally { await server.close() }
})

test('完整新版本等待激活，当前草稿与画布保持可用',async({page})=>{
  const server=await origin()
  try {
    await page.goto(server.url + '/#workbench')
    await page.getByRole('button',{name:'切换到中文',exact:true}).click()
    await expect(page.getByText('离线就绪',{exact:true})).toBeVisible()
    const P=await openSource(page, 'P')
    await P.fill('7*x')
    await expect(page.getByTestId('probe-values')).toContainText('(7, 1)')
    const sw=server.assets.get('/sw.js')!.toString().replace(/(const name = prefix \+ ')([a-f0-9]+)/,'$1update-$2')
    server.assets.set('/sw.js',Buffer.from(sw))
    await page.evaluate(async()=>{const reg=await navigator.serviceWorker.ready;await reg.update()})
    await expect(page.getByRole('button',{name:'立即更新'})).toBeVisible()
    await expect(P).toHaveText('7*x')
    await page.getByRole('button',{name:'放大视图'}).click()
    await P.fill('7*x+')
    await expect(page.getByText('当前草稿待修复',{exact:true})).toBeVisible()
    const q = page.getByRole('region',{name:'Q 分量'}), work = q.locator('math-field')
    await q.getByRole('button',{name:'编辑公式'}).click()
    await work.evaluate(el=>{ (el as HTMLElement & {value:string}).value = 'x+123' })
    const defs=page.locator('[data-source=definitions]')
    await defs.locator('[data-add-definition]').click()
    await defs.locator('.definition-name').fill('radius')
    await defs.locator('math-field').evaluate(el=>{ (el as HTMLElement & {value:string}).value = 'x+y' })
    await Promise.all([page.waitForEvent('domcontentloaded'),page.getByRole('button',{name:'立即更新'}).click()])
    await expect(P).toHaveText('7*x+')
    await expect(page.getByText('视图 125%')).toBeVisible()
    await expect.poll(()=>work.evaluate(el=>(el as HTMLElement & {value:string}).value)).toBe('x+123')
    await expect(q.getByRole('button',{name:'应用'})).toBeEnabled()
    await expect(defs.locator('.definition-name')).toHaveValue('radius')
    await expect.poll(()=>defs.locator('math-field').evaluate(el=>(el as HTMLElement & {value:string}).value)).toBe('x+y')
    await expect(defs.getByRole('button',{name:'应用'})).toBeEnabled()
    await expect(page.getByTestId('probe-values')).toContainText('(7, 1)')
  } finally { await server.close() }
})

test('工作台离线导航放行同端口其他站点', async ({page,context}) => {
  const server = await origin()
  try {
    await page.goto(server.url + '/#workbench')
    await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    server.assets.set('/other/index.html', Buffer.from('<h1>Other local site</h1>'))
    await page.goto(server.url + '/other/index.html')
    await expect(page.locator('h1')).toHaveText('Other local site')
    await server.close()
    await context.setOffline(true)
    await page.goto(server.url + '/index.html?lang=zh#workbench')
    await expect(page.getByTestId('probe-values')).toContainText('(-2, 1)')
  } finally { await server.close() }
})
