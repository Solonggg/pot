/**
 * 异界导航主进程编排中心：
 *   - 汇总持久化图缓存 + 独立只读内存探针 + game.db 三语兵种/藏身处词典 + Pot 本地实时物价；
 *   - 计算连通分量区块聚类、BFS 最短步数路径、高价值藏身处与招募兵种匹配队列；
 *   - 管理透明置顶全屏异界 HUD（?mode=atlas-hud），支持动态点击穿透、贴合游戏窗口与离线演示预览；
 *   - 绑定全局热键（Alt+Shift+M 切换 HUD，Alt+Shift+[ / Alt+Shift+] 顺序跳转匹配点）。
 * author: wangjie
 */
import { app, BrowserWindow, globalShortcut, ipcMain, screen } from 'electron'
import { join } from 'path'
import { IPC } from '@shared/ipc'
import {
  buildAtlasMatches,
  buildDemoAtlasGraph,
  computeAtlasClusters,
  computeBfsTree,
  emptyAtlasGraph,
  indexAtlasCatalog,
  mergeAtlasGraph,
  normalizeAtlasNavConfig,
  reconstructBfsRoute,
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
import { loadSettings } from '../settings/service'
import { clearAtlasGraphCache, loadAtlasGraphCache, saveAtlasGraphCache } from './cache'
import { buildDivinePriceLookup } from './prices'
import { AtlasProbeClient } from './probe'

const EMPTY_CATALOG: AtlasNavCatalog = { troops: [], recruits: [], hideoutRewards: [] }

let hudWin: BrowserWindow | null = null
let probe: AtlasProbeClient | null = null
let catalog: AtlasNavCatalog = EMPTY_CATALOG
let catalogIdx: AtlasCatalogIndex = indexAtlasCatalog(EMPTY_CATALOG)

let graph: PersistedAtlasGraph = emptyAtlasGraph()
let graphDirty = false
let flushTimer: ReturnType<typeof setInterval> | null = null

let demoMode = false
let demoNodes: AtlasNodeRecord[] = []
let demoEdges: [string, string][] = []
let demoViewport: AtlasViewport | null = null

let attached = false
let atlasOpen = false
let probeStatus = ''
let probeError: string | null = null
let liveViewport: AtlasViewport | null = null
let lastGameRect: { x: number; y: number; w: number; h: number } | null = null

let jumpState: AtlasJumpState = 'idle'
let jumpMessage: string | null = null
let searchQuery = ''
let searchMode: AtlasSearchMode = 'all'
let activeMatchIndex = 0
let lastSnapshot: AtlasNavSnapshot | null = null
let broadcastTimer: ReturnType<typeof setTimeout> | null = null

function currentConfig(): { config: AtlasNavConfig; lang: 'cn' | 'tw' | 'en' } {
  const s = loadSettings()
  const shotLang = process.env['POT_SHOT'] ? process.env['POT_SHOT_LANG'] : undefined
  const lang = shotLang === 'cn' || shotLang === 'tw' || shotLang === 'en' ? shotLang : s.displayLang
  return {
    config: normalizeAtlasNavConfig(s.atlasNav),
    lang
  }
}

function ensureDemoData(): void {
  if (demoNodes.length > 0) return
  const demo = buildDemoAtlasGraph(catalog)
  demoNodes = demo.nodes
  demoEdges = demo.edges
  demoViewport = demo.viewport
}

/** 演示模式下平滑移动虚拟视口并重新计算节点屏幕投影，便于离线体验点击小地图与顺序跳转。 */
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
  const { config, lang } = currentConfig()
  const useDemo = demoMode
  if (useDemo) ensureDemoData()

  const nodes = useDemo ? demoNodes : Object.values(graph.nodes)
  const edges = useDemo ? demoEdges : graph.edges
  const viewport = useDemo ? demoViewport : liveViewport
  const prices = buildDivinePriceLookup(useDemo)

  const { clusters, clusterByNode } = computeAtlasClusters(nodes, edges, lang)
  const bfsTree = computeBfsTree(nodes, edges)
  const { highValueHideouts, starredRecruits, searchMatches } = buildAtlasMatches({
    nodes,
    clusters,
    clusterByNode,
    bfsTree,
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
  const activeTarget = searchMatches[activeMatchIndex]
  const activeRoute = activeTarget ? reconstructBfsRoute(bfsTree, activeTarget.nodeKey) : []

  const snap: AtlasNavSnapshot = {
    hudOpen: !!(hudWin && !hudWin.isDestroyed()),
    probeRunning: !!probe?.running,
    attached: useDemo ? true : attached,
    atlasOpen: useDemo ? true : atlasOpen,
    demoMode: useDemo,
    probeStatus: useDemo ? '离线仿真 5 区块预览模式' : probeStatus,
    probeError: useDemo ? null : probeError,
    jumpState,
    jumpMessage,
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

function syncHudBounds(): void {
  if (!hudWin || hudWin.isDestroyed()) return
  if (demoMode || !lastGameRect) return
  try {
    const dip = screen.screenToDipRect(hudWin, {
      x: lastGameRect.x,
      y: lastGameRect.y,
      width: lastGameRect.w,
      height: lastGameRect.h
    })
    if (dip.width >= 640 && dip.height >= 480) {
      const cur = hudWin.getBounds()
      if (
        Math.abs(cur.x - dip.x) > 2 ||
        Math.abs(cur.y - dip.y) > 2 ||
        Math.abs(cur.width - dip.width) > 2 ||
        Math.abs(cur.height - dip.height) > 2
      ) {
        hudWin.setBounds(dip)
      }
    }
  } catch {
    /* 忽略显示器切换瞬态异常 */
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
        attached = ev.attached
        atlasOpen = ev.atlasOpen
        probeStatus = ev.message
        if (ev.gameRect) {
          lastGameRect = ev.gameRect
          syncHudBounds()
        }
        if (ev.attached) probeError = null
        scheduleBroadcast(60)
      },
      onFrame(ev) {
        atlasOpen = ev.atlasOpen
        liveViewport = ev.viewport
        if (ev.viewport?.gameRect) {
          lastGameRect = ev.viewport.gameRect
          syncHudBounds()
        }
        if (ev.nodes.length > 0) {
          const merged = mergeAtlasGraph(graph, ev.nodes, ev.edges)
          graph = merged.graph
          if (merged.changed) graphDirty = true
        }
        scheduleBroadcast(60)
      },
      onJump(ev) {
        jumpState = ev.state
        jumpMessage = ev.message
        broadcastNow()
      },
      onExit(err) {
        attached = false
        atlasOpen = false
        probeError = err
        probeStatus = err ?? '探针已停止'
        broadcastNow()
      }
    })
  }
  return probe
}

/** 按当前设置启用或停用独立只读探针 Sidecar。 */
export function reconfigureAtlasNav(): void {
  const { config } = currentConfig()
  if (config.probeEnabled) {
    const client = ensureProbeClient()
    const res = client.start(config.jumpMode === 'camera-write')
    if (!res.ok) {
      probeError = res.error ?? '探针启动失败'
      probeStatus = probeError
    } else {
      probeError = null
    }
  } else if (probe?.running) {
    probe.stop()
    attached = false
    atlasOpen = false
    probeStatus = '实时探针未开启'
    probeError = null
  }
  if (hudWin && !hudWin.isDestroyed()) {
    hudWin.setOpacity(config.hudOpacity)
  }
  scheduleBroadcast(20)
}

function createAtlasHudWindow(shotPath?: string): BrowserWindow {
  const { config, lang } = currentConfig()
  const primary = screen.getPrimaryDisplay().workArea
  let bounds = {
    x: primary.x + Math.round((primary.width - 1280) / 2),
    y: primary.y + Math.round((primary.height - 780) / 2),
    width: Math.min(1360, primary.width - 40),
    height: Math.min(820, primary.height - 40)
  }
  if (shotPath) {
    bounds = { x: 0, y: 0, width: 1440, height: 900 }
  } else if (!demoMode && lastGameRect) {
    try {
      const dip = screen.screenToDipRect(null, {
        x: lastGameRect.x,
        y: lastGameRect.y,
        width: lastGameRect.w,
        height: lastGameRect.h
      })
      if (dip.width >= 640 && dip.height >= 480) bounds = dip
    } catch {
      /* fallback centered */
    }
  }

  const win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    show: false,
    frame: false,
    transparent: !shotPath,
    backgroundColor: shotPath ? '#080A0F' : undefined,
    alwaysOnTop: !shotPath,
    skipTaskbar: !shotPath,
    hasShadow: false,
    resizable: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: shotPath ? false : true
    }
  })

  if (!shotPath) {
    win.setAlwaysOnTop(true, 'screen-saver')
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
    win.once('ready-to-show', () => {
      win.setOpacity(config.hudOpacity)
      // 真实游戏叠加态默认穿透空白画布，鼠标进入 HUD 交互卡片时由渲染层动态关闭穿透
      if (!demoMode && attached) {
        win.setIgnoreMouseEvents(true, { forward: true })
      } else {
        win.setIgnoreMouseEvents(false)
      }
      win.showInactive()
    })
  }

  win.on('closed', () => {
    hudWin = null
    broadcastNow()
  })

  const shotLang = process.env['POT_SHOT_LANG'] || lang
  const query = `?mode=atlas-hud&lang=${shotLang}${shotPath ? '&shot=1' : ''}`
  if (process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'] + query)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'), { search: query })
  }
  return win
}

/** 打开异界导航全屏 HUD（shotPath 存在时用于 POT_SHOT_ATLAS_HUD=1 离屏截图）。 */
export function openAtlasHud(shotPath?: string): AtlasNavSnapshot {
  if (shotPath) {
    demoMode = true
    searchQuery = process.env['POT_SHOT_QUERY'] ?? '咒逐者长斧手'
    searchMode = 'all'
    activeMatchIndex = 0
  } else if (!attached && Object.keys(graph.nodes).length === 0) {
    // 尚未附着游戏且无历史缓存时自动开启演示数据，方便开窗即直观体验
    demoMode = true
  }
  if (hudWin && !hudWin.isDestroyed()) {
    if (!shotPath) hudWin.showInactive()
  } else {
    hudWin = createAtlasHudWindow(shotPath)
  }
  return broadcastNow()
}

export function closeAtlasHud(): AtlasNavSnapshot {
  if (hudWin && !hudWin.isDestroyed()) hudWin.close()
  hudWin = null
  return broadcastNow()
}

export function toggleAtlasHud(): AtlasNavSnapshot {
  return hudWin && !hudWin.isDestroyed() ? closeAtlasHud() : openAtlasHud()
}

function executeJumpRequest(req: AtlasJumpRequest): AtlasNavSnapshot {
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
  const grid = req.nodeKey ? req.nodeKey.split(',').map(Number) : null
  const gridPt = grid && grid.length === 2 && grid.every(Number.isFinite) ? { x: grid[0], y: grid[1] } : undefined
  jumpState = 'flying'
  jumpMessage = req.label ? `正在前往 ${req.label}…` : '正在跨区块跳转…'
  probe.sendJump(config.jumpMode, req.worldX, req.worldY, gridPt)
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
        scheduleBroadcast(20)
      }
    })
    .catch(() => {})

  flushTimer = setInterval(flushGraphIfDirty, 10_000)
  flushTimer.unref()

  reconfigureAtlasNav()

  try {
    globalShortcut.register('Alt+Shift+M', () => {
      toggleAtlasHud()
    })
    globalShortcut.register('Alt+Shift+[', () => {
      if (hudWin && !hudWin.isDestroyed()) stepMatchAndMaybeJump(-1, true)
    })
    globalShortcut.register('Alt+Shift+]', () => {
      if (hudWin && !hudWin.isDestroyed()) stepMatchAndMaybeJump(1, true)
    })
  } catch {
    /* 忽略受限环境热键占用 */
  }

  ipcMain.handle(IPC.atlasNavStatus, (): AtlasNavSnapshot => buildSnapshot())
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

  ipcMain.handle(IPC.atlasNavStepMatch, (_e, delta: 1 | -1, autoJump = true): AtlasNavSnapshot => {
    return stepMatchAndMaybeJump(delta === -1 ? -1 : 1, autoJump)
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
      if (hudWin && !hudWin.isDestroyed()) hudWin.setIgnoreMouseEvents(false)
    } else if (hudWin && !hudWin.isDestroyed() && attached) {
      hudWin.setIgnoreMouseEvents(true, { forward: true })
    }
    jumpState = 'idle'
    jumpMessage = null
    return broadcastNow()
  })

  ipcMain.on(IPC.atlasNavSetInteractive, (_e, interactive: boolean) => {
    if (!hudWin || hudWin.isDestroyed()) return
    // 离线演示模式保持全窗可交互（可直接点画布和拖拽）；实时游戏叠加态按悬停切穿透
    if (demoMode || !attached) {
      hudWin.setIgnoreMouseEvents(false)
      return
    }
    if (interactive) hudWin.setIgnoreMouseEvents(false)
    else hudWin.setIgnoreMouseEvents(true, { forward: true })
  })
}

export function disposeAtlasNav(): void {
  if (flushTimer) {
    clearInterval(flushTimer)
    flushTimer = null
  }
  flushGraphIfDirty()
  probe?.stop()
  probe = null
  if (hudWin && !hudWin.isDestroyed()) hudWin.destroy()
  hudWin = null
}
