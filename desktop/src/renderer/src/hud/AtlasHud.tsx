import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { formatOriginCoord, type AtlasJumpRequest, type AtlasNavSnapshot, type AtlasSearchMatch } from '@shared/atlas-nav'
import { DraggableHudPanel } from './DraggableHudPanel'
import { listenHudMouse, traceHudInput } from './hud-mouse'
import { AtlasMinimapCanvas } from '../components/AtlasMinimapCanvas'
import { AtlasCastles, useCastleFilter } from '../components/AtlasCastles'
import { t } from '../i18n'

const params = new URLSearchParams(window.location.search)
const SHOT_MODE = params.get('shot') === '1'
const URL_LANG = (params.get('lang') as 'cn' | 'tw' | 'en' | null) ?? 'cn'
type Tab = 'all' | 'hideout' | 'castles' | 'recruit'
const tabs: Tab[] = ['all', 'hideout', 'castles', 'recruit']
const initial = (params.get('navSeg') || '') as Tab
const COPY = {
  cn: { drag: '拖动移动，双击复位', all: '全部', hideout: '藏身处', castles: '城堡', recruit: '招募前哨',
    jump: '跳转', abort: '停止', home: '高地神塔庇护所', fullscreen: '放大小地图', shrink: '收起大地图', close: '关闭浮窗',
    expand: '展开列表', fold: '收起列表', empty: '尚未发现可用目标', starred: '已关注', high: '高价值' },
  tw: { drag: '拖曳移動，按兩下重設', all: '全部', hideout: '藏身處', castles: '城堡', recruit: '招募前哨',
    jump: '跳轉', abort: '停止', home: '高地神塔庇護所', fullscreen: '放大小地圖', shrink: '收起大地圖', close: '關閉浮窗',
    expand: '展開列表', fold: '收起列表', empty: '尚未發現可用目標', starred: '已關注', high: '高價值' },
  en: { drag: 'Drag to move, double-click to reset', all: 'All', hideout: 'Hideouts', castles: 'Castles', recruit: 'Outposts',
    jump: 'Jump', abort: 'Stop', home: 'Ziggurat Refuge', fullscreen: 'Enlarge map', shrink: 'Shrink map', close: 'Close HUD',
    expand: 'Expand list', fold: 'Collapse list', empty: 'No available targets yet', starred: 'Following', high: 'High value' }
}
function playT0Chime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    const ctx = new AudioCtx()
    const now = ctx.currentTime
    for (const [freq, delay] of [[587.33, 0], [880, 0.11], [1174.66, 0.22]] as const) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(freq, now + delay)
      gain.gain.setValueAtTime(0.001, now + delay)
      gain.gain.exponentialRampToValueAtTime(0.12, now + delay + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.35)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + delay)
      osc.stop(now + delay + 0.36)
    }
    setTimeout(() => void ctx.close(), 900)
  } catch {
    /* ignore audio errors */
  }
}

/** 仅演示和截图使用背景星图。实机 HUD 只挂载交互面板。 */
function AtlasDemoBackground({ snap }: { snap: AtlasNavSnapshot }): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const w = window.innerWidth
    const h = window.innerHeight
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, w, h)

    const vp = snap.viewport
    const sxScale = vp ? w / vp.screenW : 1
    const syScale = vp ? h / vp.screenH : 1

    const bg = ctx.createRadialGradient(w * 0.48, h * 0.46, 30, w * 0.5, h * 0.5, Math.max(w, h) * 0.72)
    bg.addColorStop(0, '#161b28')
    bg.addColorStop(0.55, '#0d1018')
    bg.addColorStop(1, '#06080d')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, w, h)

    const nodeMap = new Map(snap.nodes.map((n) => [n.key, n]))
    ctx.strokeStyle = 'rgba(214, 184, 124, 0.28)'
    ctx.lineWidth = 2
    ctx.beginPath()
    for (const [aKey, bKey] of snap.edges) {
      const a = nodeMap.get(aKey)
      const b = nodeMap.get(bKey)
      if (!a?.loaded || !b?.loaded || a.screenX == null || a.screenY == null || b.screenX == null || b.screenY == null) {
        continue
      }
      ctx.moveTo(a.screenX * sxScale, a.screenY * syScale)
      ctx.lineTo(b.screenX * sxScale, b.screenY * syScale)
    }
    ctx.stroke()

    for (const n of snap.nodes) {
      if (!n.loaded || n.screenX == null || n.screenY == null) continue
      const sx = n.screenX * sxScale
      const sy = n.screenY * syScale
      ctx.save()
      ctx.beginPath()
      ctx.fillStyle = n.kind === 'castle' ? '#7c5318' : n.kind === 'hideout' ? '#4a1b24' : n.kind === 'recruit' ? '#10354a' : '#1f2533'
      ctx.strokeStyle = n.accessible ? '#e5c171' : 'rgba(148, 163, 184, 0.5)'
      ctx.lineWidth = n.kind === 'castle' ? 2.5 : 1.6
      ctx.arc(sx, sy, n.kind === 'castle' ? 16 : 12, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      ctx.font = '500 11px "Microsoft YaHei UI", sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'top'
      ctx.fillStyle = 'rgba(226, 232, 240, 0.78)'
      ctx.fillText(n.name, sx, sy + 18)
      ctx.restore()
    }
  }, [snap])

  return <canvas ref={canvasRef} className="ahud-world-canvas" />
}

export function AtlasHud(): JSX.Element {
  const [snap, setSnap] = useState<AtlasNavSnapshot | null>(null)
  const [fullscreenMap, setFullscreenMap] = useState(false)
  const castleFilter = useCastleFilter(snap?.atlasOpen || SHOT_MODE ? snap : null)
  const [selection, setSelection] = useState<{ target: AtlasJumpRequest; jumped: boolean } | null>(null)
  const pinnedTarget = selection?.target
  const seenT0Ref = useRef<Set<string>>(new Set())

  useEffect(() => {
    const api = window.pot?.atlasNav
    if (!api) return
    let alive = true
    void api.status().then((st) => {
      if (!alive) return
      setSnap(st)
      for (const h of st.highValueHideouts) {
        if (h.beamTier === 't0') seenT0Ref.current.add(h.nodeKey)
      }
    })
    const off = api.onState((st) => {
      setSnap(st)
      if (!SHOT_MODE && st.config.hideoutAlertSound && !st.demoMode) {
        let fresh = false
        for (const h of st.highValueHideouts) {
          if (h.beamTier === 't0' && !seenT0Ref.current.has(h.nodeKey)) {
            seenT0Ref.current.add(h.nodeKey)
            fresh = true
          }
        }
        if (fresh) playT0Chime()
      }
    })
    const offJump = api.onJumpProgress((progress) => {
      setSnap((prev) => prev && { ...prev, ...progress })
    })
    return () => {
      alive = false
      offJump()
      off()
    }
  }, [])

  const lang = snap?.lang ?? URL_LANG
  const copy = COPY[lang] ?? COPY.cn

  const [tab, setTab] = useState<Tab>(SHOT_MODE && tabs.includes(initial) ? initial : 'all')
  const pickMap = useRef<((x: number, y: number) => void) | null>(null)
  useEffect(() => {
    if (!SHOT_MODE) return listenHudMouse((x, y) => pickMap.current?.(x, y))
  }, [])
  useEffect(() => traceHudInput('tab ' + tab), [tab])
  const [expanded, expand] = useState(tab !== 'all')
  const [priority, prioritize] = useState(false)
  const [limit, setLimit] = useState(36)
  const listRef = useRef<HTMLDivElement>(null)
  const busy = snap?.jumpState === 'flying' || snap?.jumpState === 'centering'
  const all = useMemo(() => {
    if (!snap) return []
    const rows = new Map<string, AtlasSearchMatch>()
    for (const item of [...snap.highValueHideouts, ...snap.starredRecruits, ...snap.keywordMaps]) {
      rows.set(item.nodeKey, item)
    }
    for (const { target, frontline } of snap.castles?.marks ?? []) {
      if (!target) continue
      rows.set(target.nodeKey, {
        ...target, title: target.label, subtitle: frontline ? t('atlasNav.castle.front', lang) : '',
        matchKind: 'castle', beamTier: 'castle', clusterId: '', clusterLabel: '',
        divineValue: null, steps: null, loaded: false, accessible: false, screenX: null, screenY: null
      })
    }
    for (const item of [...snap.hideouts, ...snap.recruits]) rows.set(item.nodeKey, item)
    return [...rows.values()]
  }, [snap, lang])
  const rows = tab === 'hideout' ? (priority ? snap?.highValueHideouts : snap?.hideouts) ?? []
    : tab === 'recruit' ? (priority ? snap?.starredRecruits : snap?.recruits) ?? [] : all
  const targets = useMemo<AtlasJumpRequest[]>(() => tab === 'castles'
    ? castleFilter.rows.flatMap((c) => c.target ? [c.target] : [])
    : rows.map(({ nodeKey, gridX, gridY, worldX, worldY, title }) => ({
        nodeKey, gridX, gridY, worldX, worldY, label: title
      })), [tab, rows, castleFilter.rows])
  const index = pinnedTarget ? targets.findIndex((v) => v.nodeKey === pinnedTarget.nodeKey) : 0
  const target = pinnedTarget ?? targets[0]
  const step = (delta: 1 | -1): void => {
    if (!targets.length) return
    const next = index < 0 && delta < 0 ? targets.length - 1 : (index + delta + targets.length) % targets.length
    setSelection({ target: targets[next], jumped: false })
    if (expanded) {
      setLimit((n) => Math.max(n, next + 1))
      requestAnimationFrame(() => listRef.current?.querySelector('.active')?.scrollIntoView?.({ block: 'nearest' }))
    }
  }
  const stepRef = useRef(step)
  stepRef.current = step
  useEffect(() => window.pot?.atlasNav?.onStep?.((delta) => stepRef.current(delta)), [])
  useEffect(() => window.pot?.atlasNav?.onZoom?.(() => setFullscreenMap((v) => !v)), [])
  useLayoutEffect(() => {
    setSelection(null)
    setLimit(36)
    if (listRef.current) listRef.current.scrollTop = 0
  }, [tab, priority, castleFilter.front])
  const onManualJump = (req: AtlasJumpRequest): void => {
    if (busy || !snap?.attached || !snap.atlasOpen) return
    traceHudInput('grid ' + req.gridX + ',' + req.gridY)
    setSelection({ target: req, jumped: true })
    void window.pot?.atlasNav?.jump(req)
  }
  const goHome = (): void => {
    if (!snap?.nodes.length) return
    const { worldX, worldY, gridX, gridY, nodeKey, name } = snap.origin
    onManualJump({ worldX, worldY, gridX, gridY, nodeKey, label: name })
  }
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight })
  useEffect(() => {
    const resize = (): void => setSize({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])

  const ready = !!snap
  const measurePanels = useRef<() => void>()
  useLayoutEffect(() => {
    if (!ready || SHOT_MODE) return
    const panels = Array.from(document.querySelectorAll(fullscreenMap ? '.ahud-fs-backdrop' : '.ahud-panel'))
    let previous = ''
    const measure = (): void => {
      // 非前台窗口快速拖出旧边界时可能收不到松手。拖动时临时覆盖整窗，释放后再裁回面板。
      const dragging = panels.some((el) => el.hasAttribute('data-dragging'))
      const regions = dragging
        ? [{ left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }]
        : panels.map((el) => {
            const { left, top, right, bottom } = el.getBoundingClientRect()
            return { left, top, right, bottom }
          })
      const signature = JSON.stringify(regions)
      if (signature === previous) return
      previous = signature
      window.pot?.atlasNav?.setRegions(regions)
    }
    // 列表展开和字体变动会改变大小，拖动及复位只改变位置。不要依赖鼠标移入事件。
    const resize = new ResizeObserver(measure)
    const move = new MutationObserver(measure)
    for (const panel of panels) {
      resize.observe(panel)
      move.observe(panel, { attributeFilter: ['style', 'data-moved', 'data-dragging', 'class'] })
    }
    window.addEventListener('resize', measure)
    measurePanels.current = measure
    return () => {
      measurePanels.current = undefined
      resize.disconnect()
      move.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [ready, fullscreenMap])

  // 切页、折叠时在绘制前同步新高度，避免低帧率下 ResizeObserver 仍留着旧边界。
  useLayoutEffect(() => {
    measurePanels.current?.()
  }, [ready, fullscreenMap, tab, expanded, priority, limit, rows.length, castleFilter.front, castleFilter.rows.length])

  if (!snap) {
    return <div className="ahud-shell" />
  }

  const corner = snap.config.minimapCorner || 'br'
  const miniW = Math.min(size.w - 34, Math.round(320 * (snap.config.minimapScale || 1)))
  const miniH = Math.min(size.h - 134, Math.round(218 * (snap.config.minimapScale || 1)))
  const showingCastles = tab === 'castles'
  // 探针快照会重复携带上一次结果，切页或选择其他目标后不再显示旧错误。
  const jumpError = selection?.jumped && snap.jumpState === 'error' ? snap.jumpMessage : null
  const totals = { all: all.length,
    hideout: snap.hideouts.length, recruit: snap.recruits.length, castles: snap.castles?.marks.length ?? 0 }
  const metrics = t('atlasNav.metric.nodes', lang, { n: snap.nodes.length })
  const starKeys = new Set(snap.starredRecruits.map((m) => m.nodeKey))
  // 小图突出指定兵种，展开地图时才随招募列表显示全部前哨。
  const mapRecruits = tab === 'hideout' ? [] : tab === 'recruit' && fullscreenMap ? rows : snap.starredRecruits
  const mapPanel = (
    <DraggableHudPanel panel={fullscreenMap ? 'full' : `mini-${corner}`}
      className={fullscreenMap ? 'ahud-fs-card' : `ahud-minimap-dock corner-${corner}`} label={copy.drag}>
      <div className="ahud-panel-head">
        <span className="ahud-panel-title" title={metrics}>{pinnedTarget?.label || metrics}</span>
        <div className="ahud-head-btns">
          <button className="ahud-mini-btn" title={copy.home} disabled={busy || !snap.nodes.length} onClick={goHome}>H</button>
          <button className={fullscreenMap ? 'ahud-icon-x' : 'ahud-mini-btn'}
            title={(fullscreenMap ? copy.shrink : copy.fullscreen) + ' · Alt+Shift+V'}
            aria-label={fullscreenMap ? copy.shrink : copy.fullscreen} onClick={() => setFullscreenMap(!fullscreenMap)}>
            {fullscreenMap ? '×' : 'M'}
          </button>
        </div>
      </div>
      <AtlasMinimapCanvas nodes={snap.nodes} edges={snap.edges} clusters={snap.clusters}
        highValueHideouts={tab === 'recruit' ? [] : tab === 'hideout' ? rows : snap.highValueHideouts}
        starredRecruits={mapRecruits}
        mapMatches={tab === 'all' ? snap.keywordMaps : []} castles={showingCastles ? castleFilter.rows : undefined}
        activeMatchKey={null} selectedPoint={pinnedTarget} origin={snap.origin} viewport={snap.viewport}
        showClusterLabels={fullscreenMap || snap.clusters.length <= 6}
        width={fullscreenMap ? Math.min(1040, size.w - 86) : miniW}
        height={fullscreenMap ? Math.min(640, size.h - 140) : miniH}
        disabled={busy || !snap.attached} onSelect={onManualJump} pickRef={pickMap}/>
    </DraggableHudPanel>
  )

  return (
    <div className="ahud-shell" style={SHOT_MODE ? undefined : { opacity: snap.config.hudOpacity }}>
      {SHOT_MODE && <AtlasDemoBackground snap={snap} />}
      <DraggableHudPanel panel="search" className="ahud-search-dock" label={copy.drag}>
        <div className="ahud-search-row">
          <div className="ahud-mode-pills" role="tablist">
            {tabs.map((m) => <button key={m} role="tab" type="button" aria-selected={tab === m}
              className={`ahud-pill${tab === m ? ' active' : ''}`}
              onClick={() => {
                if (m === tab) { expand(!expanded); return }
                setTab(m)
                prioritize(false)
                expand(m !== 'all')
              }}>{copy[m]} {totals[m]}</button>)}
          </div>
          <button className="ahud-collapse-btn" aria-expanded={expanded} aria-label={expanded ? copy.fold : copy.expand}
            onClick={() => expand(!expanded)}>{expanded ? '▴' : '▾'}</button>
          <button className="ahud-icon-x" title={copy.close} aria-label={copy.close}
            onClick={() => void window.pot?.atlasNav?.closeHud()}>×</button>
        </div>
        <div className="ahud-chip-row">
          {(tab === 'recruit' || tab === 'hideout') && <button className={`ahud-qchip${priority ? ' active' : ''}`}
            aria-pressed={priority} onClick={() => prioritize(!priority)}>
            {tab === 'recruit' ? copy.starred + ' ' + snap.starredRecruits.length : copy.high + ' ' + snap.highValueHideouts.length}
          </button>}
          <span className={`ahud-jump-msg${jumpError ? ' err' : ''}`}>
            {jumpError || target?.label || copy.empty}
          </span>
          <div className="ahud-step-group">
            <button className="ahud-step-btn" disabled={!targets.length} aria-label={t('atlasNav.step.prev', lang)} onClick={() => step(-1)}>‹</button>
            <span className="ahud-step-count">{index >= 0 && targets.length ? (index + 1) + '/' + targets.length : targets.length}</span>
            <button className="ahud-step-btn" disabled={!targets.length} aria-label={t('atlasNav.step.next', lang)} onClick={() => step(1)}>›</button>
          </div>
          {busy ? <button className="ahud-act-btn danger" onClick={() => void window.pot?.atlasNav?.abortJump()}>{copy.abort}</button>
            : <button className="ahud-act-btn primary" disabled={!target || !snap.attached || !snap.atlasOpen} onClick={() => target && onManualJump(target)}>{copy.jump}</button>}
        </div>
        {expanded && showingCastles && <AtlasCastles snap={snap} filter={castleFilter} hud onJump={onManualJump} />}
        {expanded && !showingCastles && <div className="ahud-match-pop" ref={listRef}
          onScroll={({ currentTarget: el }) => {
            if (el.scrollTop + el.clientHeight + 40 >= el.scrollHeight) setLimit((n) => Math.min(n + 36, rows.length))
          }}>
          {!rows.length && <div className="ahud-empty">{copy.empty}</div>}
          {rows.slice(0, limit).map((m, i) => (
            <button className={`ahud-match-row${target?.nodeKey === m.nodeKey ? ' active' : ''}`}
              key={m.nodeKey} disabled={busy || !snap.attached || !snap.atlasOpen} onClick={() => onManualJump(targets[i])}>
              {m.beamTier === 't0' || m.beamTier === 't1' ?
                <span className={'ahud-tier-badge ' + m.beamTier}>{m.beamTier.toUpperCase()}</span>
                : starKeys.has(m.nodeKey) ? <span className="ahud-frontline">★</span> :
                <i className={'ahud-dot ' + m.matchKind}/>}
              <span className="ahud-row-title">{m.title}</span>
              <span className="ahud-row-sub">{m.subtitle}</span>
              <span className="ahud-coord">{formatOriginCoord(m.gridX, m.gridY, snap.origin)}</span>
            </button>
          ))}
        </div>}
      </DraggableHudPanel>
      {fullscreenMap ? <div className="ahud-fs-backdrop">{mapPanel}</div> : mapPanel}
    </div>
  )
}
