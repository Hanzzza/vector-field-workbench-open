import { ui, displayName } from '../platform/messages'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Coordinates } from '../contracts'
import { shortNumber as format, fullProbe } from './probeFormat'

// The input keeps the exact number for keyboard editing, copy and submit.
// Only the unfocused display is shortened to fit the instrument's fixed columns.
export function CoordinateEntry({
  axis,
  spatial,
  value,
  change,
}: {
  axis: string
  spatial?: boolean
  value: string
  change: (text: string) => void
}) {
  const compact =
    value.length > 5 && value.trim() && Number.isFinite(Number(value)) ? format(Number(value)) : ''
  return (
    <label className="coord-slot">
      <b aria-hidden="true">{axis.toUpperCase()}</b>
      <span className="coord-number">
        <input
          aria-label={(spatial ? ui('三维探针 ') : ui('探针 ')) + axis}
          title={value}
          value={value}
          onChange={(e) => change(e.target.value)}
        />
        {compact && (
          <span aria-hidden="true" data-wide={compact.length > 8}>
            {compact}
          </span>
        )}
      </span>
    </label>
  )
}

export function Metric({ label, axis, value }: { label: string; axis?: string; value: number }) {
  const number = format(value)
  const name = axis ? label + ' ' + axis : label
  return (
    <span
      className="probe-metric"
      data-label={name}
      data-wide={number.length > 8}
      title={name + ' = ' + String(value)}
    >
      <span aria-hidden="true" className="metric-label" data-symbol={label} data-axis={axis} />
      {number}
    </span>
  )
}

// The punctuation remains in the accessible text. Fixed grid tracks for the
// individual components keep their origins stationary as signs and exponents change.
export function Components({ values, kind }: { values: readonly number[]; kind: 'F' | 'curl' }) {
  return (
    <>
      {values.map((value, i) => (
        <span className="reading-cell" key={i}>
          <span className="sr-only">{i ? ', ' : '('}</span>
          <Metric label={kind === 'F' ? 'F' : '(∇×F)'} axis={'xyz'[i]} value={value} />
        </span>
      ))}
      <span className="sr-only">)</span>
    </>
  )
}

export function ProbeVector({
  x,
  y,
  clip,
  values,
  magnitude,
  reference,
  locked,
  invalid,
}: {
  x: number
  y: number
  clip: { x: number; y: number; width: number; height: number }
  values: readonly number[]
  magnitude: number
  reference: number
  locked: boolean
  invalid: boolean
}) {
  const size =
    invalid || !magnitude
      ? 0
      : 12 + 42 * Math.sqrt(Math.min(1, magnitude / (reference > 0 ? reference : magnitude)))
  const angle = (Math.atan2(-values[1], values[0]) * 180) / Math.PI
  const shaft = 'M0 0H' + size + 'm-7 -3.5 7 3.5-7 3.5'
  // The transparent SVG never enters the scientific canvas or its exports.
  return (
    <svg
      aria-hidden="true"
      className="probe-vector"
      data-locked={locked}
      data-invalid={invalid}
      width={clip.width}
      height={clip.height}
      style={{ left: clip.x, top: clip.y }}
    >
      <g transform={'translate(' + (x - clip.x) + ' ' + (y - clip.y) + ')'}>
        <path className="sight-halo" d="M-11 0h6M5 0h6M0-11v6M0 5v6" />
        <path d="M-11 0h6M5 0h6M0-11v6M0 5v6" />
        {size > 0 && (
          <g className="probe-arrow" transform={'rotate(' + angle + ')'} data-size={size}>
            <path className="sight-halo" d={shaft} />
            <path d={shaft} />
          </g>
        )}
        {invalid ? <path d="M-3-3 3 3M-3 3 3-3" /> : <circle r={locked ? 3.8 : 2.7} />}
      </g>
    </svg>
  )
}

export function ProbeReadout({
  point,
  values,
  magnitude,
}: {
  point: Coordinates
  values: readonly number[]
  magnitude: number
}) {
  const text = fullProbe(point, values, magnitude)
  const spatial = point.length === 3
  const [message, setMessage] = useState('')
  const [fallback, setFallback] = useState('')
  const area = useRef<HTMLTextAreaElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!message || fallback) return
    const timeout = window.setTimeout(() => setMessage(''), 1800)
    return () => window.clearTimeout(timeout)
  }, [message, fallback])
  function dismiss() {
    setFallback('')
    setMessage('')
    trigger.current?.focus()
  }
  useLayoutEffect(() => {
    if (fallback) {
      area.current?.focus()
      area.current?.select()
    }
  }, [fallback])
  return (
    <div className="probe-reading">
      <output
        data-testid={spatial ? 'probe3-values' : 'probe-values'}
        title={text}
        aria-label={ui('笛卡尔位置与世界分量')}
      >
        <span className="sr-only">({point.map(format).join(', ')}) → </span>
        <Components kind="F" values={values} />
        <span className="sr-only">{ui('　模长 ')}</span>
        <Metric label={ui('模长')+' |F|'} value={magnitude} />
      </output>
      <button
        ref={trigger}
        type="button"
        className="copy-reading"
        aria-label={ui('复制完整精度读数')}
        title={ui('复制当前坐标、向量与模长（完整精度）')}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text)
            setMessage('读数已复制')
            setFallback('')
          } catch {
            setFallback(text)
            setMessage('请复制选中的完整精度读数')
          }
        }}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M6 5h7v9H6zM3 11H2V2h8v1" />
        </svg>
      </button>
      <span role="status" className={message && !fallback ? 'copy-confirmation' : 'sr-only'}>
        {displayName(message)}
      </span>
      {fallback && (
        <div className="readout-fallback">
          <small>{displayName(message)}</small>
          <textarea
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                dismiss()
              }
            }}
            aria-label={ui('完整精度读数')}
            value={fallback}
            readOnly
            ref={area}
          />
          <button onClick={dismiss}>{ui('收起')}</button>
        </div>
      )}
    </div>
  )
}
