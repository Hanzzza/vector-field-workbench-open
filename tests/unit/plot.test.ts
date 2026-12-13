import { describe,expect,it } from 'vitest'
import { endpoint,lengthMapping,viewport } from '../../src/render/geometry'
import { probe } from '../../src/field/probe'
import { grid,sample } from '../../src/field/sample'
import { compile } from '../../src/math/evaluate/program'
import { parse } from '../../src/math/language/parse'
import type { Program } from '../../src/contracts'
import type { Point } from '../../src/render/geometry'

function program(text: string) {
  const result = parse({text,dialect:'text'})
  if (!result.ok) throw new Error(result.diagnostic.message)
  return compile(result.node)
}
const plans: [Program,Program] = [program('-y'),program('x')]
const batch = sample({id:0,axes:grid,programs:plans})

describe('Canvas 世界坐标几何',()=>{
  it.each([[860,460],[360,690]])('等比例投影 %s × %s，轴上四支箭头的实际端点', (w,h)=>{
    const view = viewport(w,h,grid)
    const mapping = lengthMapping(grid,batch.magnitudes)
    const scale = Math.min((w-72)/4,(h-88)/4)
    const s = 0.82*0.125/Math.sqrt(8)
    const origin: Point = [w/2,h/2-10]
    expect(view.pixel([1,0])[0]-origin[0]).toBeCloseTo(origin[1]-view.pixel([0,1])[1],12)
    for (const position of [[1,0],[0,1],[-1,0],[0,-1]] as Point[]) {
      const [x,y] = position
      const index = ((y+2)*8)*33+(x+2)*8
      const actual = endpoint(view,position,mapping.offset(batch.components[0][index],batch.components[1][index]))
      const expected: Point = [origin[0]+scale*(x-s*y),origin[1]-scale*(y+s*x)]
      expect(Math.hypot(actual[0]-expected[0],actual[1]-expected[1])).toBeLessThanOrEqual(1)
      const inverse = view.world(actual)
      expect(inverse[0]).toBeCloseTo(x-s*y,12)
      expect(inverse[1]).toBeCloseTo(y+s*x,12)
    }
  })
  it('全图线性，最长不超过一格，标尺使用相同的映射',()=>{
    const mapping = lengthMapping(grid,batch.magnitudes)
    const unit = Math.hypot(...mapping.offset(0,1))
    for (let i=0;i<batch.status.length;i++) {
      const drawn = Math.hypot(...mapping.offset(batch.components[0][i],batch.components[1][i]))
      expect(drawn).toBeLessThanOrEqual(0.125)
      if(batch.magnitudes[i]) expect(Math.abs(drawn / unit / batch.magnitudes[i]-1)).toBeLessThanOrEqual(0.01)
    }
    expect(mapping.offset(mapping.reference,0)[0]).toBeCloseTo(unit*Math.sqrt(8),14)
  })
  it('极小场不溢出，零场与全无效图没有虚构的参考模长',()=>{
    expect(lengthMapping(grid,new Float64Array([1e-320])).offset(1e-320,0)[0]).toBeCloseTo(.82*.125, 13)
    expect(lengthMapping(grid,new Float64Array([0,NaN])).reference).toBe(0)
  })
})
describe('探针使用提交的计划',()=>{
  it('非格点达到 1e-12 精度，原点为合法零',()=>{
    const [x,y] = [0.123456789,0.987654321]
    const result = probe(plans,[x,y])
    expect(result.values).toEqual([-y,x])
    expect(Math.abs(result.magnitude - Math.sqrt(x*x+y*y))).toBeLessThan(1e-12)
    expect(probe(plans,[0,0]).magnitude).toBe(0)
  })
  it('除零定位及有效分量与网格一致',()=>{
    const p: [Program,Program] = [program('1/(x^2+y^2)'),program('x')]
    const result=probe(p,[0,0])
    expect(result.error).toEqual(sample({id:1,axes:grid,programs:p}).errors.get(544))
    expect(result.error?.span).toEqual({start:2,end:11})
    expect(result.values[1]).toBe(0)
  })
})
