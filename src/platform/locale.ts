import { useSyncExternalStore } from 'react'

export type Language = 'en' | 'zh'
const key = 'vf-language'
function initial(): Language {
  if (typeof window === 'undefined') return 'en'
  const query = new URLSearchParams(location.search).get('lang')
  if (query === 'zh' || query === 'en') return query
  try {
    return localStorage.getItem(key) === 'zh' ? 'zh' : 'en'
  } catch {
    return 'en'
  }
}
let language = initial()
const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export const currentLanguage = () => language
export function useLanguage() {
  return useSyncExternalStore(subscribe, currentLanguage)
}
export function setLanguage(value: Language) {
  language = value
  if (typeof document !== 'undefined') {
    document.documentElement.lang = value === 'zh' ? 'zh-CN' : 'en'
    document.title = value === 'zh' ? '向量场工作台' : 'Vector Field Workbench'
    const description = document.querySelector<HTMLMetaElement>('meta[name="description"]')
    if (description) {
      description.dataset.original ??= description.content
      description.content =
        value === 'zh'
          ? '用公式探索二维与三维向量场，绘制流线，测量散度与旋度。支持离线使用。'
          : description.dataset.original
    }
    try {
      localStorage.setItem(key, value)
      const url = new URL(location.href)
      if (url.searchParams.has('lang')) {
        url.searchParams.delete('lang')
        window.history.replaceState(history.state, '', url)
      }
    } catch {
      /* An in-memory selection works in storage-restricted webviews. */
    }
  }
  listeners.forEach((f) => f())
}
