/**
 * 异界导航主进程编排中心：
 *   - 汇总持久化图缓存 + 独立只读内存探针 + game.db 三语兵种/藏身处词典 + Pot 本地实时物价；
 *   - 计算连通分量区块聚类、BFS 最短步数路径、高价值藏身处与招募兵种匹配队列；
 *   - 管理贴合 PoE2 游戏窗口的透明置顶 HUD（?mode=atlas-hud）：
 *       * 仅在 PoE2 异界界面打开且处于前台时自动浮现，关闭异界或切窗自动隐藏，绝不遮挡刷图与其他应用；
 *       * 开启 HUD 自动拉起只读探针，绝不自动切换假演示数据（演示仅用于显式预览或 POT_SHOT 截图）；
 *       * Windows 边框高度 -1 DIP 规避 DWM 全屏透明黑屏，跨区拖拽跳转期间强制开启鼠标穿透。
 *   - 绑定全局热键（Alt+Shift+M 切换 HUD，Alt+Shift+[ / Alt+Shift+] 顺序跳转匹配点）。
 * author: wangjie
 */
import { app, BrowserWindow, globalShortcut, ipcMain, net, screen } from 'electron'
import { join } from 'path'
import { IPC, type AtlasHudRegion } from '@shared/ipc'
import {
  ATLAS_BOOKMARK_LIMIT,
  buildAtlasMatches,
  buildDemoAtlasGraph,
  buildInGameSearchTags,
  computeAtlasClusters,
  emptyAtlasGraph,
  gridKey,
  indexAtlasCatalog,
  mergeAtlasGraph,
  normalizeAtlasNavConfig,
  resolveAtlasOrigin,
  resolveSearchTagLang,
  type AtlasBookmarkEntry,
  type AtlasBookmarkState,
  type AtlasBookmarkTarget,
  type AtlasCatalogIndex,
  type AtlasJumpRequest,
  type AtlasJumpState,
  type AtlasNavCatalog,
  type AtlasNavConfig,
  type AtlasNavSnapshot,
  type AtlasNodeRecord,
  type AtlasSearchMode,
  type AtlasViewport,
  type PersistedAtlasGraph
} from '@shared/atlas-nav'
import { ensureGameData } from '../gamedata'
import { loadSettings, saveSettings } from '../settings/service'
import { clearAtlasGraphCache, loadAtlasGraphCache, saveAtlasGraphCache } from './cache'
import { buildDivinePriceLookup } from './prices'
import { AtlasProbeClient } from './probe'
import { AtlasVisibility, cursorOverHud } from './visibility'
import { CastleService } from './castles'

const EMPTY_CATALOG: AtlasNavCatalog = { troops: [], recruits: [], hideoutRewards: [] }

let hudWin: BrowserWindow | null = null
let hudEnabled = false
let hudFocused = false
let hudReady = false
let hideDebounceTimer: ReturnType<typeof setTimeout> | null = null
let probe: AtlasProbeClient | null = null
let catalog: AtlasNavCatalog = EMPTY_CATALOG
let catalogIdx: AtlasCatalogIndex = indexAtlasCatalog(EMPTY_CATALOG)

let castleService: CastleService | undefined
function currentCastles(league: string): CastleService {
  if (castleService?.league !== league) {
    castleService = new CastleService(league, app.getPath('userData'), async (url) => {
      const response = await net.fetch(url, {
        credentials: 'omit', signal: AbortSignal.timeout(15_000),
        headers: { 'User-Agent': `Pot/${app.getVersion()}`, Accept: 'application/json' }
      })
      if (!response.ok) throw new Error(`Castle API HTTP ${response.status}`)
      return response.json()
    }, () => scheduleBroadcast())
  }
  return castleService
}

let graph: PersistedAtlasGraph = emptyAtlasGraph()
let graphDirty = false
let flushTimer: ReturnType<typeof setInterval> | null = null

let demoMode = false
let shotActive = false
let demoNodes: AtlasNodeRecord[] = []
let demoEdges: [string, string][] = []
let demoViewport: AtlasViewport | null = null
let demoBookmarks: AtlasBookmarkEntry[] = []

let attached = false
const visibility = new AtlasVisibility(() => {
  liveViewport = null
  flushGraphIfDirty()
  syncHudWindowState()
  scheduleBroadcast()
})
let reconnectTimer: ReturnType<typeof setTimeout> | undefined
let retries = 0
let gameFocused = false
let probeStatus = ''
let probeError: string | null = null
let liveViewport: AtlasViewport | null = null
let liveBookmarks: AtlasBookmarkEntry[] = []
let lastGameRect: { x: number; y: number; w: number; h: number } | null = null
let lastAppliedOverlayBounds: { x: number; y: number; width: number; height: number } | null = null

let jumpState: AtlasJumpState = 'idle'
let jumpMessage: string | null = null
let bookmarkState: AtlasBookmarkState = 'idle'
let bookmarkMessage: string | null = null
let searchQuery = ''
let searchMode: AtlasSearchMode = 'all'
let activeMatchIndex = 0
let lastSnapshot: AtlasNavSnapshot | null = null
let broadcastTimer: ReturnType<typeof setTimeout> | null = null
let lastSearchTagsSig = ''

function syncProbeSearchTags(force = false): void {
  if (!probe?.running) return
  if (catalog.troops.length === 0 && catalog.hideoutRewards.length === 0) return
  const s = loadSettings()
  const config = normalizeAtlasNavConfig(s.atlasNav)
  if (config.jumpMode !== 'camera-write') return
  const tagLang = resolveSearchTagLang(s.clientLang, s.displayLang)
  const prices = buildDivinePriceLookup(false)
  const tags = buildInGameSearchTags(catalog, config, prices, tagLang)
  const sig = JSON.stringify(tags)
  if (!force && sig === lastSearchTagsSig) return
  lastSearchTagsSig = sig
  probe.sendSearchTags(tags)
}

function currentConfig(): { config: AtlasNavConfig; lang: 'cn' | 'tw' | 'en'; league: string } {
  const s = loadSettings()
  const shotLang = process.env['POT_SHOT'] ? process.env['POT_SHOT_LANG'] : undefined
  const lang = shotLang === 'cn' || shotLang === 'tw' || shotLang === 'en' ? shotLang : s.displayLang
  return {
    config: normalizeAtlasNavConfig(s.atlasNav),
    league: s.defaultLeague?.trim() || 'Conquerors of Wraeclast',
    lang
  }
}

function ensureDemoData(): void {
  if (demoNodes.length > 0) return
  const demo = buildDemoAtlasGraph(catalog)
  demoNodes = demo.nodes
  demoEdges = demo.edges
  demoViewport = demo.viewport
  demoBookmarks = demo.bookmarks
}

/** 演示模式下移动虚拟视口并重新计算节点屏幕投影。 */
function moveDemoViewport(wx: number, wy: number): void {
  ensureDemoData()
  const vp = demoViewport ?? { centerX: wx, centerY: wy, worldWidth: 1120, worldHeight: 680, screenW: 1440, screenH: 900 }
  demoViewport = { ...vp, centerX: wx, centerY: wy }
  const halfW = vp.worldWidth * 0.56
  const halfH = vp.worldHeight * 0.56
  const sxScale = vp.screenW / vp.worldWidth
  const syScale = vp.screenH / vp.worldHeight
  demoNodes = demoNodes.map((n) => {
    const dx = n.worldX - wx
    const dy = n.worldY - wy
    const loaded = Math.abs(dx) <= halfW && Math.abs(dy) <= halfH
    return {
      ...n,
      loaded,
      screenX: loaded ? vp.screenW * 0.5 + dx * sxScale : null,
      screenY: loaded ? vp.screenH * 0.5 + dy * syScale : null
    }
  })
}

function buildSnapshot(): AtlasNavSnapshot {
  const { config, lang, league } = currentConfig()
  const useDemo = demoMode
  if (useDemo) ensureDemoData()

  const nodes = useDemo ? demoNodes : Object.values(graph.nodes)
  const edges = useDemo ? demoEdges : graph.edges
  const viewport = useDemo ? demoViewport : liveViewport
  const prices = buildDivinePriceLookup(useDemo)

  const { clusters, clusterByNode } = computeAtlasClusters(nodes, edges, lang)
  // 不自动计算与绘制路径（尊重用户设置并大幅降低大图 CPU 占用）
  const emptyBfs = new Map<string, string>()
  const { highValueHideouts, starredRecruits, searchMatches } = buildAtlasMatches({
    nodes,
    clusters,
    clusterByNode,
    bfsTree: emptyBfs,
    catalogIndex: catalogIdx,
    prices,
    config,
    query: searchQuery,
    mode: searchMode,
    lang
  })

  if (searchMatches.length === 0) {
    activeMatchIndex = 0
  } else if (activeMatchIndex >= searchMatches.length || activeMatchIndex < 0) {
    activeMatchIndex = 0
  }
  const activeRoute: string[] = []

  const origin = resolveAtlasOrigin(nodes, lang)
  const snap: AtlasNavSnapshot = {
    castles: useDemo ? undefined : currentCastles(league).snapshot(nodes, lang),
    hudOpen: hudEnabled,
    probeRunning: !!probe?.running,
    attached: useDemo ? true : attached,
    atlasOpen: useDemo || visibility.open,
    gameFocused: useDemo ? true : gameFocused,
    demoMode: useDemo,
    probeStatus: useDemo ? '离线仿真 5 区块预览模式' : probeStatus,
    probeError: useDemo ? null : probeError,
    jumpState,
    jumpMessage,
    bookmarks: useDemo ? demoBookmarks : liveBookmarks,
    bookmarkLimit: ATLAS_BOOKMARK_LIMIT,
    bookmarkState,
    bookmarkMessage,
    origin,
    viewport,
    nodes,
    edges,
    clusters,
    highValueHideouts,
    starredRecruits,
    searchQuery,
    searchMode,
    searchMatches,
    activeMatchIndex,
    activeRoute,
    config,
    lang
  }
  lastSnapshot = snap
  return snap
}

function broadcastNow(): AtlasNavSnapshot {
  if (broadcastTimer) {
    clearTimeout(broadcastTimer)
    broadcastTimer = null
  }
  const snap = buildSnapshot()
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send(IPC.atlasNavState, snap)
  }
  return snap
}

function scheduleBroadcast(delayMs = 40): void {
  if (broadcastTimer) return
  broadcastTimer = setTimeout(() => {
    broadcastTimer = null
    broadcastNow()
  }, delayMs)
}

/** 计算与 PoE2 客户端区域精确对齐的 DIP 坐标（高度 -1 避免 Windows DWM 全屏黑屏优化）。 */
function resolveGameOverlayBounds(win: BrowserWindow | null): { x: number; y: number; width: number; height: number } | null {
  if (!lastGameRect) return null
  try {
    const dip = screen.screenToDipRect(win, {
      x: lastGameRect.x,
      y: lastGameRect.y,
      width: lastGameRect.w,
      height: lastGameRect.h
    })
    if (dip.width < 640 || dip.height < 480) return null
    // Windows 下透明无边框窗口尺寸与显示器分辨率完全相等时会触发 DWM 全屏优化导致变黑或掉到游戏后面，高度减 1 像素彻底规避
    const display = screen.getDisplayMatching(dip)
    const fullMatch =
      Math.abs(dip.width - display.bounds.width) <= 2 && Math.abs(dip.height - display.bounds.height) <= 2
    return {
      x: dip.x,
      y: dip.y,
      width: dip.width,
      height: fullMatch ? Math.max(480, dip.height - 1) : dip.height
    }
  } catch {
    return null
  }
}

/** 根据实时 PoE2 状态（异界是否打开 + 游戏/HUD 是否在前台）自动同步透明覆盖层的位置与显隐。 */
function syncHudWindowState(focusJustGained = false): void {
  if (!hudWin || hudWin.isDestroyed() || shotActive) return
  if (!hudEnabled) {
    if (hudWin.isVisible()) hudWin.hide()
    return
  }
  if (!hudReady) return

  if (demoMode) {
    const primary = screen.getPrimaryDisplay().workArea
    const want = {
      x: primary.x + Math.round((primary.width - Math.min(1360, primary.width - 40)) / 2),
      y: primary.y + Math.round((primary.height - Math.min(820, primary.height - 40)) / 2),
      width: Math.min(1360, primary.width - 40),
      height: Math.min(820, primary.height - 40)
    }
    hudWin.setBounds(want)
    hudWin.setIgnoreMouseEvents(false)
    if (!hudWin.isVisible()) hudWin.showInactive()
    return
  }

  // 真实游戏叠加模式：仅当 PoE2 异界打开且游戏或本悬浮层处于前台时浮现，其余时刻完全隐藏
  const focusedNow = gameFocused || hudFocused || hudWin.isFocused()
  if (!attached || !visibility.open) {
    if (hideDebounceTimer) {
      clearTimeout(hideDebounceTimer)
      hideDebounceTimer = null
    }
    if (hudWin.isVisible()) hudWin.hide()
    return
  }
  if (!focusedNow) {
    // 切换焦点（在 PoE2 与 HUD 搜索框间点击）给 300ms 缓冲，避免瞬间闪烁隐藏
    if (!hideDebounceTimer && hudWin.isVisible()) {
      hideDebounceTimer = setTimeout(() => {
        hideDebounceTimer = null
        if (!hudWin || hudWin.isDestroyed() || demoMode) return
        if (!gameFocused && !hudFocused && !hudWin.isFocused() && hudWin.isVisible()) {
          hudWin.hide()
        }
      }, 300)
    }
    return
  }
  if (hideDebounceTimer) {
    clearTimeout(hideDebounceTimer)
    hideDebounceTimer = null
  }

  const targetBounds = resolveGameOverlayBounds(hudWin)
  if (targetBounds) {
    const prev = lastAppliedOverlayBounds
    const changed =
      !prev ||
      Math.abs(prev.x - targetBounds.x) > 2 ||
      Math.abs(prev.y - targetBounds.y) > 2 ||
      Math.abs(prev.width - targetBounds.width) > 2 ||
      Math.abs(prev.height - targetBounds.height) > 2
    if (changed) {
      lastAppliedOverlayBounds = targetBounds
      hudWin.setBounds(targetBounds)
    }
  }

  if (!hudWin.isVisible()) {
    hudWin.setIgnoreMouseEvents(true, { forward: true })
    hudWin.setAlwaysOnTop(true, 'screen-saver', 1)
    hudWin.showInactive()
    hudWin.moveTop()
  } else if (focusJustGained) {
    // 切回全屏/无边框 PoE2 时重申置顶层级，防止游戏窗口抢占 Z 序压住透明悬浮层
    hudWin.setAlwaysOnTop(true, 'screen-saver', 1)
    hudWin.moveTop()
  }
}

function flushGraphIfDirty(): void {
  if (!graphDirty) return
  graphDirty = false
  try {
    saveAtlasGraphCache(app.getPath('userData'), graph)
  } catch (e) {
    console.error('[atlas-nav] 写回图缓存失败：', e)
  }
}

function ensureProbeClient(): AtlasProbeClient {
  if (!probe) {
    probe = new AtlasProbeClient({
      onStatus(ev) {
        const wasFocused = gameFocused
        attached = ev.attached
        visibility.update(attached, ev.atlasOpen)
        gameFocused = ev.gameFocused
        probeStatus = ev.message
        if (ev.gameRect) lastGameRect = ev.gameRect
        if (ev.attached) probeError = null
        syncHudWindowState(!wasFocused && gameFocused)
        scheduleBroadcast(40)
      },
      onFrame(ev) {
        visibility.update(attached, ev.atlasOpen)
        if (!ev.atlasOpen || !attached) return
        retries = 0
        if (ev.viewport) liveViewport = ev.viewport
        liveBookmarks = ev.bookmarks
        if (ev.viewport?.gameRect) lastGameRect = ev.viewport.gameRect
        if (ev.nodes.length > 0) {
          // 收到真实 PoE2 异界帧时自动退出非截图演示模式，立刻展示真实异界数据
          if (demoMode && !shotActive) demoMode = false
          const merged = mergeAtlasGraph(graph, ev.nodes, ev.edges)
          graph = merged.graph
          if (merged.changed) graphDirty = true
        }
        syncHudWindowState()
        scheduleBroadcast(50)
      },
      onJump(ev) {
        jumpState = ev.state
        jumpMessage = ev.message
        broadcastNow()
      },
      onBookmark(ev) {
        bookmarkState = ev.state
        bookmarkMessage = ev.message
        broadcastNow()
      },
      onExit(err) {
        attached = false
        visibility.update(false, false)
        if (jumpState === 'flying' || jumpState === 'centering') {
          jumpState = 'error'
          jumpMessage = err ?? '探针进程已停止'
        }
        if (retries < 3) reconnectTimer = setTimeout(reconfigureAtlasNav, 1000 * 2 ** retries++)
        gameFocused = false
        liveBookmarks = []
        if (bookmarkState === 'running') {
          bookmarkState = 'error'
          bookmarkMessage = err ?? '探针进程已停止'
        }
        lastSearchTagsSig = ''
        probeError = err
        probeStatus = err ?? '探针已停止'
        syncHudWindowState()
        broadcastNow()
      }
    })
  }
  return probe
}

/** 按当前设置（或 HUD 启用状态）启停独立只读探针 Sidecar。 */
export function reconfigureAtlasNav(): void {
  clearTimeout(reconnectTimer)
  if (process.env['POT_SHOT']) return
  const { config } = currentConfig()
  if (!config.probeEnabled && hudEnabled && !demoMode) closeAtlasHud()
  const wantProbe = config.probeEnabled
  if (wantProbe) {
    const client = ensureProbeClient()
    const wasRunning = client.running
    const res = client.start(config.jumpMode === 'camera-write')
    if (!res.ok) {
      probeError = res.error ?? '探针启动失败'
      probeStatus = probeError
    } else {
      probeError = null
      syncProbeSearchTags(!wasRunning)
    }
  } else {
    retries = 0
    probe?.stop()
    lastSearchTagsSig = ''
    attached = false
    visibility.update(false, false)
    gameFocused = false
    probeStatus = '探针未开启'
    probeError = null
  }
  syncHudWindowState()
  scheduleBroadcast(20)
}

function createAtlasHudWindow(shotPath?: string): BrowserWindow {
  const { lang } = currentConfig()
  const primary = screen.getPrimaryDisplay().workArea
  let bounds = {
    x: primary.x + Math.round((primary.width - 1280) / 2),
    y: primary.y + Math.round((primary.height - 780) / 2),
    width: Math.min(1360, primary.width - 40),
    height: Math.min(820, primary.height - 40)
  }
  if (shotPath) {
    bounds = { x: 0, y: 0, width: 1440, height: 900 }
  } else if (!demoMode) {
    bounds = resolveGameOverlayBounds(null) ?? bounds
  }

  hudReady = false
  lastAppliedOverlayBounds = null
  const win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    show: false,
    frame: false,
    transparent: !shotPath,
    backgroundColor: shotPath ? '#080A0F' : '#00000000',
    alwaysOnTop: !shotPath,
    skipTaskbar: !shotPath,
    hasShadow: false,
    resizable: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      // 透明覆盖层在 hide/showInactive 切换时禁止后台节流，确保首次切入异界立即可见无空白帧
      backgroundThrottling: false
    }
  })

  if (!shotPath) {
    win.setAlwaysOnTop(true, 'screen-saver', 1)
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  }

  if (shotPath) {
    win.webContents.once('did-finish-load', async () => {
      const wait = Number(process.env['POT_SHOT_WAIT']) || 1500
      await new Promise((r) => setTimeout(r, wait))
      const img = await win.webContents.capturePage()
      const { writeFileSync } = await import('fs')
      writeFileSync(shotPath, img.toPNG())
      console.log(`[shot] ${shotPath}`)
      app.quit()
    })
  } else {
    const markHudReady = (): void => {
      if (hudWin !== win || hudReady || win.isDestroyed()) return
      hudReady = true
      win.setIgnoreMouseEvents(true, { forward: true })
      syncHudWindowState(true)
    }
    win.once('ready-to-show', markHudReady)
    win.webContents.once('did-finish-load', markHudReady)
  }

  win.on('focus', () => {
    if (hudWin !== win) return
    hudFocused = true
    syncHudWindowState()
  })
  win.on('blur', () => {
    if (hudWin !== win) return
    hudFocused = false
    syncHudWindowState()
  })
  win.on('closed', () => {
    if (hudWin !== win) return
    hudWin = null
    hudEnabled = false
    hudFocused = false
    hudReady = false
    lastAppliedOverlayBounds = null
    broadcastNow()
  })

  const shotLang = process.env['POT_SHOT_LANG'] || lang
  const query = `?mode=atlas-hud&lang=${shotLang}${shotPath ? '&shot=1' + (process.env['POT_SHOT_ARGS'] ?? '') : ''}`
  if (process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'] + query)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'), { search: query })
  }
  return win
}

/** 开启游戏内异界悬浮 HUD（一键自动拉起只读探针；绝不自动切换假演示图）。 */
export function openAtlasHud(shotPath?: string): AtlasNavSnapshot {
  hudEnabled = true
  if (shotPath) {
    shotActive = true
    // 城堡截图使用当前配置目录的真实探索缓存，避免把官方编号标在演示地图上。
    demoMode = new URLSearchParams(process.env['POT_SHOT_ARGS']).get('navSeg') !== 'castles'
    searchQuery = process.env['POT_SHOT_QUERY'] ?? (demoMode ? '咒逐者长斧手' : '')
    searchMode = 'all'
    activeMatchIndex = 0
  } else {
    // 真实开启 HUD 时自动打开并持久化只读探针，避免用户误踩未连接状态
    const cur = loadSettings()
    const nav = normalizeAtlasNavConfig(cur.atlasNav)
    if (!nav.probeEnabled || !nav.restoreHud) {
      saveSettings({ ...cur, atlasNav: { ...nav, probeEnabled: true, restoreHud: true } })
    }
    if (demoMode) demoMode = false
    reconfigureAtlasNav()
  }

  if (!hudWin || hudWin.isDestroyed()) {
    hudWin = createAtlasHudWindow(shotPath)
  } else {
    syncHudWindowState()
  }
  return broadcastNow()
}

export function closeAtlasHud(remember = true): AtlasNavSnapshot {
  const cur = loadSettings()
  if (remember && !shotActive && cur.atlasNav?.restoreHud) {
    saveSettings({ ...cur, atlasNav: { ...cur.atlasNav, restoreHud: false } })
  }
  hudEnabled = false
  if (hudWin && !hudWin.isDestroyed()) hudWin.close()
  hudWin = null
  hudFocused = false
  hudReady = false
  return broadcastNow()
}

export function toggleAtlasHud(): AtlasNavSnapshot {
  return hudEnabled && hudWin && !hudWin.isDestroyed() ? closeAtlasHud() : openAtlasHud()
}

function executeJumpRequest(req: AtlasJumpRequest): AtlasNavSnapshot {
  // 主窗和 HUD 可能在收到下一帧前先后发送点击。
  if (jumpState === 'flying' || jumpState === 'centering' || bookmarkState === 'running') return buildSnapshot()
  bookmarkMessage = null
  const { config } = currentConfig()
  if (demoMode) {
    moveDemoViewport(req.worldX, req.worldY)
    jumpState = 'arrived'
    jumpMessage = req.label ? `已定位：${req.label}` : '已抵达目标区块'
    return broadcastNow()
  }
  if (!probe?.running || !attached) {
    jumpState = 'error'
    jumpMessage = '未附着 Path of Exile 2 客户端，无法执行跳转'
    return broadcastNow()
  }
  // 发起跨区块拖拽跳转前立刻开启鼠标穿透并主动释放 HUD 前台焦点，确保 PoE2 窗口可靠获得焦点并接收拖拽
  if (hudWin && !hudWin.isDestroyed()) {
    hudWin.setIgnoreMouseEvents(true, { forward: true })
    if (hudWin.isFocused()) hudWin.blur()
  }
  const parsedKey = req.nodeKey ? req.nodeKey.split(',').map(Number) : null
  const gridPt =
    typeof req.gridX === 'number' && typeof req.gridY === 'number' && Number.isFinite(req.gridX) && Number.isFinite(req.gridY)
      ? { x: Math.round(req.gridX), y: Math.round(req.gridY) }
      : parsedKey && parsedKey.length === 2 && parsedKey.every(Number.isFinite)
        ? { x: parsedKey[0], y: parsedKey[1] }
        : undefined
  jumpState = 'flying'
  jumpMessage = req.label ? `正在前往 ${req.label}…` : '正在跨区块跳转…'
  probe.sendJump(config.jumpMode, req.worldX, req.worldY, gridPt)
  return broadcastNow()
}

function executeBookmarkRequest(targets: AtlasBookmarkTarget[]): AtlasNavSnapshot {
  const { config } = currentConfig()
  const cleanTargets = Array.isArray(targets)
    ? targets.filter((t) => Number.isFinite(t.worldX) && Number.isFinite(t.worldY) && Number.isFinite(t.gridX) && Number.isFinite(t.gridY))
    : []
  if (cleanTargets.length === 0) {
    bookmarkState = 'done'
    bookmarkMessage = '没有可加入书签的新目标'
    return broadcastNow()
  }
  if (demoMode) {
    ensureDemoData()
    const existing = new Set(demoBookmarks.map((b) => b.nodeKey))
    let added = 0
    for (const t of cleanTargets) {
      if (demoBookmarks.length >= ATLAS_BOOKMARK_LIMIT) break
      const gx = Math.round(t.gridX)
      const gy = Math.round(t.gridY)
      const key = gridKey(gx, gy)
      if (existing.has(key) || (gx === 8 && gy === 7)) continue
      existing.add(key)
      demoBookmarks = [...demoBookmarks, { gridX: gx, gridY: gy, nodeKey: key, label: t.label.slice(0, 22), icon: 0 }]
      added++
    }
    bookmarkState = 'done'
    bookmarkMessage = `已加入 ${added} 个书签（当前 ${demoBookmarks.length}/${ATLAS_BOOKMARK_LIMIT}）`
    return broadcastNow()
  }
  if (!probe?.running || !attached) {
    bookmarkState = 'error'
    bookmarkMessage = '未附着 Path of Exile 2 客户端，无法自动加入书签'
    return broadcastNow()
  }
  // 自动操作游戏书签弹窗期间强制鼠标穿透并交还前台焦点给 PoE2，按 Esc 可随时中止
  if (hudWin && !hudWin.isDestroyed()) {
    hudWin.setIgnoreMouseEvents(true, { forward: true })
    if (hudWin.isFocused()) hudWin.blur()
  }
  bookmarkState = 'running'
  bookmarkMessage = `正在自动加入 ${cleanTargets.length} 个书签（按 Esc 取消）…`
  probe.sendBookmark(config.jumpMode, cleanTargets)
  return broadcastNow()
}

function stepMatchAndMaybeJump(delta: 1 | -1, autoJump: boolean): AtlasNavSnapshot {
  const snap = lastSnapshot ?? buildSnapshot()
  const total = snap.searchMatches.length
  if (total === 0) return snap
  activeMatchIndex = (activeMatchIndex + delta + total) % total
  const nextSnap = broadcastNow()
  const target = nextSnap.searchMatches[activeMatchIndex]
  if (autoJump && target) {
    return executeJumpRequest({
      worldX: target.worldX,
      worldY: target.worldY,
      nodeKey: target.nodeKey,
      label: target.title
    })
  }
  return nextSnap
}

/** 初始化目录、缓存、IPC 通道与全局热键。 */
export function registerAtlasNavIpc(): void {
  graph = loadAtlasGraphCache(app.getPath('userData'))
  void ensureGameData()
    .then((gd) => {
      if (gd.atlasNav) {
        catalog = gd.atlasNav
        catalogIdx = indexAtlasCatalog(catalog)
        if (demoMode) {
          demoNodes = []
          ensureDemoData()
        }
        syncProbeSearchTags(true)
        scheduleBroadcast(20)
      }
    })
    .catch(() => {})

  // 每 2 秒将增量更新的探索地图落盘保存，下次打开直接复用
  flushTimer = setInterval(flushGraphIfDirty, 2_000)
  flushTimer.unref()

  if (!process.env['POT_SHOT'] && currentConfig().config.restoreHud) openAtlasHud()
  else reconfigureAtlasNav()

  try {
    let lastToggle = 0
    globalShortcut.register('Alt+Shift+M', () => {
      const now = Date.now()
      const repeated = now - lastToggle < 600
      lastToggle = now
      if (!repeated) toggleAtlasHud()
    })
    // 快捷键仅切换选中目标，绝不自动抢鼠标跳转；需用户手动点击「跳转」按钮才执行
    globalShortcut.register('Alt+Shift+[', () => {
      if (hudEnabled && hudWin && !hudWin.isDestroyed()) stepMatchAndMaybeJump(-1, false)
    })
    globalShortcut.register('Alt+Shift+]', () => {
      if (hudEnabled && hudWin && !hudWin.isDestroyed()) stepMatchAndMaybeJump(1, false)
    })
  } catch {
    /* 忽略受限环境热键占用 */
  }

  ipcMain.handle(IPC.atlasNavStatus, (): AtlasNavSnapshot => buildSnapshot())
  ipcMain.handle(IPC.atlasNavSyncCastles, () => demoMode ? undefined : currentCastles(currentConfig().league).sync())
  ipcMain.handle(IPC.atlasNavOpenHud, (): AtlasNavSnapshot => openAtlasHud())
  ipcMain.handle(IPC.atlasNavCloseHud, (): AtlasNavSnapshot => closeAtlasHud())
  ipcMain.handle(IPC.atlasNavToggleHud, (): AtlasNavSnapshot => toggleAtlasHud())

  ipcMain.handle(IPC.atlasNavSetSearch, (_e, query: string, mode?: AtlasSearchMode): AtlasNavSnapshot => {
    searchQuery = typeof query === 'string' ? query : ''
    if (mode === 'all' || mode === 'recruit' || mode === 'hideout' || mode === 'map') {
      searchMode = mode
    }
    activeMatchIndex = 0
    return broadcastNow()
  })

  ipcMain.handle(IPC.atlasNavStepMatch, (_e, delta: 1 | -1, autoJump = false): AtlasNavSnapshot => {
    return stepMatchAndMaybeJump(delta === -1 ? -1 : 1, !!autoJump)
  })

  ipcMain.handle(IPC.atlasNavJump, (_e, req: AtlasJumpRequest): AtlasNavSnapshot => {
    return executeJumpRequest(req)
  })

  ipcMain.handle(IPC.atlasNavAbortJump, (): AtlasNavSnapshot => {
    probe?.abortJump()
    jumpState = 'aborted'
    jumpMessage = '已取消跳转'
    return broadcastNow()
  })

  ipcMain.handle(IPC.atlasNavBookmark, (_e, targets: AtlasBookmarkTarget[]): AtlasNavSnapshot => {
    return executeBookmarkRequest(targets)
  })

  ipcMain.handle(IPC.atlasNavAbortBookmark, (): AtlasNavSnapshot => {
    probe?.abortBookmark()
    bookmarkState = 'aborted'
    bookmarkMessage = '已取消加书签'
    return broadcastNow()
  })

  ipcMain.handle(IPC.atlasNavClearCache, (): AtlasNavSnapshot => {
    graph = clearAtlasGraphCache(app.getPath('userData'))
    graphDirty = false
    return broadcastNow()
  })

  ipcMain.handle(IPC.atlasNavSetDemoMode, (_e, enabled: boolean): AtlasNavSnapshot => {
    demoMode = !!enabled
    if (demoMode) {
      demoNodes = []
      ensureDemoData()
    }
    jumpState = 'idle'
    jumpMessage = null
    bookmarkState = 'idle'
    bookmarkMessage = null
    syncHudWindowState()
    return broadcastNow()
  })

  ipcMain.on(IPC.atlasNavSetInteractive, (event, interactive: boolean | AtlasHudRegion[]) => {
    if (!hudWin || hudWin.isDestroyed() || event.sender !== hudWin.webContents) return
    if (demoMode) {
      hudWin.setIgnoreMouseEvents(false)
      return
    }
    // 跨区拖拽跳转或自动加书签进行中始终保持穿透，避免光标误触悬浮面板
    if (jumpState === 'flying' || jumpState === 'centering' || bookmarkState === 'running') {
      hudWin.setIgnoreMouseEvents(true, { forward: true })
      return
    }
    const overPanel = Array.isArray(interactive)
      ? cursorOverHud(interactive, screen.getCursorScreenPoint(), hudWin.getContentBounds(), hudWin.webContents.getZoomFactor())
      : interactive
    if (overPanel) hudWin.setIgnoreMouseEvents(false)
    else hudWin.setIgnoreMouseEvents(true, { forward: true })
  })
}

export function disposeAtlasNav(): void {
  clearTimeout(reconnectTimer)
  visibility.update(false, false)
  if (broadcastTimer) clearTimeout(broadcastTimer)
  if (flushTimer) {
    clearInterval(flushTimer)
    flushTimer = null
  }
  if (hideDebounceTimer) {
    clearTimeout(hideDebounceTimer)
    hideDebounceTimer = null
  }
  flushGraphIfDirty()
  probe?.stop()
  probe = null
  if (hudWin && !hudWin.isDestroyed()) hudWin.destroy()
  hudWin = null
  hudEnabled = false
}
