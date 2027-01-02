import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { formatGridCoord, type AtlasJumpRequest, type AtlasNavSnapshot, type AtlasSearchMatch } from '@shared/atlas-nav'
import { indexAtlasMaps, indexAtlasTargets } from '@shared/atlas-nav-search'
import { DraggableHudPanel } from './DraggableHudPanel'
import { listenHudMouse, traceHudInput } from './hud-mouse'
import { AtlasMinimapCanvas } from '../components/AtlasMinimapCanvas'
import { AtlasCastles, filterCastleRows, useCastleFilter, useCastleMarkUpdates } from '../components/AtlasCastles'
import { t } from '../i18n'

const params = new URLSearchParams(window.location.search)
const SHOT_MODE = params.get('shot') === '1'
const URL_LANG = (params.get('lang') as 'cn' | 'tw' | 'en' | null) ?? 'cn'
type Tab = 'hideout' | 'castles' | 'recruit' | 'other'
const tabs: Tab[] = ['hideout', 'castles', 'recruit', 'other']
const initial = (params.get('navSeg') || '') as Tab
const COPY = {
  cn: { drag: '拖动移动，双击复位', other: '其他', hideout: '玩家藏身处', castles: '城堡', recruit: '招募前哨',
    jump: '跳转', abort: '停止', home: '高地神塔庇护所', fullscreen: '放大小地图', shrink: '收起大地图', close: '关闭浮窗',
    expand: '展开列表', fold: '收起列表', empty: '尚未发现可用目标',
    search: '搜索奖励、兵种、城堡编号、玩法或地图', clear: '清空搜索', noMatch: '没有匹配的目标', hidden: '迷雾外', noStars: '暂无已收藏兵种的招募点', noMaps: '暂无匹配自定义过滤的地图', high: '高价值' },
  tw: { drag: '拖曳移動，按兩下重設', other: '其他', hideout: '玩家藏身處', castles: '城堡', recruit: '招募前哨',
    jump: '跳轉', abort: '停止', home: '高地神塔庇護所', fullscreen: '放大小地圖', shrink: '收起大地圖', close: '關閉浮窗',
    expand: '展開列表', fold: '收起列表', empty: '尚未發現可用目標',
    search: '搜尋獎勵、兵種、城堡編號、玩法或地圖', clear: '清除搜尋', noMatch: '沒有符合的目標', hidden: '迷霧外', noStars: '尚無已收藏兵種的招募點', noMaps: '尚無符合自訂過濾的地圖', high: '高價值' },
  en: { drag: 'Drag to move, double-click to reset', other: 'Other', hideout: 'Player Hideouts', castles: 'Castles', recruit: 'Outposts',
    jump: 'Jump', abort: 'Stop', home: 'Ziggurat Refuge', fullscreen: 'Enlarge map', shrink: 'Shrink map', close: 'Close HUD',
    expand: 'Expand list', fold: 'Collapse list', empty: 'No available targets yet',
    search: 'Search rewards, troops, castles, mechanics or maps', clear: 'Clear search', noMatch: 'No matches', hidden: 'Beyond the fog', noStars: 'No outposts for followed troops', noMaps: 'No maps match your filters', high: 'High value' }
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
  useCastleMarkUpdates(setSnap)
  const [fullscreenMap, setFullscreenMap] = useState(false)
  const castleBase = useCastleFilter(snap?.atlasOpen || SHOT_MODE ? snap : null)
  const [selection, setSelection] = useState<{ target: AtlasJumpRequest; jumped: boolean; fromList: boolean } | null>(null)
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
    const offViewport = api.onViewport?.((viewport) => {
      setSnap((prev) => prev && { ...prev, viewport })
    })
    const offJump = api.onJumpProgress((progress) => {
      setSnap((prev) => prev && { ...prev, ...progress })
    })
    return () => {
      alive = false
      offViewport?.()
      offJump()
      off()
    }
  }, [])

  const lang = snap?.lang ?? URL_LANG
  const copy = COPY[lang] ?? COPY.cn

  const [chosenTab, setTab] = useState<Tab>(SHOT_MODE && tabs.includes(initial) ? initial : 'hideout')
  const [query, setQuery] = useState(SHOT_MODE ? params.get('q') ?? '' : '')
  const [draft, setDraft] = useState(query)
  const composing = useRef(false)
  const searchInput = useRef<HTMLInputElement>(null)
  const editing = useRef(false)
  useEffect(() => {
    let blurTimer: number | undefined
    const clearBlurTimer = (): void => {
      if (blurTimer !== undefined) {
        window.clearTimeout(blurTimer)
        blurTimer = undefined
      }
    }
    // 窗口真正成为 Windows 前台激活窗口后重新聚焦输入框，确保 Chromium TSF 中文输入法正确挂接。
    const activateInput = (): void => {
      clearBlurTimer()
      const input = searchInput.current
      if (!editing.current || !input || composing.current) return
      if (document.activeElement === input) input.blur()
      input.focus()
      const end = input.value.length
      try { input.setSelectionRange(end, end) } catch { /* ignore */ }
    }
    const resetFocus = (): void => {
      composing.current = false
      clearBlurTimer()
      // 切输入法（Win+Space 等）会短暂失焦，宽限期内回到焦点则保留编辑态。
      blurTimer = window.setTimeout(() => {
        blurTimer = undefined
        if (document.hasFocus()) return
        editing.current = false
        searchInput.current?.blur()
      }, 750)
    }
    window.addEventListener('focus', activateInput)
    window.addEventListener('blur', resetFocus)
    return () => {
      clearBlurTimer()
      window.removeEventListener('focus', activateInput)
      window.removeEventListener('blur', resetFocus)
    }
  }, [])
  const [manualTab, setManualTab] = useState<Tab | null>(null)
  const [expanded, expand] = useState(true)
  const pickMap = useRef<((x: number, y: number) => void) | null>(null)
  useEffect(() => {
    if (!SHOT_MODE) return listenHudMouse((x, y) => pickMap.current?.(x, y))
  }, [])
  const [priority, prioritize] = useState(false)
  const [allPosts, setAllPosts] = useState(false)
  const [limit, setLimit] = useState(36)
  const listRef = useRef<HTMLDivElement>(null)
  const busy = snap?.jumpState === 'flying' || snap?.jumpState === 'centering'
  const nodes = snap?.nodes, mapNames = snap?.mapNames, keywordMaps = snap?.keywordMaps
  const hideouts = snap?.hideouts, recruits = snap?.recruits, castles = castleBase.searchable
  const mapIndex = useMemo(() => indexAtlasMaps({ nodes: nodes ?? [], mapNames, keywordMaps: keywordMaps ?? [], lang }),
    [nodes, mapNames, keywordMaps, lang])
  const search = useMemo(() => indexAtlasTargets(hideouts ?? [], recruits ?? [], keywordMaps ?? [], castles ?? []),
    [hideouts, recruits, keywordMaps, castles])
  const found = useMemo(() => search(query, mapIndex), [query, search, mapIndex])
  const groups = found ?? {
    hideout: hideouts ?? [], recruit: (allPosts ? recruits : snap?.starredRecruits) ?? [], other: keywordMaps ?? [], castles: castleBase.source
  }
  const tab = manualTab ?? (groups[chosenTab].length || !found ? chosenTab : tabs.find((m) => groups[m].length) ?? chosenTab)
  useEffect(() => traceHudInput('tab ' + tab), [tab])
  const castleResults = useMemo(() => found && filterCastleRows(found.castles, castleBase.front, castleBase.markFilter),
    [found, castleBase.front, castleBase.markFilter])
  const castleFilter = castleResults ? { ...castleBase, ...castleResults, searching: true } : castleBase
  const rows: AtlasSearchMatch[] = tab === 'castles' ? [] : tab === 'hideout' && priority && !found
    ? snap?.highValueHideouts ?? [] : groups[tab]
  const changeSearch = (value: string): void => {
    setDraft(value)
    if (composing.current) return
    setQuery(value)
    setManualTab(null)
    prioritize(false)
    castleBase.setFront(false)
    castleBase.setMarkFilter(null)
    expand(true)
  }
  const finishSearch = (): void => {
    if (!editing.current) return
    editing.current = false
    searchInput.current?.blur()
    window.pot?.atlasNav?.setEditing?.(false)
  }
  const targets = useMemo<AtlasJumpRequest[]>(() => tab === 'castles'
    ? castleFilter.rows.flatMap((c) => c.target ? [c.target] : [])
    : rows.map(({ nodeKey, gridX, gridY, worldX, worldY, title }) => ({
        nodeKey, gridX, gridY, worldX, worldY, label: title
      })), [tab, rows, castleFilter.rows])
  const index = pinnedTarget ? targets.findIndex((v) => v.nodeKey === pinnedTarget.nodeKey) : 0
  const target = index >= 0 ? targets[index] : pinnedTarget
  const step = (delta: 1 | -1): void => {
    if (!targets.length) return
    const next = index < 0 && delta < 0 ? targets.length - 1 : (index + delta + targets.length) % targets.length
    setSelection({ target: targets[next], jumped: false, fromList: true })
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
  }, [tab, priority, allPosts, castleFilter.front, castleFilter.all, castleFilter.markFilter, query, snap?.castles?.league, snap?.castles?.faction])
  // 收藏、过滤规则或可招募状态变更后，不再保留已从列表移除的旧目标。
  useLayoutEffect(() => {
    if (selection?.fromList && index < 0) setSelection(null)
  }, [selection, index])
  const onManualJump = (req: AtlasJumpRequest): void => {
    if (busy || !snap?.attached || !snap.atlasOpen) return
    finishSearch()
    traceHudInput('grid ' + req.gridX + ',' + req.gridY)
    setSelection({ target: req, jumped: true, fromList: targets.includes(req) })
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
  const empty = found ? copy.noMatch : tab === 'recruit' ? copy.noStars : tab === 'other' ? copy.noMaps : copy.empty
  const metrics = t('atlasNav.metric.nodes', lang, { n: snap.nodes.length })
  const starKeys = new Set(snap.starredRecruits.map((m) => m.nodeKey))
  // 浏览全部可用前哨时保留关注标记，避免数千个点盖住小地图。搜索仍按命中结果标记。
  const mapRecruits = tab === 'recruit' && found ? rows
    : !found && (tab === 'hideout' || tab === 'recruit') ? snap.starredRecruits : []
  const mapTargets = tab === 'other' ? rows : !found && tab === 'hideout' ? groups.other : []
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
        highValueHideouts={tab === 'hideout' ? rows : []}
        starredRecruits={mapRecruits}
        mapMatches={mapTargets} castles={showingCastles ? castleFilter.rows : undefined}
        activeMatchKey={null} selectedPoint={pinnedTarget} origin={snap.origin} viewport={snap.viewport}
        showClusterLabels={fullscreenMap || snap.clusters.length <= 6}
        lang={lang}
        width={fullscreenMap ? Math.min(1040, size.w - 86) : miniW}
        height={fullscreenMap ? Math.min(640, size.h - 140) : miniH}
        disabled={busy || !snap.attached} onSelect={onManualJump} pickRef={pickMap}/>
    </DraggableHudPanel>
  )

  return (
    <div className="ahud-shell" onClickCapture={(e) => {
      if (e.target !== searchInput.current && editing.current) finishSearch()
    }} style={SHOT_MODE ? undefined : { opacity: snap.config.hudOpacity }}>
      {SHOT_MODE && <AtlasDemoBackground snap={snap} />}
      <DraggableHudPanel panel="search" className="ahud-search-dock" label={copy.drag}>
        <div className="ahud-search-row">
          <div className="ahud-mode-pills" role="tablist">
            {tabs.map((m) => <button key={m} role="tab" type="button" aria-selected={tab === m}
              className={`ahud-pill${tab === m ? ' active' : ''}`}
              onClick={() => {
                if (m === tab) { expand(!expanded); return }
                if (found) setManualTab(m)
                else setTab(m)
                prioritize(false)
                expand(true)
              }}>{copy[m]} {groups[m].length}</button>)}
          </div>
          <button className="ahud-collapse-btn" aria-expanded={expanded} aria-label={expanded ? copy.fold : copy.expand}
            onClick={() => expand(!expanded)}>{expanded ? '▴' : '▾'}</button>
          <button className="ahud-icon-x" title={copy.close} aria-label={copy.close}
            onClick={() => void window.pot?.atlasNav?.closeHud()}>×</button>
        </div>
        <div className="ahud-find">
          <input className="ahud-search" ref={searchInput} type="search" autoComplete="off" spellCheck={false}
            aria-label={copy.search} placeholder={copy.search} value={draft} maxLength={96}
            onCompositionStart={() => { composing.current = true }}
            onCompositionEnd={(e) => { composing.current = false; changeSearch(e.currentTarget.value) }}
            onClick={(e) => {
              editing.current = true
              window.pot?.atlasNav?.setEditing?.(true)
              e.currentTarget.focus()
              expand(true)
            }}
            onFocus={() => {
              if (!editing.current) {
                editing.current = true
                window.pot?.atlasNav?.setEditing?.(true)
              }
            }}
            onChange={(e) => changeSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) finishSearch()
            }} />
          {draft && <button className="ahud-mini-btn" aria-label={copy.clear}
            onClick={() => { changeSearch(''); finishSearch() }}>×</button>}
        </div>
        <div className="ahud-chip-row">
          {tab === 'hideout' && !found && <button className={priority ? 'ahud-qchip active' : 'ahud-qchip'}
            aria-pressed={priority} onClick={() => prioritize(!priority)}>
            {copy.high} {snap.highValueHideouts.length}
          </button>}
          {tab === 'recruit' && !found && <>
            <button type="button" className={allPosts ? 'ahud-qchip' : 'ahud-qchip active'}
              aria-pressed={!allPosts} onClick={() => setAllPosts(false)}>
              {t('atlasNav.recruit.favorites', lang, { n: snap.starredRecruits.length })}
            </button>
            <button type="button" className={allPosts ? 'ahud-qchip active' : 'ahud-qchip'}
              aria-pressed={allPosts} onClick={() => setAllPosts(true)}>
              {t('atlasNav.recruit.available', lang, { n: snap.recruits.length })}
            </button>
          </>}
          <span className={`ahud-jump-msg${jumpError ? ' err' : ''}`}>
            {jumpError || target?.label || empty}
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
          {!rows.length && <div className="ahud-empty">{empty}</div>}
          {rows.slice(0, limit).map((m, i) => (
            <button className={`ahud-match-row${target?.nodeKey === m.nodeKey ? ' active' : ''}`}
              key={m.nodeKey} disabled={busy || !snap.attached || !snap.atlasOpen} onClick={() => onManualJump(targets[i])}>
              {m.beamTier === 't0' || m.beamTier === 't1' ?
                <span className={'ahud-tier-badge ' + m.beamTier}>{m.beamTier.toUpperCase()}</span>
                : starKeys.has(m.nodeKey) ? <span className="ahud-frontline">★</span> :
                <i className={'ahud-dot ' + m.matchKind}/>}
              <span className="ahud-row-title" title={m.title}>{m.title}</span>
              <span className="ahud-row-sub">{[m.subtitle, !snap.demoMode && m.pinVisible === false && copy.hidden].filter(Boolean).join(' · ')}</span>
              <span className="ahud-coord">{formatGridCoord(m.gridX, m.gridY)}</span>
            </button>
          ))}
        </div>}
      </DraggableHudPanel>
      {fullscreenMap ? <div className="ahud-fs-backdrop">{mapPanel}</div> : mapPanel}
    </div>
  )
}
