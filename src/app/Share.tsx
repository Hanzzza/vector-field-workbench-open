import { diagnostic } from '../platform/diagnostics'
import { ui } from '../platform/messages'
import { CommandButton } from './CommandButton'
import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { shareUrl } from '../platform/share'
import { serializeScene, type Scene } from '../scene/exchange'

export function Share({ read, ready, stale }: { read: () => Scene | null; ready: boolean; stale: boolean }) {
  const [result, setResult] = useState<{ message: string; url?: string } | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    if (result?.url) {
      input.current?.focus()
      input.current?.select()
    }
  }, [result])
  const trigger = useRef<HTMLButtonElement>(null)
  function dismiss() {
    setResult(null)
    trigger.current?.focus()
  }
  useEffect(() => {
    if (!result) return
    window.addEventListener('vf-close', dismiss)
    return () => window.removeEventListener('vf-close', dismiss)
  }, [result])
  async function copy() {
    const scene = read()
    if (!scene) return
    try {
      const url = shareUrl(serializeScene(scene), location.href)
      const message = stale ? '保留的有效场景' : '当前场景'
      try {
        // WebKit requires starting the write inside the click, before asynchronous compression ends.
        if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
          await navigator.clipboard.write([
            new ClipboardItem({ 'text/plain': url.then((text) => new Blob([text], { type: 'text/plain' })) }),
          ])
        } else await navigator.clipboard.writeText(await url)
        setResult({ message: message + '的分享链接已复制。' })
      } catch {
        setResult({ message: '请复制已选中的' + message + '链接。', url: await url })
      }
    } catch (e) {
      setResult({ message: (e as Error).message })
    }
  }
  return (
    <div className="share">
      <CommandButton
        ref={trigger}
        className="share-button"
        disabled={!ready}
        aria-label={ui('复制分享链接')}
        onClick={copy}
        icon={
          <svg viewBox="0 0 18 18" aria-hidden="true">
            <path d="m7 11 4-4m-3-1 2-2a3 3 0 0 1 4 4l-2 2m-2 2-2 2a3 3 0 0 1-4-4l2-2" />
          </svg>
        }
      >
        {ui('分享链接')}
      </CommandButton>
      {result && (
        <div className="share-result" role="status">
          <span>{diagnostic(result.message)}</span>
          {result.url && (
            <textarea
              aria-label={ui('场景分享链接')}
              ref={input}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation()
                  dismiss()
                }
              }}
              readOnly
              value={result.url}
            />
          )}
          <button onClick={dismiss}>{ui('关闭')}</button>
        </div>
      )}
    </div>
  )
}
