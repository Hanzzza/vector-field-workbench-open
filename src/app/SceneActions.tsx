import { diagnostic } from '../platform/diagnostics'
import { ui } from '../platform/messages'
import { useLayoutEffect, useRef, useState } from 'react'
import { byteLimit, canonicalLatex, parseScene, serializeScene, type Scene } from '../scene/exchange'
import { download, readFile } from '../platform/files'

import type { Camera, Orbit } from '../contracts'

export function SceneActions({
  scene,
  id,
  stale,
  load,
  camera,
  orbit,
}: {
  scene: Scene | null
  orbit: () => Orbit
  camera: () => Camera
  id?: number
  stale: boolean
  load: (scene: Scene) => void
}) {
  const file = useRef<HTMLInputElement>(null),
    fallback = useRef<HTMLTextAreaElement>(null)
  const [message, setMessage] = useState(''),
    [manual, setManual] = useState('')
  const generation = useRef(0)
  useLayoutEffect(() => {
    if (manual) {
      fallback.current?.focus()
      fallback.current?.select()
    }
  }, [manual])
  const name = stale ? '保留的有效快照' : '当前有效快照'
  async function copy(defs: boolean) {
    if (!scene) return
    const text = canonicalLatex(scene.draft, defs)
    try {
      await navigator.clipboard.writeText(text)
      setManual('')
      setMessage('已复制' + name + ' #' + id)
    } catch {
      setManual(text)
      setMessage('请复制已选中的 LaTeX 文本 · ' + name + ' #' + id)
      if (manual === text) {
        fallback.current?.focus()
        fallback.current?.select()
      }
    }
  }
  return (
    <details className="scene-actions">
      <summary>{ui('场景文件与 LaTeX')}</summary>
      {stale && scene && <small>{ui('导出与复制使用保留的有效快照 #')}{id}</small>}
      <div className="toolbar prop-pair">
        <button
          disabled={!scene}
          onClick={() => {
            if (!scene) return
            download(
              new Blob(
                [
                  serializeScene({
                    ...scene,
                    settings: { ...scene.settings, camera: camera(), orbit: orbit() },
                  }),
                ],
                { type: 'application/json' },
              ),
              'vector-field.json',
            )
            setMessage('已导出' + name + ' #' + id)
          }}
        >
          {ui('导出 JSON')}
        </button>
        <button onClick={() => file.current?.click()}>{ui('导入 JSON')}</button>
        <input
          ref={file}
          hidden
          type="file"
          aria-label={ui('场景 JSON 文件')}
          accept=".json,application/json"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            const token = ++generation.current
            try {
              const next = parseScene(await readFile(f, byteLimit))
              if (token !== generation.current) return
              load(next)
              setMessage('已载入 ' + f.name)
              setManual('')
            } catch (err) {
              if (token === generation.current) setMessage('导入失败 · ' + (err as Error).message)
            }
          }}
        />
      </div>
      <div className="toolbar prop-pair">
        <button disabled={!scene} onClick={() => copy(true)}>
          {ui('复制定义与向量')}
        </button>
        <button disabled={!scene} onClick={() => copy(false)}>
          {ui('仅复制向量')}
        </button>
      </div>
      {manual && <textarea ref={fallback} readOnly aria-label={ui('可复制 LaTeX')} value={manual} />}
      {message && <small role="status">{diagnostic(message)}</small>}
    </details>
  )
}
