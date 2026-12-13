import { choose } from '../fixtures/choose'
import {test,expect} from '@playwright/test'
import type { Page, TestInfo } from '@playwright/test'
import {mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {brokenFraction,fixedFraction} from '../fixtures/fields'

async function evidence(page: Page,info: TestInfo,name: string) {
  const dir = process.env.M1B_EVIDENCE
  if (!dir) return
  await expect(page.locator('math-field').first()).toBeVisible()
  await page.evaluate(async () => { await document.fonts.ready })
  await mkdir(dir,{recursive:true})
  await page.screenshot({path:join(dir,info.project.name+'-'+name+'.png'),fullPage:true})
}

test('旋转场、损坏草稿、修复和撤销全链路',async({page},info)=>{
  await page.goto('/?lang=zh#workbench')
  await expect(page.getByText('离线就绪',{exact:true})).toBeVisible()
  const canvas = page.locator('canvas'), values=page.getByTestId('probe-values')
  const source=page.getByRole('textbox',{name:'P 源码'})
  await expect(values).toContainText('(-2, 1)')
  // Hold the same physical point through all four snapshots. WebKit can
  // deliver pointer movement while the editor gains focus. Hover has its own test.
  await page.getByLabel('探针 x').fill('1')
  await page.getByLabel('探针 y').fill('2')
  await page.getByRole('button',{name:'查询',exact:true}).click()
  await expect(page.getByRole('button',{name:'恢复悬停'})).toBeVisible()
  await expect(values).toContainText('(1, 2) → (-2, 1)')
  const image = () => canvas.evaluate(c=>(c as HTMLCanvasElement).toDataURL())
  // Changing the dialect submits a new, mathematically equivalent valid snapshot.
  // Compare against that committed frame when the subsequent draft becomes invalid.
  const previous = await canvas.getAttribute('data-drawn-revision')
  await choose(page.getByLabel('P 输入格式'), 'latex')
  await expect(canvas).not.toHaveAttribute('data-drawn-revision',previous!)
  await expect(page.getByText('已完成采样')).toBeVisible()
  const initial = await image()
  await evidence(page,info,'01-rotation')
  await source.fill(brokenFraction.text)
  await expect(page.locator('.snapshot')).toContainText('F = (-y, x)')
  await expect(values).toContainText('(-2, 1)')
  expect(await image()).toBe(initial)
  await evidence(page,info,'02-invalid')
  await page.getByRole('button',{name:'补全 }'}).click()
  await expect(values).toContainText('(0.5, 1)')
  await expect(page.getByText('33',{exact:true})).toBeVisible()
  const corrected=await image()
  expect(corrected).not.toBe(initial)
  await evidence(page,info,'03-repaired')
  await page.getByRole('button',{name:'撤销'}).click()
  await expect(source).toHaveText(brokenFraction.text)
  await expect(page.locator('.snapshot')).toContainText('保留的有效表达式')
  await expect(page.locator('.snapshot')).toContainText(fixedFraction)
  await expect(values).toContainText('(0.5, 1)')
  expect(await image()).toBe(corrected)
  await evidence(page,info,'04-undone')
  await page.getByRole('textbox',{name:'探针 y'}).fill('0')
  await page.getByRole('button',{name:'查询'}).click()
  await expect(page.getByTestId('probe-status')).toHaveText('除零 · P 源码 [8, 11)')
})

test('鼠标悬停、点击锁定、精确坐标和局部撤销',async({page})=>{
  await page.goto('/?lang=zh#workbench')
  const canvas=page.locator('canvas')
  await expect(canvas).toHaveAttribute('data-drawn-revision','0')
  const box=(await canvas.boundingBox())!
  const center={x:box.x+box.width/2,y:box.y+box.height/2-10}
  await page.mouse.move(center.x+20,center.y)
  await expect(page.getByText('实时悬停')).toBeVisible()
  await page.mouse.click(center.x+20,center.y)
  await page.mouse.move(0,0)
  const x=page.getByLabel('探针 x')
  expect(Number(await x.inputValue())).toBeGreaterThan(0)
  await x.fill('0.123456789')
  await page.getByLabel('探针 y').fill('0.987654321')
  await page.getByRole('button',{name:'查询'}).click()
  await expect(page.getByTestId('probe-values')).toHaveAttribute('title', /\(-0\.987654321, 0\.123456789\)/)
  const source=page.getByRole('textbox',{name:'P 源码'})
  await source.fill('-2*y')
  await x.focus()
  await page.keyboard.press('Control+z')
  await expect(source).toHaveText('-2*y')
  const panel=page.getByRole('region',{name:'P 分量'})
  await panel.getByRole('button',{name:'编辑公式'}).click()
  await panel.locator('math-field').focus()
  await page.keyboard.press('Control+z')
  await expect(source).toHaveText('-2*y')
})

test('较老 Worker 数据在新图之后送达，画布和点探针均不回退',async({page})=>{
  await page.addInitScript(()=>{
    const Original=Worker
    window.Worker=class extends Original {
      constructor(url:URL|string,options?:WorkerOptions) {
        super(url,options)
        this.addEventListener('message',event=>{
          if (event.data.id===0) {
            const saved=event.data
            window.addEventListener('replay-old',()=>this.dispatchEvent(new MessageEvent('message',{data:saved})),{once:true})
          }
        },{once:true})
      }
    }
  })
  await page.goto('/?lang=zh#workbench')
  const canvas=page.locator('canvas')
  await expect(canvas).toHaveAttribute('data-drawn-revision','0')
  await page.getByRole('textbox',{name:'P 源码'}).fill('3')
  await expect(page.getByTestId('probe-values')).toContainText('(3, 1)')
  const snapshot=await canvas.evaluate(el=>(el as HTMLCanvasElement).toDataURL())
  const id=await canvas.getAttribute('data-drawn-revision')
  await page.evaluate(()=>window.dispatchEvent(new Event('replay-old')))
  await expect(page.locator('.probe')).toHaveAttribute('data-revision',id!)
  await expect(canvas).toHaveAttribute('data-drawn-revision',id!)
  expect(await canvas.evaluate(el=>(el as HTMLCanvasElement).toDataURL())).toBe(snapshot)
  await expect(page.getByTestId('probe-values')).toContainText('(3, 1)')
})

test('51 次修改，从输入事件到新图绘制后的动画帧',async({page,browser},info)=>{
  await page.goto('/?lang=zh#workbench')
  await expect(page.getByText('离线就绪',{exact:true})).toBeVisible()
  const source=page.getByRole('textbox',{name:'P 源码'})
  await source.evaluate(el=>{
    const canvas=document.querySelector('canvas')!
    el.addEventListener('input',()=>{
      const start=performance.now(), old=canvas.dataset.drawnRevision
      const observer=new MutationObserver(()=>{
        if (canvas.dataset.drawnRevision===old) return
        observer.disconnect()
        requestAnimationFrame(()=>{
          el.setAttribute('data-duration',String(performance.now()-start))
          el.setAttribute('data-timed-revision',canvas.dataset.drawnRevision!)
        })
      })
      observer.observe(canvas,{attributes:true,attributeFilter:['data-drawn-revision']})
    },true)
  })
  const samples:number[]=[]
  for(let i=1;i<=51;i++){
    await source.fill('-y+'+i)
    await page.waitForFunction(id=>document.querySelector('[data-timed-revision]')?.getAttribute('data-timed-revision')===String(id),i)
    samples.push(Number(await source.getAttribute('data-duration')))
  }
  const sorted=samples.slice(1).sort((a,b)=>a-b)
  const percentile=(p:number)=>sorted[Math.ceil(p*sorted.length)-1]
  const data={engine:info.project.name,version:browser.version(),points:1089,viewport:page.viewportSize(),p50:percentile(.5),p95:percentile(.95),samples}
  console.log('M1_PERFORMANCE '+JSON.stringify(data))
  if(process.env.M1B_EVIDENCE) await writeFile(join(process.env.M1B_EVIDENCE,info.project.name+'-timings.json'),JSON.stringify(data,null,2))
  expect(data.p95).toBeLessThanOrEqual(150)
})

test.describe('Retina 画布',()=>{
  test.use({deviceScaleFactor:2})
  test('两种视口均按 DPR 分配实际像素',async({page})=>{
    await page.goto('/?lang=zh#workbench')
    const canvas=page.locator('canvas')
    for(const width of [1280,620]){
      await page.setViewportSize({width,height:800})
      await expect.poll(()=>canvas.evaluate(node=>{
        const c=node as HTMLCanvasElement
        return c.width===Math.round(c.clientWidth*2) && c.height===Math.round(c.clientHeight*2)
      })).toBe(true)
    }
  })
})
