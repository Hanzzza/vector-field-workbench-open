import { diagnostic } from '../platform/diagnostics'
import { ui, displayName } from '../platform/messages'
import { StageFormula } from '../editor/StageFormula'
import { TacticalSelect } from './TacticalSelect'
import { CommandButton } from './CommandButton'
import { type RailMode, RailNavigation, ShortcutCard, useWorkbenchKeys } from './WorkbenchNavigation'
import { frameTime, nearestFrame } from '../field/sequence'
import { SequenceDialog } from './SequenceDialog'
import { Timeline, TimelineRange } from './Timeline'
import { RailContext } from './ControlRail'
import { Share } from './Share'
import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from 'react'
import type { Dialect } from '../contracts'
import { SourceEditor } from '../editor/SourceEditor'
import type { ColorDomain, Axes, GridAxis } from '../contracts'
import { scalarLimits } from '../render/analysis'
import { domain } from '../render/scales'
import { trailSamples } from '../field/magnitude-domain'
import { presets, presetGroups, planePresets, volumePresets } from '../scene/presets'
import { parseScene, type Scene } from '../scene/exchange'
import { sharedText } from '../platform/share'
import { PlotControls } from './PlotControls'
import { SceneActions } from './SceneActions'
import { toLatex } from '../math/language/latex'
import { analyze, parameterName, switched, type InputId } from '../math/binding/document'
import { readMemory, writeMemory } from '../platform/sessionMemory'
import { saveRecovery, clearRecovery, type WorkingFormulas } from './updateRecovery'
import type { FieldDocument } from '../contracts'
import { LanguageSwitch } from './LanguageSwitch'
import { useLanguage } from '../platform/locale'
import type { useOfflineStatus } from '../platform/offline'
import { DocumentHistory } from './history'
import { ExportTime, useExportTime } from './useExportTime'
import { useSampling } from './useSampling'
import { plotWindow, samplingWindow } from '../render/geometry'
import type { ExhibitScene } from '../scene/exhibits'
import { FieldPanel } from './FieldPanel'
import { describeFault } from './fault'
import { defaultRange, Parameter } from './Parameters'
import { useThemeSwitch } from './useThemeSwitch'
import { useUndoKeys } from './useUndoKeys'

const VolumePanel = lazy(() => import('./VolumePanel').then((m) => ({ default: m.VolumePanel })))
const FormulaView = lazy(() => import('../editor/FormulaView').then((m) => ({ default: m.FormulaView })))
import { PresetPreview } from './PresetPreview'
import { ModelControls } from './ModelControls'
const titles = {
  potential: '标量势函数 f',
  P: '水平分量',
  Q: '竖直分量',
  R: '第三分量（留空取 0）',
  vector: '向量整式',
  definitions: '中间变量定义',
} as const
function sameFormula(a: FieldDocument, b: FieldDocument) {
  return (
    (['P', 'Q', 'R', 'vector', 'potential', 'definitions'] as const).every(
      (k) => a[k].text === b[k].text && a[k].dialect === b[k].dialect,
    ) &&
    a.mode === b.mode &&
    (a.kind ?? 'vector') === (b.kind ?? 'vector') &&
    (a.coordinates ?? 'cartesian') === (b.coordinates ?? 'cartesian') &&
    a.declared.join(',') === b.declared.join(',')
  )
}
const defaultInterval = [0, 10] as const

export function App({
  offline,
  requested,
  initialScene,
  recovered,
  recoveredFormulas,
  linkNotice,
  setLinkNotice,
}: {
  requested?: ExhibitScene
  offline: ReturnType<typeof useOfflineStatus>
  initialScene?: Scene
  recovered?: FieldDocument
  recoveredFormulas?: WorkingFormulas
  linkNotice: string
  setLinkNotice: (message: string) => void
}) {
  const zh = useLanguage() === 'zh'
  const [history] = useState(() => new DocumentHistory(readMemory(), requested ?? initialScene))
  const switchTheme = useThemeSwitch(history)
  const { draft, revision, settings } = useSyncExternalStore(history.subscribe, history.editorSnapshot)
  const { values, ranges, time, playing: play } = settings
  const [presetIndex, setPresetIndex] = useState(() => presets.findIndex((p) => sameFormula(p.draft, draft)))
  const [dragging, setDragging] = useState(false),
    [frozen, setFrozen] = useState<ColorDomain | null>(null)
  const [viewSlot, setViewSlot] = useState<HTMLDivElement | null>(null)
  const [displaySlot, setDisplaySlot] = useState<HTMLDivElement | null>(null)
  const [boundsSlot, setBoundsSlot] = useState<HTMLDivElement | null>(null)
  const [sliceSlot, setSliceSlot] = useState<HTMLDivElement | null>(null)
  const [outputSlot, setOutputSlot] = useState<HTMLDivElement | null>(null)
  const [analysisSlot, setAnalysisSlot] = useState<HTMLDivElement | null>(null)
  const [railMode, setRailMode] = useState<RailMode>('standard')
  const collapsed = railMode === 'collapsed'
  const railStart = useRef<number | null>(null)
  function changeRail(mode: RailMode) {
    const edge = document.querySelector<HTMLElement>('.rail-edge')
    const moving = edge?.getAnimations().length
    railStart.current =
      moving && edge
        ? new DOMMatrix(getComputedStyle(edge).transform).m41
        : collapsed
          ? 0
          : (document.querySelector<HTMLElement>('.workspace .columns')?.offsetWidth ?? 0)
    setRailMode(mode)
    requestAnimationFrame(() => {
      const label = mode==='collapsed'?ui('展开控制栏'):mode==='focus'?ui('退出专注输入'):ui('进入专注输入')
      document.querySelector<HTMLButtonElement>('[aria-label="' + label + '"]')?.focus({ preventScroll: true })
    })
  }
  useLayoutEffect(() => {
    const from = railStart.current
    railStart.current = null
    const rail = document.querySelector<HTMLElement>('.workspace .columns')
    const edge = document.querySelector<HTMLElement>('.workspace .rail-edge')
    if (
      from === null ||
      !rail ||
      !edge ||
      rail.closest('main')?.dataset.theme === 'paper' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return
    const to = railMode === 'collapsed' ? 0 : rail.offsetWidth
    const width = Math.max(from, to)
    const timing = { duration: 240, easing: 'cubic-bezier(.22,1,.36,1)' }
    // Set the inspector geometry once; reveal its edge without resizing the stage.
    rail.style.width = width + 'px'
    rail.style.visibility = 'visible'
    const reveal = rail.animate(
      [from, to].map((x) => ({ clipPath: 'inset(0 ' + (width - x) + 'px 0 0)' })),
      timing,
    )
    const signal = edge.animate(
      [
        { opacity: 0, transform: 'translateX(' + from + 'px)' },
        { opacity: 1, offset: 0.16 },
        { opacity: 0, transform: 'translateX(' + to + 'px)' },
      ],
      timing,
    )
    const restore = () => {
      rail.style.removeProperty('width')
      rail.style.removeProperty('visibility')
    }
    reveal.onfinish = restore
    return () => {
      reveal.cancel()
      signal.cancel()
      restore()
    }
  }, [railMode])
  useEffect(() => {
    if (railMode !== 'focus') return
    const escape = (e: KeyboardEvent) => {
      if (
        e.key !== 'Escape' ||
        e.defaultPrevented ||
        e.isComposing ||
        document.querySelector('[role=listbox],dialog[open],.shortcut-card,.share-result') ||
        (window as Window & { mathVirtualKeyboard?: { visible: boolean } }).mathVirtualKeyboard?.visible ||
        e.composedPath().some((el) => el instanceof HTMLElement && el.matches('[role=menu], [role=dialog]'))
      )
        return
      e.preventDefault()
      e.stopImmediatePropagation()
      changeRail('standard')
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [railMode])
  type Accepted = ReturnType<typeof useSampling>['sampled']
  const retained = useRef<Accepted>(null)
  const otherWorkspaces = useRef<Partial<Record<2 | 3, Scene & { valid: Accepted }>>>({})
  const is3 = useMemo(() => analyze(draft).dimension === 3, [draft])
  const initialPlot = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState<{ bounds: typeof settings.axes; pixels: number } | null>(null)
  useLayoutEffect(() => {
    const box = initialPlot.current
    if (box && !visible && !is3) {
      const { bounds, pixels } = plotWindow(box.clientWidth, box.clientHeight, settings.axes, settings.camera)
      setVisible({ bounds, pixels })
    }
  }, [visible, is3, settings.axes, settings.camera])
  const filled = !is3 && settings.viewportMode === 'fill' ? visible : null
  const regularAxes = useMemo<Axes<GridAxis>>(() => {
    if (is3) return settings.volume.axes
    if (!filled) return settings.axes
    const axis = (i: number) => ({ ...filled.bounds[i], count: settings.axes[i].count })
    return [axis(0), axis(1)]
  }, [filled, is3, settings.volume.axes, settings.axes])
  const displayAxes = useMemo<Axes<GridAxis>>(() => {
    if (!dragging) return regularAxes
    const preview = (axis: GridAxis) => ({
      ...axis,
      count: Math.min(33, Math.ceil((axis.count - 1) / 2) + 1),
    })
    return regularAxes.length === 3
      ? [preview(regularAxes[0]), preview(regularAxes[1]), preview(regularAxes[2])]
      : [preview(regularAxes[0]), preview(regularAxes[1])]
  }, [regularAxes, dragging])
  const requestedAxes = useMemo(
    () => (displayAxes.length === 2 ? samplingWindow(displayAxes, !!filled) : displayAxes),
    [displayAxes, filled],
  )
  const span = (axes: Axes<GridAxis>) => Math.max(...axes.map((a) => a.max - a.min))
  const referencePixels = filled ? (filled.pixels * span(requestedAxes)) / span(displayAxes) : undefined
  const luminous = !is3 && settings.animation.plane && !!settings.animation.light
  const luminous3 = is3 && !!settings.volume.globalLines && !!settings.animation.light3 && !settings.animation.volume
  const samplingFlow = useMemo(
    () => {
      if (luminous3) return { ...settings.flow, light3: true }
      if (!luminous) return settings.flow
      return { ...settings.flow, mode: 'grid' as const, light: true, lightInterval: settings.timeWindow ?? defaultInterval }
    },
    [luminous, luminous3, settings.flow, settings.timeWindow],
  )
  const [notice, setNotice] = useState(''),
    [name, setName] = useState('')
  const [remember, setRemember] = useState<string | null>(null)
  const {
    analysis,
    sequence,
    sampled: latestBatch,
    failure,
    current,
  } = useSampling(
    history,
    draft,
    values,
    time,
    requestedAxes,
    samplingFlow,
    settings.densityReference,
    ((is3 && (!!settings.volume.densityEnabled || !!settings.volume.globalLines)) ||
      (is3 ? settings.volume.slice.mode : settings.flow.mode) !== 'grid') &&
      (dragging || play),
    is3 ? settings.volume : undefined,
    settings.analysis,
    referencePixels,
    !is3 && settings.viewportMode === 'fill' && !visible,
    filled && displayAxes.length === 2 ? displayAxes : undefined,
    dragging,
  )
  const sampled = current ? latestBatch : (retained.current ?? latestBatch)
  useLayoutEffect(() => {
    if (current) retained.current = null
  }, [current])
  const pendingEdit = useRef<{ draft: FieldDocument; field: InputId; revision: number } | null>(null)
  const [pulse, setPulse] = useState<{ field: InputId; revision: number } | null>(null)
  function edited(field: InputId) {
    const { draft, revision } = history.snapshot()
    pendingEdit.current = { draft, revision, field }
  }
  useLayoutEffect(() => {
    const pending = pendingEdit.current
    if (pending && current && pending.draft === sampled?.draft) {
      setPulse({ field: pending.field, revision: pending.revision })
      pendingEdit.current = null
    }
  }, [current, sampled?.draft])
  const [formulaCopies, setFormulaCopies] = useState<WorkingFormulas>({})
  const restore = useRef(recovered)
  useLayoutEffect(() => {
    if (current && latestBatch && restore.current) {
      const d = restore.current
      restore.current = undefined
      history.commit(history.snapshot().revision, { ...d, memory: history.snapshot().draft.memory })
      setFormulaCopies(recoveredFormulas ?? {})
      clearRecovery(sessionStorage)
      setLinkNotice('更新完成，已恢复草稿与视图')
    }
  }, [current, latestBatch, history, recoveredFormulas])
  function updateBounds(next: NonNullable<typeof visible>) {
    setVisible((old) =>
      old &&
      old.pixels === next.pixels &&
      old.bounds.every((a, i) => a.min === next.bounds[i].min && a.max === next.bounds[i].max)
        ? old
        : next,
    )
  }
  const exportTime = useExportTime(history, sequence.spec, time, current, failure)
  const readyForTick = useRef(true)
  useLayoutEffect(() => {
    readyForTick.current = (!is3 && !luminous && settings.flow.mode === 'grid' && !settings.flow.seeds.length) || current
  }, [current, settings.flow, is3, luminous])
  useEffect(() => writeMemory(draft.memory), [draft.memory])
  const issuesByField = useMemo(
    () =>
      Object.fromEntries(
        (['P', 'Q', 'R', 'potential', 'vector', 'definitions'] as const).map((field) => [
          field,
          analysis.issues.filter((i) => i.field === field),
        ]),
      ),
    [analysis],
  )
  useUndoKeys(history)
  const timed = (analysis.timed || settings.analysis.particles.length > 0) && !analysis.issues.length
  const liveDomain = useMemo(() => {
    const paths = luminous3 && settings.style.range === 'percentile' ? sampled?.batch.global3 : undefined
    const d = domain(
      (paths?.length ? trailSamples(paths) : undefined) ??
      sampled?.batch.density3?.referenceMagnitudes ??
        sampled?.batch.visibleMagnitudes ??
        sampled?.batch.magnitudes ??
        new Float64Array(),
      settings.style.range,
    )
    const bg = sampled?.batch.background
    return bg ? { ...d, scalar: scalarLimits(bg, settings.style.range, d) } : d
  }, [sampled, settings.style.range, luminous3])
  const colors =
    sequence.cache?.scale.colors ?? (dragging || play ? frozen : null) ?? settings.reference ?? liveDomain
  const [help, setHelp] = useState(false)
  const [presenting,setPresenting]=useState(false)
  const presentationButton=useRef<HTMLButtonElement>(null)
  const exitButton=useRef<HTMLButtonElement>(null)
  useLayoutEffect(()=>{
    if(!presenting)return
    const esc=(event:KeyboardEvent)=>{
      if(event.key!=='Escape'||event.isComposing||event.defaultPrevented||
        document.querySelector('dialog[open], [role=listbox], .formula-sheet:popover-open'))return
      event.preventDefault()
      event.stopPropagation()
      setPresenting(false)
    }
    window.addEventListener('keydown',esc,true)
    exitButton.current?.focus({preventScroll:true})
    return ()=>{
      window.removeEventListener('keydown',esc,true)
      requestAnimationFrame(()=>presentationButton.current?.focus({preventScroll:true}))
    }
  },[presenting])
  useWorkbenchKeys(help, setHelp, () => {
    const { animation, playing } = history.snapshot().settings
    if (is3 ? animation.volume || (animation.light3 && history.snapshot().settings.volume.globalLines) : animation.plane) {
      history.configure({ animation: { ...animation, playing: !animation.playing } })
    } else if (timed) {
      if (!playing && sequence.start()) return true
      setFrozen(colors)
      history.configure(
        sequence.cache
          ? { playing: !playing, densityReference: settings.densityReference }
          : { playing: !playing, reference: null },
      )
    } else return false
    return true
  })
  useLayoutEffect(() => {
    if (play && !frozen && sampled?.draft === draft) setFrozen(settings.reference ?? liveDomain)
  }, [play, frozen, sampled, draft, settings.reference, liveDomain])
  function startDrag() {
    setFrozen(colors)
    setDragging(true)
  }
  useEffect(() => {
    if (!dragging) return
    const end = () => setDragging(false)
    window.addEventListener('pointerup', end, true)
    window.addEventListener('pointercancel', end, true)
    window.addEventListener('blur', end)
    return () => {
      window.removeEventListener('pointerup', end, true)
      window.removeEventListener('pointercancel', end, true)
      window.removeEventListener('blur', end)
    }
  }, [dragging])
  useEffect(() => {
    if (!timed && play) {
      history.configure({ playing: false })
      return
    }
    if (!play) return
    if (sequence.mode && !sequence.cache) {
      // Imported scenes can request playback before the lazy 3D canvas mounts.
      let wait = 0
      function begin() {
        if (sequence.start())
          history.configure({
            playing: false,
            densityReference: history.snapshot().settings.densityReference,
          })
        else wait = requestAnimationFrame(begin)
      }
      begin()
      return () => cancelAnimationFrame(wait)
    }
    const spec = sequence.spec
    let phase = history.snapshot().settings.time,
      emitted = phase
    let id = 0,
      last = performance.now()
    function tick(now: number) {
      if (exportTime.held.current) {
        last = now
        phase = emitted = history.snapshot().settings.time
      } else if (spec) {
        const s = history.snapshot().settings,
          [lo, hi] = spec.interval
        if (s.time !== emitted) phase = s.time
        phase = lo + ((phase - lo + ((now - last) / 1000) * (s.timeSpeed ?? 1)) % (hi - lo))
        emitted = frameTime(spec.interval, spec.count, nearestFrame(spec.interval, spec.count, phase))
        if (s.time !== emitted) history.configure({ time: emitted, densityReference: s.densityReference })
        last = now
      } else if (now - last >= 32 && readyForTick.current) {
        const s = history.snapshot().settings
        const [min, max] = s.timeWindow ?? [0, 10]
        history.configure({
          time: min + ((s.time - min + ((now - last) / 1000) * (s.timeSpeed ?? 1)) % (max - min)),
        })
        last = now
      }
      id = requestAnimationFrame(tick)
    }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }, [play, timed, history, sequence.spec, sequence.mode, requestedAxes, !!sampled])
  function loadScene(
    scene: Scene,
    snapshot: Accepted = null,
    index = presets.findIndex((p) => sameFormula(p.draft, scene.draft)),
  ) {
    setPresetIndex(index)
    setFormulaCopies({})
    retained.current = snapshot
    setFrozen(scene.settings.reference)
    setDragging(false)
    setRemember(null)
    setNotice('')
    history.replaceScene(scene.draft, scene.settings)
  }
  const lastExample = useRef(requested)
  const [guideProbe,setGuideProbe]=useState(requested?.probe)
  useLayoutEffect(() => {
    if (!requested || requested === lastExample.current) return
    lastExample.current = requested
    otherWorkspaces.current = {}
    loadScene(requested)
    setGuideProbe(requested.probe)
    setLinkNotice('')
  }, [requested])
  useEffect(() => {
    let sequence = 0
    async function acceptLink() {
      const id = ++sequence,
        hash = location.hash,
        before = history.snapshot()
      if (!hash.startsWith('#scene')) return
      try {
        const next = parseScene(await sharedText(hash))
        if (id !== sequence || before.revision !== history.snapshot().revision) return
        otherWorkspaces.current = {}
        loadScene(next)
        setLinkNotice('')
      } catch (error) {
        if (id === sequence) setLinkNotice('分享链接未载入，当前场景已保留。' + (error as Error).message)
      }
    }
    window.addEventListener('hashchange', acceptLink)
    return () => {
      sequence++
      window.removeEventListener('hashchange', acceptLink)
    }
  }, [history])
  function switchWorkspace(wanted: 2 | 3) {
    if ((is3 ? 3 : 2) === wanted) return
    const live = history.snapshot()
    otherWorkspaces.current[is3 ? 3 : 2] = { draft: live.draft, settings: live.settings, valid: sampled }
    const saved = otherWorkspaces.current[wanted]
    if (saved) {
      // Return the exact draft, including incomplete edits, with its own last successful plot.
      const document =
        wanted === 3 && saved.draft.kind !== 'potential' && saved.draft.mode === 'vector'
          ? { ...saved.draft, ...switched(saved.draft) }
          : saved.draft
      loadScene(
        {
          draft: document,
          settings: {
            ...saved.settings,
            style: { ...saved.settings.style, theme: live.settings.style.theme },
          },
        },
        saved.valid,
      )
      return
    }
    const base = live.draft
    const parts = base.mode === 'vector' && base.kind !== 'potential' ? switched(base) : {}
    const next = {
      ...base,
      ...parts,
      mode: 'components' as const,
      lock: wanted === 3 ? ('3d' as const) : ('2d' as const),
    }
    if (wanted === 3) {
      if (next.coordinates === 'polar') next.coordinates = 'cylindrical'
      if (!next.R.text.trim()) next.R = { ...next.P, text: '0' }
    } else {
      if (next.coordinates === 'cylindrical') next.coordinates = 'polar'
      if (next.coordinates === 'spherical') next.coordinates = 'cartesian'
      next.R = { ...next.R, text: '' }
    }
    const example = (wanted === 3 ? volumePresets : planePresets)[0]
    const adopted = analyze(next).issues.length ? example.draft : next
    const config = adopted === next ? live.settings : example.settings
    loadScene({
      draft: { ...adopted, lock: next.lock },
      settings: { ...config, style: { ...config.style, theme: live.settings.style.theme } },
    })
    if (adopted !== next) setNotice('原工作区草稿已保留。此维度已打开示例场。')
  }
  function sourcePanel(field: InputId) {
    const source = draft[field],
      issues = issuesByField[field]
    const component = field === 'P' || field === 'Q' || field === 'R'
    const cartesian = is3 ? [ui('x 分量'), ui('y 分量'), ui('z 分量')] : [ui(titles.P), ui(titles.Q), ui(titles.R)]
    const labels = {
      cartesian,
      polar: [ui('径向 Fᵣ'), ui('切向 Fθ'), ui(titles.R)],
      cylindrical: [ui('径向 Fᵣ'), ui('环向 Fθ'), ui('轴向 Fz')],
      spherical: [ui('径向 Fᵣ'), ui('极角 Fθ'), ui('方位 Fφ')],
    }
    const latex =
      component && analysis.previews[field]
        ? toLatex(analysis.previews[field]!)
        : field === 'potential' && analysis.potential
          ? toLatex(analysis.potential)
          : field === 'vector' && !issues.length
            ? '(' + analysis.components.map(toLatex).join(', ') + ')'
            : undefined
    const label = component ? field : ui(titles[field])
    return (
      <section key={field} data-source={field} aria-label={component ? field + ui(' 分量') : label}>
        <div className="section-heading">
          <h2 title={component ? labels[draft.coordinates ?? 'cartesian']['PQR'.indexOf(field)] : label}>
            {field === 'potential' || field === 'vector' ? (
              <>
                <span aria-hidden="true">{field === 'potential' ? 'Φ' : 'F'}</span>
                <span className="sr-only">{label}</span>
              </>
            ) : (
              label
            )}
            {component && <small>{labels[draft.coordinates ?? 'cartesian']['PQR'.indexOf(field)]}</small>}
          </h2>
          <TacticalSelect
            aria-label={label + ui(' 输入格式')}
            value={source.dialect}
            onValueChange={(value) =>
              history.commit(revision, { [field]: { ...source, dialect: value as Dialect } })
            }
          >
            <option value="text">{ui('纯文本')}</option>
            <option value="latex">LaTeX</option>
          </TacticalSelect>
        </div>
        <div
          className="source-slot"
          data-placeholder={
            field === 'definitions' && !source.text ? ui('每行一个定义，如 r = sqrt(x^2+y^2)') : undefined
          }
        >
          <SourceEditor
            label={label + ui(' 源码')}
            value={source.text}
            diagnostics={issues}
            onChange={(text) => {
              const state = history.snapshot()
              setNotice('')
              setRemember(null)
              if (history.commit(state.revision, { [field]: { ...state.draft[field], text } })) edited(field)
            }}
          />
          {pulse?.field === field && <i key={pulse.revision} aria-hidden className="commit-pulse" />}
        </div>
        {issues.map((d, i) => (
          <div key={i} className="diagnostic" role="status">
            <strong>{diagnostic(d.message)}</strong>
            <code>
              {ui('行 ')}{source.text.slice(0, d.start).split('\n').length}{ui(' · 列')}{' '}
              {source.text.slice(0, d.start).split('\n').at(-1)!.length + 1}　
              <span>
                [{d.start}, {d.end})
              </span>
            </code>
            {d.memoryKey && (
              <label>
                <input
                  className="tac-switch"
                  type="checkbox"
                  checked={remember === d.memoryKey}
                  onChange={(e) => setRemember(e.target.checked ? d.memoryKey! : null)}
                />
                {ui('本会话记住')}
              </label>
            )}
            {d.choices?.map((c) => (
              <CommandButton
                key={c.label}
                onClick={() => {
                  if (history.repair(field, revision, c, remember === d.memoryKey ? d.memoryKey : undefined))
                    edited(field)
                  setRemember(null)
                }}
              >
                {diagnostic(c.label)}
              </CommandButton>
            ))}
          </div>
        ))}
        {!issues.length &&
          analysis.hints[field]?.slice(0, 1).map((f) => (
            <button key={f.start} onClick={() => history.repair(field, revision, f)}>
              {diagnostic(f.label)}
            </button>
          ))}
        {field !== 'definitions' && (
          <Suspense fallback={<small>{ui('正在载入公式预览')}</small>}>
            <FormulaView
              resume={formulaCopies[field]}
              onResumed={() =>
                setFormulaCopies((copies) => {
                  const next = { ...copies }
                  delete next[field]
                  return next
                })
              }
              label={label}
              revision={revision}
              latex={latex}
              apply={(text, base) => {
                const ok = history.commit(base, { [field]: { text, dialect: 'latex' } })
                if (ok) edited(field)
                return ok
              }}
            />
          </Suspense>
        )}
      </section>
    )
  }
  const batch = sampled?.batch
  const previewFrame =
    sampled &&
    (sampled.visibleAxes ?? sampled.axes).some(
      (a, i) =>
        a.count !==
        (sampled.axes.length === 3 ? sampled.settings.volume.axes : sampled.settings.axes)[i].count,
    )
  const lastRanges = useRef<{ id: number; ranges: typeof ranges } | null>(null)
  useLayoutEffect(() => {
    if (current && sampled) lastRanges.current = { id: sampled.id, ranges }
  }, [current, sampled, ranges])
  const scene: Scene | null = sampled
    ? {
        draft: sampled.draft,
        settings: {
          ...sampled.settings,
          volume: sampled.batch.density3
            ? {
                ...sampled.settings.volume,
                referenceM:
                  (play || sequence.cache) && sampled.batch.density3.M ? sampled.batch.density3.M : undefined,
              }
            : sampled.settings.volume,
          animation: settings.animation,
          style: settings.style,
          camera: settings.camera,
          reference: colors,
          densityReference: (sampled.batch.slice?.batch.flow ?? sampled.batch.flow)?.M ?? null,
          ranges: current
            ? ranges
            : lastRanges.current?.id === sampled.id
              ? lastRanges.current.ranges
              : sampled.settings.ranges,
          values: { ...sampled.settings.values, ...sampled.environment.values },
          time: sampled.environment.time,
          timeSpeed: settings.timeSpeed,
          sequenceFrames: settings.sequenceFrames,
          timeWindow: current ? settings.timeWindow : sampled.settings.timeWindow,
          playing: draft === sampled.draft && play && timed,
        },
      }
    : null
  const savedScene = useRef(scene)
  savedScene.current = scene
  function checkpoint() {
    const formulas: WorkingFormulas = {}
    document
      .querySelectorAll<HTMLElement & { readOnly: boolean; value: string }>('math-field')
      .forEach((el) => {
        const id = el.closest<HTMLElement>('[data-source]')?.dataset.source
        if (id && !el.readOnly)
          formulas[id] = {
            text: el.value,
            stale: el.closest<HTMLElement>('.formula')?.dataset.staleCopy === 'true',
          }
      })
    const live = history.snapshot(),
      valid = savedScene.current
    if (!valid) throw Error(ui('请等首次采样完成后再更新'))
    const sceneToRestore = analyze(live.draft).issues.length
      ? {
          ...valid,
          settings: { ...valid.settings, camera: live.settings.camera, orbit: live.settings.orbit },
        }
      : live
    saveRecovery(sessionStorage, location.href, sceneToRestore, live.draft, formulas)
  }
  function setValue(n: string, v: number) {
    history.configure({ values: { ...values, [n]: v }, reference: null })
  }
  const shown = [...new Set([...analysis.parameters, ...draft.declared])]
  return (
    <main data-presenting={presenting||undefined} data-draft-revision={revision} data-theme={settings.style.theme}>
      <header className="mast">
        <div className="mast-brand">
          <a className="brand" href="#home" title={zh ? "返回介绍页" : "Back to introduction"}>
            <svg viewBox="0 0 64 64" aria-hidden="true" className="instrument-mark">
              <polygon points="53.9,10.1 5.9,27.6 27.4,36.6" fill="var(--facet-gold)" />
              <polygon points="53.9,10.1 27.4,36.6 36.4,58.1" fill="var(--facet-blue)" />
            </svg>
            <h1>{zh ? '向量场工作台' : 'Vector Field Workbench'}</h1>
            <small className="edition">v0.8.0</small>
          </a>
          <small className="offline" role="status" title={diagnostic(offline.status)} data-ready={offline.status === '离线就绪'}>
            <span>{diagnostic(offline.status)}</span>{' '}
            {offline.ready && (
              <CommandButton className="update-now" onClick={() => offline.activate(checkpoint)}>
                {ui('立即更新')}
              </CommandButton>
            )}
          </small>
        </div>
        <nav data-workspace={is3 ? 3 : 2} className="dimensions" aria-label={ui('绘图维度')}>
          {([2, 3] as const).map((n) => (
            <button key={n} aria-pressed={n === (is3 ? 3 : 2)} onClick={() => switchWorkspace(n)}>
              <svg viewBox="0 0 18 18" aria-hidden="true">
                {n === 2 ? (
                  <path d="M3 3h12v12H3zM3 10h12M8 3v12" />
                ) : (
                  <path d="m9 1 7 4v8l-7 4-7-4V5zM2 5l7 4 7-4M9 9v8" />
                )}
              </svg>
              {n === 2 ? ui('2D 平面') : ui('3D 空间')}
            </button>
          ))}
        </nav>
        <div className="top-tools">
          <TacticalSelect
            aria-label={ui('经典场预设')}
            preview={(value) => <PresetPreview index={Number(value)} />}
            value={presetIndex >= 0 && sameFormula(presets[presetIndex].draft, draft) ? presetIndex : -1}
            onValueChange={(value) => {
              const p = presets[Number(value)]
              otherWorkspaces.current = {}
              loadScene(
                {
                  ...p,
                  settings: { ...p.settings, style: { ...p.settings.style, theme: settings.style.theme } },
                },
                null,
                Number(value),
              )
            }}
          >
            <option disabled value="-1">
              {ui('经典场预设')}
            </option>
            {presetGroups.map((g) => (
              <optgroup key={g.label} label={displayName(g.label)}>
                {g.items.map((p) => (
                  <option key={p.name} value={presets.indexOf(p)}>
                    {displayName(p.name)}
                  </option>
                ))}
              </optgroup>
            ))}
          </TacticalSelect>
          <TacticalSelect
            aria-label={ui('主题')}
            value={settings.style.theme}
            onDismissedChange={switchTheme}
          >
            <option value="default">{ui('工业浅色')}</option>
            <option value="dark">{ui('战术暗色')}</option>
            <option value="paper">{ui('出版白底')}</option>
          </TacticalSelect>
        </div>
        <div className="mast-actions">
          <LanguageSwitch compact/>
          <div className="actions">
            <button aria-label={ui('撤销')} title={ui('撤销')} disabled={!history.canUndo} onClick={history.undo}>
              <svg viewBox="0 0 18 18" aria-hidden="true">
                <path d="m7 4-4 4 4 4M3 8h7a4 4 0 0 1 4 4v2" />
              </svg>
            </button>
            <button aria-label={ui('重做')} title={ui('重做')} disabled={!history.canRedo} onClick={history.redo}>
              <svg viewBox="0 0 18 18" aria-hidden="true">
                <path d="m11 4 4 4-4 4m4-4H8a4 4 0 0 0-4 4v2" />
              </svg>
            </button>
          </div>
          <ShortcutCard open={help} toggle={() => setHelp((v) => !v)} />
          <button aria-label={ui('演示视图')} className="show-stage" title={ui('演示视图 · 最大化图面，Esc 返回')} ref={presentationButton}
            onClick={()=>{
              if(railMode==='focus')changeRail('standard')
              setHelp(false)
              setPresenting(true)
            }}>
            <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M3 8V3h5m4 0h5v5m0 4v5h-5m-4 0H3v-5"/></svg><span>{ui('演示')}</span>
          </button>
          <div className="export-slot" ref={setOutputSlot}/>
          <Share
            ready={!!scene}
            stale={!current}
            read={() =>
              scene && {
                ...scene,
                settings: {
                  ...scene.settings,
                  camera: history.cameraSnapshot(),
                  orbit: history.snapshot().settings.orbit,
                },
              }
            }
          />
        </div>
      </header>
      {linkNotice && (
        <div className="startup-notice" role="alert">
          {diagnostic(linkNotice)}
          <button onClick={() => setLinkNotice('')}>{ui('关闭')}</button>
        </div>
      )}
      <RailContext.Provider
        value={{
          view: viewSlot,
          output: outputSlot,
          display: displaySlot,
          bounds: boundsSlot,
          slice: sliceSlot,
          analysis: analysisSlot,
        }}
      >
        <div data-rail-mode={railMode} className={'workspace' + (collapsed ? ' collapsed' : '')}>
          <aside
            className="columns"
            aria-label={ui('控制栏')}
            inert={collapsed}
            aria-hidden={collapsed || undefined}
          >
            <RailNavigation mode={railMode} change={changeRail} />
            <section className="rail-group" id="rail-0" aria-label={ui('表达式与坐标')}>
              <div className="group-heading">
                <h2>{ui('表达式与坐标')}</h2>
                <button
                  className="switch-form"
                  aria-label={
                    draft.mode === 'components'
                      ? ui('切换到单行整式')
                      : is3
                        ? ui('切换到 P/Q/R 分框')
                        : ui('切换到 P/Q 分框')
                  }
                  hidden={draft.kind === 'potential'}
                  onClick={() => {
                    const changes = switched(draft)
                    if (changes) {
                      history.commit(revision, changes)
                      setNotice('')
                    } else setNotice('已保留原文。请先完成有效的向量表达式，再切换输入。')
                  }}
                >
                  <svg aria-hidden="true" viewBox="0 0 16 16">
                    <path d="M1 5h13l-3-3m4 9H2l3 3" />
                  </svg>
                  {draft.mode === 'components' ? ui('单行整式') : ui('分框输入')}
                </button>
              </div>
              <ModelControls history={history} spatial={is3} />
              <div className="mode prop-grid">
                {Object.keys(draft.memory).length > 0 && (
                  <button className="danger-action" onClick={() => history.commit(revision, { memory: {} })}>
                    {ui('清除会话记忆')}
                  </button>
                )}
                {notice && <p role="status">{diagnostic(notice)}</p>}
              </div>
              {(draft.kind === 'potential'
                ? (['potential'] as const)
                : draft.mode === 'vector'
                  ? (['vector'] as const)
                  : !is3 && !draft.R.text
                    ? (['P', 'Q'] as const)
                    : (['P', 'Q', 'R'] as const)
              ).map(sourcePanel)}
              {is3 && draft.kind !== 'potential' && draft.mode === 'components' && draft.R.text === '0' && (
                <small className="r-hint">{ui('第三分量现为 0。可输入 1，观察沿第三个单位基方向的流动。')}</small>
              )}
              {sourcePanel('definitions')}
              <section className="parameter-bank" aria-label={ui('自由参数')}>
                <h2>{ui('自由参数')}</h2>
                <form
                  className="declare"
                  onSubmit={(e) => {
                    e.preventDefault()
                    const n = name.trim()
                    if (
                      !parameterName(n) ||
                      draft.declared.includes(n) ||
                      draft.definitions.text.split('\n').some((row) => row.split('=')[0].trim() === n)
                    ) {
                      setNotice('名称已占用或格式无效。请使用以字母开头的标识符。')
                      return
                    }
                    history.commit(revision, { declared: [...draft.declared, n] })
                    setName('')
                    setNotice('')
                  }}
                >
                  <input
                    aria-label={ui('参数名称')}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={ui('参数名称')}
                  />
                  <button>{ui('声明参数')}</button>
                </form>
                {shown.map((n) => (
                  <Parameter
                    key={n}
                    name={n}
                    range={Object.hasOwn(ranges, n) ? ranges[n] : defaultRange}
                    value={Object.hasOwn(values, n) ? values[n] : 1}
                    change={(v) => setValue(n, v)}
                    startDrag={startDrag}
                    resize={(r) => {
                      const v = Object.hasOwn(values, n) ? values[n] : 1
                      history.configure({
                        ranges: { ...ranges, [n]: r },
                        values:
                          v < r.min || v > r.max
                            ? { ...values, [n]: Math.max(r.min, Math.min(r.max, v)) }
                            : values,
                      })
                    }}
                  />
                ))}
                {[
                  ...new Set([
                    ...draft.declared,
                    ...draft.autoParameters.filter((n) =>
                      analysis.issues.some(
                        (i) => i.field === 'definitions' && i.message.includes('「' + n + '」已绑定滑块'),
                      ),
                    ),
                  ]),
                ].map((n) => (
                  <button
                    key={n}
                    onClick={() =>
                      history.commit(revision, {
                        declared: draft.declared.filter((s) => s !== n),
                        autoParameters: draft.autoParameters.filter((s) => s !== n),
                      })
                    }
                  >
                    {ui('解除 ')}{n}{ui(' 绑定')}
                  </button>
                ))}
              </section>
              {timed && (
                <section aria-label={ui('时间范围')}>
                  <TimelineRange settings={settings} change={(patch) => history.configure(patch)} />
                </section>
              )}
            </section>
            <section className="rail-group" id="rail-1" aria-label={ui('显示与流动')}>
              <div className="group-heading">
                <h2>{ui('显示与流动')}</h2>
              </div>
              <div className="rail-controls" ref={setDisplaySlot} />
              <div className="rail-controls" ref={setSliceSlot} />
              <PlotControls
                boundsSlot={setBoundsSlot}
                settings={settings}
                spatial={is3}
                configure={(s) => history.configure(s)}
                frozen={dragging || play}
                rescale={() => {
                  setFrozen(liveDomain)
                  history.configure({ reference: dragging || play || sequence.mode ? liveDomain : null })
                }}
              />
            </section>
            <div className="rail-tail">
              <section className="rail-group" id="rail-2" aria-label={ui('分析与导出')}>
                <div className="group-heading">
                  <h2>{ui('分析与导出')}</h2>
                </div>
                <div className="rail-controls" ref={setAnalysisSlot} />
                <SceneActions
                  scene={scene}
                  camera={history.cameraSnapshot}
                  orbit={() => history.snapshot().settings.orbit}
                  id={sampled?.id}
                  stale={!current}
                  load={(next) => {
                    otherWorkspaces.current = {}
                    loadScene(next)
                  }}
                />
              </section>
            </div>
          </aside>
          <i className="rail-edge" aria-hidden="true" />
          {railMode === 'focus' && (
            <button
              className="rail-scrim"
              tabIndex={-1}
              aria-label={ui('返回常规控制栏')}
              onClick={() => changeRail('standard')}
            />
          )}
          <section
            inert={railMode === 'focus'}
            className="samples"
            aria-label={ui('采样结果')}
            data-plan-id={sampled?.planId}
          >
            <div className="hud-main">
              {presenting&&<button className="leave-stage" ref={exitButton} onClick={()=>setPresenting(false)} title={ui('退出演示 (Esc)')}>{ui('退出演示 ')}<kbd>Esc</kbd></button>}
              <div className="plot-title">
                {collapsed && !presenting && (
                  <button aria-label={ui('展开控制栏')} onClick={() => changeRail('standard')}>
                    {ui('› 控制栏')}
                  </button>
                )}
                <small className="hud-index">
                  <b>{is3 ? '3D' : '2D'}</b>{' '}
                  <span>
                    {
                      { cartesian: ui('笛卡尔'), polar: ui('极坐标'), spherical: ui('球坐标'), cylindrical: ui('柱坐标') }[
                        sampled?.draft.coordinates ?? 'cartesian'
                      ]
                    }
                  </span>
                </small>
                <h2 className="sr-only">{is3 ? ui('空间向量场') : ui('平面向量场')}</h2>
              </div>
              {sampled && (
                <div className="snapshot">
                  {sampled.draft !== draft ? (
                    <span className="stale-label">{ui('保留的有效表达式')}</span>
                  ) : (
                    <span className="sr-only">{ui('当前有效表达式')}</span>
                  )}
                  {pulse && <i key={pulse.revision} className="commit-pulse" aria-hidden />}
                  <StageFormula document={sampled.draft} />
                </div>
              )}
              <div className="hud-tools" ref={setViewSlot} />
              <div className="hud-sampling">
                <span
                  data-testid="sample-grid"
                  title={
                    sampled?.visibleAxes
                      ? ui('可见参考网格含外扩缓冲后实际采样 ') +
                        sampled.axes.map((a) => a.count).join(' × ') +
                        ui(' 点')
                      : undefined
                  }
                >
                  {(sampled?.visibleAxes ?? sampled?.axes)?.map((a) => a.count).join(' × ')}
                  <span className="sample-kind">
                    {' '}
                    ·{' '}
                    {previewFrame
                      ? dragging
                        ? ui('交互预览')
                        : ui('正在恢复全密度')
                      : dragging
                        ? ui('准备交互预览')
                        : ui('采样网格')}
                  </span>
                </span>
                <p
                  role="status"
                  data-stale={!!failure || !!analysis.issues.length}
                  data-field-time={sampled?.environment.time}
                  data-sample-id={batch?.id}
                  data-stage={batch?.refinement?.stage}
                  data-lines={batch?.refinement?.lines}
                  data-segments={batch?.refinement?.segments}
                  data-coverage-cells={batch?.refinement?.coverageCells}
                  data-compute-ms={batch?.refinement?.computeMs}
                  title={
                    batch?.refinement?.stage === 'refined'
                      ? ui('流线已完成精化')
                      : batch?.refinement
                        ? ui('初算曲线已可查询，停手后自动补全覆盖')
                        : undefined
                  }
                >
                  {(failure && diagnostic(failure)) ||
                    (analysis.issues.length
                      ? ui('当前草稿待修复')
                      : play && timed && !sequence.mode && sampled?.draft === draft
                        ? ui('实时播放中')
                        : current
                          ? batch?.refinement?.stage === 'preview'
                            ? play || dragging
                              ? ui('流线交互预览')
                              : ui('精化中…')
                            : ui('已完成采样')
                          : ui('正在采样'))}
                </p>
                {batch && (
                  <dl>
                    <div>
                      <dt>{ui('有效点')}</dt>
                      <dd>
                        {(batch.visibleMagnitudes?.length ?? batch.status.length) -
                          (batch.visibleErrors ?? batch.errors.size)}
                      </dd>
                    </div>
                    <div>
                      <dt>{ui('无效点')}</dt>
                      <dd data-invalid={!!(batch.visibleErrors ?? batch.errors.size)}>
                        {batch.visibleErrors ?? batch.errors.size}
                      </dd>
                    </div>
                  </dl>
                )}
              </div>
            </div>
            {timed && (
              <Timeline
                settings={settings}
                sequence={sequence}
                startPreview={startDrag}
                change={(patch) => {
                  if (patch.playing && sequence.start()) return
                  if (sequence.cache && (patch.time !== undefined || patch.playing !== undefined)) {
                    history.configure({
                      ...patch,
                      reference: settings.reference,
                      densityReference: settings.densityReference,
                      ...(patch.time !== undefined ? { time: sequence.seek(patch.time) } : {}),
                    })
                    return
                  }
                  if (patch.playing) setFrozen(colors)
                  history.configure(patch)
                }}
              />
            )}
            {sequence.progress && (
              <SequenceDialog
                progress={sequence.progress}
                mode={sequence.mode!}
                interval={settings.timeWindow ?? [0, 10]}
                cancel={() => sequence.clear()}
              />
            )}
            {(!sampled || (!visible && !is3)) && (
              <div className="plot-measure" ref={initialPlot} aria-hidden />
            )}
            {sampled && batch && (
              <ExportTime.Provider value={exportTime.acquire}>
                {sampled.axes.length === 3 ? (
                  <Suspense fallback={<p>{ui('载入三维视图…')}</p>}>
                    <VolumePanel
                      cached={!!sequence.cache}
                      interacting={dragging || play}
                      batch={batch}
                      axes={sampled.axes}
                      history={history}
                      settings={settings}
                      programs={sampled.programs}
                      environment={sampled.environment}
                      colors={colors}
                      stale={!current}
                      vector={sampled.draft.mode === 'vector'}
                    />
                  </Suspense>
                ) : (
                  <FieldPanel
                    guideProbe={guideProbe}
                    consumeProbe={setGuideProbe}
                    cachedFrame={sequence.frame}
                    planId={sampled.planId}
                    baseAxes={settings.axes}
                    fill={settings.viewportMode === 'fill'}
                    reportBounds={updateBounds}
                    animation={settings.animation}
                    batch={batch}
                    programs={sampled.programs}
                    axes={sampled.axes}
                    history={history}
                    flow={settings.flow}
                    interacting={dragging || play}
                    style={settings.style}
                    colors={colors}
                    stale={!current}
                    environment={sampled.environment}
                    vector={sampled.draft.mode === 'vector'}
                  />
                )}

                {batch.anomalies?.map(({ error, count }, i) => (
                  <p key={i}>
                    {describeFault(error, sampled.environment, sampled.draft.mode === 'vector')} · {count}{ui(' 点')}
                  </p>
                ))}
              </ExportTime.Provider>
            )}
          </section>
        </div>
      </RailContext.Provider>
    </main>
  )
}
