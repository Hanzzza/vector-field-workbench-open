// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { useRef, useState, type PointerEvent as Pointer } from 'react'
import { Glyph } from '../editor/Glyph'
import { useLanguage } from '../platform/locale'
import { cameraAt, firstKeys, type CameraKey, type Move, type Shot } from '../render/camera-motion'
import { InstrumentSlider } from './InstrumentSlider'

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
export function useShotEditor(orbit: boolean) {
  const [move, setMove] = useState<Move>(orbit ? 'orbit' : 'fixed')
  const [keys, setKeys] = useState(firstKeys)
  const [index, setIndex] = useState(0)
  const [cursor, seek] = useState(0)
  const [playing, play] = useState(!matchMedia('(prefers-reduced-motion: reduce)').matches)
  const meter = useRef<HTMLInputElement>(null)
  const readout = useRef<HTMLOutputElement>(null)
  const tick = useRef(0)
  function showTime(at: number, seconds: number) {
    tick.current = at
    const time = (at * seconds).toFixed(2) + ' s'
    if (meter.current) {
      meter.current.value = String(at)
      meter.current.setAttribute('aria-valuetext', time)
      meter.current.style.setProperty('--fill', at * 100 + '%')
    }
    if (readout.current) readout.current.textContent = time
  }
  const drag = useRef<{ id: number; x: number; y: number; pan: boolean; pose: Shot } | null>(null)
  const key = keys[index]
  function jump(n: number) {
    setIndex(n)
    play(false)
    seek(keys[n].at)
  }
  function change(kind: Move) {
    setMove(kind)
    if (kind === 'custom') jump(index)
    else {
      play(!matchMedia('(prefers-reduced-motion: reduce)').matches)
      seek(0)
    }
  }
  function edit(patch: Partial<CameraKey>) {
    jump(index)
    if (patch.at != null) seek(patch.at)
    setKeys((prev) => prev.map((p, i) => (i === index ? { ...p, ...patch } : p)))
  }
  function retime(i: number, at: number) {
    if (i <= 0 || i >= keys.length - 1) return
    const next =
      clamp(
        Math.round(at * 100),
        Math.round(keys[i - 1].at * 100) + 3,
        Math.round(keys[i + 1].at * 100) - 3,
      ) / 100
    setIndex(i)
    play(false)
    seek(next)
    setKeys((prev) => prev.map((p, j) => (i === j ? { ...p, at: next } : p)))
  }
  function insert() {
    if (keys.length >= 8) return
    let i = Math.min(keys.length - 2, index)
    if (keys[i + 1].at - keys[i].at < 0.08)
      for (let j = 0; j < keys.length - 1; j++)
        if (keys[j + 1].at - keys[j].at > keys[i + 1].at - keys[i].at) i = j
    // Prefer the playhead. On an existing key, bisect the following
    // interval (or the largest available gap when it is too small).
    const pos = Math.round(tick.current * 100)
    const interval = keys.findIndex(
      (k, j) =>
        j < keys.length - 1 &&
        pos >= Math.round(k.at * 100) + 3 &&
        pos <= Math.round(keys[j + 1].at * 100) - 3,
    )
    if (interval >= 0) i = interval
    const at = interval >= 0 ? pos / 100 : Math.round((keys[i].at + keys[i + 1].at) * 50) / 100
    const pose = cameraAt({ move, keys }, at)
    setKeys([...keys.slice(0, i + 1), { ...pose, at }, ...keys.slice(i + 1)])
    setIndex(i + 1)
    seek(at)
    play(false)
  }
  function drop() {
    if (keys.length <= 2) return
    const result = keys.filter((_, i) => i !== index)
    result[0] = { ...result[0], at: 0 }
    result[result.length - 1] = { ...result.at(-1)!, at: 1 }
    const n = Math.min(index, result.length - 1)
    setKeys(result)
    setIndex(n)
    seek(result[n].at)
    play(false)
  }
  const canvas = {
    onPointerDown(e: Pointer<HTMLCanvasElement>) {
      if (e.button !== 0) return
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, pan: e.shiftKey, pose: key }
      jump(index)
    },
    onPointerMove(e: Pointer<HTMLCanvasElement>) {
      const d = drag.current
      if (d?.id !== e.pointerId) return
      const dx = (e.clientX - d.x) / Math.max(1, e.currentTarget.clientHeight)
      const dy = (e.clientY - d.y) / Math.max(1, e.currentTarget.clientHeight)
      const { x, y, yaw, pitch } = d.pose
      edit(
        d.pan
          ? { x: clamp(x - dx, -1, 1), y: clamp(y + dy, -1, 1) }
          : {
              yaw: clamp(Math.round(yaw - 200 * dx), -360, 360),
              pitch: clamp(Math.round(pitch + 135 * dy), -85, 85),
            },
      )
    },
    onLostPointerCapture() {
      drag.current = null
    },
  }
  return {
    move,
    keys,
    index,
    cursor,
    seek,
    playing,
    play,
    meter,
    tick,
    canvas,
    jump,
    change,
    edit,
    insert,
    drop,
    key,
    retime,
    readout,
    showTime,
  }
}

type Controls = ReturnType<typeof useShotEditor>
export function CameraModes({ editor: e, still }: { editor: Controls; still: boolean }) {
  const zh = useLanguage() === 'zh'
  const labels: Record<Move, string> = zh
    ? { fixed: '固定', orbit: '环绕', push: '推进', custom: '自定义' }
    : { fixed: 'Fixed', orbit: 'Orbit', push: 'Dolly', custom: 'Custom' }
  return (
    <div className="studio-row camera-modes">
      {zh ? '运镜' : 'Camera'}
      <div className="studio-choice" role="group" aria-label={zh ? '运镜方式' : 'Camera motion'}>
        {(Object.keys(labels) as Move[]).map(
          (m) =>
            (!still || m !== 'fixed') && (
              <button key={m} aria-pressed={e.move === m} onClick={() => e.change(m)}>
                {labels[m]}
              </button>
            ),
        )}
      </div>
    </div>
  )
}

export function ShotEditor({
  editor: e,
  disabled,
  seconds,
}: {
  editor: Controls
  disabled: boolean
  seconds: number
}) {
  const zh = useLanguage() === 'zh'
  const t = (en: string, cn: string) => (zh ? cn : en)
  const key = e.key
  function adjust(name: keyof Shot, caption: string, min: number, max: number, step: number, unit = '°') {
    return (
      <label>
        <span>{caption}</span>
        <InstrumentSlider
          min={min}
          max={max}
          step={step}
          value={key[name]}
          aria-label={caption}
          onChange={(event) => e.edit({ [name]: event.target.valueAsNumber })}
        />
        <output>
          {step === 1 ? Math.round(key[name]) : key[name].toFixed(2)}
          {unit}
        </output>
      </label>
    )
  }
  if (e.move === 'fixed') return null
  const custom = e.move === 'custom'
  const toggle = e.playing
    ? t('Pause camera preview', '暂停运镜预览')
    : t('Play camera preview', '播放运镜预览')
  return (
    <fieldset className="shot-editor" disabled={disabled}>
      <div className="shot-ruler">
        <button
          onClick={() => {
            e.seek(e.tick.current)
            e.play(!e.playing)
          }}
          aria-label={toggle}
          title={toggle}
        >
          <Glyph name={e.playing ? 'pause' : 'play'} size={14} />
        </button>
        <div className="shot-time">
          <input
            type="range"
            min={0}
            max={1}
            step={0.001}
            aria-label={t('Camera preview time', '运镜预览时间')}
            ref={e.meter}
            defaultValue={0}
            onChange={(event) => {
              e.play(false)
              e.seek(event.target.valueAsNumber)
            }}
          />
          {custom && (
            <div className="key-track" aria-hidden="true">
              {e.keys.map((k, i) => (
                <i
                  key={i}
                  data-selected={i === e.index}
                  data-fixed={i === 0 || i === e.keys.length - 1}
                  style={{ left: k.at * 100 + '%' }}
                  title={(k.at * seconds).toFixed(2) + ' s'}
                  onPointerDown={(event) => {
                    if (event.button !== 0 || disabled) return
                    event.currentTarget.setPointerCapture(event.pointerId)
                    e.jump(i)
                  }}
                  onPointerMove={(event) => {
                    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
                    const bounds = event.currentTarget.parentElement!.getBoundingClientRect()
                    e.retime(i, (event.clientX - bounds.left) / bounds.width)
                  }}
                />
              ))}
            </div>
          )}
        </div>
        <output ref={e.readout} aria-live="off" />
      </div>
      {custom && (
        <>
          <div className="key-strip">
            {e.keys.map((k, i) => (
              <button
                key={i}
                aria-label={t('Keyframe ', '关键帧 ') + (i + 1)}
                title={(k.at * seconds).toFixed(2) + ' s'}
                aria-pressed={e.index === i}
                onClick={() => e.jump(i)}
              >
                <Glyph name="key" size={13} />
                {i + 1}
              </button>
            ))}
            <button
              title={t('Add keyframe', '插入关键帧')}
              aria-label={t('Add keyframe', '插入关键帧')}
              onClick={e.insert}
              disabled={e.keys.length >= 8}
            >
              <Glyph name="plus" size={13} />
            </button>
            <button
              className="danger-action"
              title={t('Remove keyframe', '删除关键帧')}
              aria-label={t('Remove keyframe', '删除关键帧')}
              onClick={e.drop}
              disabled={e.keys.length <= 2}
            >
              <Glyph name="minus" size={13} />
            </button>
          </div>
          <div className="shot-values">
            {adjust('yaw', t('Turn', '水平角'), -360, 360, 1)}
            {adjust('pitch', t('Tilt', '俯仰角'), -85, 85, 1)}
            {adjust('zoom', t('Zoom', '缩放'), 0.4, 3, 0.01, '×')}
            <label>
              <span>{t('Time', '时刻')}</span>
              <InstrumentSlider
                min={e.index === 0 ? 0 : Math.round(e.keys[e.index - 1].at * 100) + 3}
                max={e.index === e.keys.length - 1 ? 100 : Math.round(e.keys[e.index + 1].at * 100) - 3}
                step={1}
                value={Math.round(key.at * 100)}
                aria-label={t('Keyframe time', '关键帧时刻')}
                disabled={e.index === 0 || e.index === e.keys.length - 1}
                onChange={(event) => e.edit({ at: event.target.valueAsNumber / 100 })}
              />
              <output>{(key.at * seconds).toFixed(2)} s</output>
            </label>
            {adjust('x', t('Pan X', '平移 X'), -1, 1, 0.01, '')}
            {adjust('y', t('Pan Y', '平移 Y'), -1, 1, 0.01, '')}
          </div>
          <small>
            {t(
              'Drag the preview to rotate. Shift-drag to pan. Drag a diamond to retime, or scrub and press + to insert a key.',
              '拖动预览旋转，按住 Shift 拖动平移。拖动菱形可调时刻，移动播放头后按加号可插入关键帧。',
            )}
          </small>
        </>
      )}
    </fieldset>
  )
}
