import { ui, displayName } from '../platform/messages'
import { useMemo } from 'react'
import { presets } from '../scene/presets'
import { analyze } from '../math/binding/document'
import { compileField } from '../math/evaluate/program'
import { exactVelocity } from '../field/velocity'

// A tiny independent evaluation, never a change to the open document, Worker
// job or viewport. Length is normalized in physical space before projection.
function miniature(index: number) {
  const scene = presets[index]
  const { draft, settings } = scene
  const analysis = analyze(draft)
  const { programs, definitions, model } = compileField(analysis)
  const values = Object.fromEntries(analysis.parameters.map((k) => [k, settings.values[k] ?? 1]))
  const at = exactVelocity(programs, { definitions, values, model, time: settings.time })
  const three = programs.length === 3
  const out = new Float64Array(3)
  let path = '',
    dots = '',
    missing = ''
  const pt = (x: number, y: number) => x.toFixed(2) + ' ' + y.toFixed(2)
  const rows = 3,
    cols = three ? 3 : 4
  for (let j = -rows; j <= rows; j++)
    for (let i = -cols; i <= cols; i++) {
      const a = 96 + (three ? (i - j) * 13 : i * 20),
        b = 71 + (three ? (i + j) * 8 : -j * 18)
      if (!at(i * 0.4, j * 0.4, 0, out)) {
        missing += 'M' + pt(a - 1.8, b - 1.8) + 'l3.6 3.6m-3.6 0 3.6-3.6'
        continue
      }
      const length = Math.hypot(out[0], out[1], out[2])
      if (length === 0) {
        dots += 'M' + pt(a - 1, b) + 'h2'
        continue
      }
      const dx = (11 * (three ? (out[0] - out[1]) * Math.SQRT1_2 : out[0])) / length
      const dy = (11 * (three ? (out[0] + out[1] - 2 * out[2]) / Math.sqrt(6) : -out[1])) / length
      const endX = a + dx / 2,
        endY = b + dy / 2
      path +=
        'M' +
        pt(a - dx / 2, b - dy / 2) +
        'L' +
        pt(endX, endY) +
        'm' +
        pt(-dx * 0.32 - dy * 0.23, -dy * 0.32 + dx * 0.23) +
        'L' +
        pt(endX, endY) +
        'l' +
        pt(-dx * 0.32 + dy * 0.23, -dy * 0.32 - dx * 0.23)
    }
  const system = { cartesian: ui('笛卡尔'), polar: ui('极坐标'), spherical: ui('球坐标'), cylindrical: ui('柱坐标') }[
    draft.coordinates ?? 'cartesian'
  ]
  return {
    path,
    missing,
    dots,
    system,
    three,
    scene,
    parameters: [
      ...(analysis.timed ? ['t = ' + settings.time] : []),
      ...Object.entries(values).map(([name, v]) => name + ' = ' + v),
    ],
  }
}

export function PresetPreview({ index }: { index: number }) {
  const { scene, path, dots, missing, three, system, parameters } = useMemo(() => miniature(index), [index])
  const { draft } = scene
  const symbols =
    draft.coordinates === 'cylindrical'
      ? ['Fᵣ', 'Fθ', 'Fz']
      : draft.coordinates === 'spherical'
        ? ['Fᵣ', 'Fθ', 'Fφ']
        : draft.coordinates === 'polar'
          ? ['Fᵣ', 'Fθ']
          : ['P', 'Q', 'R']
  return (
    <div className="preset-preview" aria-hidden="true">
      <div className="preview-meta">
        <b>{three ? '3D' : '2D'}</b>
        {system}
        {parameters.length > 0 && <span>{parameters.join(' · ')}</span>}
      </div>
      <strong>{displayName(scene.name)}</strong>
      <svg viewBox="0 0 192 142">
        <path
          d={three ? 'M5 15 187 127M5 127 187 15M96 10V132' : 'M5 71H187M96 3V139'}
          stroke="var(--line)"
        />
        <path d={path} stroke="var(--data)" />
        <path d={dots} stroke="var(--muted)" strokeWidth="2.2" />
        <path d={missing} stroke="var(--danger)" />
      </svg>
      <small>{three ? ui('z = 0 切片 · 等轴投影') : ui('等长方向预览')}</small>
      <div className="preset-formula">
        {draft.kind === 'potential' ? (
          <code>Φ = {draft.potential.text}</code>
        ) : (
          [draft.P.text, draft.Q.text, draft.R.text].map(
            (text, k) =>
              text && (
                <code key={k}>
                  {symbols[k]} = {text}
                </code>
              ),
          )
        )}
        {draft.definitions.text && <code className="preset-defs">{draft.definitions.text}</code>}
      </div>
    </div>
  )
}
