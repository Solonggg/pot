/**
 * 游戏内异界导航全屏透明悬浮 HUD（?mode=atlas-hud）：
 *   - 底层 Canvas2D：仅绘制屏外目标方向箭头（不自绘会偏移的 2D 光柱、不绘制路径；光柱统一使用游戏原生 3D 图钉素材）；
 *   - 顶部中央：统一三语搜索栏 + 快捷过滤胶囊 + ◀ n/N ▶ 顺序选择 + 显式「跳转」按钮；
 *   - 左上角：全异界高价值藏身处雷达（点击行仅选中，点击「跳转」才移动镜头）；
 *   - 右上角：交互式全区块异界小地图，支持复用已绘制地图、点击选中节点并在底部点「跳转」、M 键全屏战略图；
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
import { AtlasMinimapCanvas } from '../components/AtlasMinimapCanvas'

const params = new URLSearchParams(window.location.search)
const SHOT_MODE = params.get('shot') === '1'
const URL_LANG = (params.get('lang') as 'cn' | 'tw' | 'en' | null) ?? 'cn'

interface HudCopy {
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

/**
 * 底层全屏 Canvas2D 渲染：
 *   - 绝不在游戏图钉上贴 2D 贴图光柱（图钉 3D 掉落光柱完全由 PoE2 原生 3D 引擎渲染）；
 *   - 仅在屏幕边缘绘制屏外目标方向箭头（离线演示/截图模式下绘制背景星图），不绘制自动路径线。
 */
function AtlasWorldOverlayCanvas({
  snap,
  activeMatch
}: {
  snap: AtlasNavSnapshot
  activeMatch: AtlasSearchMatch | null
}): JSX.Element {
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

    // 仅在演示/截图模式下绘制离线星图背景与节点，真实游戏模式画布 100% 透明
    if (snap.demoMode || SHOT_MODE) {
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
    }

    if (!snap.atlasOpen && !snap.demoMode && !SHOT_MODE) {
      return
    }

    // 屏外方向箭头（仅在屏幕边缘指示未在当前视口内的高价值藏身处与当前选中搜索目标）
    if (snap.config.showOffscreenArrows && vp) {
      const offTargets: AtlasSearchMatch[] = []
      const seen = new Set<string>()
      const pushIfOffscreen = (m: AtlasSearchMatch): void => {
        if (seen.has(m.nodeKey)) return
        const nearWorld =
          Math.abs(m.worldX - vp.centerX) <= vp.worldWidth * 0.55 &&
          Math.abs(m.worldY - vp.centerY) <= vp.worldHeight * 0.55
        if (!nearWorld) {
          seen.add(m.nodeKey)
          offTargets.push(m)
        }
      }
      if (activeMatch) pushIfOffscreen(activeMatch)
      for (const m of snap.highValueHideouts) {
        if (m.beamTier === 't0') pushIfOffscreen(m)
      }
      const placed: Array<{ x: number; y: number; w: number; h: number }> = []
      for (const m of offTargets.slice(0, 4)) {
        drawOffscreenArrow(ctx, w, h, vp.centerX, vp.centerY, m, placed)
      }
    }
  }, [snap, activeMatch])

  return <canvas ref={canvasRef} className="ahud-world-canvas" />
}

function drawOffscreenArrow(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  cx: number,
  cy: number,
  m: AtlasSearchMatch,
  placed: Array<{ x: number; y: number; w: number; h: number }>
): void {
  const dx = m.worldX - cx
  const dy = m.worldY - cy
  const angle = Math.atan2(dy, dx)
  const padX = 110
  const padY = 92
  const rx = w * 0.5 - padX
  const ry = h * 0.5 - padY
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const t = Math.min(
    Math.abs(cos) > 1e-4 ? rx / Math.abs(cos) : 1e6,
    Math.abs(sin) > 1e-4 ? ry / Math.abs(sin) : 1e6
  )
  const ax = w * 0.5 + cos * t
  const ay = h * 0.5 + sin * t
  const color = m.beamTier === 't0' ? '#ff3b5c' : m.beamTier === 't1' ? '#fbbf24' : '#38bdf8'

  ctx.save()
  ctx.translate(ax, ay)
  ctx.rotate(angle)
  ctx.fillStyle = color
  ctx.strokeStyle = '#080b12'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(12, 0)
  ctx.lineTo(-7, -7)
  ctx.lineTo(-4, 0)
  ctx.lineTo(-7, 7)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.restore()

  const text = m.divineValue != null ? `${m.title} ~${m.divineValue}D` : `${m.title} · ${m.clusterLabel}`
  ctx.save()
  ctx.font = '600 11px "Microsoft YaHei UI", sans-serif'
  const tw = ctx.measureText(text).width + 14
  const th = 21
  const lx = Math.max(12, Math.min(w - tw - 12, ax - cos * 38 - tw * 0.5))
  let ly = Math.max(76, Math.min(h - 32, ay - sin * 28 - 10))
  const stepY = ay > h * 0.5 ? -(th + 6) : th + 6
  for (let guard = 0; guard < 6; guard++) {
    const overlaps = placed.some(
      (r) => lx < r.x + r.w + 6 && lx + tw + 6 > r.x && ly < r.y + r.h + 4 && ly + th + 4 > r.y
    )
    if (!overlaps) break
    ly = Math.max(76, Math.min(h - 32, ly + stepY))
  }
  placed.push({ x: lx, y: ly, w: tw, h: th })
  ctx.fillStyle = 'rgba(10, 14, 22, 0.88)'
  ctx.strokeStyle = color
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.roundRect(lx, ly, tw, th, 5)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#f8fafc'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, lx + tw * 0.5, ly + 11)
  ctx.restore()
}

export function AtlasHud(): JSX.Element {
  const [snap, setSnap] = useState<AtlasNavSnapshot | null>(null)
  const [query, setQuery] = useState('')
  const [fullscreenMap, setFullscreenMap] = useState(false)
  const [radarCollapsed, setRadarCollapsed] = useState(false)
  const [matchesOpen, setMatchesOpen] = useState(SHOT_MODE)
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

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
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
        else {
          void window.pot?.atlasNav?.abortJump()
          void window.pot?.atlasNav?.abortBookmark()
        }
        return
      }
      if (inInput) return
      if (e.key === 'm' || e.key === 'M') {
        setFullscreenMap((v) => !v)
      } else if (e.key === '[') {
        // 仅切换选中目标，绝不自动跳转；需手动点击「跳转」按钮
        setPinnedTarget(null)
        void window.pot?.atlasNav?.stepMatch(-1, false)
      } else if (e.key === ']') {
        setPinnedTarget(null)
        void window.pot?.atlasNav?.stepMatch(1, false)
      } else if ((e.key === 'h' || e.key === 'H') && snap?.origin) {
        const o = snap.origin
        setPinnedTarget({
          worldX: o.worldX,
          worldY: o.worldY,
          gridX: o.gridX,
          gridY: o.gridY,
          nodeKey: o.nodeKey,
          label: `${o.name} (0, 0)`
        })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fullscreenMap, snap])

  const submitSearch = (val: string, mode?: AtlasSearchMode): void => {
    setQuery(val)
    setPinnedTarget(null)
    if (val.trim()) setMatchesOpen(true)
    void window.pot?.atlasNav?.setSearch(val, mode ?? snap?.searchMode ?? 'all')
  }

  /** 仅当用户手动点击明确「跳转」按钮时才执行跨区跳转，并自动收起搜索下拉露清目标图钉 */
  const onManualJump = (req: AtlasJumpRequest): void => {
    setPinnedTarget(req)
    setMatchesOpen(false)
    void window.pot?.atlasNav?.jump(req)
  }

  /** 由用户主动点击触发 PoE2 原生书签自动添加，自动收起搜索下拉免遮挡图钉 */
  const onBookmarkTargets = (targets: AtlasBookmarkTarget[]): void => {
    if (targets.length === 0) return
    setMatchesOpen(false)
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
    return selectBatchBookmarkTargets(snap)
  }, [snap])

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

  if (!snap) {
    return <div className="ahud-shell" />
  }

  const showChrome = snap.atlasOpen || snap.demoMode || SHOT_MODE
  const corner = snap.config.minimapCorner || 'br'
  const miniW = Math.round(320 * (snap.config.minimapScale || 1))
  const miniH = Math.round(218 * (snap.config.minimapScale || 1))
  const jumping = snap.jumpState === 'flying' || snap.jumpState === 'centering'
  const bookmarking = snap.bookmarkState === 'running'
  const busy = jumping || bookmarking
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

  return (
    <div className="ahud-shell" style={SHOT_MODE ? undefined : { opacity: snap.config.hudOpacity }}>
      <AtlasWorldOverlayCanvas snap={snap} activeMatch={activeMatch} />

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
          <div
            className="ahud-search-dock"
            onMouseEnter={enterInteractive}
            onMouseLeave={leaveInteractive}
          >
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
                onFocus={() => setMatchesOpen(true)}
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
              ) : (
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
                <span className={`ahud-jump-msg${statusErr ? ' err' : statusOk ? ' ok' : ''}`}>
                  {statusMsg}
                </span>
              )}
              {snap.searchMatches.length > 0 && (
                <button
                  type="button"
                  className="ahud-collapse-btn"
                  onClick={() => setMatchesOpen((v) => !v)}
                >
                  {matchesOpen ? '▴' : '▾'}
                </button>
              )}
            </div>

            {matchesOpen && snap.searchMatches.length > 0 && (
              <div className="ahud-match-pop">
                {snap.searchMatches.slice(0, SHOT_MODE ? 4 : 6).map((m, idx) => {
                  const req: AtlasJumpRequest = {
                    worldX: m.worldX,
                    worldY: m.worldY,
                    gridX: m.gridX,
                    gridY: m.gridY,
                    nodeKey: m.nodeKey,
                    label: `${m.title} ${formatOriginCoord(m.gridX, m.gridY, snap.origin)}`
                  }
                  const isSel = pinnedTarget ? pinnedTarget.nodeKey === m.nodeKey : idx === snap.activeMatchIndex
                  const isPinned = bookmarkedKeys.has(m.nodeKey)
                  const cantPin = busy || isPinned || bmFull || isOriginKey(m.nodeKey, m.gridX, m.gridY)
                  return (
                    <div
                      key={`${m.matchKind}:${m.nodeKey}`}
                      className={`ahud-match-row${isSel ? ' active' : ''}`}
                      onClick={() => setPinnedTarget(req)}
                    >
                      <span className={`ahud-dot ${m.beamTier}`} />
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
          </div>

          {/* 角落：高价值玩家藏身处全局雷达（小地图在右上角时自动移至左上角，绝不重叠） */}
          <div
            className={`ahud-radar-panel${corner === 'tr' ? ' pos-tl' : ''}`}
            onMouseEnter={enterInteractive}
            onMouseLeave={leaveInteractive}
          >
            <div className="ahud-panel-head">
              <span className="ahud-panel-title">
                <i className="ahud-dot t0" />
                {copy.hideoutRadar}
                <em>{snap.highValueHideouts.length}</em>
              </span>
              <div className="ahud-head-btns">
                <button
                  type="button"
                  className="ahud-icon-x"
                  onClick={() => setRadarCollapsed((v) => !v)}
                  aria-label="Toggle"
                >
                  {radarCollapsed ? '+' : '−'}
                </button>
                <button
                  type="button"
                  className="ahud-icon-x"
                  onClick={() => void window.pot?.atlasNav?.closeHud()}
                  aria-label={copy.close}
                >
                  ×
                </button>
              </div>
            </div>
            {!radarCollapsed && (
              <div className="ahud-radar-list">
                {snap.highValueHideouts.slice(0, 7).map((h) => {
                  const req: AtlasJumpRequest = {
                    worldX: h.worldX,
                    worldY: h.worldY,
                    gridX: h.gridX,
                    gridY: h.gridY,
                    nodeKey: h.nodeKey,
                    label: `${h.title} ${formatOriginCoord(h.gridX, h.gridY, snap.origin)}`
                  }
                  return (
                    <div
                      key={h.nodeKey}
                      className={`ahud-radar-item ${h.beamTier}${pinnedTarget?.nodeKey === h.nodeKey ? ' selected' : ''}`}
                      onClick={() => setPinnedTarget(req)}
                    >
                      <span className={`ahud-tier-badge ${h.beamTier}`}>
                        {h.beamTier === 't0' ? 'T0' : 'T1'}
                      </span>
                      <span className="ahud-radar-main">
                        <strong>{h.title}</strong>
                        <span>{h.subtitle}</span>
                      </span>
                      {h.divineValue != null && <span className="ahud-div-tag">{h.divineValue}D</span>}
                      <button
                        type="button"
                        className={`ahud-row-bm${bookmarkedKeys.has(h.nodeKey) ? ' done' : ''}`}
                        disabled={busy || bookmarkedKeys.has(h.nodeKey) || bmFull || isOriginKey(h.nodeKey, h.gridX, h.gridY)}
                        onClick={(e) => {
                          e.stopPropagation()
                          onBookmarkMatch(h)
                        }}
                      >
                        {bookmarkedKeys.has(h.nodeKey) ? copy.bookmarked : copy.bookmark}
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
                {snap.highValueHideouts.length === 0 && (
                  <div className="ahud-empty">{copy.emptyHideouts}</div>
                )}
              </div>
            )}
          </div>

          {/* 角落全局小地图（点击任意区块/节点跨空洞跳转） */}
          {snap.config.showMinimap && !fullscreenMap && (
            <div
              className={`ahud-minimap-dock corner-${corner}`}
              onMouseEnter={enterInteractive}
              onMouseLeave={leaveInteractive}
            >
              <div className="ahud-panel-head">
                <span className="ahud-panel-title">
                  {copy.clustersNodes(snap.clusters.length, snap.nodes.length)}
                </span>
                <div className="ahud-head-btns">
                  <button
                    type="button"
                    className="ahud-mini-btn"
                    title={copy.home}
                    onClick={() => {
                      const o = snap.origin
                      setPinnedTarget({
                        worldX: o.worldX,
                        worldY: o.worldY,
                        gridX: o.gridX,
                        gridY: o.gridY,
                        nodeKey: o.nodeKey,
                        label: `${o.name} (0, 0)`
                      })
                    }}
                  >
                    H
                  </button>
                  <button
                    type="button"
                    className="ahud-mini-btn"
                    title={copy.fullscreen}
                    onClick={() => setFullscreenMap(true)}
                  >
                    M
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
                activeMatchKey={activeMatch?.nodeKey ?? null}
                selectedPoint={pinnedTarget}
                origin={snap.origin}
                viewport={snap.viewport}
                width={miniW}
                height={miniH}
                onSelect={(req) => setPinnedTarget(req)}
              />
              {pinnedTarget && (
                <div className="ahud-mini-foot">
                  <span className="ahud-mini-target">{pinnedTarget.label}</span>
                  <div className="ahud-mini-acts">
                    {pinnedTarget.gridX != null &&
                      pinnedTarget.gridY != null &&
                      !isOriginKey(pinnedTarget.nodeKey, pinnedTarget.gridX, pinnedTarget.gridY) && (
                        <button
                          type="button"
                          className={`ahud-row-bm${pinnedTarget.nodeKey && bookmarkedKeys.has(pinnedTarget.nodeKey) ? ' done' : ''}`}
                          disabled={busy || bmFull || !!(pinnedTarget.nodeKey && bookmarkedKeys.has(pinnedTarget.nodeKey))}
                          onClick={() => onBookmarkJumpReq(pinnedTarget)}
                        >
                          {pinnedTarget.nodeKey && bookmarkedKeys.has(pinnedTarget.nodeKey) ? copy.bookmarked : copy.bookmark}
                        </button>
                      )}
                    <button
                      type="button"
                      className="ahud-row-jump primary"
                      disabled={busy}
                      onClick={() => onManualJump(pinnedTarget)}
                    >
                      {copy.jump}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* M 键全屏战略小地图（点击先选中目标，手动点「跳转」按钮再移动） */}
          {fullscreenMap && (
            <div
              className="ahud-fs-backdrop"
              onMouseEnter={enterInteractive}
              onMouseLeave={leaveInteractive}
              onClick={() => setFullscreenMap(false)}
            >
              <div className="ahud-fs-card" onClick={(e) => e.stopPropagation()}>
                <div className="ahud-panel-head">
                  <span className="ahud-panel-title">
                    {copy.clustersNodes(snap.clusters.length, snap.nodes.length)}
                  </span>
                  <div className="ahud-head-btns">
                    {pinnedTarget && (
                      <>
                        <span className="ahud-mini-target">{pinnedTarget.label}</span>
                        {pinnedTarget.gridX != null &&
                          pinnedTarget.gridY != null &&
                          !isOriginKey(pinnedTarget.nodeKey, pinnedTarget.gridX, pinnedTarget.gridY) && (
                            <button
                              type="button"
                              className="ahud-act-btn secondary"
                              disabled={busy || bmFull || !!(pinnedTarget.nodeKey && bookmarkedKeys.has(pinnedTarget.nodeKey))}
                              onClick={() => {
                                onBookmarkJumpReq(pinnedTarget)
                                setFullscreenMap(false)
                              }}
                            >
                              {pinnedTarget.nodeKey && bookmarkedKeys.has(pinnedTarget.nodeKey) ? copy.bookmarked : copy.bookmark}
                            </button>
                          )}
                        <button
                          type="button"
                          className="ahud-act-btn primary"
                          disabled={busy}
                          onClick={() => {
                            onManualJump(pinnedTarget)
                            setFullscreenMap(false)
                          }}
                        >
                          {copy.jump}
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="ahud-icon-x"
                      aria-label={copy.close}
                      onClick={() => setFullscreenMap(false)}
                    >
                      ×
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
                  activeMatchKey={activeMatch?.nodeKey ?? null}
                  selectedPoint={pinnedTarget}
                  origin={snap.origin}
                  viewport={snap.viewport}
                  width={Math.min(1040, Math.max(640, window.innerWidth - 140))}
                  height={Math.min(640, Math.max(420, window.innerHeight - 160))}
                  onSelect={(req) => setPinnedTarget(req)}
                />
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
