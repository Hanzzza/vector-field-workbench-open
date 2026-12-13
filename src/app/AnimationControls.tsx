// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { Glyph } from '../editor/Glyph'
import { ui } from '../platform/messages'
import { TacticalSelect } from './TacticalSelect'
import { InstrumentSlider } from './InstrumentSlider'
import type { AnimationSettings } from '../contracts'
export function AnimationControls({
  value,
  change,
}: {
  value: AnimationSettings
  change: (patch: Partial<AnimationSettings>) => void
  volume?: boolean
}) {
  return (
    <div className="animation-controls">
      <div className="prop-grid toolbar">
        <button
          className="transport-key"
          data-playing={value.playing}
          onClick={() => change({ playing: !value.playing })}
        >
          <Glyph name={value.playing ? 'pause' : 'play'} size={14} />
          {value.playing ? ui('暂停粒子') : ui('播放粒子')}
        </button>
        <label>
          {ui('粒子数量')}{' '}
          <InstrumentSlider
            min="1500"
            max="3000"
            step="100"
            value={value.count}
            onChange={(e) => change({ count: +e.target.value })}
          />{' '}
          <span className="reading">{value.count}</span>
        </label>
        <label>
          {ui('流速倍率')}{' '}
          <InstrumentSlider
            min=".1"
            max="5"
            step=".1"
            value={value.speed}
            onChange={(e) => change({ speed: +e.target.value })}
          />{' '}
          <span className="reading">{value.speed}×</span>
        </label>
        <label>
          {ui('尾迹长短')}{' '}
          <InstrumentSlider
            min=".05"
            max="1.5"
            step=".05"
            value={value.trail}
            onChange={(e) => change({ trail: +e.target.value })}
          />
          <span className="reading">{value.trail.toFixed(2)}</span>
        </label>
        <label>
          {ui('速度映射')}{' '}
          <TacticalSelect
            value={value.motion}
            onValueChange={(value) => change({ motion: value as AnimationSettings['motion'] })}
          >
            <option value="compressed">{ui('压缩模长')}</option>
            <option value="physical">{ui('真实速度')}</option>
          </TacticalSelect>
        </label>
        <label>
          {ui('粒子配色')}{' '}
          <TacticalSelect
            value={value.color}
            onValueChange={(value) => change({ color: value as AnimationSettings['color'] })}
          >
            <option value="viridis">{ui('渐变 · 速度')}</option>
            <option value="solid">{ui('主题单色')}</option>
          </TacticalSelect>
        </label>
      </div>
      <small>
        {value.motion === 'physical'
          ? ui('粒子按当地向量移动，场强越大，移动越快。')
          : ui('粒子跟随当地向量，压缩快慢差异便于观察。')}
      </small>
    </div>
  )
}

export function LightControls({
  value,
  change,
  count,
  volume = false,
}: {
  value: AnimationSettings
  change: (patch: Partial<AnimationSettings>) => void
  count?: number
  volume?: boolean
}) {
  return (
    <div className="animation-controls light-settings">
      <div className="light-status">
        <button
          className="transport-key"
          data-playing={value.playing}
          onClick={() => change({ playing: !value.playing })}
        >
          <Glyph name={value.playing ? 'pause' : 'play'} size={14} />
          {value.playing ? ui('暂停光迹') : ui('播放光迹')}
        </button>
        <small>
          {count === undefined
            ? ui('正在追踪场线…')
            : count === 0
              ? ui('没有可追踪的场线')
              : count + ui(' 条场线')}
        </small>
      </div>
      <div className="prop-grid toolbar">
        <label>
          {ui('光点速度')}
          <InstrumentSlider
            min=".1"
            max="5"
            step=".1"
            value={value.speed}
            onChange={(e) => change({ speed: +e.target.value })}
          />
          <span className="reading">{value.speed.toFixed(1)}×</span>
        </label>
        <label>
          {ui('光尾长度')}
          <InstrumentSlider
            min=".05"
            max="1.5"
            step=".05"
            value={value.trail}
            onChange={(e) => change({ trail: +e.target.value })}
          />
          <span className="reading">{value.trail.toFixed(2)}</span>
        </label>
        {!volume && (
          <label>
            {ui('光迹配色')}
            <TacticalSelect
              value={value.color}
              onValueChange={(v) => change({ color: v as AnimationSettings['color'] })}
            >
              <option value="viridis">{ui('渐变 · 局部场强')}</option>
              <option value="solid">{ui('主题单色')}</option>
            </TacticalSelect>
          </label>
        )}
      </div>
      <small>{ui('光点沿场线标示方向，移动快慢不代表场强。')}</small>
    </div>
  )
}
