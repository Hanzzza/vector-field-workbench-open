// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { useId, useRef, useState, useLayoutEffect } from 'react'
import type { MeasurePath, XY } from '../contracts'
import type { Measurement, MeasureFault } from '../field/measure'
import type { Equilibrium } from '../field/equilibria'
import type { Annotations } from '../render/measure'
import type { Figure } from '../render/figure'
import { useLanguage } from '../platform/locale'
import { Glyph } from '../editor/Glyph'
import { TacticalSelect } from './TacticalSelect'
import { NumberEntry } from './InstrumentSlider'
import { shortNumber as fmt } from './probeFormat'

type Change = (path?: MeasurePath) => void

function Numeric({
  prefix,
  label,
  value,
  set,
}: {
  prefix: string
  label: string
  value: number
  set: (n: number) => void
}) {
  const [draft, edit] = useState<string>()
  return (
    <NumberEntry
      step="any"
      prefix={prefix}
      aria-label={label}
      value={draft ?? String(Number(value.toPrecision(6)))}
      title={String(value)}
      onFocus={() => edit(String(value))}
      onChange={(e) => {
        edit(e.target.value)
        if (Number.isFinite(e.target.valueAsNumber)) set(e.target.valueAsNumber)
      }}
      onBlur={() => edit(undefined)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
      }}
    />
  )
}

// A snapshot only contains numbers and fixed column names. Never put
// user-authored formulas in cells that might be interpreted by a spreadsheet.
function CopyIntegrals({
  time,
  result,
}: {
  time: number
  result: Extract<Measurement['result'], { length: number }>
}) {
  const zh = useLanguage() === 'zh'
  const [message, status] = useState('')
  const [manual, copy] = useState('')
  const area = useRef<HTMLTextAreaElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const label = zh ? '复制完整精度积分数据' : 'Copy full-precision integrals'
  useLayoutEffect(() => {
    if (manual) {
      area.current?.focus()
      area.current?.select()
    }
    if (!message) return
    const id = setTimeout(() => status(''), 1800)
    return () => clearTimeout(id)
  }, [manual, message])
  async function take() {
    const row = [time, result.length, result.circulation, result.flux].join('\t')
    const text = (zh ? '时刻 t\t路径长度\t环量\t通量' : 'Time t\tLength\tCirculation\tFlux') + '\n' + row
    try {
      await navigator.clipboard.writeText(text)
      copy('')
      status(zh ? '已复制积分数据' : 'Integrals copied')
    } catch {
      copy(text)
    }
  }
  function close() {
    copy('')
    button.current?.focus()
  }
  return (
    <>
      <button
        type="button"
        className="measure-copy"
        ref={button}
        title={message || label}
        aria-label={label}
        onClick={take}
      >
        <Glyph name={message ? 'check' : 'copy'} size={14} />
      </button>
      <span className="sr-only" role="status">
        {message}
      </span>
      {manual && (
        <span className="copy-table">
          <textarea
            ref={area}
            rows={2}
            readOnly
            aria-label={label}
            value={manual}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                close()
              }
            }}
          />
          <button type="button" onClick={close}>
            {zh ? '收起' : 'Close'}
          </button>
        </span>
      )}
    </>
  )
}

export function MeasurementPanel({
  time,
  path,
  change,
  measurement,
  roots,
  showRoots,
  onRoots,
  pin,
  center,
  radius,
  drawing,
  draw,
}: {
  time: number
  drawing: boolean
  draw: (armed: boolean) => void
  path?: MeasurePath
  change: Change
  measurement?: Measurement
  roots: Equilibrium[]
  showRoots: boolean
  onRoots: (v: boolean) => void
  pin: (p: XY) => void
  center: XY
  radius: number
}) {
  const zh = useLanguage() === 'zh'
  const t = (en: string, cn: string) => (zh ? cn : en)
  const names = {
    circle: t('Circle', '圆'),
    box: t('Rectangle', '矩形'),
    segment: t('Line segment', '线段'),
    custom: t('Parametric curve', '参数曲线'),
  }
  const failures: Record<MeasureFault, string> = {
    x: t('Check x(s). Use s, t or a field parameter.', '请检查 x(s)，可用 s、t 或场的参数。'),
    y: t('Check y(s). Use s, t or a field parameter.', '请检查 y(s)，可用 s、t 或场的参数。'),
    range: t('Use distinct endpoints and a nonzero path.', '端点不能重合，路径长度须大于零。'),
    field: t(
      'Field undefined on this path. Move it away from the singularity.',
      '路径上场无定义。请将路径移离奇点。',
    ),
    path: t('Position or tangent undefined. Check the curve.', '坐标或切向量无定义，请检查曲线。'),
    resolution: t(
      'Not converged. Check for a pole or shorten the interval.',
      '积分未收敛。请检查奇点或缩小区间。',
    ),
  }
  const types: Record<Equilibrium['type'], string> = {
    source: t('Source', '源'),
    sink: t('Sink', '汇'),
    center: t('Linear center', '线性化中心'),
    spiralSink: t('Spiral sink', '螺旋汇'),
    spiralSource: t('Spiral source', '螺旋源'),
    saddle: t('Saddle', '鞍点'),
  }
  const init = (kind: MeasurePath['kind']): MeasurePath => {
    const [x, y] = center
    return {
      kind,
      reverse: false,
      a: kind === 'circle' ? center : [x - radius, y - (kind === 'box' ? radius * 0.65 : 0)],
      b: [x + radius, y + (kind === 'box' ? radius * 0.65 : 0)],
      x: path?.x ?? 'cos(s)',
      y: path?.y ?? 'sin(s)',
      start: path?.start ?? 0,
      end: path?.end ?? 2 * Math.PI,
    }
  }
  useLayoutEffect(() => {
    draw(false)
  }, [path?.kind])
  const update = (patch: Partial<MeasurePath>) => path && change({ ...path, ...patch })
  const result = measurement?.result
  const custom = path?.kind === 'custom',
    circle = path?.kind === 'circle'
  const read = (n: number) => Number(n.toPrecision(9)).toString()
  function edit(part: 'a' | 'b', i: 0 | 1, value: number) {
    if (!path) return
    const xy: [number, number] = [...path[part]]
    xy[i] = value
    if (circle && part === 'a') {
      const rim: [number, number] = [...path.b]
      rim[i] += value - path.a[i]
      update({ a: xy, b: rim })
    } else update({ [part]: xy })
  }
  const xy = (part: 'a' | 'b', name: string) =>
    path && (
      <div className="measure-pair">
        {[0, 1].map((k) => (
          <Numeric
            key={k}
            label={name + (k ? ' y' : ' x')}
            value={path[part][k]}
            set={(v) => edit(part, k as 0 | 1, v)}
            prefix={(circle ? '' : part.toUpperCase()) + (k ? 'Y' : 'X')}
          />
        ))}
      </div>
    )
  return (
    <section className="measure-tools" aria-label={t('Field measurements', '场的测量')}>
      <label className="measure-switch">
        <input
          className="tac-switch"
          type="checkbox"
          aria-label={t('Line integral', '曲线积分')}
          checked={!!path}
          onChange={(e) => change(e.target.checked ? init('circle') : undefined)}
        />
        {t('Line integral', '曲线积分')}
        <span aria-hidden="true">
          ∫<sub>C</sub>
        </span>
      </label>
      {path && (
        <div className="measure-card">
          <div className="measure-choices">
            <TacticalSelect
              value={path.kind}
              aria-label={t('Integration path', '积分路径')}
              onValueChange={(v) => change(init(v as MeasurePath['kind']))}
            >
              {Object.entries(names).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </TacticalSelect>
            <button
              type="button"
              aria-pressed={path.reverse}
              onClick={() => update({ reverse: !path.reverse })}
            >
              <Glyph name="reverse" size={15} />
              {t('Reverse', '反向')}
            </button>
          </div>
          {custom ? (
            <>
              {(['x', 'y'] as const).map((k) => (
                <label className="curve-source" key={k}>
                  <span>{k}(s)</span>
                  <input
                    value={path[k]}
                    spellCheck={false}
                    maxLength={384}
                    autoComplete="off"
                    aria-invalid={result && 'fault' in result && result.fault === k}
                    onChange={(e) => update({ [k]: e.target.value })}
                  />
                </label>
              ))}
              <div className="measure-pair">
                <Numeric
                  prefix="s₀"
                  label={t('Start s', '参数起点 s')}
                  value={path.start}
                  set={(start) => update({ start })}
                />
                <Numeric
                  prefix="s₁"
                  label={t('End s', '参数终点 s')}
                  value={path.end}
                  set={(end) => update({ end })}
                />
              </div>
            </>
          ) : (
            <>
              {xy('a', circle ? t('Center', '圆心') : 'A')}
              {circle ? (
                <Numeric
                  label={t('Radius', '半径')}
                  prefix="R"
                  value={Math.hypot(path.b[0] - path.a[0], path.b[1] - path.a[1])}
                  set={(v) => {
                    if (v >= 0) update({ b: [path.a[0] + v, path.a[1]] })
                  }}
                />
              ) : (
                xy('b', 'B')
              )}
              <div className="measure-edit">
                <button type="button" aria-pressed={drawing} onClick={() => draw(!drawing)}>
                  <Glyph name="draw" size={14} />
                  {drawing ? t('Cancel drawing', '取消绘制') : t('Draw on plot', '在图上绘制')}
                </button>
                <button onClick={() => change(init(path.kind))}>{t('Fit to view', '移入视野')}</button>
              </div>
              <small>
                {drawing
                  ? t('Drag on the plot. Esc cancels.', '在画布上拖动绘制，按 Esc 取消。')
                  : t(
                      'Drag a grip to resize, or the path to move it.',
                      '拖动控制点调形状，拖动路径可整体平移。',
                    )}
              </small>
            </>
          )}
          {result &&
            ('fault' in result ? (
              <p role="alert">
                {failures[result.fault]}
                {result.at !== undefined && (
                  <code>
                    {' '}
                    {custom ? 's' : 'u'} ≈ {fmt(result.at)}
                  </code>
                )}
              </p>
            ) : (
              <div
                className="measure-readings"
                data-testid="integrals"
                data-circulation={result.circulation}
                data-flux={result.flux}
                data-length={result.length}
              >
                <div>
                  <i />
                  {t('Circulation', '环量')}
                  <output title={String(result.circulation)}>{read(result.circulation)}</output>
                </div>
                <div>
                  <i />
                  {t('Flux', '通量')}
                  <output title={String(result.flux)}>{read(result.flux)}</output>
                </div>
                <small title={t('Curve length', '曲线长度')}>
                  {measurement?.closed ? '∮' : '∫'} F · dr &nbsp; / &nbsp;{measurement?.closed ? '∮' : '∫'} P
                  dy − Q dx <span>L = {fmt(result.length)}</span>
                  <CopyIntegrals time={time} result={result} />
                </small>
              </div>
            ))}
          <small>
            {t(
              'The short arrow points along the right normal. Counterclockwise loops measure outward flux.',
              '短法向箭头指向行进方向的右侧。逆时针闭合时，通量向外为正。',
            )}
          </small>
        </div>
      )}
      <label className="measure-switch">
        <input
          className="tac-switch"
          type="checkbox"
          aria-label={t('Equilibria', '平衡点分析')}
          checked={showRoots}
          onChange={(e) => onRoots(e.target.checked)}
        />
        {t('Equilibria', '平衡点分析')}
        {showRoots && (
          <span>
            {roots.length}
            {roots.length === 64 ? '+' : ''}
          </span>
        )}
      </label>
      {showRoots && (
        <div className="root-readout">
          <small>
            {t(
              'Isolated points detected in view. Classification uses the local Jacobian. Select to probe.',
              '检出视野内的孤立平衡点，按局部雅可比矩阵分类。点击可用探针查看。',
            )}
          </small>
          <div>
            {roots.map((root, i) => (
              <button
                key={i}
                aria-label={types[root.type] + ' ' + root.p.map(fmt).join(', ')}
                title={'tr J = ' + fmt(root.trace) + ' · det J = ' + fmt(root.determinant)}
                onClick={() => pin(root.p)}
              >
                <span>{types[root.type]}</span>
                <code>({root.p.map(fmt).join(', ')})</code>
              </button>
            ))}
          </div>
          {!roots.length && <small>{t('No nondegenerate point detected.', '未检出非退化平衡点。')}</small>}
        </div>
      )}
    </section>
  )
}

export function MeasurementOverlay({
  path,
  change,
  notes,
  fig,
  drawing,
  stop,
}: {
  drawing: boolean
  stop: () => void
  path?: MeasurePath
  change: Change
  notes: Annotations
  fig: Figure
}) {
  const id = useId()
  const zh = useLanguage() === 'zh'
  type Handle = 'a' | 'b' | 'move' | 'draw'
  const drag = useRef<{
    path: MeasurePath
    start: XY
    part: Handle
    id: number
    scale: number
    origin?: XY
    applied?: boolean
  } | null>(null)
  function cancel() {
    const d = drag.current
    drag.current = null
    if (d?.applied && d.path.kind === path?.kind) change(d.path)
  }
  useLayoutEffect(() => {
    if (!drawing && drag.current?.part === 'draw') cancel()
  }, [drawing])
  if (!notes.strokes.length && !path) return null
  const scale = fig.scale / fig.field.unit
  const clip = fig.clip
  function start(e: React.PointerEvent<SVGElement>, part: Handle) {
    if (!path || path.kind === 'custom' || e.button !== 0 || drag.current) return
    e.stopPropagation()
    const svg = e.currentTarget.ownerSVGElement!
    svg.setPointerCapture(e.pointerId)
    const matrix = svg.getScreenCTM()!
    const point = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
    const origin: XY = [fig.field.cx + (point.x - fig.ox) / scale, fig.field.cy - (point.y - fig.oy) / scale]
    drag.current = {
      path,
      start: [e.clientX, e.clientY],
      part,
      id: e.pointerId,
      scale: scale * matrix.a,
      origin,
    }
  }
  function move(e: React.PointerEvent<SVGSVGElement>) {
    const d = drag.current
    if (!d || e.pointerId !== d.id) return
    const x = (e.clientX - d.start[0]) / d.scale,
      y = (d.start[1] - e.clientY) / d.scale
    const shift = ([a, b]: XY): XY => [a + x, b + y]
    if (d.part === 'draw' && d.origin) {
      if (Math.hypot(x, y) * d.scale < 3) return
      d.applied = true
      change({ ...d.path, a: d.origin, b: shift(d.origin) })
      return
    }
    d.applied = true
    const all = d.part === 'move' || (d.path.kind === 'circle' && d.part === 'a')
    change({
      ...d.path,
      a: all || d.part === 'a' ? shift(d.path.a) : d.path.a,
      b: all || d.part === 'b' ? shift(d.path.b) : d.path.b,
    })
  }
  return (
    <svg
      className="measurement-overlay"
      viewBox={'0 0 ' + fig.w + ' ' + fig.h}
      aria-label={zh ? '有向测量路径与平衡点' : 'Oriented path and equilibria'}
      onPointerMove={move}
      onPointerCancel={cancel}
      onPointerUp={(e) => {
        const d = drag.current
        if (d && d.id === e.pointerId) {
          drag.current = null
          if (d.part === 'draw' && d.applied) stop()
        }
      }}
      onLostPointerCapture={cancel}
    >
      <defs>
        <clipPath id={id}>
          <rect {...clip} />
        </clipPath>
      </defs>
      <g clipPath={'url(#' + id + ')'} strokeLinecap="round" strokeLinejoin="round">
        {notes.strokes.map((s, i) => (
          <path key={i} d={s.d} fill={s.fill} stroke={s.color} strokeWidth={s.width} opacity={s.opacity} />
        ))}
        {path && path.kind !== 'custom' && (
          <>
            <path
              className="measure-hit"
              d={notes.path}
              stroke="transparent"
              fill="none"
              strokeWidth="18"
              onPointerDown={(e) => start(e, 'move')}
            />
            {(['a', 'b'] as const).map((part) => {
              const x = fig.ox + (path[part][0] - fig.field.cx) * scale
              const y = fig.oy - (path[part][1] - fig.field.cy) * scale
              if (!Number.isFinite(x + y)) return null
              return (
                <g
                  key={part}
                  data-handle={part}
                  transform={'translate(' + x + ' ' + y + ')'}
                  onPointerDown={(e) => start(e, part)}
                >
                  <circle r="14" fill="transparent" />
                  <circle r="6" fill="var(--canvas)" stroke="var(--ink)" strokeWidth="1.7" />
                  <circle r="2.8" fill="var(--path-color)" />
                </g>
              )
            })}
          </>
        )}
      </g>
      {drawing && (
        <rect
          className="measure-draw"
          {...clip}
          fill="transparent"
          stroke="var(--path-color)"
          strokeDasharray="6 4"
          pointerEvents="all"
          cursor="crosshair"
          onPointerDown={(e) => start(e, 'draw')}
        >
          <title>{zh ? '拖动绘制积分路径，按 Esc 取消' : 'Drag to draw a path. Esc cancels.'}</title>
        </rect>
      )}
    </svg>
  )
}
