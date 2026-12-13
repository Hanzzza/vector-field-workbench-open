import { ui, displayName } from '../platform/messages'
import { useEffect, useRef, useState } from 'react'
import type { HeavyMode } from '../contracts'

const names: Record<HeavyMode, string> = {
  densityA: '二维变密度箭头',
  densityB: '二维流线',
  densityA3: '三维变密度箭头',
  global3: '三维全局流线',
}
export function SequenceDialog({
  progress,
  mode,
  interval,
  cancel,
}: {
  progress: { done: number; total: number; threads: number; started: number }
  mode: HeavyMode
  interval: readonly [number, number]
  cancel: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    [now, tick] = useState(() => performance.now())
  useEffect(() => {
    const el = dialog.current!
    const canvas = document.querySelector('.samples .volume-plot, .samples .plot')?.getBoundingClientRect()
    if (canvas) {
      el.style.left = canvas.x + canvas.width / 2 + 'px'
      el.style.top = canvas.y + canvas.height / 2 + 'px'
    }
    el.showModal()
    const id = setInterval(() => tick(performance.now()), 200)
    return () => {
      clearInterval(id)
      el.close()
    }
  }, [])
  const { done, total, threads } = progress
  const elapsed = Math.max(0, (now - progress.started) / 1000),
    pct = Math.floor((done * 100) / total)
  return (
    <dialog
      ref={dialog}
      className="sequence-dialog"
      aria-labelledby="sequence-title"
      onCancel={(e) => {
        e.preventDefault()
        cancel()
      }}
    >
      <header>
        <strong id="sequence-title">{ui('时变序列预计算')}</strong>
      </header>
      <p>
        {displayName(names[mode])} · {total}{ui(' 帧 · ')}{interval[0]}–{interval[1]} s
      </p>
      <div
        className="sequence-meter"
        role="progressbar"
        aria-label={ui('预计算进度')}
        aria-valuenow={done}
        aria-valuemin={0}
        aria-valuemax={total}
      >
        <i style={{ transform: 'scaleX(' + done / total + ')' }} />
      </div>
      <div className="sequence-count">
        <b>
          {ui('已完成 ')}{done} / {total}{ui(' 帧')}
        </b>
        <strong>{pct}%</strong>
      </div>
      <p>
        {threads}{ui(' 线程并行 · 已耗时 ')}{elapsed.toFixed(1)}{ui(' s · 预计剩余')}{' '}
        {done ? ((elapsed * (total - done)) / done).toFixed(1) + ' s' : ui('估算中')}
      </p>
      <button autoFocus onClick={cancel}>
        {ui('取消')}
      </button>
    </dialog>
  )
}
