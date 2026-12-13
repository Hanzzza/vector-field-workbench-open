import { launchPool, poolSize, disposeFrames, type Port } from '../../src/workers/pool'
import type { SequenceSpec } from '../../src/contracts'

// Stop the clock before independent, full-archive checks. Include calibration,
// all production workers, geometric packing, transfers and pool shutdown.
export function run(url: string, spec: SequenceSpec) {
  const threads = poolSize(navigator.hardwareConcurrency)
  return new Promise((resolve, reject) => {
    const started = performance.now()
    launchPool(spec, threads, () => new Worker(url,{type:'module'}) as Port, {
      progress() {}, error: reject, ready(cache) {
        const ms = performance.now() - started, geometry: number[] = []
        let maxError = 0, checks = 0, maxTimeError = 0, bitmapFrames = 0
        for(let k=0;k<spec.count;k++) {
          const frame=cache.frames[k], t=10*k/59
          maxTimeError=Math.max(maxTimeError,Math.abs(frame.time-t))
          if('image' in frame) bitmapFrames++
          const lines=frame.curves, volume=frame.batch.density3
          const vertices=lines?.vertices ?? volume?.samples ?? frame.arrows!
          const stride=lines ? lines.dimension+1 : volume ? 8 : 5
          const three=spec.request.axes.length===3
          const st=Math.sin(t),ct=Math.cos(t)
          geometry.push(lines ? vertices.length/stride - lines.ends.length : vertices.length/stride)
          for(let i=0;i<vertices.length;i+=stride) {
            const x=vertices[i],y=vertices[i+1]
            if(three) {
              const z=vertices[i+2],a=-y*ct,b=x*ct,c=st+z,m=Math.hypot(a,b,c)
              maxError=Math.max(maxError,Math.abs(vertices[i+(lines?3:6)]-m))
              if(volume) maxError=Math.max(maxError,Math.abs(a/m-vertices[i+3]),Math.abs(b/m-vertices[i+4]),Math.abs(c/m-vertices[i+5]))
            } else if(lines) {
              const a=Math.PI*(x-0.6*t),b=Math.PI*y
              const m=Math.hypot(Math.sin(a)*Math.cos(b),-Math.cos(a)*Math.sin(b))
              maxError=Math.max(maxError,Math.abs(vertices[i+2]-m))
            } else {
              const a=ct*x-0.5*y,b=ct*y+0.5*x,m=Math.hypot(a,b)
              maxError=Math.max(maxError,Math.abs(a/m-vertices[i+2]),Math.abs(b/m-vertices[i+3]))
            }
            checks++
          }
        }
        disposeFrames(cache.frames)
        if(maxTimeError || bitmapFrames!==0) return reject(Error('frame/time mismatch'))
        resolve({ms,threads,bytes:cache.bytes,scale:cache.scale,geometry,checks,maxError,maxTimeError,bitmapFrames})
      }
    })
  })
}
