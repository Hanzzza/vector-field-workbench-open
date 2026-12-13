import { ui, displayName } from '../platform/messages'
import { InstrumentSlider, NumberEntry } from './InstrumentSlider'
import { useState } from 'react'

import type { ParameterRange as Range } from '../contracts'
export { defaultRange } from '../scene/defaults'
export function inRange(value: number, range: Range) {
  return Number.isFinite(value) && value >= range.min && value <= range.max
}
interface Props {
  name: string
  value: number
  range: Range
  change: (n: number) => void
  resize: (r: Range) => void
  startDrag: () => void
}
export function Parameter({ name, value, range, change, resize, startDrag }: Props) {
  const [error, setError] = useState('')
  return (
    <div className="parameter">
      <label>
        {name}
        <InstrumentSlider
          onPointerDown={startDrag}
          aria-label={name + ui(' 滑块')}
          {...range}
          value={value}
          onChange={(e) => change(Number(e.target.value))}
        />
        <span className="reading">{value}</span>
      </label>
      <form
        key={value}
        onSubmit={(e) => {
          e.preventDefault()
          const raw = String(new FormData(e.currentTarget).get('value') ?? '')
          const n = Number(raw)
          if (!raw.trim() || !inRange(n, range)) {
            setError('数值须在当前范围内。')
            return
          }
          setError('')
          change(n)
        }}
      >
        <NumberEntry aria-label={name + ui(' 精确值')} name="value"  step="any" defaultValue={value} />
        <button>{ui('设置值')}</button>
      </form>
      <details key={[range.min, range.max, range.step].join(',')}>
        <summary>{ui('调节范围')}</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            const data = new FormData(e.currentTarget)
            const [min, max, step] = ['min', 'max', 'step'].map((k) => Number(data.get(k)))
            if (![min, max, step, max - min].every(Number.isFinite) || min >= max || step <= 0) {
              setError('需要有限的递增区间与正步长。')
              return
            }
            setError('')
            resize({ min, max, step })
          }}
        >
          {(['min', 'max', 'step'] as const).map((k, i) => (
            <label key={k}>
              {[ui('最小值'), ui('最大值'), ui('步长')][i]}
              <NumberEntry
                aria-label={name + ' ' + k}
                name={k}

                required
                step="any"
                defaultValue={range[k]}
              />
            </label>
          ))}
          <button>{ui('应用范围')}</button>
        </form>
      </details>
      {error && <small role="alert">{displayName(error)}</small>}
    </div>
  )
}
