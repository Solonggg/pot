/**
 * 游戏内异界导航全屏透明悬浮 HUD（?mode=atlas-hud）：
 *   - 底层 Canvas2D：分级 3D 体积光柱（T0 绯红双柱 / T1 锻金 / 招募天青）、BFS 路径线与屏外方向箭头；
 *   - 顶部中央：统一三语搜索栏 + 快捷过滤胶囊 + ◀ n/N ▶ 顺序跳转控制条；
 *   - 右上角：全异界高价值藏身处雷达（跨已加载/未加载区块，点击一键跨空洞跳转）；
 *   - 角落（默认右下）：交互式全区块异界小地图，支持点击任意孤岛/节点跳转与 M 键全屏战略图；
 *   - 仅在鼠标悬停交互卡片时关闭鼠标穿透（setInteractive），空白画布完全穿透游戏操作。
 * author: wangjie
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  AtlasJumpRequest,
  AtlasNavSnapshot,
  AtlasSearchMatch,
  AtlasSearchMode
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
    fullscreen: '全屏小地图 (M)',
    home: '主区块 (H)',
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
    fullscreen: '全螢幕小地圖 (M)',
    home: '主區塊 (H)',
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
    fullscreen: 'Fullscreen Map (M)',
    home: 'Main Hub (H)',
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

/** 底层全屏 Canvas2D 渲染：3D 体积光柱、脉冲光环、BFS 路径线、屏外方向箭头与演示模式背景 */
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

    let rafId = 0
    const render = (ts: number): void => {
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
      const pulse = SHOT_MODE ? 0.65 : (Math.sin(ts * 0.0042) + 1) * 0.5
      const sxScale = vp ? w / vp.screenW : 1
      const syScale = vp ? h / vp.screenH : 1

      // 演示 / 截图模式绘制逼真的 PoE2 异界暗色星云底板与当前视口节点连线
      if (snap.demoMode || SHOT_MODE) {
        const bg = ctx.createRadialGradient(w * 0.48, h * 0.46, 30, w * 0.5, h * 0.5, Math.max(w, h) * 0.72)
        bg.addColorStop(0, '#161b28')
        bg.addColorStop(0.55, '#0d1018')
        bg.addColorStop(1, '#06080d')
        ctx.fillStyle = bg
        ctx.fillRect(0, 0, w, h)

        // 柔和星云透视网格
        ctx.strokeStyle = 'rgba(180, 148, 86, 0.06)'
        ctx.lineWidth = 1
        for (let x = 80; x < w; x += 96) {
          ctx.beginPath()
          ctx.moveTo(x, 0)
          ctx.lineTo(x, h)
          ctx.stroke()
        }
        for (let y = 80; y < h; y += 96) {
          ctx.beginPath()
          ctx.moveTo(0, y)
          ctx.lineTo(w, y)
          ctx.stroke()
        }

        const nodeMap = new Map(snap.nodes.map((n) => [n.key, n]))
        // 绘制当前视口内连线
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

        // 绘制当前视口内节点硬币底座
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

      const nodeMap = new Map(snap.nodes.map((n) => [n.key, n]))

      // 1. BFS 路径连线（当前视口内可见段）
      if (snap.activeRoute.length >= 2) {
        ctx.save()
        ctx.strokeStyle = '#38bdf8'
        ctx.lineWidth = 3
        ctx.shadowColor = 'rgba(56, 189, 248, 0.85)'
        ctx.shadowBlur = 10
        ctx.setLineDash([8, 6])
        ctx.beginPath()
        let started = false
        for (const k of snap.activeRoute) {
          const n = nodeMap.get(k)
          if (!n?.loaded || n.screenX == null || n.screenY == null) {
            started = false
            continue
          }
          const sx = n.screenX * sxScale
          const sy = n.screenY * syScale
          if (!started) {
            ctx.moveTo(sx, sy)
            started = true
          } else {
            ctx.lineTo(sx, sy)
          }
        }
        ctx.stroke()
        ctx.restore()
      }

      // 2. 分级 3D 体积光柱与地面脉冲环
      const beamList = new Map<string, AtlasSearchMatch>()
      for (const m of snap.starredRecruits) beamList.set(m.nodeKey, m)
      for (const m of snap.searchMatches) beamList.set(m.nodeKey, m)
      for (const m of snap.highValueHideouts) beamList.set(m.nodeKey, m)

      if (snap.config.showBeams) {
        for (const m of beamList.values()) {
          if (!m.loaded || m.screenX == null || m.screenY == null) continue
          const sx = m.screenX * sxScale
          const sy = m.screenY * syScale
          if (sx < -60 || sx > w + 60 || sy < -60 || sy > h + 60) continue
          const isActive = activeMatch?.nodeKey === m.nodeKey
          drawBeam(ctx, sx, sy, m, pulse, isActive)
        }
      }

      // 3. 屏外方向箭头（指向不在当前屏幕内的 T0 藏身处与当前选中搜索目标）
      if (snap.config.showOffscreenArrows && vp) {
        const offTargets: AtlasSearchMatch[] = []
        const seen = new Set<string>()
        const pushIfOffscreen = (m: AtlasSearchMatch): void => {
          if (seen.has(m.nodeKey)) return
          const onScreen =
            m.loaded &&
            m.screenX != null &&
            m.screenY != null &&
            m.screenX * sxScale >= 40 &&
            m.screenX * sxScale <= w - 40 &&
            m.screenY * syScale >= 40 &&
            m.screenY * syScale <= h - 40
          if (!onScreen) {
            seen.add(m.nodeKey)
            offTargets.push(m)
          }
        }
        if (activeMatch) pushIfOffscreen(activeMatch)
        for (const m of snap.highValueHideouts) {
          if (m.beamTier === 't0') pushIfOffscreen(m)
        }
        for (const m of offTargets.slice(0, 4)) {
          drawOffscreenArrow(ctx, w, h, vp.centerX, vp.centerY, m)
        }
      }

      if (!SHOT_MODE) rafId = requestAnimationFrame(render)
    }

    rafId = requestAnimationFrame(render)
    return () => {
      if (rafId) cancelAnimationFrame(rafId)
    }
  }, [snap, activeMatch])

  return <canvas ref={canvasRef} className="ahud-world-canvas" />
}

function drawBeam(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  m: AtlasSearchMatch,
  pulse: number,
  isActive: boolean
): void {
  const isT0 = m.beamTier === 't0'
  const isT1 = m.beamTier === 't1'
  const mainColor = isT0 ? '#ff3b5c' : isT1 ? '#fbbf24' : '#38bdf8'
  const coreColor = isT0 ? '#ffe082' : isT1 ? '#fef08a' : '#e0f2fe'
  const height = isT0 ? 250 : isT1 ? 195 : 170
  const halfW = isT0 ? 26 : isT1 ? 18 : 15

  ctx.save()
  // 外层体积光柱渐变
  const grad = ctx.createLinearGradient(sx, sy, sx, sy - height)
  grad.addColorStop(0, isT0 ? 'rgba(255, 59, 92, 0.72)' : isT1 ? 'rgba(251, 191, 36, 0.62)' : 'rgba(56, 189, 248, 0.56)')
  grad.addColorStop(0.55, isT0 ? 'rgba(255, 110, 74, 0.24)' : isT1 ? 'rgba(251, 191, 36, 0.2)' : 'rgba(56, 189, 248, 0.18)')
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.moveTo(sx - halfW * 0.45, sy)
  ctx.lineTo(sx - halfW, sy - height)
  ctx.lineTo(sx + halfW, sy - height)
  ctx.lineTo(sx + halfW * 0.45, sy)
  ctx.closePath()
  ctx.fill()

  // 内层高亮光芯（T0 为赤金双芯）
  const coreGrad = ctx.createLinearGradient(sx, sy, sx, sy - height * 0.92)
  coreGrad.addColorStop(0, coreColor)
  coreGrad.addColorStop(0.45, mainColor)
  coreGrad.addColorStop(1, 'rgba(255, 255, 255, 0)')
  ctx.fillStyle = coreGrad
  ctx.fillRect(sx - (isT0 ? 3.5 : 2.2), sy - height * 0.92, isT0 ? 7 : 4.4, height * 0.92)

  // 透视椭圆脉冲底座环
  const r1 = 16 + pulse * 8
  ctx.strokeStyle = mainColor
  ctx.lineWidth = isT0 || isActive ? 2.4 : 1.7
  ctx.beginPath()
  ctx.ellipse(sx, sy, r1, r1 * 0.52, 0, 0, Math.PI * 2)
  ctx.stroke()
  if (isT0 || isActive) {
    const r2 = 26 + pulse * 10
    ctx.strokeStyle = isActive ? 'rgba(255, 255, 255, 0.85)' : 'rgba(255, 210, 102, 0.65)'
    ctx.lineWidth = 1.6
    ctx.beginPath()
    ctx.ellipse(sx, sy, r2, r2 * 0.52, 0, 0, Math.PI * 2)
    ctx.stroke()
  }

  // 光柱顶悬停名牌
  const label = m.divineValue != null ? `★ ${m.title} · ~${m.divineValue}D` : m.title
  ctx.font = '700 12px "Microsoft YaHei UI", sans-serif'
  const tw = ctx.measureText(label).width
  const pw = tw + 18
  const ph = 24
  const px = sx - pw * 0.5
  const py = Math.max(76, sy - height * 0.58 - ph)
  ctx.fillStyle = isT0 ? 'rgba(42, 8, 16, 0.92)' : isT1 ? 'rgba(38, 25, 6, 0.9)' : 'rgba(8, 28, 42, 0.9)'
  ctx.strokeStyle = mainColor
  ctx.lineWidth = 1.4
  ctx.beginPath()
  ctx.roundRect(px, py, pw, ph, 6)
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = '#fff8ee'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(label, sx, py + ph * 0.5 + 0.5)
  ctx.restore()
}

function drawOffscreenArrow(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  cx: number,
  cy: number,
  m: AtlasSearchMatch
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
  const lx = Math.max(12, Math.min(w - tw - 12, ax - cos * 38 - tw * 0.5))
  const ly = Math.max(76, Math.min(h - 32, ay - sin * 28 - 10))
  ctx.fillStyle = 'rgba(10, 14, 22, 0.88)'
  ctx.strokeStyle = color
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.roundRect(lx, ly, tw, 21, 5)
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
        else void window.pot?.atlasNav?.abortJump()
        return
      }
      if (inInput) return
      if (e.key === 'm' || e.key === 'M') {
        setFullscreenMap((v) => !v)
      } else if (e.key === '[') {
        void window.pot?.atlasNav?.stepMatch(-1, true)
      } else if (e.key === ']') {
        void window.pot?.atlasNav?.stepMatch(1, true)
      } else if ((e.key === 'h' || e.key === 'H') && snap?.clusters[0]) {
        const home = snap.clusters[0]
        void window.pot?.atlasNav?.jump({ worldX: home.centroid.x, worldY: home.centroid.y, label: home.label })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fullscreenMap, snap])

  const submitSearch = (val: string, mode?: AtlasSearchMode): void => {
    setQuery(val)
    if (val.trim()) setMatchesOpen(true)
    void window.pot?.atlasNav?.setSearch(val, mode ?? snap?.searchMode ?? 'all')
  }

  const onJump = (req: AtlasJumpRequest): void => {
    void window.pot?.atlasNav?.jump(req)
  }

  const activeMatch = useMemo(() => {
    if (!snap) return null
    return snap.searchMatches[snap.activeMatchIndex] ?? snap.highValueHideouts[0] ?? null
  }, [snap])

  if (!snap) {
    return <div className="ahud-shell" />
  }

  const showChrome = snap.atlasOpen || snap.demoMode || SHOT_MODE
  const corner = snap.config.minimapCorner || 'br'
  const miniW = Math.round(320 * (snap.config.minimapScale || 1))
  const miniH = Math.round(218 * (snap.config.minimapScale || 1))
  const jumping = snap.jumpState === 'flying' || snap.jumpState === 'centering'

  return (
    <div className="ahud-shell">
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
                  onClick={() => void window.pot?.atlasNav?.stepMatch(-1, true)}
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
                  onClick={() => void window.pot?.atlasNav?.stepMatch(1, true)}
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
                  disabled={!activeMatch}
                  onClick={() =>
                    activeMatch &&
                    onJump({
                      worldX: activeMatch.worldX,
                      worldY: activeMatch.worldY,
                      nodeKey: activeMatch.nodeKey,
                      label: activeMatch.title
                    })
                  }
                >
                  {copy.jump}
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
              {snap.demoMode && <span className="ahud-demo-badge">{copy.demoTag}</span>}
              {snap.jumpMessage && <span className="ahud-jump-msg">{snap.jumpMessage}</span>}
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
                {snap.searchMatches.slice(0, SHOT_MODE ? 4 : 6).map((m, idx) => (
                  <button
                    key={`${m.matchKind}:${m.nodeKey}`}
                    type="button"
                    className={`ahud-match-row${idx === snap.activeMatchIndex ? ' active' : ''}`}
                    onClick={() =>
                      onJump({ worldX: m.worldX, worldY: m.worldY, nodeKey: m.nodeKey, label: m.title })
                    }
                  >
                    <span className={`ahud-dot ${m.beamTier}`} />
                    <span className="ahud-row-title">{m.title}</span>
                    <span className="ahud-row-sub">{m.subtitle}</span>
                    {m.divineValue != null && <span className="ahud-div-tag">{m.divineValue}D</span>}
                  </button>
                ))}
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
                {snap.highValueHideouts.slice(0, 7).map((h) => (
                  <button
                    key={h.nodeKey}
                    type="button"
                    className={`ahud-radar-item ${h.beamTier}`}
                    onClick={() =>
                      onJump({ worldX: h.worldX, worldY: h.worldY, nodeKey: h.nodeKey, label: h.title })
                    }
                  >
                    <span className={`ahud-tier-badge ${h.beamTier}`}>
                      {h.beamTier === 't0' ? 'T0' : 'T1'}
                    </span>
                    <span className="ahud-radar-main">
                      <strong>{h.title}</strong>
                      <span>{h.subtitle}</span>
                    </span>
                    {h.divineValue != null && <span className="ahud-div-tag">{h.divineValue}D</span>}
                  </button>
                ))}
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
                      const home = snap.clusters[0]
                      if (home) onJump({ worldX: home.centroid.x, worldY: home.centroid.y, label: home.label })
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
                activeMatchKey={activeMatch?.nodeKey ?? null}
                activeRoute={snap.activeRoute}
                viewport={snap.viewport}
                width={miniW}
                height={miniH}
                onJump={onJump}
              />
            </div>
          )}

          {/* M 键全屏战略小地图 */}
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
                  <button
                    type="button"
                    className="ahud-icon-x"
                    aria-label={copy.close}
                    onClick={() => setFullscreenMap(false)}
                  >
                    ×
                  </button>
                </div>
                <AtlasMinimapCanvas
                  nodes={snap.nodes}
                  edges={snap.edges}
                  clusters={snap.clusters}
                  highValueHideouts={snap.highValueHideouts}
                  starredRecruits={snap.starredRecruits}
                  searchMatches={snap.searchMatches}
                  activeMatchKey={activeMatch?.nodeKey ?? null}
                  activeRoute={snap.activeRoute}
                  viewport={snap.viewport}
                  width={Math.min(1040, Math.max(640, window.innerWidth - 140))}
                  height={Math.min(640, Math.max(420, window.innerHeight - 160))}
                  onJump={(req) => {
                    onJump(req)
                    setFullscreenMap(false)
                  }}
                />
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
