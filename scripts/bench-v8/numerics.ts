// Reuse the public entry points and exactly the same deterministic samples on both versions.
import { fieldDocument, defaultSettings, defaultFlow, defaultVolumeDensity } from '../../src/scene/defaults'
import { presets } from '../../src/scene/presets'
import { analyze } from '../../src/math/binding/document'
import { compileField, evaluate, workspace } from '../../src/math/evaluate/program'
import { fieldEvaluator } from '../../src/field/calculus'
import { exactVelocity } from '../../src/field/velocity'
import { grid, sample } from '../../src/field/sample'
import { integrate } from '../../src/field/streamline'
import { integrate3, globalStreamlines } from '../../src/field/streamline3'
import { integratePath } from '../../src/field/pathline'
import { sampleVolumeDensity } from '../../src/field/volume-density'
import { flowGeometry } from '../../src/field/flow'
import { background, marchingSquares } from '../../src/field/background'
import type { FieldDocument, XY, XYZ, PlaneAxes, SampleRequest, VolumeAxes } from '../../src/contracts'
import { Tracers } from '../../src/render/advection'

const settings = defaultSettings(), cube = settings.volume.axes
function request(draft: FieldDocument, time=1.375): SampleRequest {
  const {programs,definitions,model}=compileField(analyze(draft))
  return {id:1,programs,axes:programs.length===2 ? grid : cube,environment:{model,definitions,values:{a:1.7},time},
    analysisSettings:{...settings.analysis,source:'magnitude',levels:11}}
}
function potential(formula:string){
  const d=fieldDocument()
  d.kind='potential'
  d.potential.text=formula
  return request(d)
}
const scene=(name:string)=>request(presets.find(p=>p.name===name)!.draft)
const dip=scene('电偶极子（三维截面）'), twist=scene('含时扭转场'), wave=scene('行波涡旋'), breath=scene('呼吸源汇')
const scalar=request(fieldDocument('sin(x*y)+cos(x^2-y^2)+sqrt(1+x^4+y^4)','0'))
const smooth=potential('exp(x*y)+sin(x)-cos(y)')
const field=(r:SampleRequest)=>fieldEvaluator(r.programs,r.environment)
const fast=(r:SampleRequest)=>exactVelocity(r.programs,r.environment)
const plain=field(dip), jet=field(wave), hessian=field(smooth), velocity=fast(twist), dipole=fast(dip)
const stack=workspace(scalar.programs)
const size=10000
const xy=Array.from({length:size},(_,k):XY=>[Math.sin(k*.71)*1.3,Math.cos(k*.42)*1.7])
const out=new Float64Array(3)
const contourAxes:PlaneAxes=[{min:-2,max:2,count:321},{min:-2,max:2,count:321}]
const data=Float64Array.from({length:321*321},(_,i)=>Math.sin((i%321)/45)*Math.cos(Math.floor(i/321)/48))
const levels=Array.from({length:15},(_,i)=>(i-7)/8)
const seeds:XY[]=Array.from({length:64},(_,i)=>[.4+.02*i,0])
const rot=([x,y]:XY):XY=>[-y,x]
const helix=([x,y]:XYZ):XYZ=>[-y,x,1]
const spatial=(p:XYZ):XYZ=>{velocity(...p,out);return [out[0],out[1],out[2]]}
const pf={point:[1,0] as XY,time:0,duration:4.35}
const swirl=([x,y]:XY,t:number)=>[-(1+t*.25)*y,(1+t*.25)*x]
function sum(values:ArrayLike<number>) {
  let s=0
  for(let i=0;i<values.length;i++) if(Number.isFinite(values[i])) s+=values[i]
  return s
}
const cases: Record<string,()=>number> = {
  scalar200k(){
    let s=0
    for(let j=0;j<20;j++) for(let i=0;i<size;i++){
      const r=evaluate(scalar.programs[0],xy[i],stack)
      if('reason' in r) throw Error('invalid scalar')
      s+=r.value
    }
    return s
  },
  vector100k(){
    let s=0
    for(let j=0;j<10;j++) for(let i=0;i<size;i++){
      const v=plain.value(xy[i]).values
      s+=v[0]+v[1]
    }
    return s
  },
  velocity500k(){
    let s=0
    for(let j=0;j<50;j++) for(let i=0;i<size;i++){
      velocity(xy[i][0],xy[i][1],j*.04,out)
      s+=out[0]+out[1]+out[2]
    }
    return s
  },
  ad30k(){
    let s=0
    for(let j=0;j<3;j++) for(let i=0;i<size;i++){
      const d=jet.differential(xy[i])
      if('error' in d) throw Error('invalid derivative')
      s+=d.div+Number(d.curl)
    }
    return s
  },
  hessian30k(){
    let s=0
    for(let j=0;j<3;j++) for(let i=0;i<size;i++){
      const d=hessian.differential(xy[i])
      if('error' in d) throw Error('invalid Hessian')
      s+=d.div+d.jacobian[0][1]
    }
    return s
  },
  grid3D33(){return sum(sample({...twist,axes:cube.map(a=>({...a,count:33})) as unknown as VolumeAxes}).magnitudes)},
  circle64(){return seeds.reduce((s,p)=>s+integrate(rot,grid,p).points.length,0)},
  helix64(){return seeds.reduce((s,p)=>s+integrate3(helix,cube,[...p,0]).points.length,0)},
  path64(){return seeds.reduce((s,p)=>s+integratePath(swirl,grid,{...pf,point:p}).points.length,0)},
  linePlacement2D(){
    const g=flowGeometry({...wave,flow:{...defaultFlow(),mode:'densityB'}})!
    return g.lines.reduce((n,l)=>n+l.points.length-1,0)
  },
  linePlacement3D(){return globalStreamlines(spatial,cube,64).reduce((n,l)=>n+l.points.length-1,0)},
  poisson2D(){return flowGeometry({...breath,flow:{...defaultFlow(),mode:'densityA'}})!.arrows.length},
  poisson3D(){return sampleVolumeDensity(cube,velocity,defaultVolumeDensity()).samples.length/8},
  marching321(){return marchingSquares(contourAxes,data,levels).length},
  magnitude141(){return background(dip)!.lines.length},
  curl141(){return background({...wave,analysisSettings:{...wave.analysisSettings!,source:'curl'}})!.lines.length}
}
export function measureCPU() {
  const records:Record<string,unknown>={}
  for (const [name,run] of Object.entries(cases)) {
    run();run()
    const samplesMs:number[]=[]
    let checksum=0
    for(let n=0;n<7;n++){
      const start=performance.now()
      checksum=run()
      samplesMs.push(performance.now()-start)
      if(!Number.isFinite(checksum)) throw Error(name+' returned nonfinite result')
    }
    const ms=[...samplesMs].sort((a,b)=>a-b)[3]
    records[name]={ms,samplesMs,checksum}
    console.log(name,ms.toFixed(2)+' ms',checksum)
  }
  return records
}

function innerPoles() {
  // Same visualization settings as the historical 10x particle check, plus
  // independent physical direction and mirror checks on all three rings.
  const n=192,cloud=new Tracers(n,grid,sample(dip),dipole,()=>.7)
  cloud.setPixelScale(1600)
  const other = new Float64Array(3)
  let maxAngle=0,symmetry=0,relativeVector=0,turn=0,chords=0
  for(let i=0;i<n;i++){
    const pole=i%2?.5:-.5,r=[.005,.018,.04][i%3],theta=Math.PI*Math.floor(i/6)/16
    const x=pole+r*Math.cos(theta),y=r*Math.sin(theta)
    cloud.positions.set([x,y,0],3*i)
    if(!dipole(x,y,0,out)||!dipole(-x,y,0,other))throw Error('inner ring undefined')
    symmetry=Math.max(symmetry,Math.abs(out[0]-other[0]),Math.abs(out[1]+other[1]))
    const u=Math.hypot(x-.5,y)**3,v=Math.hypot(x+.5,y)**3
    const a=(x-.5)/u-(x+.5)/v,b=y/u-y/v
    relativeVector=Math.max(relativeVector,Math.hypot(out[0]-a,out[1]-b)/Math.hypot(a,b))
    maxAngle=Math.max(maxAngle,Math.abs(Math.atan2(a*out[1]-b*out[0],a*out[0]+b*out[1])))
  }
  const previous=new Float64Array(n*2)
  for(let f=0;f<12;f++){
    cloud.step(1/60,{...settings.animation,speed:2.8})
    for(let i=0;i<n;i++){
      let x=cloud.previous[3*i],y=cloud.previous[3*i+1]
      if(!cloud.steps[i]) previous[2*i]=previous[2*i+1]=0
      for(let j=0;j<cloud.steps[i];j++){
        const k=i*12+j*3,X=cloud.vertices[k],Y=cloud.vertices[k+1]
        const a=previous[2*i],b=previous[2*i+1],dx=X-x,dy=Y-y
        if(a||b) turn=Math.max(turn,Math.abs(Math.atan2(a*dy-b*dx,a*dx+b*dy)))
        previous[2*i]=dx;previous[2*i+1]=dy;x=X;y=Y;chords++
      }
    }
  }
  return {symmetry,maxAngleRadians:maxAngle,relativeVector,turnDegrees:turn*180/Math.PI,chords}
}
function poisson() {
  const a=flowGeometry({...breath,flow:{...defaultFlow(),mode:'densityA'}})!.arrows
  const b=sampleVolumeDensity(cube,velocity,defaultVolumeDensity()).samples
  let min2=Infinity,min3=Infinity
  for(let i=0;i<a.length;i++)for(let j=0;j<i;j++){
    const p=a[i].point,q=a[j].point
    min2=Math.min(min2,Math.hypot(p[0]-q[0],p[1]-q[1])/Math.max(a[i].spacing,a[j].spacing))
  }
  for(let i=0;i<b.length;i+=8)for(let j=0;j<i;j+=8){
    const dx=b[i]-b[j],dy=b[i+1]-b[j+1],dz=b[i+2]-b[j+2]
    const r=Math.max(b[i+7],b[j+7])
    min3=Math.min(min3,(dx*dx+dy*dy+dz*dz)/(r*r))
  }
  return {arrows2D:a.length,minSpacingRatio2D:min2,arrows3D:b.length/8,minSpacingRatio3D:Math.sqrt(min3)}
}
export function accuracy() {
  let count=0
  const circle=integrate(p=>{count++;return rot(p)},grid,[1,0])
  const drift=Math.max(...circle.points.map(([x,y])=>Math.abs(Math.hypot(x,y)-1)))
  const gap=Math.hypot(circle.points.at(-1)![0]-1,circle.points.at(-1)![1])
  const spiral=integrate3(helix,cube,[1,0,0])
  const helixError=Math.max(...spiral.points.map(([x,y,z])=>Math.hypot(x-Math.cos(z),y-Math.sin(z))))
  const boundary3D=Math.max(Math.abs(spiral.points[0][2]+2),Math.abs(spiral.points.at(-1)![2]-2))
  const ray=integrate(()=>[1,.313],grid,[.137,.421])
  const boundary2D=Math.max(Math.abs(ray.points[0][0]+2),Math.abs(ray.points.at(-1)![0]-2))
  const exactHit=integratePath(()=>[1,.313],grid,{...pf,point:[.137,.421]})
  const path=integratePath(swirl,grid,pf)
  const angle=pf.duration+pf.duration**2/8,p=path.points.at(-1)!
  const pathEndpoint=Math.hypot(p[0]-Math.cos(angle),p[1]-Math.sin(angle))
  let grad=0,hess=0,div=0,curl=0,scalarError=0,vectorError=0
  const arbitrary=field(request(fieldDocument('sin(x*y)+x^3','cos(x*y)+y^3')))
  for(const point of xy){
    const [x,y]=point,g=hessian.value(point).values,h=hessian.differential(point),e=Math.exp(x*y)
    const d=arbitrary.differential(point)
    if('error' in h||'error' in d) throw Error('undefined')
    grad=Math.max(grad,Math.abs(g[0]-(e*y+Math.cos(x))),Math.abs(g[1]-(e*x+Math.sin(y))))
    const ref=[e*y*y-Math.sin(x),e*(1+x*y),e*(1+x*y),e*x*x+Math.cos(y)]
    h.jacobian.flat().forEach((v,i)=>hess=Math.max(hess,Math.abs(v-ref[i])))
    div=Math.max(div,Math.abs(d.div-(y*Math.cos(x*y)-x*Math.sin(x*y)+3*(x*x+y*y))))
    curl=Math.max(curl,Math.abs(Number(d.curl)-(-y*Math.sin(x*y)-x*Math.cos(x*y))))
    const r=evaluate(scalar.programs[0],point,stack)
    if('reason' in r)throw Error('undefined')
    scalarError=Math.max(scalarError,Math.abs(r.value-(Math.sin(x*y)+Math.cos(x*x-y*y)+Math.sqrt(1+x**4+y**4))))
    velocity(x,y,.16,out)
    const t=1.375
    vectorError=Math.max(vectorError,Math.abs(out[0]+y*Math.cos(t)),Math.abs(out[1]-x*Math.cos(t)),Math.abs(out[2]-(Math.sin(t)+.16)))
  }
  const contours=marchingSquares(contourAxes,data,levels)
  let maxContourError=0
  for(const {a,b,level} of contours) for(const [x,y] of [a,b])
    maxContourError=Math.max(maxContourError,Math.abs(Math.sin((x+2)*80/45)*Math.cos((y+2)*80/48)-level))
  const heat=background(dip)!
  const result={circle:{closed:circle.closed,drift,gap,segments:circle.points.length-1,calls:count},
    helixError,boundary3D,boundary2D,particleHitTimeError:Math.abs(exactHit.times.at(-1)!-(2-.137)),
    pathEndpoint,pathSteps:path.points.length-1,pathStop:path.stop,
    AD:{grad,hess,div,curl,points:size},scalarError,vectorError,
    dipole:innerPoles(),poisson:poisson(),contour:{segments:contours.length,maxContourError,heatValid:heat.valid,heatSamples:heat.values.length}}
  if(path.stop!=='duration'||!circle.closed||!Number.isFinite(pathEndpoint+helixError+grad+hess+div+curl+drift+maxContourError))throw Error('invalid benchmark')
  return result
}
