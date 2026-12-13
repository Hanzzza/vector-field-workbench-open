import { ui, displayName } from '../platform/messages'
import { TacticalSelect } from './TacticalSelect'
import { NumberEntry } from './InstrumentSlider'
import { useState } from 'react'
import type { Coordinates, ScalarSource, ParticleTrail, AnalysisSettings, Environment } from '../contracts'
import type { probe } from '../field/probe'
import { Components, Metric } from './ProbeReadout'
import { describeFault } from './fault'
import type { DocumentHistory } from './history'
import { shortNumber as fmt } from './probeFormat'
export function ProbeStatus({
  reading,
  environment,
  vector,
}: {
  reading: ReturnType<typeof probe>
  environment?: Environment
  vector?: boolean
}) {
  const { error, differential: result } = reading
  return (
    <div className="probe-analysis">
      {!error && (
        <small
          data-testid="derivatives"
          title={'error' in result ? undefined : `div F = ${result.div} · curl F = ${result.curl}`}
        >
          {'error' in result ? (
            <span className="probe-issue">
              {ui('导数无定义 · ') + describeFault(result.error, environment, vector)}
            </span>
          ) : (
            <>
              <span className="sr-only">{ui('散度 div F = ')}</span>
              <Metric label={Array.isArray(result.curl) ? 'div F' : ui('散度 div F')} value={result.div} />
              <span className="sr-only">
                {Array.isArray(result.curl) ? ui('　·　旋度 curl F = ') : ui('　·　二维旋度 = ')}
              </span>
              {Array.isArray(result.curl) ? (
                <Components kind="curl" values={result.curl} />
              ) : (
                <Metric label={ui('旋度 curl F')} value={result.curl} />
              )}
            </>
          )}
        </small>
      )}
      <small data-testid="probe-status" data-error={!!error}>
        {error ? describeFault(error, environment, vector) : ui('有效')}
      </small>
    </div>
  )
}
export function BackgroundControls({
  config,
  potential,
  update,
}: {
  config: AnalysisSettings
  potential: boolean
  update: (s: Partial<AnalysisSettings>) => void
}) {
  return (
    <div className="prop-grid toolbar">
      <label>
        {ui('背景标量')}{' '}
        <TacticalSelect
          aria-label={ui('背景标量')}
          value={config.source}
          onValueChange={(value) => update({ source: value as ScalarSource })}
        >
          <option value="none">{ui('关闭')}</option>
          <option value="magnitude">{ui('模长 |F|')}</option>
          <option value="divergence">{ui('散度')}</option>
          <option value="curl">{ui('二维标量旋度')}</option>
          {potential && <option value="potential">{ui('势函数 f')}</option>}
        </TacticalSelect>
      </label>
      {config.source !== 'none' && (
        <>
          <label>
            <input
              className="tac-switch"
              type="checkbox"
              checked={config.heat}
              onChange={(e) => update({ heat: e.target.checked })}
            />
            {ui('热力图')}
          </label>
          <label>
            <input
              className="tac-switch"
              type="checkbox"
              checked={config.contours}
              onChange={(e) => update({ contours: e.target.checked })}
            />
            {ui('等高线')}
          </label>
          {config.contours && (
            <label>
              {ui('级数')}{' '}
              <NumberEntry
                aria-label={ui('等高线级数')}
                min="1"
                max="24"
                value={config.levels}
                onChange={(e) => {
                  const n = e.target.valueAsNumber
                  if (Number.isInteger(n) && n >= 1 && n <= 24) update({ levels: n })
                }}
              />
            </label>
          )}
        </>
      )}
    </div>
  )
}
export function Particles({
  point,
  time,
  history,
  trails,
  stale,
}: {
  point: Coordinates
  time: number
  history: DocumentHistory
  trails?: ParticleTrail[]
  stale: boolean
}) {
  const [duration, setDuration] = useState('2'),
    [start, setStart] = useState(''),
    [message, setMessage] = useState('')
  const config = history.snapshot().settings.analysis,
    visible = config.particles.map((s, i) => ({ s, i })).filter(({ s }) => s.point.length === point.length)
  return (
    <details className="particles">
      <summary>{ui('含时粒子轨迹（')}{visible.length}{ui('）')}</summary>
      <p>{ui('冻结流线固定 t。粒子按真实速度 dr/dt = F(r,t) 前进，时间轴显示已走轨迹和当前位置。')}</p>
      <div className="prop-grid toolbar">
        <label>
          {ui('起始时刻')}{' '}
          <NumberEntry
            aria-label={ui('粒子起始时刻')}
            placeholder={fmt(time)}
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </label>
        <label>
          {ui('积分时长')}{' '}
          <NumberEntry
            aria-label={ui('粒子积分时长')}
            step="any"
            value={duration}
            onChange={(e) => setDuration(e.target.value)}
          />
        </label>
        <button
          disabled={stale || config.particles.length >= 32}
          onClick={() => {
            const t = start.trim() ? Number(start) : time,
              h = Number(duration)
            if (!(Number.isFinite(t) && t >= 0 && h >= 0.001 && t + h <= 10)) {
              setMessage('起点和终点须在 0–10 秒内，时长至少 0.001 秒。')
              return
            }
            history.configure({
              analysis: { ...config, particles: [...config.particles, { point, time: t, duration: h }] },
            })
            setMessage('')
          }}
        >
          {ui('从探针发射粒子')}
        </button>
      </div>
      {message && <small role="alert">{displayName(message)}</small>}
      {visible.map(({ s, i }, j) => {
        const line = trails?.[j],
          p = line?.visible.at(-1)
        return (
          <div key={i}>
            <small data-testid="particle-position">
              {ui('粒子 ')}{j + 1} · t₀ = {fmt(s.time)}{ui(' · 当前')}
              {p
                ? ' (' + p.map(fmt).join(', ') + ')'
                : line && line.endTime === null
                  ? ui('无有效起点')
                  : ui('尚未发射')}{' '}
              · {line && p && (line.endTime !== null && time < line.endTime ? ui('运动中 · ') : ui('已到终点 · '))}
              {line
                ? ui('积分终止条件：') +
                  {
                    duration: ui('完成设定时长'),
                    boundary: ui('到达边界'),
                    invalid: ui('无定义'),
                    budget: ui('达到步数上限'),
                    'min-step': ui('达到最小步长'),
                  }[line.stop]
                : ui('计算中')}
            </small>
            <button
              className="danger-action"
              onClick={() =>
                history.configure({
                  analysis: { ...config, particles: config.particles.filter((_, k) => k !== i) },
                })
              }
            >
              {ui('移除粒子 ')}{j + 1}
            </button>
          </div>
        )
      })}
    </details>
  )
}
