import { useLanguage } from '../platform/locale'
import { ui } from '../platform/messages'
import { useLayoutEffect, useRef, useState, useMemo } from 'react'
import type { SampleBatch, PlotStyle, XYZ } from '../contracts'
import { lift, planeIndices } from '../field/space'
import { domain } from '../render/scales'
import { figure } from '../render/figure'
import { fieldGeometry } from '../render/field'
import { viewport } from '../render/geometry'
import { paint } from '../render/canvas'
import { home } from '../scene/defaults'

export function SliceMap({
  slice,
  style,
  pick,
  expanded,
}: {
  expanded?: boolean
  slice: NonNullable<SampleBatch['slice']>
  style: PlotStyle
  pick: (p: XYZ) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null),
    [size, setSize] = useState([560, 360])
  const language=useLanguage()
  const colors = useMemo(() => domain(slice.batch.magnitudes,style.range), [slice,style.range])
  const geom = useMemo(() => fieldGeometry(slice.axes, slice.batch, style, colors), [slice, style, colors])
  const camera = home(slice.axes),
    [i, j] = planeIndices(slice.plane)
  useLayoutEffect(() => {
    const el = canvas.current!,
      ro = new ResizeObserver(() => setSize([Math.max(1, el.clientWidth), Math.max(1, el.clientHeight)]))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useLayoutEffect(() => {
    const f = figure(size[0], size[1], slice.axes, geom, camera, style, colors,true,false,language)
    f.labels = f.labels.map((l) => ({
      ...l,
      text:
        l.text === 'x'
          ? 'xyz'[i]
          : l.text === 'y'
            ? 'xyz'[j]
            : l.text.replaceAll('|F|', '|F∥|').replace(ui('局部场强'), ui('切向场强')),
    }))
    const d = window.devicePixelRatio || 1
    paint(canvas.current!, f, Math.round(size[0] * d), Math.round(size[1] * d))
  }, [size, slice, geom, style, colors, language])
  return (
    <div className="slice-figure" data-expanded={expanded || undefined}>
      <strong>
        {slice.plane.mode === 'densityB'
          ? ui('切片投影流线')
          : slice.plane.mode === 'densityA'
            ? ui('切片切向场强面密度')
            : ui('切片投影箭头')}
      </strong>
      <small>
        　{slice.plane.axis} = {slice.plane.value}{ui(' · 水平 ')}{'xyz'[i]}{ui(' / 竖直 ')}{'xyz'[j]}{ui(' · 强度取切向模长 |F∥|，点击查询完整场')}
      </small>
      <canvas
        aria-label={ui('二维切片画布')}
        className="slice-map"
        ref={canvas}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect(),
            view = viewport(size[0], size[1], slice.axes, camera, slice.batch.flow?.mode)
          const p = view.world([e.clientX - r.left, e.clientY - r.top])
          if (slice.axes.every((a, i) => p[i] >= a.min && p[i] <= a.max)) pick(lift(slice.plane, p))
        }}
      />
    </div>
  )
}
