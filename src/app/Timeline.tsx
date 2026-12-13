// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { Glyph } from '../editor/Glyph'
import { rates } from '../field/rate'
import { diagnostic } from '../platform/diagnostics'
import { ui, displayName } from '../platform/messages'
import { TacticalSelect } from './TacticalSelect'
import { useState } from 'react'
import type { SceneSettings } from '../contracts'
import type { useSequence } from './useSequence'
import { InstrumentSlider, NumberEntry } from './InstrumentSlider'

type Props = { settings: SceneSettings; change: (patch: Partial<SceneSettings>) => void }
export function Timeline({
  settings,
  change,
  sequence,
  startPreview,
}: Props & { sequence: ReturnType<typeof useSequence>; startPreview: () => void }) {
  const [min, max] = settings.timeWindow ?? [0, 10]
  return (
    <div className="hud-timeline" role="group" aria-label={ui('场时间控制')}>
      <button
        className="transport-key"
        data-playing={settings.playing}
        onClick={() => change({ playing: !settings.playing, reference: null })}
      >
        <Glyph name={settings.playing ? 'pause' : 'play'} size={14} />
        {settings.playing ? ui('暂停') : ui('播放')}
      </button>
      <output title={String(sequence.frame?.time ?? settings.time)}>t = {settings.time.toFixed(2)} s</output>
      <InstrumentSlider
        aria-label={ui('时间轴 t')}
        min={min}
        max={max}
        step={sequence.cache ? 'any' : '.01'}
        onKeyDown={(e) => {
          if (!sequence.cache) return
          // A decimal step such as 10/239 rounds up in some range controls,
          // making the last physical frame unreachable with End.
          const delta =
            e.key === 'ArrowRight' || e.key === 'ArrowUp'
              ? 1
              : e.key === 'ArrowLeft' || e.key === 'ArrowDown'
                ? -1
                : 0
          if (!delta && e.key !== 'Home' && e.key !== 'End') return
          e.preventDefault()
          const time = delta
            ? settings.time + (delta * (max - min)) / (sequence.count - 1)
            : e.key === 'End'
              ? max
              : min
          change({ time: Math.min(max, Math.max(min, time)), reference: null })
        }}
        onPointerDown={() => {
          if (sequence.mode && !sequence.cache) startPreview()
        }}
        value={settings.time}
        onChange={(e) => change({ time: +e.target.value, reference: null })}
      />
      <TacticalSelect
        aria-label={ui('播放倍速')}
        value={settings.timeSpeed ?? 1}
        onValueChange={(value) => change({ timeSpeed: +value as SceneSettings['timeSpeed'] })}
      >
        {[0.5, 1, 2].map((n) => (
          <option key={n} value={n}>
            {n}×
          </option>
        ))}
      </TacticalSelect>
      <button title={ui('暂停并回到区间起点')} onClick={() => change({ time: min, playing: false })}>
        {min === 0 ? ui('归零') : ui('回到起点')}
      </button>
      {sequence.mode && (
        <>
          <TacticalSelect
            aria-label={ui('播放帧率')}
            title={ui('序列的时间分辨率')}
            value={sequence.rate}
            onValueChange={(value) => sequence.selectRate(+value)}
          >
            {rates.map((n) => (
              <option key={n} value={n}>
                {n + ui(' 帧/秒')}
              </option>
            ))}
          </TacticalSelect>
          {sequence.cache && (
            <button
              className="sequence-badge"
              aria-label={ui('清除帧缓存')}
              title={
                sequence.count === sequence.requested
                  ? ui('清除已完成的序列')
                  : ui('为适应可用内存，已减少缓存帧数。保留完整时间范围和各帧的画质。点击清除。')
              }
              onClick={() => sequence.clear()}
            >
              {sequence.count === sequence.requested ? ui('已缓存') : ui('自适应缓存')} {sequence.count}
              {ui(' 帧')} <Glyph name="close" size={12} />
            </button>
          )}
        </>
      )}
      {sequence.error && <small role="alert">{diagnostic(sequence.error)}</small>}
    </div>
  )
}
export function TimelineRange({ settings, change }: Props) {
  const [min, max] = settings.timeWindow ?? [0, 10]
  const [error, setError] = useState('')
  return (
    <form
      className="time-window"
      key={min + ',' + max}
      onSubmit={(e) => {
        e.preventDefault()
        const data = new FormData(e.currentTarget),
          a = Number(data.get('min')),
          b = Number(data.get('max'))
        if (!(a < b)) return setError('结束时刻须晚于开始时刻。')
        setError('')
        change({ timeWindow: [a, b], time: Math.max(a, Math.min(b, settings.time)) })
      }}
    >
      <label>
        {ui('起点（s）')}
        <NumberEntry name="min" required min="0" max="10" step=".01" defaultValue={min} />
      </label>
      <label>
        {ui('终点（s）')}
        <NumberEntry name="max" required min="0" max="10" step=".01" defaultValue={max} />
      </label>
      <button>{ui('应用时段')}</button>
      {error && <small role="alert">{displayName(error)}</small>}
    </form>
  )
}
