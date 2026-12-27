/**
 * 异界导航主进程编排中心：
 *   - 汇总持久化图缓存 + 独立只读内存探针 + game.db 三语兵种/藏身处词典 + Pot 本地实时物价；
 *   - 计算连通分量区块聚类、BFS 最短步数路径、高价值藏身处与招募兵种匹配队列；
 *   - 管理贴合 PoE2 游戏窗口的透明置顶 HUD（?mode=atlas-hud）：
 *       * 仅在 PoE2 异界界面打开且处于前台时自动浮现，关闭异界或切窗自动隐藏，绝不遮挡刷图与其他应用；
 *       * 开启 HUD 自动拉起只读探针，绝不自动切换假演示数据（演示仅用于 POT_SHOT 截图）；
 *       * Windows 边框高度 -1 DIP 规避 DWM 全屏透明黑屏，跨区拖拽跳转期间强制开启鼠标穿透。
 *   - 绑定全局热键（Alt+Shift+M 切换 HUD，Alt+Shift+V 切换大地图，Alt+Shift+[ / Alt+Shift+] 顺序选择目标）。
 * author: wangjie
 */
import { app, BrowserWindow, globalShortcut, ipcMain, net, screen } from 'electron'
import { appendFile } from 'fs'
import { join } from 'path'
import { IPC, type AtlasHudRegion } from '@shared/ipc'
import {
  buildAtlasMatches,
  buildDemoAtlasGraph,
  computeAtlasClusters,
  emptyAtlasGraph,
  indexAtlasCatalog,
  mergeAtlasGraph,
  normalizeAtlasNavConfig,
  resolveAtlasOrigin,
  type AtlasCatalogIndex,
  type AtlasJumpMode,
  type AtlasJumpRequest,
  type AtlasJumpState,
  type AtlasNavCatalog,
  type AtlasNavConfig,
  type AtlasNavSnapshot,
  type AtlasNodeRecord,
  type AtlasViewport,
  type PersistedAtlasGraph
} from '@shared/atlas-nav'
import { keywordAreas, type AtlasMap } from '@shared/atlas-marks'
import { ensureGameData } from '../gamedata'
import { loadSettings, saveSettings } from '../settings/service'
import { clearAtlasGraphCache, loadAtlasGraphCache, saveAtlasGraphCache } from './cache'
import { buildDivinePriceLookup } from './prices'
import { AtlasProbeClient } from './probe'
import { AtlasVisibility } from './visibility'
import { AtlasHudInput } from './hud-input'
import { CastleService } from './castles'

const EMPTY_CATALOG: AtlasNavCatalog = { troops: [], recruits: [], hideoutRewards: [] }

let hudWin: BrowserWindow | null = null
let hudInput: AtlasHudInput | null = null
let hudEnabled = false
let hudReady = false
let hideDebounceTimer: ReturnType<typeof setTimeout> | null = null
let probe: AtlasProbeClient | null = null
let maps: AtlasMap[] = []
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
let hudFocused = false
let probeStatus = ''
let probeError: string | null = null
let liveViewport: AtlasViewport | null = null
let lastGameRect: { x: number; y: number; w: number; h: number } | null = null
let lastAppliedOverlayBounds: { x: number; y: number; width: number; height: number } | null = null

let jumpState: AtlasJumpState = 'idle'
let jumpMessage: string | null = null
let jumpMode: AtlasJumpMode | null = null

// 仅本地诊断使用，最多记录启动后 15 分钟内的浮窗交互，不记录其他窗口输入。
const traceUntil = process.env.POT_HUD_TRACE === '1' ? Date.now() + 900_000 : 0
function traceHud(event: string): void {
  if (Date.now() >= traceUntil) return
  appendFile(join(app.getPath('temp'), `pot-atlas-mouse-${process.pid}.log`),
    `${Date.now()} game=${gameFocused} hud=${hudFocused} ${event}\n`, () => {})
}

function setJumpState(state: AtlasJumpState, message: string, mode = jumpMode): void {
  if (Date.now() < traceUntil && gameFocused && hudWin?.isVisible()) {
    const { x, y } = screen.getCursorScreenPoint()
    traceHud(`jump ${state} cursor=${x},${y}${state === 'arrived' || state === 'error' ? ' ' + message : ''}`)
  }
  jumpState = state
  jumpMessage = message
  const moving = state === 'flying' || state === 'centering'
  jumpMode = moving ? mode : null
  visibility.jumping(moving)
  hudInput?.setJump(jumpMode)
  // 跨区时只通知按钮状态，避免每个中间步骤都重算、复制整张探索图。
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send(IPC.atlasNavJumpProgress, { jumpState, jumpMessage })
  }
}

let dragUntil = 0
let broadcastTimer: ReturnType<typeof setTimeout> | null = null
function currentConfig(): { config: AtlasNavConfig; lang: 'cn' | 'tw' | 'en'; league: string; keywords: string[] } {
  const s = loadSettings()
  const shotLang = process.env['POT_SHOT'] ? process.env['POT_SHOT_LANG'] : undefined
  const lang = shotLang === 'cn' || shotLang === 'tw' || shotLang === 'en' ? shotLang : s.displayLang
  return {
    config: normalizeAtlasNavConfig(s.atlasNav),
    keywords: s.atlasMarks?.mapKeywords ?? [],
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
  const { config, lang, league, keywords } = currentConfig()
  const useDemo = demoMode
  if (useDemo) ensureDemoData()

  const nodes = useDemo ? demoNodes : Object.values(graph.nodes)
  const edges = useDemo ? demoEdges : graph.edges
  const viewport = useDemo ? demoViewport : liveViewport
  const prices = buildDivinePriceLookup(useDemo)

  const { clusters, clusterByNode } = computeAtlasClusters(nodes, edges, lang)
  // 不自动计算与绘制路径（尊重用户设置并大幅降低大图 CPU 占用）
  const emptyBfs = new Map<string, string>()
  const matches = buildAtlasMatches({
    keywordAreas: keywordAreas(maps, keywords),
    nodes,
    clusters,
    clusterByNode,
    bfsTree: emptyBfs,
    catalogIndex: catalogIdx,
    prices,
    config,
    lang
  })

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
    origin,
    viewport,
    nodes,
    edges,
    clusters,
    ...matches,
    config,
    lang
  }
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
    // 拖动时先处理位置，松手后再复制整张探索图。
    if (Date.now() < dragUntil) return scheduleBroadcast(80)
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
    if (!hudWin.isVisible()) hudWin.showInactive()
    return
  }

  // 真实游戏叠加模式：仅当 PoE2 异界打开且游戏或本悬浮层处于前台时浮现，其余时刻完全隐藏
  const focusedNow = gameFocused || hudFocused
  if (!attached || !visibility.open) {
    if (hideDebounceTimer) {
      clearTimeout(hideDebounceTimer)
      hideDebounceTimer = null
    }
    if (hudWin.isVisible()) hudWin.hide()
    return
  }
  if (!focusedNow) {
    // 系统切换前台窗口时给 300ms 缓冲，避免瞬间闪烁隐藏
    if (!hideDebounceTimer && hudWin.isVisible()) {
      hideDebounceTimer = setTimeout(() => {
        hideDebounceTimer = null
        if (!hudWin || hudWin.isDestroyed() || demoMode) return
        if (!gameFocused && !hudFocused && hudWin.isVisible()) {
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
      if (prev && prev.width === targetBounds.width && prev.height === targetBounds.height) hudInput?.refresh()
    }
  }

  if (!hudWin.isVisible()) {
    hudWin.setAlwaysOnTop(true, 'screen-saver', 1)
    hudWin.showInactive()
  } else if (focusJustGained) {
    // 切回全屏/无边框 PoE2 时重申置顶层级，防止游戏窗口抢占 Z 序压住透明悬浮层
    hudWin.setAlwaysOnTop(true, 'screen-saver', 1)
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
      onHudPointer(raw, phase) {
        if (!hudEnabled || !attached || !visibility.open || !hudInput || !hudWin || hudWin.isDestroyed()) return
        if (!gameFocused) {
          if (phase === 'end') hudWin.webContents.send(IPC.atlasNavHudDrag, null)
          return
        }
        const click = hudInput.toHudInput(raw, !!phase)
        if (phase) {
          if (phase !== 'move') traceHud(`win32 drag ${phase} panel=${!!click}`)
          // 松开时可能已经切屏或完成了重新布局，仍要通知渲染层释放拖动。
          if (click || phase === 'end') {
            dragUntil = phase === 'end' ? 0 : Date.now() + 180
            hudWin.webContents.send(IPC.atlasNavHudDrag, click ? { ...click, phase } : null)
          }
          return
        }
        traceHud(`win32 down=${raw.down} up=${raw.up} dpi=${raw.dpi} panel=${!!click}`)
        if (click) hudWin.webContents.send(IPC.atlasNavHudClick, click)
      },
      onStatus(ev) {
        const wasFocused = gameFocused
        attached = ev.attached
        if (jumpMode && (!attached || !ev.gameRect)) setJumpState('error', ev.message)
        visibility.update(attached, ev.atlasOpen)
        gameFocused = ev.gameFocused
        hudFocused = ev.hudFocused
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
        if (!jumpMode) return
        setJumpState(ev.state, ev.message)
      },
      onExit(err) {
        attached = false
        visibility.update(false, false)
        if (jumpMode) setJumpState('error', err ?? '探针进程已停止')
        if (retries < 3) reconnectTimer = setTimeout(reconfigureAtlasNav, 1000 * 2 ** retries++)
        gameFocused = false
        hudFocused = false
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
  if (process.env['POT_SHOT'] || process.platform !== 'win32') return
  const { config } = currentConfig()
  if (!config.probeEnabled && hudEnabled && !demoMode) closeAtlasHud()
  const wantProbe = config.probeEnabled
  if (wantProbe) {
    const client = ensureProbeClient()
    const res = client.start(config.jumpMode === 'camera-write')
    if (!res.ok) {
      probeError = res.error ?? '探针启动失败'
      probeStatus = probeError
    } else {
      probeError = null
    }
  } else {
    retries = 0
    probe?.stop()
    if (jumpMode) setJumpState('aborted', '探针已停止')
    attached = false
    visibility.update(false, false)
    gameFocused = false
    hudFocused = false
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
    focusable: false,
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
    const input = new AtlasHudInput(win)
    if (traceUntil) {
      win.webContents.on('console-message', (_e, _level, msg) => {
        if (msg.startsWith('[atlas-input] ')) traceHud(msg.slice(14, 175))
      })
    }
    hudInput = input
    input.setJump(jumpMode)
    const refresh = (): void => input.refresh()
    win.on('show', () => {
      probe?.setHudHandle(win.getNativeWindowHandle())
      input.shown()
      traceHud('show')
    })
    const clearHandle = (): void => {
      if (hudInput !== input) return
      traceHud('hide')
      if (!win.isDestroyed()) win.webContents.send(IPC.atlasNavHudDrag, null)
      hudFocused = false
      probe?.setHudHandle(null)
    }
    win.on('hide', clearHandle)
    win.on('resize', refresh)
    screen.on('display-metrics-changed', refresh)
    win.once('closed', () => {
      screen.off('display-metrics-changed', refresh)
      clearHandle()
      if (hudInput === input) hudInput = null
    })
    // 仅在浮窗可见时占用组合键，Esc 始终由游戏处理。
    const registered: string[] = []
    const bind = (key: string, run: () => void): void => {
      const accelerator = 'Alt+Shift+' + key
      if (globalShortcut.register(accelerator, () => {
        if (gameFocused && !win.isDestroyed() && win.isVisible()) run()
      })) registered.push(accelerator)
    }
    const release = (): void => {
      for (const key of registered.splice(0)) globalShortcut.unregister(key)
    }
    win.on('show', () => {
      if (registered.length) return
      let lastZoom = 0
      bind('V', () => {
        const now = Date.now()
        if (now - lastZoom > 400) win.webContents.send(IPC.atlasNavZoom)
        lastZoom = now
      })
      bind('[', () => win.webContents.send(IPC.atlasNavStep, -1))
      bind(']', () => win.webContents.send(IPC.atlasNavStep, 1))
    })
    win.on('hide', release)
    win.on('closed', release)
    const markHudReady = (): void => {
      if (hudWin !== win || hudReady || win.isDestroyed()) return
      hudReady = true
      syncHudWindowState(true)
    }
    win.once('ready-to-show', markHudReady)
    win.webContents.once('did-finish-load', markHudReady)
  }

  win.on('closed', () => {
    if (hudWin !== win) return
    hudWin = null
    hudEnabled = false
    hudReady = false
    lastAppliedOverlayBounds = null
    broadcastNow()
  })

  const shotLang = process.env['POT_SHOT_LANG'] || lang
  const query = `?mode=atlas-hud&lang=${shotLang}${shotPath ? '&shot=1' + (process.env['POT_SHOT_ARGS'] ?? '') : ''}${traceUntil ? '&inputTrace=' + traceUntil : ''}`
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
  } else {
    // 真实开启 HUD 时自动打开并持久化只读探针，避免用户误踩未连接状态
    const cur = loadSettings()
    const nav = normalizeAtlasNavConfig(cur.atlasNav)
    if (!cur.atlasNav?.restoreHud || !cur.atlasNav.probeEnabled) {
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
  hudReady = false
  return broadcastNow()
}

export function toggleAtlasHud(): AtlasNavSnapshot {
  return hudEnabled && hudWin && !hudWin.isDestroyed() ? closeAtlasHud() : openAtlasHud()
}

function executeJumpRequest(req: AtlasJumpRequest): void {
  // 主窗和 HUD 可能在收到下一帧前先后发送点击。
  if (jumpMode) return
  const { config } = currentConfig()
  if (demoMode) {
    moveDemoViewport(req.worldX, req.worldY)
    setJumpState('arrived', req.label ? `已定位：${req.label}` : '已抵达目标区块')
    broadcastNow()
    return
  }
  if (!probe?.running || !attached || !visibility.open) {
    setJumpState('error', '未附着 Path of Exile 2 客户端，无法执行跳转')
    return
  }
  const parsedKey = req.nodeKey ? req.nodeKey.split(',').map(Number) : null
  const gridPt =
    typeof req.gridX === 'number' && typeof req.gridY === 'number' && Number.isFinite(req.gridX) && Number.isFinite(req.gridY)
      ? { x: Math.round(req.gridX), y: Math.round(req.gridY) }
      : parsedKey && parsedKey.length === 2 && parsedKey.every(Number.isFinite)
        ? { x: parsedKey[0], y: parsedKey[1] }
        : undefined
  setJumpState('flying', req.label ? `正在前往 ${req.label}…` : '正在跨区块跳转…', config.jumpMode)
  const known = gridPt && graph.nodes[gridPt.x + ',' + gridPt.y]
  probe.sendJump(config.jumpMode, req.worldX, req.worldY, gridPt, !!known && !known.loaded)
}

/** 初始化目录、缓存、IPC 通道与全局热键。 */
export function registerAtlasNavIpc(): void {
  graph = loadAtlasGraphCache(app.getPath('userData'))
  void ensureGameData()
    .then((gd) => {
      maps = gd.atlasMarks.maps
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

  // 每 2 秒将增量更新的探索地图落盘保存，下次打开直接复用
  flushTimer = setInterval(flushGraphIfDirty, 2_000)
  flushTimer.unref()

  if (process.platform === 'win32' && !process.env['POT_SHOT'] && currentConfig().config.restoreHud) openAtlasHud()
  else reconfigureAtlasNav()

  try {
    let lastToggle = 0
    globalShortcut.register('Alt+Shift+M', () => {
      const now = Date.now()
      const repeated = now - lastToggle < 600
      lastToggle = now
      if (!repeated) toggleAtlasHud()
    })
  } catch {
    /* 忽略受限环境热键占用 */
  }

  ipcMain.handle(IPC.atlasNavStatus, (): AtlasNavSnapshot => buildSnapshot())
  ipcMain.handle(IPC.atlasNavSyncCastles, () => demoMode ? undefined : currentCastles(currentConfig().league).sync())
  ipcMain.handle(IPC.atlasNavOpenHud, (): AtlasNavSnapshot => openAtlasHud())
  ipcMain.handle(IPC.atlasNavCloseHud, (): AtlasNavSnapshot => closeAtlasHud())
  ipcMain.handle(IPC.atlasNavToggleHud, (): AtlasNavSnapshot => toggleAtlasHud())


  ipcMain.handle(IPC.atlasNavJump, (_e, req: AtlasJumpRequest) => executeJumpRequest(req))
  ipcMain.handle(IPC.atlasNavAbortJump, () => {
    // 等探针确认鼠标已经释放，防止上一次跳转的结束消息覆盖下一次跳转。
    if (jumpMode) probe?.abortJump()
  })

  ipcMain.handle(IPC.atlasNavClearCache, (): AtlasNavSnapshot => {
    graph = clearAtlasGraphCache(app.getPath('userData'))
    graphDirty = false
    return broadcastNow()
  })

  ipcMain.on(IPC.atlasNavSetRegions, (event, regions: AtlasHudRegion[]) => {
    if (!hudWin || hudWin.isDestroyed() || event.sender !== hudWin.webContents || !Array.isArray(regions)) return
    hudInput?.setRegions(regions)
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
