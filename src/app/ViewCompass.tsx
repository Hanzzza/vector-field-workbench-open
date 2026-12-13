// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { useImperativeHandle, useRef, useState, type Ref } from 'react'
import { useLanguage } from '../platform/locale'
import { compassAxes, nextPole, type AxisName, type Pole, type compassLayout } from '../render/orientation'

type Key = AxisName | 'iso'
export type CompassHandle = { place: (tips: ReturnType<typeof compassLayout>) => void }
export function ViewCompass({
  ref,
  aligned,
  turn,
  hidden,
}: {
  ref: Ref<CompassHandle>
  hidden: boolean
  aligned?: Pole | 'iso'
  turn: (target: Pole | 'iso') => void
}) {
  const zh = useLanguage() === 'zh'
  const [hover, hint] = useState<Key>()
  const dial = useRef<HTMLDivElement>(null)
  const taps = useRef<{ key: Key; time: number } | undefined>(undefined)
  const touchAt = useRef(-Infinity)
  // No state updates while OrbitControls is dragging or the camera is flying.
  useImperativeHandle(
    ref,
    () => ({
      place(tips) {
        const root = dial.current!
        for (const { axis, dx, dy, x, y } of tips) {
          const group = root.querySelector<SVGGElement>('[data-arm="' + axis + '"]')!
          const position = dx + ' ' + dy
          group.children[0].setAttribute('d', 'M0 0 L' + -dx * 0.78 + ' ' + -dy * 0.78)
          group.children[1].setAttribute('d', 'M0 0 L' + position)
          group.children[2].setAttribute('d', 'M' + position + ' L' + x + ' ' + y)
          const knob = root.querySelector<HTMLButtonElement>('[data-pole="' + axis + '"]')!
          knob.style.translate = x + 'px ' + y + 'px'
        }
      },
    }),
    [],
  )
  function label(key: Key) {
    if (key === 'iso') return zh ? '双击回到等轴视图' : 'Double-click for isometric view'
    const pole = nextPole(key, aligned)
    if (aligned?.endsWith(key)) return zh ? '双击翻转至 ' + pole : 'Double-click to flip to ' + pole
    return zh ? '双击对齐 ' + pole + ' 视图' : 'Double-click to align to ' + pole
  }
  return (
    <div
      className="view-compass"
      hidden={hidden}
      ref={dial}
      role="group"
      aria-label={zh ? '视角舵盘' : 'View compass'}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <svg aria-hidden="true" viewBox="-60 -60 120 120" width="120" height="120">
        <circle r="58.5" stroke="var(--edge)" fill="var(--canvas)" fillOpacity=".94" />
        <path d="M0 -58v5M58 0h-5M0 58v-5M-58 0h5" stroke="var(--muted)" />
        {compassAxes.map((axis) => (
          <g
            data-arm={axis}
            key={axis}
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="1.5"
            fill="none"
          >
            <path strokeDasharray="2 4" opacity=".54" />
            <path />
            <path strokeDasharray="1 3" />
          </g>
        ))}
      </svg>
      {([...compassAxes, 'iso'] as const).map((key) => {
        const current = key === 'iso' ? aligned === 'iso' : !!aligned?.endsWith(key)
        const activate = () => turn(key === 'iso' ? 'iso' : nextPole(key, aligned))
        return (
          <button
            type="button"
            key={key}
            data-pole={key}
            aria-label={label(key)}
            aria-pressed={current}
            onPointerEnter={() => hint(key)}
            onPointerLeave={() => hint(undefined)}
            onFocus={() => hint(key)}
            onBlur={() => hint(undefined)}
            onClick={(e) => {
              if (!e.detail) activate()
            }}
            onDoubleClick={(e) => {
              e.preventDefault()
              if (performance.now() - touchAt.current > 600) activate()
            }}
            onPointerUp={(e) => {
              if (e.pointerType !== 'touch') return
              const time = (touchAt.current = performance.now())
              if (taps.current?.key === key && time - taps.current.time < 480) {
                taps.current = undefined
                activate()
              } else taps.current = { key, time }
            }}
          >
            {key === 'iso' ? (
              <svg
                viewBox="0 0 16 16"
                width="15"
                height="15"
                fill="none"
                stroke="currentColor"
                strokeLinejoin="round"
                strokeWidth="1.35"
                aria-hidden="true"
              >
                <path d="M8 1 14 4.5v7L8 15 2 11.5v-7zM2 4.5 8 8l6-3.5M8 8v7" />
              </svg>
            ) : current ? (
              aligned
            ) : (
              key
            )}
          </button>
        )
      })}
      {hover && <small role="tooltip">{label(hover)}</small>}
    </div>
  )
}
