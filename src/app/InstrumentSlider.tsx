import type { CSSProperties, InputHTMLAttributes } from 'react'

export function InstrumentSlider(props: InputHTMLAttributes<HTMLInputElement>) {
  const min = Number(props.min ?? 0),
    max = Number(props.max ?? 100)
  const fill = max > min ? Math.max(0, Math.min(1, (Number(props.value) - min) / (max - min))) : 0
  return (
    <input {...props} type="range" style={{ ...props.style, '--fill': fill * 100 + '%' } as CSSProperties} />
  )
}

export function NumberEntry({prefix,...props}: InputHTMLAttributes<HTMLInputElement> & {prefix?:string}) {
  return (
    <span className="number-slot" data-prefix={prefix}>{prefix && <b aria-hidden="true">{prefix}</b>}
      <input {...props} type="number" />
    </span>
  )
}
