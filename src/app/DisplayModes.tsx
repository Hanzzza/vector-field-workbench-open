import { ui } from '../platform/messages'
import { useId, type CSSProperties, type ReactNode } from 'react'
import { InstrumentSlider } from './InstrumentSlider'
import type { Axes, GridAxis } from '../contracts'

// A tiny diagram of the marks that each rendering mode puts on the plot.
function ModeGlyph({ mode }: { mode: string }) {
  return (
    <svg viewBox="0 0 32 20" aria-hidden="true" className="mode-glyph">
      {mode === 'light' ? (
        <><path d="M1 16C9 16 12 4 23 4M8 18C17 16 17 9 29 9M2 10Q9 8 12 3"/>
          <path d="M23 1v6m-3-3h6M29 6v6m-3-3h6" strokeWidth="2" /></>
      ) : mode === 'grid' ? (
        [0, 1, 2, 3, 4, 5].map((i) => (
          <path
            key={i}
            transform={`translate(${3 + (i % 3) * 10},${2 + Math.floor(i / 3) * 10})`}
            d="M0 5 5 0M1.5 0H5v3.5"
          />
        ))
      ) : mode === 'particles' ? (
        <>
          <path d="M1 15q6-1 10-7M13 15q7-2 11-9M23 17l5-4M2 6l3-3" />
          <g fill="currentColor" stroke="none">
            <circle cx="12" cy="6" r="1.8" />
            <circle cx="25" cy="4" r="1.8" />
            <circle cx="29" cy="12" r="1.3" />
          </g>
        </>
      ) : mode === 'lines' || mode === 'densityB' ? (
        <path d="M1 6C14 8 11-1 30 3M1 12C18 13 15 4 31 9M1 18C19 19 18 11 31 15M15 7l4 1-2 3" />
      ) : (
        <path d="M2 16l5-5m-4 0h4v4M10 9l5-5m-4 0h4v4M16 17l5-5m-4 0h4v4M21 7l4-4m-3 0h3v3M26 13l4-4m-3 0h3v3" />
      )}
    </svg>
  )
}

export function DisplayModes<M extends string>({
  label,
  choices,
  value,
  choose,
}: {
  label: string
  choices: readonly (readonly [M, string])[]
  value: M
  choose: (mode: M) => void
}) {
  const name = useId()
  return (
    <div
      className="display-modes" data-choices={choices.length}
      role="radiogroup"
      aria-label={label}
      style={{ '--mode-index': choices.findIndex(([id]) => id === value) } as CSSProperties}
    >
      {choices.map(([id, text]) => (
        <label key={id} title={text}>
          <input type="radio" aria-label={text} name={name} value={id} checked={value === id} onChange={() => choose(id)} />
          <span>
            <ModeGlyph mode={id} />
            {text === 'Streamlines' ? 'Lines' : text}
          </span>
        </label>
      ))}
    </div>
  )
}

function DensitySlider({
  label,
  reading,
  children,
}: {
  label: string
  reading: string
  children: ReactNode
}) {
  return (
    <label className="quick-density">
      {label}
      {children}
      <output className="reading">{reading}</output>
    </label>
  )
}
export function GridDensity({ axes, change }: { axes: Axes<GridAxis>; change: (n: number) => void }) {
  const spatial = axes.length === 3
  const counts = axes.map((a) => a.count)
  return (
    <DensitySlider label={ui('箭头密度')} reading={counts.join('×')}>
      <InstrumentSlider
        aria-label={ui('箭头密度')}
        min={spatial ? 6 : 13}
        max={spatial ? 21 : 65}
        step={1}
        value={counts[0]}
        aria-valuetext={counts.join(' × ')}
        onChange={(e) => change(+e.target.value)}
      />
    </DensitySlider>
  )
}
export function RelativeDensity({ value = 1, change }: { value?: number; change: (factor: number) => void }) {
  return (
    <DensitySlider label={ui('整体密度')} reading={Number(value.toFixed(2)) + '×'}>
      <InstrumentSlider
        aria-label={ui('整体密度')}
        min={0.5}
        max={2}
        step={0.05}
        value={value}
        onChange={(e) => change(+e.target.value)}
      />
    </DensitySlider>
  )
}
