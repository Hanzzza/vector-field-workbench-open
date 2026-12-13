// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { volumeBudget, relativeLines } from '../field/volume-budget'
import { diagnostic } from '../platform/diagnostics'
import { ui } from '../platform/messages'
import { TacticalSelect } from './TacticalSelect'
import { hasLengthCap } from '../render/scales'
import { InstrumentSlider, NumberEntry } from './InstrumentSlider'
import type { GridAxis, PlotStyle, SceneSettings } from '../contracts'
import { home } from '../scene/defaults'
import { readAxes, readVolumeAxes } from '../scene/exchange'
import { useState } from 'react'

interface Props {
  boundsSlot: (slot: HTMLDivElement | null) => void
  spatial: boolean
  settings: SceneSettings
  configure: (s: Partial<SceneSettings>) => void
  rescale: () => void
  frozen: boolean
}
export function PlotControls({ settings, configure, rescale, frozen, spatial, boundsSlot }: Props) {
  const axes = spatial ? settings.volume.axes : settings.axes
  const { style } = settings,
    [error, setError] = useState('')
  const fill = !spatial && settings.viewportMode === 'fill'
  const density3 = spatial && !!settings.volume.densityEnabled
  const globalLines = spatial && !!settings.volume.globalLines
  const density2 = !spatial && settings.flow.mode === 'densityA' && !settings.animation.plane
  const planeLines = !spatial && settings.flow.mode === 'densityB' && !settings.animation.plane
  const particles = spatial ? settings.animation.volume : settings.animation.plane
  const regular = spatial
    ? !density3 && ((!particles && !settings.volume.globalLines) || !!style.referenceArrows)
    : !particles && settings.flow.mode === 'grid'
  const showColorScale =
    (particles && settings.animation.color === 'viridis') ||
    ((regular || density3 || density2 || globalLines || planeLines) &&
      (style.color === 'viridis' || (regular && !globalLines && style.mode === 'unit')))
  function update(s: Partial<PlotStyle>) {
    configure({ style: { ...style, ...s } })
  }
  return (
    <div className="plot-controls">
      <div className="prop-grid toolbar">
        {!spatial && (
          <label>
            {ui('采样视窗')}{' '}
            <TacticalSelect
              aria-label={ui('采样视窗')}
              value={settings.viewportMode}
              onValueChange={(value) => configure({ viewportMode: value as SceneSettings['viewportMode'] })}
            >
              <option value="fill">{ui('铺满可见视口')}</option>
              <option value="fixed">{ui('固定范围裁剪')}</option>
            </TacticalSelect>
          </label>
        )}
        {planeLines && (
          <label>
            {ui('流线配色')}{' '}
            <TacticalSelect
              aria-label={ui('流线配色')}
              value={style.color}
              onValueChange={(value) => update({ color: value as PlotStyle['color'] })}
            >
              <option value="solid">{ui('单色')}</option>
              <option value="viridis">{ui('渐变 · 局部场强')}</option>
            </TacticalSelect>
          </label>
        )}
        {regular && (
          <>
            <label>
              {ui('箭长')}
              <TacticalSelect
                aria-label={ui('箭长模式')}
                value={style.mode}
                onValueChange={(value) => update({ mode: value as PlotStyle['mode'] })}
              >
                <option value="adaptive">{ui('自适应长度')}</option>
                <option value="true">{ui('真实比例')}</option>
                <option value="log">{ui('对数长度')}</option>
                <option value="unit">{ui('单位归一化')}</option>
              </TacticalSelect>
            </label>
            {!globalLines && (
              <label>
                {ui('配色')}
                <TacticalSelect
                  aria-label={ui('配色')}
                  value={style.mode === 'unit' ? 'viridis' : style.color}
                  disabled={style.mode === 'unit'}
                  onValueChange={(value) => update({ color: value as PlotStyle['color'] })}
                >
                  <option value="solid">{ui('单色')}</option>
                  <option value="viridis">{ui('场强渐变')}</option>
                </TacticalSelect>
              </label>
            )}
          </>
        )}
        {(density2 || density3 || globalLines) && (
          <label>
            {ui('配色')}
            <TacticalSelect
              aria-label={ui('配色')}
              value={style.color}
              onValueChange={(value) => update({ color: value as PlotStyle['color'] })}
            >
              <option value="solid">{ui('单色')}</option>
              <option value="viridis">{ui('渐变 · 局部场强')}</option>
            </TacticalSelect>
          </label>
        )}
      </div>
      <div className="prop-grid toolbar secondary">
        <label>
          {ui('色标范围')}
          <TacticalSelect
            aria-label={ui('色标范围')}
            value={style.range ?? 'full'}
            onValueChange={(value) =>
              configure({ style: { ...style, range: value as PlotStyle['range'] }, reference: null })
            }
          >
            <option value="percentile">{ui('自动范围')}</option>
            <option value="full">{ui('全范围')}</option>
          </TacticalSelect>
        </label>
        <button onClick={rescale}>{ui('重定标')}</button>
        {frozen && <small>{ui('色标已冻结 · 超界取端色')}</small>}
      </div>
      {showColorScale && (
        <div className="prop-grid toolbar secondary">
          <label>
            {ui('模长色标')}
            <TacticalSelect
              aria-label={ui('色标映射')}
              value={style.colorScale}
              onValueChange={(value) => update({ colorScale: value as PlotStyle['colorScale'] })}
            >
              <option value="linear">{ui('线性')}</option>
              <option value="log">{ui('对数')}</option>
            </TacticalSelect>
          </label>
        </div>
      )}
      <details className="controls-detail">
        <summary>{ui('采样范围与箭头样式')}</summary>
        {fill && <div ref={boundsSlot} className="live-bounds" />}
        <form
          className={fill ? 'grid-editor fill-counts' : 'grid-editor'}
          key={JSON.stringify(axes) + fill}
          onSubmit={(e) => {
            e.preventDefault()
            const fd = new FormData(e.currentTarget)
            try {
              const raw = (spatial ? ['x', 'y', 'z'] : ['x', 'y']).map((a, i) =>
                Object.fromEntries(
                  (['min', 'max', 'count'] as const).map((k) => [
                    k,
                    fill && k !== 'count' ? settings.axes[i][k] : Number(fd.get(a + k)),
                  ]),
                ),
              )
              if (spatial) {
                const axes = readVolumeAxes(raw),
                  s = settings.volume.slice,
                  b = axes['xyz'.indexOf(s.axis)]
                configure({
                  volume: {
                    ...settings.volume,
                    axes,
                    ...(globalLines && {
                      globalLines: volumeBudget(
                        axes,
                        !!settings.animation.light3,
                        relativeLines(
                          settings.volume.axes,
                          !!settings.animation.light3,
                          settings.volume.globalLines!,
                        ),
                      ),
                    }),
                    slice: { ...s, value: b ? Math.max(b.min, Math.min(b.max, s.value)) : s.value },
                  },
                  reference: null,
                })
                setError('')
                return
              }
              const axes = readAxes(raw)
              const changed = axes.some(
                (a, i) => a.min !== settings.axes[i].min || a.max !== settings.axes[i].max,
              )
              configure({
                axes,
                ...(changed ? { camera: home(axes), viewportMode: 'fixed' } : {}),
                reference: null,
              })
              setError('')
            } catch (err) {
              setError(String((err as Error).message))
            }
          }}
        >
          <div className={fill ? 'density-counts' : 'axis-matrix'}>
            {!fill &&
              [ui('轴'), ui('最小'), ui('最大'), ui('点数')].map((col) => <small key={col}>{col}</small>)}
            {axes.map((axis, i) => (
              <div className="axis-row" key={i}>
                <span>
                  {'XYZ'[i]}
                  {fill && ui(' 点数')}
                </span>
                {(['min', 'max', 'count'] as const)
                  .filter((k) => !fill || k === 'count')
                  .map((key) => (
                    <NumberEntry
                      key={key}
                      aria-label={'xyz'[i] + ' ' + key}
                      name={'xyz'[i] + key}
                      required
                      step={key === 'count' ? 1 : 'any'}
                      min={key === 'count' ? 2 : undefined}
                      max={key === 'count' ? (spatial ? 33 : 129) : undefined}
                      defaultValue={axis[key]}
                    />
                  ))}
              </div>
            ))}
          </div>
          <button>{ui('应用网格')}</button>
        </form>
        <div className="prop-grid toolbar sliders">
          {regular && (
            <label>
              {ui('箭长比例')}{' '}
              <InstrumentSlider
                aria-label={ui('箭长比例')}
                min=".05"
                max="10"
                step=".05"
                value={style.scale}
                onChange={(e) => update({ scale: Number(e.target.value) })}
              />
              <span className="reading">{style.scale.toFixed(2)}×</span>
            </label>
          )}
          {regular && style.scale * 0.82 >= 0.85 && (
            <small className="length-note">
              {spatial || hasLengthCap(style.mode)
                ? ui('已防重叠封顶 · 最长为最小格距的 85%')
                : ui('手动放大 · 此模式允许超过默认箭长')}
            </small>
          )}
          {!density3 && (
            <label>
              {ui('箭头对齐')}{' '}
              <TacticalSelect
                aria-label={ui('箭头对齐')}
                value={style.anchor ?? 'midpoint'}
                onValueChange={(value) => update({ anchor: value as PlotStyle['anchor'] })}
              >
                <option value="midpoint">{ui('中点对齐')}</option>
                <option value="tail">{ui('起点对齐')}</option>
              </TacticalSelect>
            </label>
          )}
          <label>
            {ui('杆宽')}{' '}
            <InstrumentSlider
              aria-label={ui('杆宽')}
              min=".25"
              max="6"
              step=".05"
              value={style.width}
              onChange={(e) => update({ width: Number(e.target.value) })}
            />
            <span className="reading">{style.width.toFixed(2)} px</span>
          </label>
        </div>
        {regular && style.mode === 'log' && (
          <form
            key={style.m0}
            onSubmit={(e) => {
              e.preventDefault()
              const n = Number(new FormData(e.currentTarget).get('m0'))
              if (n > 0 && Number.isFinite(n)) {
                update({ m0: n })
                setError('')
              } else setError('参考模长必须是有限正数')
            }}
          >
            <label>
              {ui('参考模长')}{' '}
              <NumberEntry
                aria-label={ui('参考模长 m0')}
                name="m0"
                step="any"
                required
                defaultValue={style.m0}
                onBlur={(e) => {
                  if (
                    e.target.validity.valid &&
                    e.target.valueAsNumber > 0 &&
                    e.target.valueAsNumber !== style.m0
                  )
                    e.target.form?.requestSubmit()
                }}
              />
            </label>
            <button>{ui('应用参考模长')}</button>
          </form>
        )}
        <label>
          <input
            className="tac-switch"
            type="checkbox"
            checked={style.invalid}
            onChange={(e) => update({ invalid: e.target.checked })}
          />
          {ui('显示异常采样点（×）')}
        </label>
        {error && <p role="alert">{diagnostic(error)}</p>}
      </details>
    </div>
  )
}
