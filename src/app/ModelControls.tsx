import { ui } from '../platform/messages'
import { TacticalSelect } from './TacticalSelect'
import { useState } from 'react'
import type { DocumentHistory } from './history'
import { polarTransition } from '../math/binding/rename'
type Target = 'polar' | 'cylindrical' | 'spherical'
export function ModelControls({ history, spatial }: { history: DocumentHistory; spatial: boolean }) {
  const { draft, settings, revision } = history.snapshot(),
    [pending, setPending] = useState<{ revision: number; chart: Target } | null>(null)
  const preview = pending?.revision === revision ? polarTransition(draft, settings, pending.chart) : null
  return (
    <div className="model-controls">
      <div className="model-band">
        <label>
          {ui('场的输入')}{' '}
          <TacticalSelect
            caption={draft.kind === 'potential' ? ui('标量势函数') : ui('向量分量')}
            aria-label={ui('场的输入')}
            value={draft.kind ?? 'vector'}
            onValueChange={(value) => {
              const kind = value as 'vector' | 'potential'
              history.replaceScene(
                { ...draft, kind },
                {
                  ...settings,
                  analysis: {
                    ...settings.analysis,
                    source:
                      kind === 'vector' && settings.analysis.source === 'potential'
                        ? 'none'
                        : settings.analysis.source,
                  },
                },
              )
            }}
          >
            <option value="vector">{ui('向量分量')}</option>
            <option value="potential">{ui('标量势函数 → 梯度')}</option>
          </TacticalSelect>
        </label>
        <label>
          {ui('坐标系')}{' '}
          <TacticalSelect
            caption={
              { cartesian: ui('笛卡尔'), polar: ui('极坐标'), cylindrical: ui('柱坐标'), spherical: ui('球坐标') }[
                draft.coordinates ?? 'cartesian'
              ]
            }
            aria-label={ui('坐标系')}
            value={draft.coordinates ?? 'cartesian'}
            onValueChange={(value) => {
              if (value === 'cartesian') {
                history.commit(revision, { coordinates: 'cartesian' })
                return
              }
              const chart = value as Target
              const target = polarTransition(draft, settings, chart)
              if (target.names.size) setPending({ revision, chart })
              else history.commit(revision, { coordinates: chart })
            }}
          >
            <option value="cartesian">{ui('笛卡尔')}</option>
            {spatial ? (
              <>
                <option value="cylindrical">{ui('柱坐标 (r, θ, z)')}</option>
                <option value="spherical">{ui('球坐标 (r, θ, φ)')}</option>
              </>
            ) : (
              <option value="polar">{ui('平面极坐标')}</option>
            )}
          </TacticalSelect>
        </label>
        <label>
          {ui('维度')}{' '}
          <TacticalSelect
            aria-label={ui('维度')}
            value={draft.lock ?? 'auto'}
            onValueChange={(value) => history.commit(revision, { lock: value as typeof draft.lock })}
          >
            <option value="auto">{ui('自动识别')}</option>
            <option value="2d">{ui('锁定 2D')}</option>
            <option value="3d">{ui('锁定 3D')}</option>
          </TacticalSelect>
        </label>
      </div>
      {draft.coordinates === 'polar' && (
        <small>
          {ui('位置用 r、θ（弧度），x、y 可引用笛卡尔位置。Fᵣ、Fθ 沿径向和切向单位基；纯切向运动的角速度为 Fθ / r。原点的基无定义。')}
        </small>
      )}
      {draft.coordinates === 'spherical' && (
        <small>
          {ui('物理单位基 (Fᵣ, Fθ, Fφ)。极角 θ 自 +z 起算，方位角 φ 自 +x 朝 +y 起算，均用弧度。z 轴和原点的方位基无定义。')}
        </small>
      )}
      {draft.coordinates === 'cylindrical' && (
        <small>{ui('物理单位基 (Fᵣ, Fθ, Fz)。θ 自 +x 朝 +y 起算，单位为弧度。切向速度 Fθ = r dθ/dt。')}</small>
      )}
      {preview && (
        <div className="rename-preview" role="status">
          <strong>
            {pending?.chart === 'polar' ? ui('极坐标') : pending?.chart === 'spherical' ? ui('球坐标') : ui('柱坐标')}
            {ui('保留名冲突 · 全域重命名预览')}
          </strong>
          <p>{[...preview.names].map(([a, b]) => a + ' → ' + b).join('，')}</p>
          {(['definitions', 'P', 'Q', 'R', 'potential', 'vector'] as const)
            .filter((f) => draft[f].text !== preview.draft[f].text)
            .map((f) => (
              <pre key={f}>
                {f}：{preview.draft[f].text}
              </pre>
            ))}
          <button
            onClick={() => {
              const live = history.snapshot()
              if (live.revision === pending?.revision) {
                const next = polarTransition(live.draft, live.settings, pending.chart)
                history.replaceScene(next.draft, next.settings)
              }
              setPending(null)
            }}
          >
            {ui('应用重命名并切换')}
          </button>
          <button onClick={() => setPending(null)}>{ui('取消')}</button>
        </div>
      )}
    </div>
  )
}
