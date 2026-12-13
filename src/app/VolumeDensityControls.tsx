import { ui, displayName } from '../platform/messages'
import { TacticalSelect } from './TacticalSelect'
import { NumberEntry } from './InstrumentSlider'
import { useState } from 'react'
import type { VolumeDensityConfig, VolumeDensityResult } from '../contracts'

export function VolumeDensityControls({
  config,
  result,
  interacting,
  cached,
  change,
}: {
  config: VolumeDensityConfig
  result?: VolumeDensityResult
  cached?: boolean
  interacting: boolean
  change: (next: VolumeDensityConfig) => void
}) {
  const [message, setMessage] = useState('')
  return (
    <div className="density-volume">
      <p>{ui('场强越大，单位体积内的等长短箭头越多。')}</p>
      <small
        data-testid="volume-density-summary"
        data-reference={result?.M}
        data-range={config.lockedM !== null ? 'fixed' : cached ? 'sequence' : interacting ? 'held' : 'auto'}
      >
        {result
          ? result.samples.length / 8 +
            ui(' 支箭头') +
            (config.lockedM !== null ? ui(' · 参考场强已锁定') : !cached && interacting ? ui(' · 暂时固定范围') : '')
          : ui('正在采样')}
      </small>
      <details>
        <summary>{ui('体密度参数')}</summary>
        <p>{ui('中心排斥间距以体域最长边的百分比计。最小间距对应饱和场强，箭长取最小间距的 78%。')}</p>
        <form
          className="prop-grid toolbar"
          key={JSON.stringify(config)}
          onSubmit={(e) => {
            e.preventDefault()
            const fd = new FormData(e.currentTarget),
              minPercent = Number(fd.get('min')),
              maxPercent = Number(fd.get('max'))
            if (minPercent > maxPercent) {
              setMessage('最小中心距须小于或等于最大中心距。')
              return
            }
            const text = String(fd.get('M') ?? '').trim(),
              lockedM = text ? Number(text) : null
            if (lockedM !== null && !(lockedM > 0 && Number.isFinite(lockedM))) {
              setMessage('参考场强须为有限正数。')
              return
            }
            change({
              ...config,
              minPercent,
              maxPercent,
              weight: fd.get('weight') as VolumeDensityConfig['weight'],
              gamma: Number(fd.get('gamma')),
              randomSeed: Number(fd.get('seed')),
              lockedM,
            })
            setMessage('')
          }}
        >
          <label>
            {ui('最小中心距 %')}
            <NumberEntry name="min" min="1" max="40" step="any" required defaultValue={config.minPercent} />
          </label>
          <label>
            {ui('最大中心距 %')}
            <NumberEntry name="max" min="1" max="40" step="any" required defaultValue={config.maxPercent} />
          </label>
          <label>
            {ui('强度权重')}
            <TacticalSelect aria-label={ui('强度权重')} name="weight" defaultValue={config.weight}>
              <option value="linear">{ui('线性')}</option>
              <option value="log">{ui('对数')}</option>
              <option value="power">{ui('幂律')}</option>
            </TacticalSelect>
          </label>
          <label>
            {ui('幂指数 γ')}
            <NumberEntry name="gamma" required min=".25" max="4" step="any" defaultValue={config.gamma} />
          </label>
          <label>
            {ui('锁定参考场强')}
            <NumberEntry name="M" step="any" placeholder={ui('自动范围')} defaultValue={config.lockedM ?? ''} />
          </label>
          <label>
            {ui('随机种子')}
            <NumberEntry
              name="seed"
              required
              min="0"
              max="4294967295"
              step="1"
              defaultValue={config.randomSeed}
            />
          </label>
          <button>{ui('应用体密度参数')}</button>
        </form>
        {message && <small role="alert">{displayName(message)}</small>}
      </details>
    </div>
  )
}
