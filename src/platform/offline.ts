import { useEffect, useRef, useState } from 'react'

function verified(worker: ServiceWorker): Promise<boolean> {
  return new Promise((resolve) => {
    const channel = new MessageChannel()
    const finish = (ok: boolean) => {
      clearTimeout(timer)
      channel.port1.close()
      resolve(ok)
    }
    const timer = window.setTimeout(() => finish(false), 5000)
    channel.port1.onmessage = (e) => finish(e.data === true)
    worker.postMessage('check-cache', [channel.port2])
  })
}

import { portable } from './distribution'
export function useOfflineStatus() {
  const [status, setStatus] = useState(portable ? '离线就绪' : import.meta.env.PROD ? '正在准备离线资源' : '本地开发')
  const [ready, setReady] = useState<ServiceWorker | null>(null)
  const checkpoint = useRef<(() => void) | null>(null)
  useEffect(() => {
    if (portable || !import.meta.env.PROD) return
    if (!('serviceWorker' in navigator)) {
      setStatus('离线功能不可用')
      return
    }
    let live = true,
      generation = 0
    let registration: ServiceWorkerRegistration | undefined
    function show(value: string) {
      if (live) setStatus(value)
    }
    async function check() {
      const gen = ++generation
      const active = navigator.serviceWorker.controller,
        waiting = registration?.waiting
      if (!active || !registration) return
      const usable = await verified(active).catch(() => false)
      const update = waiting && (await verified(waiting).catch(() => false)) ? waiting : null
      if (!live || gen !== generation || checkpoint.current) return
      setReady(update)
      show(update ? '更新已就绪' : usable ? '离线就绪' : '离线资源不完整')
    }
    function changedController() {
      if (checkpoint.current) {
        try {
          checkpoint.current()
          location.reload()
          return
        } catch {
          checkpoint.current = null
          show('草稿暂存失败，请先保存后刷新')
          return
        }
      }
      void check()
    }
    function watchInstall() {
      const installing = registration?.installing
      if (!installing) return
      const changed = () => {
        if (installing.state === 'redundant' && !navigator.serviceWorker.controller) show('离线资源不完整')
        else if (installing.state === 'installed' || installing.state === 'activated') void check()
      }
      installing.addEventListener('statechange', changed)
      changed()
    }
    navigator.serviceWorker.addEventListener('controllerchange', changedController)
    let idle: number | undefined
    function register() {
      if (!live) return
      navigator.serviceWorker
      .register(new URL('sw.js', document.baseURI), { updateViaCache: 'none' })
      .then((reg) => {
        if (!live) return
        registration = reg
        reg.addEventListener('updatefound', watchInstall)
        watchInstall()
        void check()
      })
      .catch(() => show('离线功能不可用'))
    }
    // Give the first visible controls and route chunks priority even on a cold visit.
    const timer = window.setTimeout(() => {
      if (window.requestIdleCallback) idle = window.requestIdleCallback(register, { timeout: 750 })
      else register()
    }, navigator.serviceWorker.controller ? 0 : 200)
    window.addEventListener('pageshow', check)
    window.addEventListener('offline', check)
    return () => {
      live = false
      window.clearTimeout(timer)
      if (idle !== undefined) window.cancelIdleCallback(idle)
      window.removeEventListener('pageshow', check)
      window.removeEventListener('offline', check)
      navigator.serviceWorker.removeEventListener('controllerchange', changedController)
      registration?.removeEventListener('updatefound', watchInstall)
    }
  }, [])
  function activate(save: () => void) {
    if (!ready || checkpoint.current) return
    try {
      save()
      checkpoint.current = save
      ready.postMessage('SKIP_WAITING')
      setReady(null)
      setStatus('草稿已暂存，正在更新')
    } catch (e) {
      checkpoint.current = null
      setStatus((e as Error).message || '暂存失败，更新已暂停')
    }
  }
  return { status, ready, activate }
}
