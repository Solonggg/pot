/**
 * 游戏内异界导航全屏透明悬浮 HUD（?mode=atlas-hud）：
 *   - 中央搜索栏共用搜索和高价值藏身处列表；点击小地图或放大地图直接定位镜头。
 *   - 仅在鼠标悬停交互卡片时关闭鼠标穿透（setInteractive），空白画布完全穿透游戏操作。
 * author: wangjie
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ATLAS_BOOKMARK_LIMIT,
  buildAtlasBookmarkLabel,
  formatOriginCoord,
  selectBatchBookmarkTargets,
  type AtlasBookmarkTarget,
  type AtlasJumpRequest,
  type AtlasNavSnapshot,
  type AtlasSearchMatch,
  type AtlasSearchMode
} from '@shared/atlas-nav'
import { DraggableHudPanel } from './DraggableHudPanel'
import { AtlasMinimapCanvas } from '../components/AtlasMinimapCanvas'
import { AtlasCastles, useCastleFilter } from '../components/AtlasCastles'
import { t } from '../i18n'

const params = new URLSearchParams(window.location.search)
const SHOT_MODE = params.get('shot') === '1'
const URL_LANG = (params.get('lang') as 'cn' | 'tw' | 'en' | null) ?? 'cn'

interface HudCopy {
  drag: string
  all: string
  recruit: string
  hideout: string
  searchPlaceholder: string
  hideoutRadar: string
  clustersNodes: (c: number, n: number) => string
  jump: string
  abort: string
  bookmark: string
  bookmarked: string
  batchBookmark: (n: number) => string
  bookmarkCount: (cur: number, max: number) => string
  fullscreen: string
  home: string
  shrink: string
  results: string
  close: string
  demoTag: string
  waitingAtlas: string
  emptyMatches: string
  emptyHideouts: string
  chipTroop: string
  chipMageblood: string
  chipHeadhunter: string
  chipDiv3: string
}

const COPY: Record<'cn' | 'tw' | 'en', HudCopy> = {
  cn: {
    drag: '拖动移动，双击复位',
    all: '全部',
    recruit: '招募',
    hideout: '藏身处',
    searchPlaceholder: '搜索兵种 / 藏身处奖励 / ≥3D / 地图…',
    hideoutRadar: '高价值藏身处',
    clustersNodes: (c, n) => `${c} 区块 · ${n} 节点`,
    jump: '跳转',
    abort: '停止',
    bookmark: '书签',
    bookmarked: '已标',
    batchBookmark: (n) => (n > 0 ? `加书签 ${n}` : '加书签'),
    bookmarkCount: (cur, max) => `书签 ${cur}/${max}`,
    fullscreen: '全屏小地图 (M)',
    home: '高地神塔庇护所 (0,0) (H)',
    shrink: '收起大地图',
    results: '搜索结果',
    close: '关闭悬浮层',
    demoTag: '演示模式',
    waitingAtlas: '等待进入 PoE2 异界界面…',
    emptyMatches: '无匹配位置',
    emptyHideouts: '当前已探索区块暂无 T0/T1 藏身处',
    chipTroop: '咒逐者长斧手',
    chipMageblood: '魔血',
    chipHeadhunter: '猎首',
    chipDiv3: '≥3D'
  },
  tw: {
    drag: '拖曳移動，按兩下重設',
    all: '全部',
    recruit: '招募',
    hideout: '藏身處',
    searchPlaceholder: '搜尋兵種 / 藏身處獎勵 / ≥3D / 地圖…',
    hideoutRadar: '高價值藏身處',
    clustersNodes: (c, n) => `${c} 區塊 · ${n} 節點`,
    jump: '跳轉',
    abort: '停止',
    bookmark: '書籤',
    bookmarked: '已標',
    batchBookmark: (n) => (n > 0 ? `加書籤 ${n}` : '加書籤'),
    bookmarkCount: (cur, max) => `書籤 ${cur}/${max}`,
    fullscreen: '全螢幕小地圖 (M)',
    home: '高地神塔庇護所 (0,0) (H)',
    shrink: '收起大地圖',
    results: '搜尋結果',
    close: '關閉懸浮層',
    demoTag: '演示模式',
    waitingAtlas: '等待開啟 PoE2 異界介面…',
    emptyMatches: '無符合位置',
    emptyHideouts: '目前已探索區塊暫無 T0/T1 藏身處',
    chipTroop: '詛咒黎明教團．戟兵',
    chipMageblood: '魔血',
    chipHeadhunter: '獵首',
    chipDiv3: '≥3D'
  },
  en: {
    drag: 'Drag to move, double-click to reset',
    all: 'All',
    recruit: 'Recruits',
    hideout: 'Hideouts',
    searchPlaceholder: 'Search troop / hideout reward / >=3D / map…',
    hideoutRadar: 'High-Value Hideouts',
    clustersNodes: (c, n) => `${c} Clusters · ${n} Nodes`,
    jump: 'Jump',
    abort: 'Stop',
    bookmark: 'Pin',
    bookmarked: 'Pinned',
    batchBookmark: (n) => (n > 0 ? `Bookmark ${n}` : 'Bookmark'),
    bookmarkCount: (cur, max) => `Pins ${cur}/${max}`,
    fullscreen: 'Fullscreen Map (M)',
    home: 'Ziggurat Refuge (0,0) (H)',
    shrink: 'Collapse map',
    results: 'Search results',
    close: 'Close HUD',
    demoTag: 'Demo',
    waitingAtlas: 'Waiting for PoE2 Atlas screen…',
    emptyMatches: 'No matches',
    emptyHideouts: 'No T0/T1 hideouts discovered yet',
    chipTroop: 'Execratus Poleaxe',
    chipMageblood: 'Mageblood',
    chipHeadhunter: 'Headhunter',
    chipDiv3: '>=3D'
  }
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
  const [query, setQuery] = useState('')
  const [fullscreenMap, setFullscreenMap] = useState(false)
  const [list, setList] = useState<'search' | 'hideouts' | 'castles' | null>(
    SHOT_MODE ? (params.get('navSeg') === 'castles' ? 'castles' : 'search') : null
  )
  const castleFilter = useCastleFilter(snap?.atlasOpen || SHOT_MODE ? snap : null)
  const [pinnedTarget, setPinnedTarget] = useState<AtlasJumpRequest | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const seenT0Ref = useRef<Set<string>>(new Set())

  useEffect(() => {
    const api = window.pot?.atlasNav
    if (!api) return
    let alive = true
    void api.status().then((st) => {
      if (!alive) return
      setSnap(st)
      setQuery(st.searchQuery)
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
    return () => {
      alive = false
      off()
    }
  }, [])

  const lang = snap?.lang ?? URL_LANG
  const copy = COPY[lang] ?? COPY.cn

  const enterInteractive = useCallback(() => {
    window.pot?.atlasNav?.setInteractive(true)
  }, [])
  const leaveInteractive = useCallback(() => {
    window.pot?.atlasNav?.setInteractive(false)
  }, [])

  const busy = snap?.jumpState === 'flying' || snap?.jumpState === 'centering' || snap?.bookmarkState === 'running'
  const onManualJump = useCallback((req: AtlasJumpRequest): void => {
    if (busy) return
    setPinnedTarget(req)
    setList((current) => fullscreenMap && current === 'castles' ? current : null)
    void window.pot?.atlasNav?.jump(req)
  }, [busy, fullscreenMap])

  const goHome = useCallback((): void => {
    if (!snap?.nodes.length) return
    const { worldX, worldY, gridX, gridY, nodeKey, name } = snap.origin
    onManualJump({ worldX, worldY, gridX, gridY, nodeKey, label: `${name} (0, 0)` })
  }, [snap, onManualJump])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.isComposing || e.repeat) return
      const tag = (e.target as HTMLElement | null)?.tagName
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA'
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        inputRef.current?.focus()
        inputRef.current?.select()
        return
      }
      if (e.key === 'Escape') {
        if (fullscreenMap) setFullscreenMap(false)
        else if (list) setList(null)
        else {
          void window.pot?.atlasNav?.abortJump()
          void window.pot?.atlasNav?.abortBookmark()
        }
        return
      }
      if (inInput || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      if (e.key === 'm' || e.key === 'M') {
        setFullscreenMap((v) => !v)
      } else if (e.key === '[') {
        // 仅切换选中目标，绝不自动跳转；需手动点击「跳转」按钮
        setPinnedTarget(null)
        void window.pot?.atlasNav?.stepMatch(-1, false)
      } else if (e.key === ']') {
        setPinnedTarget(null)
        void window.pot?.atlasNav?.stepMatch(1, false)
      } else if (e.key === 'h' || e.key === 'H') {
        goHome()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fullscreenMap, goHome, list])

  const submitSearch = (val: string, mode?: AtlasSearchMode): void => {
    setQuery(val)
    setPinnedTarget(null)
    setList(val.trim() ? 'search' : null)
    void window.pot?.atlasNav?.setSearch(val, mode ?? snap?.searchMode ?? 'all')
  }

  /** 由用户主动点击触发 PoE2 原生书签自动添加，自动收起搜索下拉免遮挡图钉 */
  const onBookmarkTargets = (targets: AtlasBookmarkTarget[]): void => {
    if (targets.length === 0) return
    setList(null)
    void window.pot?.atlasNav?.bookmark(targets)
  }

  const onBookmarkMatch = (m: AtlasSearchMatch): void => {
    onBookmarkTargets([
      {
        worldX: m.worldX,
        worldY: m.worldY,
        gridX: m.gridX,
        gridY: m.gridY,
        nodeKey: m.nodeKey,
        label: buildAtlasBookmarkLabel(m, lang)
      }
    ])
  }

  const onBookmarkJumpReq = (req: AtlasJumpRequest): void => {
    if (req.gridX == null || req.gridY == null) return
    const clean = (req.label ?? '').replace(/\s*\(-?\d+,\s*-?\d+\)\s*$/, '').trim() || 'Pot'
    onBookmarkTargets([
      {
        worldX: req.worldX,
        worldY: req.worldY,
        gridX: req.gridX,
        gridY: req.gridY,
        nodeKey: req.nodeKey,
        label: clean.slice(0, 22)
      }
    ])
  }

  const activeMatch = useMemo(() => {
    if (!snap) return null
    return snap.searchMatches[snap.activeMatchIndex] ?? snap.highValueHideouts[0] ?? null
  }, [snap])

  const bookmarkedKeys = useMemo(() => {
    const s = new Set<string>()
    for (const b of snap?.bookmarks ?? []) s.add(b.nodeKey)
    return s
  }, [snap?.bookmarks])

  const batchBookmarkTargets = useMemo(() => {
    if (!snap) return []
    return selectBatchBookmarkTargets(list === 'hideouts'
      ? { ...snap, searchQuery: '', starredRecruits: [] }
      : snap)
  }, [snap, list])

  const jumpTarget = useMemo<AtlasJumpRequest | null>(() => {
    if (pinnedTarget) return pinnedTarget
    if (!activeMatch) return null
    return {
      worldX: activeMatch.worldX,
      worldY: activeMatch.worldY,
      gridX: activeMatch.gridX,
      gridY: activeMatch.gridY,
      nodeKey: activeMatch.nodeKey,
      label: snap ? `${activeMatch.title} ${formatOriginCoord(activeMatch.gridX, activeMatch.gridY, snap.origin)}` : activeMatch.title
    }
  }, [pinnedTarget, activeMatch])

  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight })
  useEffect(() => {
    const resize = (): void => setSize({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [])

  useEffect(() => {
    if (busy || !snap?.atlasOpen) return
    // 跳转期间会临时穿透，指针还原后 Chromium 的 :hover 可能仍为空。
    // 用窗口的实际指针位置复核，避免下一次单击落入游戏。
    const restore = (): void => {
      const regions = Array.from(document.querySelectorAll('.ahud-panel'), (el) => {
        const { left, top, right, bottom } = el.getBoundingClientRect()
        return { left, top, right, bottom }
      })
      window.pot?.atlasNav?.setInteractive(fullscreenMap || regions)
    }
    restore()
    const timer = window.setTimeout(restore, 120)
    return () => window.clearTimeout(timer)
  }, [busy, snap?.atlasOpen, snap?.gameFocused, snap?.jumpState, fullscreenMap, snap?.config.showMinimap])

  if (!snap) {
    return <div className="ahud-shell" />
  }

  const showChrome = snap.atlasOpen || snap.demoMode || SHOT_MODE
  const corner = snap.config.minimapCorner || 'br'
  const miniW = Math.min(size.w - 34, Math.round(320 * (snap.config.minimapScale || 1)))
  const miniH = Math.min(size.h - 134, Math.round(218 * (snap.config.minimapScale || 1)))
  const jumping = snap.jumpState === 'flying' || snap.jumpState === 'centering'
  const bookmarking = snap.bookmarkState === 'running'
  const bmCount = snap.bookmarks.length
  const bmLimit = snap.bookmarkLimit || ATLAS_BOOKMARK_LIMIT
  const bmFull = bmCount >= bmLimit
  const statusMsg = snap.bookmarkMessage || snap.jumpMessage
  const statusErr =
    (snap.bookmarkMessage && snap.bookmarkState === 'error') ||
    (!snap.bookmarkMessage && snap.jumpState === 'error')
  const statusOk = !!snap.bookmarkMessage && snap.bookmarkState === 'done'
  const isOriginKey = (key?: string, gx?: number, gy?: number): boolean =>
    key === snap.origin.nodeKey || (gx === 8 && gy === 7)
  const showingHideouts = list === 'hideouts'
  const showingCastles = list === 'castles'
  const results = showingHideouts ? snap.highValueHideouts : snap.searchMatches.slice(0, SHOT_MODE ? 4 : 6)
  const metrics = copy.clustersNodes(snap.clusters.length, snap.nodes.length)
  const pinnedBookmark = !!pinnedTarget?.nodeKey && bookmarkedKeys.has(pinnedTarget.nodeKey)
  const mapPanel = (
    <DraggableHudPanel
      panel={fullscreenMap ? 'full' : `mini-${corner}`}
      className={fullscreenMap ? 'ahud-fs-card' : `ahud-minimap-dock corner-${corner}`}
      label={copy.drag}
    >
      <div className="ahud-panel-head">
        <span className="ahud-panel-title" title={metrics}>
          {pinnedTarget?.label || metrics}
        </span>
        <div className="ahud-head-btns">
          {pinnedTarget && pinnedTarget.gridX != null && pinnedTarget.gridY != null &&
            !isOriginKey(pinnedTarget.nodeKey, pinnedTarget.gridX, pinnedTarget.gridY) && (
              <button
                type="button"
                className={`ahud-row-bm${pinnedBookmark ? ' done' : ''}`}
                disabled={busy || bmFull || pinnedBookmark}
                onClick={() => onBookmarkJumpReq(pinnedTarget)}
              >
                {pinnedBookmark ? copy.bookmarked : copy.bookmark}
              </button>
            )}
          <button type="button" className="ahud-mini-btn" title={copy.home}
            disabled={busy || !snap.nodes.length} onClick={goHome}>
            H
          </button>
          <button
            type="button"
            className={fullscreenMap ? 'ahud-icon-x' : 'ahud-mini-btn'}
            title={fullscreenMap ? copy.shrink : copy.fullscreen}
            aria-label={fullscreenMap ? copy.shrink : copy.fullscreen}
            onClick={() => setFullscreenMap(!fullscreenMap)}
          >
            {fullscreenMap ? '×' : 'M'}
          </button>
        </div>
      </div>
      <AtlasMinimapCanvas
        nodes={snap.nodes}
        edges={snap.edges}
        clusters={snap.clusters}
        highValueHideouts={snap.highValueHideouts}
        starredRecruits={snap.starredRecruits}
        searchMatches={snap.searchMatches}
        bookmarks={snap.bookmarks}
        castles={showingCastles ? castleFilter.rows : undefined}
        activeMatchKey={activeMatch?.nodeKey ?? null}
        selectedPoint={pinnedTarget}
        origin={snap.origin}
        viewport={snap.viewport}
        showClusterLabels={fullscreenMap || snap.clusters.length <= 6}
        width={fullscreenMap ? Math.min(1040, Math.max(size.w - 140, Math.min(640, size.w - 34))) : miniW}
        height={fullscreenMap ? Math.min(640, Math.max(size.h - 160, Math.min(420, size.h - 100))) : miniH}
        disabled={busy || (showingCastles && !snap.attached)}
        onSelect={onManualJump}
      />
    </DraggableHudPanel>
  )

  return (
    <div className="ahud-shell" style={SHOT_MODE ? undefined : { opacity: snap.config.hudOpacity }}>
      {(snap.demoMode || SHOT_MODE) && <AtlasDemoBackground snap={snap} />}

      {!showChrome && (
        <div
          className="ahud-idle-pill"
          onMouseEnter={enterInteractive}
          onMouseLeave={leaveInteractive}
        >
          <span>{snap.probeStatus || copy.waitingAtlas}</span>
          <button
            type="button"
            className="ahud-icon-x"
            aria-label={copy.close}
            onClick={() => void window.pot?.atlasNav?.closeHud()}
          >
            ×
          </button>
        </div>
      )}

      {showChrome && (
        <>
          {/* 顶部中央：统一搜索 + 顺序跳转控制条 */}
          <DraggableHudPanel panel="search" className="ahud-search-dock" label={copy.drag}>
            <div className="ahud-search-row">
              <div className="ahud-mode-pills" role="radiogroup">
                {(['all', 'recruit', 'hideout'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`ahud-pill${snap.searchMode === m ? ' active' : ''}`}
                    aria-pressed={snap.searchMode === m}
                    onClick={() => submitSearch(query, m)}
                  >
                    {copy[m]}
                  </button>
                ))}
              </div>

              <input
                ref={inputRef}
                type="search"
                className="ahud-search-input"
                value={query}
                onChange={(e) => submitSearch(e.target.value)}
                onFocus={() => setList('search')}
                onClick={() => setList('search')}
                placeholder={copy.searchPlaceholder}
              />

              <div className="ahud-step-group">
                <button
                  type="button"
                  className="ahud-step-btn"
                  disabled={snap.searchMatches.length === 0}
                  onClick={() => {
                    setPinnedTarget(null)
                    void window.pot?.atlasNav?.stepMatch(-1, false)
                  }}
                  aria-label="Previous"
                >
                  ‹
                </button>
                <span className="ahud-step-count">
                  {snap.searchMatches.length > 0 ? `${snap.activeMatchIndex + 1}/${snap.searchMatches.length}` : '0/0'}
                </span>
                <button
                  type="button"
                  className="ahud-step-btn"
                  disabled={snap.searchMatches.length === 0}
                  onClick={() => {
                    setPinnedTarget(null)
                    void window.pot?.atlasNav?.stepMatch(1, false)
                  }}
                  aria-label="Next"
                >
                  ›
                </button>
              </div>

              {jumping ? (
                <button
                  type="button"
                  className="ahud-act-btn danger"
                  onClick={() => void window.pot?.atlasNav?.abortJump()}
                >
                  {copy.abort}
                </button>
              ) : (
                <button
                  type="button"
                  className="ahud-act-btn primary"
                  disabled={!jumpTarget || bookmarking}
                  onClick={() => jumpTarget && onManualJump(jumpTarget)}
                >
                  {copy.jump}
                </button>
              )}

              {bookmarking ? (
                <button
                  type="button"
                  className="ahud-act-btn danger"
                  onClick={() => void window.pot?.atlasNav?.abortBookmark()}
                >
                  {copy.abort}
                </button>
              ) : !showingCastles && (
                <button
                  type="button"
                  className="ahud-act-btn secondary"
                  disabled={busy || bmFull || batchBookmarkTargets.length === 0}
                  onClick={() => onBookmarkTargets(batchBookmarkTargets)}
                >
                  {copy.batchBookmark(batchBookmarkTargets.length)}
                </button>
              )}
            </div>

            <div className="ahud-chip-row">
              <button
                type="button"
                className={`ahud-qchip ahud-highlights${showingHideouts ? ' active' : ''}`}
                aria-expanded={showingHideouts}
                onClick={() => setList(showingHideouts ? null : 'hideouts')}
              >
                <i className={`ahud-dot ${snap.highValueHideouts[0]?.beamTier ?? 'map'}`} />
                {copy.hideoutRadar} {snap.highValueHideouts.length}
              </button>
              {snap.castles && snap.castles.status !== 'unsupported' && (
                <button
                  type="button"
                  className={`ahud-qchip ahud-highlights${showingCastles ? ' active' : ''}`}
                  aria-expanded={showingCastles}
                  onClick={() => setList(showingCastles ? null : 'castles')}
                >
                  {t('atlasNav.seg.castles', lang)} {snap.castles.updatedAt ? snap.castles.marks.length : snap.castles.status === 'error' ? '!' : '…'}
                </button>
              )}
              {[copy.chipTroop, copy.chipMageblood, copy.chipHeadhunter, copy.chipDiv3].map((chip) => (
                <button
                  key={chip}
                  type="button"
                  className={`ahud-qchip${query.trim() === chip ? ' active' : ''}`}
                  onClick={() => submitSearch(query.trim() === chip ? '' : chip, 'all')}
                >
                  {chip}
                </button>
              ))}
              <span className={`ahud-bm-badge${bmFull ? ' full' : ''}`}>
                {copy.bookmarkCount(bmCount, bmLimit)}
              </span>
              {snap.demoMode && <span className="ahud-demo-badge">{copy.demoTag}</span>}
              {statusMsg && (
                <span title={statusMsg} className={`ahud-jump-msg${statusErr ? ' err' : statusOk ? ' ok' : ''}`}>
                  {statusMsg}
                </span>
              )}
              {snap.searchMatches.length > 0 && (
                <button
                  type="button"
                  className="ahud-collapse-btn"
                  aria-expanded={list === 'search'}
                  aria-label={copy.results}
                  onClick={() => setList(list === 'search' ? null : 'search')}
                >
                  {list === 'search' ? '▴' : '▾'}
                </button>
              )}
              <button
                type="button"
                className="ahud-icon-x"
                aria-label={copy.close}
                title={copy.close}
                onClick={() => void window.pot?.atlasNav?.closeHud()}
              >
                ×
              </button>
            </div>

            {showingCastles && snap.castles && <AtlasCastles snap={snap} filter={castleFilter} hud onJump={onManualJump} />}
            {list && !showingCastles && (showingHideouts || query.trim() || results.length > 0) && (
              <div className="ahud-match-pop">
                {results.length === 0 && (
                  <div className="ahud-empty">{showingHideouts ? copy.emptyHideouts : copy.emptyMatches}</div>
                )}
                {results.map((m, idx) => {
                  const req: AtlasJumpRequest = {
                    worldX: m.worldX,
                    worldY: m.worldY,
                    gridX: m.gridX,
                    gridY: m.gridY,
                    nodeKey: m.nodeKey,
                    label: `${m.title} ${formatOriginCoord(m.gridX, m.gridY, snap.origin)}`
                  }
                  const isSel = pinnedTarget ? pinnedTarget.nodeKey === m.nodeKey : !showingHideouts && idx === snap.activeMatchIndex
                  const isPinned = bookmarkedKeys.has(m.nodeKey)
                  const cantPin = busy || isPinned || bmFull || isOriginKey(m.nodeKey, m.gridX, m.gridY)
                  return (
                    <div
                      key={`${m.matchKind}:${m.nodeKey}`}
                      className={`ahud-match-row${isSel ? ' active' : ''}`}
                      onClick={() => setPinnedTarget(req)}
                    >
                      {showingHideouts ? (
                        <span className={`ahud-tier-badge ${m.beamTier}`}>{m.beamTier.toUpperCase()}</span>
                      ) : (
                        <span className={`ahud-dot ${m.beamTier}`} />
                      )}
                      <span className="ahud-row-title">{m.title}</span>
                      <span className="ahud-row-sub">{m.subtitle}</span>
                      {m.divineValue != null && <span className="ahud-div-tag">{m.divineValue}D</span>}
                      <button
                        type="button"
                        className={`ahud-row-bm${isPinned ? ' done' : ''}`}
                        disabled={cantPin}
                        onClick={(e) => {
                          e.stopPropagation()
                          onBookmarkMatch(m)
                        }}
                      >
                        {isPinned ? copy.bookmarked : copy.bookmark}
                      </button>
                      <button
                        type="button"
                        className="ahud-row-jump"
                        disabled={busy}
                        onClick={(e) => {
                          e.stopPropagation()
                          onManualJump(req)
                        }}
                      >
                        {copy.jump}
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </DraggableHudPanel>

          {fullscreenMap ? (
            <div className="ahud-fs-backdrop" onMouseEnter={enterInteractive}>{mapPanel}</div>
          ) : snap.config.showMinimap && mapPanel}
        </>
      )}
    </div>
  )
}
