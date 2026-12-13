// SPDX-FileCopyrightText: 2026 Hanzzza
// SPDX-License-Identifier: GPL-3.0-only
// See LICENSE and NOTICE in the project root.
import { Activity, lazy, Suspense, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Opening } from './app/Opening'
import { currentLanguage, setLanguage, useLanguage } from './platform/locale'
import { useOfflineStatus } from './platform/offline'
import type { Scene } from './scene/exchange'
import type { ExhibitScene, Launch } from './scene/exhibits'
import type { takeRecovery } from './app/updateRecovery'
import './style.css'
import './workbench.css'
import './instrument.css'
import './studio.css'
import './app/site.css'
import './app/exploration.css'
import './app/precision.css'
import './editor/equations.css'

type Recovery = ReturnType<typeof takeRecovery>
const loadWorkbench = () => import('./app/App')
const Workbench = lazy(async () => ({ default: (await loadWorkbench()).App }))
import { portable } from './platform/distribution'
const isWorkspace = () => (portable && !location.hash) || location.hash === '#workbench' || location.hash.startsWith('#scene')
const skipOpening = () => ['#guide', '#examples', '#home'].includes(location.hash)

function Site({ scene, notice, recovery }: { scene?: Scene; notice?: string; recovery: Recovery }) {
  const [inside, setInside] = useState(!!recovery || isWorkspace())
  const [visited, setVisited] = useState(inside)
  const [requested, setRequested] = useState<ExhibitScene>()
  const [skip, setSkip] = useState(skipOpening)
  const [linkNotice, setLinkNotice] = useState(notice ?? '')
  const zh = useLanguage() === 'zh'
  const offline = useOfflineStatus()
  function open() {
    setInside(true)
    setVisited(true)
    window.scrollTo(0, 0)
  }
  const launch: Launch = async (name, view) => {
    void loadWorkbench()
    if (name) {
      const { exhibit } = await import('./scene/exhibits')
      setRequested(exhibit(name, view))
    }
    location.hash = 'workbench'
    open()
  }
  useEffect(() => {
    async function route() {
      if (isWorkspace()) {
        if (!inside && location.hash.startsWith('#scene')) {
          const hash = location.hash
          try {
            const [{ sharedText }, { parseScene }] = await Promise.all([
              import('./platform/share'),
              import('./scene/exchange'),
            ])
            const next = parseScene(await sharedText(hash))
            if (location.hash !== hash) return
            setRequested(next)
            setLinkNotice('')
          } catch (error) {
            if (location.hash !== hash) return
            const message = visited ? '分享链接未载入，当前场景已保留。' : '分享链接未载入，已打开默认场景。'
            setLinkNotice(message + (error as Error).message)
          }
        }
        open()
      } else {
        setSkip(true)
        setInside(false)
      }
    }
    window.addEventListener('hashchange', route)
    return () => window.removeEventListener('hashchange', route)
  }, [inside, visited])
  useEffect(() => {
    if (inside) {
      for (const face of ['16px KaTeX_Main', 'bold 16px KaTeX_Main', 'italic 16px KaTeX_Math'])
        void document.fonts.load(face).catch(() => undefined)
    } else if (skipOpening()) {
      document.getElementById(location.hash.slice(1))?.scrollIntoView()
    }
  }, [inside])
  return (
    <>
      {!inside && <Opening launch={launch} resume={visited} skipIntro={skip} />}
      {visited && (
        <Activity mode={inside ? 'visible' : 'hidden'}>
          <Suspense
            fallback={
              <div role="status" className="launching">
                {zh ? '正在打开工作台…' : 'Opening workbench…'}
              </div>
            }
          >
            <Workbench
              offline={offline}
              requested={requested}
              initialScene={scene}
              linkNotice={linkNotice}
              setLinkNotice={setLinkNotice}
              recovered={recovery?.draft}
              recoveredFormulas={recovery?.formulas}
            />
          </Suspense>
        </Activity>
      )}
    </>
  )
}

async function start() {
  setLanguage(currentLanguage())
  let scene: Scene | undefined,
    notice = ''
  let recovery: Recovery
  let pending = false
  try {
    pending = !!sessionStorage.getItem('vector-field:update:1')
  } catch {}
  if (pending || isWorkspace()) {
    void loadWorkbench()
    const [{ takeRecovery }, { sharedText }, { parseScene }] = await Promise.all([
      import('./app/updateRecovery'),
      import('./platform/share'),
      import('./scene/exchange'),
    ])
    try {
      recovery = takeRecovery(sessionStorage, location.href)
    } catch {
      notice = '无法还原更新草稿'
    }
    if (recovery) scene = recovery.scene
    else if (location.hash.startsWith('#scene')) {
      try {
        scene = parseScene(await sharedText(location.hash))
      } catch (error) {
        notice = '分享链接未载入，已打开默认场景。' + (error as Error).message
      }
    }
  }
  createRoot(document.getElementById('root')!).render(
    <Site scene={scene} notice={notice} recovery={recovery} />,
  )
}
void start()
