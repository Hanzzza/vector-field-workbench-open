// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { ui, displayName } from '../platform/messages'
import { TacticalSelect } from './TacticalSelect'
import { NumberEntry } from './InstrumentSlider'
import { CommandButton } from './CommandButton'
import { useState, type ReactNode } from 'react'
import { DisplayModes, RelativeDensity } from './DisplayModes'
import type { FlowConfig, FlowGeometry, Stop } from '../contracts'

const reasons: Record<Stop, string> = {
  zero: '零场',
  invalid: '无效取值',
  boundary: '域边界',
  'min-step': '最小步长',
  discontinuity: '疑似间断',
  closed: '闭合',
  budget: '步数上限',
  spacing: '曲线间距',
}
interface Props {
  gridDensity?: ReactNode
  light?: boolean
  particles?: boolean
  chooseMode?: (mode: FlowConfig['mode'] | 'particles' | 'light') => void
  fixedMode?: boolean
  config: FlowConfig
  result?: FlowGeometry
  configure: (c: Partial<FlowConfig>) => void
  referencePixels: (mode: FlowConfig['mode']) => number
  planting: boolean
  toggle: () => void
  cached?: boolean
  packedArrows?: number
  interacting: boolean
}
export function FlowControls({
  gridDensity,
  fixedMode = false,
  light = false,
  particles = false,
  chooseMode,
  config: c,
  result,
  configure,
  referencePixels,
  planting,
  toggle,
  interacting,
  cached,
  packedArrows,
}: Props) {
  const [error, setError] = useState('')
  const a = c.mode === 'densityA',
    density = !particles && c.mode !== 'grid',
    active = result?.mode === c.mode ? result : undefined
  return (
    <div className="flow-controls">
      {!fixedMode && (
        <div className="prop-grid toolbar">
          <DisplayModes
            label={ui('分布方式')}
            choices={
              [
                ['grid', ui('箭头网格')],
                ['densityA', ui('变密度')],
                ['densityB', ui('流线')],
                ['particles', ui('流动粒子')],
                ['light', ui('光迹')],
              ] as const
            }
            value={light ? 'light' : particles ? 'particles' : c.mode}
            choose={(mode) => {
              setError('')
              if (chooseMode) chooseMode(mode)
              else if (mode !== 'particles' && mode !== 'light') configure({ mode, referencePixels: referencePixels(mode) })
            }}
          />
          {!particles &&
            (c.mode === 'grid'
              ? gridDensity
              : a && (
                  <RelativeDensity
                    value={c.densityFactor}
                    change={(densityFactor) => configure({ densityFactor })}
                  />
                ))}
          {!particles && !density && (
            <CommandButton primary={planting} aria-pressed={planting} onClick={toggle}>
              {planting ? ui('结束放置') : ui('放置流线种子')}
            </CommandButton>
          )}
          {!particles && !density && c.seeds.length > 0 && (
            <button className="danger-action" onClick={() => configure({ seeds: [] })}>
              {ui('清除种子（')}{c.seeds.length}{ui('）')}
            </button>
          )}
        </div>
      )}
      {!particles && !density && planting && (
        <small>
          {ui('单击场内放置种子，拖动平移；在画布按 Esc 结束。已放置 ')}{c.seeds.length}{ui('/64，积分使用放置时的 t。')}
        </small>
      )}
      {!particles && !density && c.seeds.length > 0 && (
        <details>
          <summary>{ui('种子与停止原因（')}{c.seeds.length}{ui('）')}</summary>
          {c.seeds.map((s, i) => (
            <div key={i}>
              <small>
                ({s.x.toPrecision(4)}, {s.y.toPrecision(4)}) · t = {s.time.toFixed(2)} ·{' '}
                {active?.lines[i]?.stops.map((k) => displayName(reasons[k])).join(' / ')}
              </small>{' '}
              <button
                className="danger-action"
                onClick={() => configure({ seeds: c.seeds.filter((_, j) => j !== i) })}
              >
                {ui('移除种子 ')}{i + 1}
              </button>
            </div>
          ))}
        </details>
      )}
      {density && (
        <>
          <small
            data-testid="density-summary"
            data-reference={active?.M}
            data-range={c.lockedM !== null ? 'fixed' : cached ? 'sequence' : interacting ? 'held' : 'auto'}
          >
            {active
              ? a
                ? (packedArrows ?? active.arrows.length) + ui(' 支箭头')
                : active.tile ? '≈ ' + active.tile.instances + ui(' 条流线 · 周期复用') : active.lines.length + ui(' 条流线')
              : ui('正在计算分布')}
            {c.lockedM !== null ? ui(' · 参考场强已锁定') : !cached && interacting && ui(' · 暂时固定范围')}
          </small>
          <details>
            <summary>{ui('密度参数')}</summary>
            <form
              key={JSON.stringify([
                c.mode,
                c.dmin,
                c.dmax,
                c.lineMin,
                c.lineMax,
                c.weight,
                c.gamma,
                c.randomSeed,
                c.lockedM,
              ])}
              onSubmit={(e) => {
                e.preventDefault()
                const fd = new FormData(e.currentTarget)
                const low = Number(fd.get('min')),
                  high = Number(fd.get('max'))
                if (low > high) {
                  setError('最小间距须小于或等于最大间距。')
                  return
                }
                const locked = String(fd.get('M')).trim(),
                  m = Number(locked)
                if (locked && !(m > 0 && Number.isFinite(m))) {
                  setError('锁定参考场强 需为有限正数。')
                  return
                }
                configure({
                  ...(a ? { dmin: low, dmax: high } : { lineMin: low, lineMax: high }),
                  weight: fd.get('weight') as FlowConfig['weight'],
                  gamma: Number(fd.get('gamma')),
                  randomSeed: Number(fd.get('seed')),
                  lockedM: locked ? m : null,
                })
                setError('')
              }}
            >
              <label>
                {ui('强度权重')}{' '}
                <TacticalSelect aria-label={ui('强度权重')} name="weight" defaultValue={c.weight}>
                  <option value="linear">{ui('线性')}</option>
                  <option value="log">{ui('对数')}</option>
                  <option value="power">{ui('幂律')}</option>
                </TacticalSelect>
              </label>
              <label>
                {ui('幂指数 γ')}{' '}
                <NumberEntry name="gamma" min=".25" max="4" step="any" required defaultValue={c.gamma} />
              </label>
              <label>
                {ui('最小间距 px')}{' '}
                <NumberEntry
                  name="min"
                  min={a ? 10 : 4}
                  max="96"
                  step="any"
                  required
                  defaultValue={a ? c.dmin : c.lineMin}
                />
              </label>
              <label>
                {ui('最大间距 px')}{' '}
                <NumberEntry
                  name="max"
                  min={a ? 10 : 4}
                  max="96"
                  step="any"
                  required
                  defaultValue={a ? c.dmax : c.lineMax}
                />
              </label>
              <label>
                {ui('锁定参考场强')}{' '}
                <NumberEntry name="M" step="any" placeholder={ui('自动范围')} defaultValue={c.lockedM ?? ''} />
              </label>
              <label>
                {ui('随机种子')}{' '}
                <NumberEntry name="seed" min="0" max="4294967295" required defaultValue={c.randomSeed} />
              </label>
              <button>{ui('应用密度参数')}</button>
              <button type="button" onClick={() => configure({ referencePixels: referencePixels(c.mode) })}>
                {ui('按当前视图重排')}
              </button>
            </form>
            {error && <small role="alert">{displayName(error)}</small>}
          </details>
          {!a && (
            <details>
              <summary>{ui('流线密度与通量')}</summary>
              {fixedMode && (
                <p>
                  {ui('切片上追踪的是切向投影。例如在 z = c 平面，投影为 (P, Q)，其平面散度为 ∂P/∂x + ∂Q/∂y。即使三维散度为零，这一项也可能与 ∂R/∂z 相互抵消。')}
                </p>
              )}
              <p>{ui('流线越密，局部场强越高。每条线没有固定通量。')}</p>
              <p>
                {ui('在连续可微、无奇点且 div F = 0 的区域，取两侧沿场线的细管。侧面通量为零，由散度定理，两端截面的通量相等。二维图对应单位厚度，横截通量为 ∫ F·n dl。只有按相等通量分配并持续追踪同一组管束，数线才能代表通量。此图按局部间距添加或截停曲线，在无散场中也采用同一放线规则。')}
              </p>
            </details>
          )}
        </>
      )}
    </div>
  )
}
