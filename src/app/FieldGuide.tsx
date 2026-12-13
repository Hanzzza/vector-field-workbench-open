// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { Glyph } from '../editor/Glyph'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { Launch } from '../scene/exhibits'
import { useLanguage } from '../platform/locale'

import { exhibitPreview, type Plate } from '../render/exhibit-plates'

// Keep an entire orbit, including the tangent arrow, inside the small preview.
function constrain(x: number, y: number) {
  const divisor = Math.max(1, Math.hypot(x, y) / 2)
  return { x: x / divisor, y: y / divisor }
}

type Position = { x: number; y: number }
function Probe({ mode, point, set }: { mode: number; point: Position; set: (v: Position) => void }) {
  const zh = useLanguage() === 'zh'
  const { x, y } = point
  const id = useId()
  const pick = (event: PointerEvent<SVGSVGElement>) => {
    const svg = event.currentTarget
    const transform = svg.getScreenCTM()
    if (!transform) return
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse())
    // A touch cannot reliably hit a fractional CSS pixel. Inside the
    // marker's inner radius, pass the exact equilibrium to the workbench.
    set(Math.hypot(p.x, p.y) <= 4 ? { x: 0, y: 0 } : constrain(p.x / 80, -p.y / 80))
  }
  const keyboard = (e: KeyboardEvent<SVGSVGElement>) => {
    const step = e.shiftKey ? 0.5 : 0.1
    if (e.key === 'ArrowLeft') set(constrain(x - step, y))
    else if (e.key === 'ArrowRight') set(constrain(x + step, y))
    else if (e.key === 'ArrowUp') set(constrain(x, y + step))
    else if (e.key === 'ArrowDown') set(constrain(x, y - step))
    else if (e.key === 'Home') set({ x: 0, y: 0 })
    else return
    e.preventDefault()
  }
  const print = (n: number) => (Math.abs(n) < 0.005 ? 0 : n).toFixed(2)
  const length = Math.hypot(x, y)
  return (
    <div className="probe-lab">
      <div className="lab-name">
        <span>F(x, y) = (−y, x)</span>
        <span>{zh ? '旋转场' : 'Rotation field'}</span>
      </div>
      <svg
        viewBox="-235 -185 470 370"
        className="field-grid"
        role="group"
        tabIndex={0}
        aria-label={
          zh
            ? '点击或用方向键移动探针，Home 回到原点'
            : 'Click or use arrow keys to move the probe. Home returns to the origin.'
        }
        onPointerDown={(event) => {
          if (event.isPrimary) {
            event.currentTarget.setPointerCapture(event.pointerId)
            pick(event)
          }
        }}
        onPointerMove={(e) => {
          if (e.isPrimary && e.currentTarget.hasPointerCapture(e.pointerId)) pick(e)
        }}
        onKeyDown={keyboard}
      >
        <defs>
          <pattern id={id} width="40" height="40" patternUnits="userSpaceOnUse">
            <path d="M0 40V0H40" stroke="#25333f" strokeWidth="1" fill="none" />
          </pattern>
        </defs>
        <rect x="-235" y="-185" width="470" height="370" fill={'url(#' + id + ')'} />
        <path d="M-235 0h470M0-185v370" stroke="#506074" strokeWidth=".8" />
        <g fontSize="11" fill="#a5bacb">
          <text x="221" y="-6">
            x
          </text>
          <text x="6" y="-170">
            y
          </text>
        </g>
        {mode === 0
          ? Array.from({ length: 13 * 11 }, (_, i) => {
              const u = (i % 13) - 6,
                v = Math.floor(i / 13) - 5,
                m = Math.hypot(u, v)
              if (!m) return null
              const len = m * 2.9 + 5
              return (
                <path
                  key={i}
                  d={'M' + -len / 2 + ' 0h' + len + 'm-5-2.4L' + len / 2 + ' 0l-5 2.4'}
                  transform={
                    'translate(' +
                    u * 36 +
                    ' ' +
                    v * 36 +
                    ') rotate(' +
                    (Math.atan2(-u, v) * 180) / Math.PI +
                    ')'
                  }
                  fill="none"
                  stroke={'hsl(' + (199 - m * 4.5) + ' 81% 65%)'}
                  strokeWidth="1.35"
                  strokeLinecap="round"
                />
              )
            })
          : Array.from({ length: 11 }, (_, i) => {
              const r = (i + 1) * 24
              return (
                <g key={i} fill="none" stroke={'hsl(' + (198 - i * 4) + ' 78% 65%)'}>
                  <circle r={r} opacity={mode === 2 ? 0.22 : 0.64} />
                  {mode === 1 &&
                    Array.from({ length: 4 }, (_, j) => (
                      <path
                        key={j}
                        transform={'rotate(' + (i * 42 + j * 90) + ')'}
                        d={'M' + (r - 3) + ' 4l3 -7 3 7'}
                        strokeWidth="1.6"
                      />
                    ))}
                </g>
              )
            })}
        <circle
          r={length * 80}
          fill="none"
          stroke="#ffe480"
          strokeDasharray="2 4"
          opacity={mode !== 0 ? 0.96 : 0.48}
        />
        <g transform={'translate(' + x * 80 + ' ' + -y * 80 + ')'}>
          <path d={'M0 ' + y * 80 + 'V0h' + -x * 80} stroke="#f6c80092" fill="none" strokeDasharray="4 4" />
          {length > 0.05 && (
            <g transform={'rotate(' + (Math.atan2(-x, -y) * 180) / Math.PI + ')'}>
              <path d={'M0 0h' + length * 19} stroke="#ffcf00" strokeWidth="2" />
              <path transform={'translate(' + length * 19 + ',0)'} d="M-4-4 6 0-4 4Z" fill="#ffcf00" />
            </g>
          )}
          <circle r="10" fill="#f6c80032" stroke="#f6c800" strokeWidth="1.05" />
          <circle r="4.5" fill="#f6c800" stroke="#10151e" strokeWidth="2" />
        </g>
        {mode === 2 && (
          <g key={x + ':' + y} className="lab-particle">
            {length > 0.15 &&
              Array.from({ length: 26 }, (_, i) => (
                <circle
                  key={i}
                  transform={'rotate(' + (i + 1) * 1.55 + ')'}
                  cx={x * 80}
                  cy={-y * 80}
                  r={3 - i * 0.088}
                  fill="#9df0ff"
                  opacity={0.82 - i * 0.031}
                />
              ))}
            <circle cx={x * 80} cy={-y * 80} r="11" fill="#caf6ff38" />
            <circle cx={x * 80} cy={-y * 80} r="4.6" fill="#f6fcff" />
          </g>
        )}
      </svg>
      <div className="lab-meters" aria-live="polite">
        <div>
          <span>(x, y)</span>({print(x)}, {print(y)})
        </div>
        <div>
          <span>F(x, y)</span>({print(-y)}, {print(x)})
        </div>
        <div>
          <span>|F|</span>
          {print(length)}
        </div>
      </div>
    </div>
  )
}

function Sample({
  name,
  title,
  caption,
  dimension,
  launch,
}: {
  name: Plate
  title: string
  caption: string
  dimension: string
  launch: Launch
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const timer = useRef(0)
  const [hover, setHover] = useState(false)
  const [focus, setFocus] = useState(false)
  const [visible, setVisible] = useState(false)
  const [near, setNear] = useState(false)
  const active = hover || focus
  const preview = useRef<ReturnType<typeof exhibitPreview>>(undefined)
  useEffect(() => {
    const el = canvas.current!
    let onScreen = false
    const update = () => setVisible(onScreen && !document.hidden)
    const observer = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting
      update()
    })
    // Prepare one still as the guide approaches. Only animate inside the viewport.
    const warm = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setNear(true)
        warm.disconnect()
      }
    }, { rootMargin: '0px 0px 90% 0px' })
    const prepare = () => setNear(true)
    window.addEventListener('vf-approach', prepare)
    warm.observe(el)
    observer.observe(el)
    document.addEventListener('visibilitychange', update)
    return () => {
      document.removeEventListener('visibilitychange', update)
      observer.disconnect()
      warm.disconnect()
      window.removeEventListener('vf-approach', prepare)
    }
  }, [])
  useEffect(() => {
    if (!near && !visible) return
    const el = canvas.current!
    if (!preview.current) {
      const low = navigator.hardwareConcurrency <= 4
      const scale = Math.min(low ? 1 : 2, Math.max(1, el.clientWidth * devicePixelRatio / 640))
      el.width = Math.round(640 * scale)
      el.height = Math.round(390 * scale)
    } else if (!active || !visible) return
    const draw = (preview.current ??= exhibitPreview(canvas.current!, name))
    draw?.(timer.current)
    if (!active || !visible || !draw) return
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    let id = 0,
      prev = performance.now()
    function frame(t: number) {
      if (!motion.matches && !document.hidden && t - prev >= 1000 / 33) {
        timer.current += Math.min((t - prev) / 1000, 0.08)
        draw?.(timer.current)
        prev = t
      }
      if (!motion.matches) id = requestAnimationFrame(frame)
    }
    id = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(id)
  }, [near, visible, active, name])
  return (
    <button
      className="field-sample"
      onClick={() => launch(name)}
      onPointerEnter={(event) => setHover(event.pointerType !== 'touch')}
      onPointerLeave={() => setHover(false)}
      onFocus={() => setFocus(true)}
      onBlur={() => setFocus(false)}
    >
      <canvas ref={canvas} aria-hidden="true" width="1280" height="780" />
      <span className="sample-caption">
        <small>{dimension}</small>
        <strong>
          {title}
          <svg
            width="20"
            height="20"
            aria-hidden="true"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <path d="M3 17 17 3M3 3h14v14" />
          </svg>
        </strong>
        <span>{caption}</span>
      </span>
    </button>
  )
}

export function FieldGuide({ launch }: { launch: Launch }) {
  const zh = useLanguage() === 'zh'
  const prefix = useId()
  const [mode, choose] = useState(0)
  const [point, set] = useState({ x: 1.1, y: 0.7 })
  const sections = zh
    ? [
        [
          '看一个点的方向',
          '拖动图中的黄点。向量 F 与半径垂直，离中心越远，箭头越长。把它移到原点，向量就变成了零。',
        ],
        [
          '沿着流线走',
          '在原点以外，这个旋转场的流线是同心圆，切线就是当地的向量方向。开场里的亮点也是沿场线移动，只指示方向。',
        ],
        ['跟踪粒子', '白点从你选的位置出发。这个场里，粒子离中心越远，速度越大，绕一圈所需的时间却相同。'],
      ]
    : [
        [
          'Read an arrow',
          'Move the yellow point. Its arrow is tangent to a circle and gets longer farther from the center. Move to the origin and the vector vanishes.',
        ],
        [
          'Trace a streamline',
          'Away from the center, each streamline is a circle. Its tangent follows the field. In the opening, the lights indicate direction only.',
        ],
        [
          'Follow a particle',
          'The white dot starts at your point. Particles farther out move faster, yet every orbit takes the same time.',
        ],
      ]
  return (
    <>
      <section id="guide" className="intro-guide" aria-labelledby="guide-title">
        <div className="guide-copy">
          <div className="site-eyebrow">
            <i />
            {zh ? '交互入门' : 'HOW IT WORKS'}
          </div>
          <h2 id="guide-title">{zh ? '从一个点读懂场' : 'Read a field.'}</h2>
          <p>
            {zh
              ? '想象空间中的每个点都有一支小箭头，合在一起就是向量场。先用三种方式观察这个旋转场，再到工作台试试自己的方程。'
              : 'Imagine a tiny arrow at every point. Together they form a vector field. Explore the same rotation three ways, then try your own equation.'}
          </p>
          <div className="guide-steps">
            {sections.map(([label, info], i) => (
              <div key={i}>
                <button aria-expanded={i === mode} aria-controls={prefix + i} onClick={() => choose(i)}>
                  <span aria-hidden="true">0{i + 1}</span>
                  {label}
                  <span aria-hidden="true"><Glyph name={i === mode ? 'minus' : 'plus'} /></span>
                </button>
                <p hidden={i !== mode} id={prefix + i}>
                  {info}
                </p>
              </div>
            ))}
          </div>
          <button
            className="try-field"
            onClick={() =>
              launch(mode === 1 ? 'rotation-lines' : mode === 2 ? 'rotation-particles' : 'rotation', {
                probe: [point.x, point.y],
              })
            }
          >
            {zh ? '在工作台打开旋转场' : 'Open this field'} <Glyph name="out" />
          </button>
        </div>
        <Probe mode={mode} point={point} set={set} />
      </section>
      <section id="examples" className="example-gallery" aria-labelledby="example-title">
        <div className="site-eyebrow">
          <i />
          {zh ? '可编辑示例' : 'FIELD GALLERY'}
        </div>
        <div className="gallery-heading">
          <h2 id="example-title">{zh ? '从一个方程开始' : 'Start with an example.'}</h2>
          <p>
            {zh
              ? '选择示例后可直接修改方程或输入 LaTeX。旋转三维视图、放置切片、播放时间轴，再将结果导出为矢量图、图片或动图。'
              : 'Open a scene and edit the math in plain text or LaTeX. Orbit in 3D, take a slice, or play through time. Export the result as SVG, PNG, GIF or APNG.'}
          </p>
        </div>
        <div className="sample-set">
          <Sample
            name="vortices"
            launch={launch}
            title={zh ? '行波涡旋' : 'Traveling vortices'}
            dimension={zh ? '二维 · 标量旋度' : '2D / CURL'}
            caption={
              zh
                ? '播放时间轴，观察旋度相反的涡旋向右移动。'
                : 'Play the timeline to see alternating vortices travel to the right.'
            }
          />
          <Sample
            name="helix"
            launch={launch}
            title={zh ? '三维螺旋场' : 'Helical flow'}
            dimension={zh ? '三维 · 流动粒子' : '3D / PARTICLES'}
            caption={
              zh
                ? '旋转视角，看看匀速上升如何把圆周变成螺旋线。'
                : 'Orbit the field to see how a steady rise turns circles into helices.'
            }
          />
          <Sample
            name="saddle"
            launch={launch}
            title={zh ? '鞍点' : 'Saddle point'}
            dimension={zh ? '二维 · 光迹' : '2D / LIGHT TRAILS'}
            caption={
              zh
                ? '沿纵轴汇入，沿横轴散开。留意原点附近的流向。'
                : 'Watch the flow converge along one axis and diverge along the other.'
            }
          />
        </div>
      </section>
    </>
  )
}
