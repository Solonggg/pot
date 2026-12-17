/**
 * 图内开荒导航置顶半透明 HUD 窗口管理器（零读内存）：
 *   - 结合 ClientLogWatcher 监听 <gamePath>/logs/Client.txt 进图日志，自动匹配 1–6 章地形翻转规律与永久奖励；
 *   - 支持全局热键：Alt+Shift+N 显隐 HUD，Alt+Shift+L 切换鼠标穿透；
 *   - 加载同一 renderer 入口 `?mode=hud`（跳过 gameData 初始化，轻量秒启）；
 *   - 同步向主窗口与 HUD 广播 NavHudState。
 *
 * author: wangjie
 */
import { app, BrowserWindow, dialog, globalShortcut, ipcMain } from 'electron'
import { join } from 'path'
import { IPC, type NavHudState, type NavHudUpdate } from '@shared/ipc'
import { matchCampaignZone } from '@shared/campaign-nav'
import { loadSettings, saveSettings } from '../settings/service'
import { ClientLogWatcher, resolveClientLogPath } from './client-log'
import {
  clearMinimapOverlay,
  disposeMinimapOverlay,
  getMinimapOverlayState,
  scanMinimapOverlay,
  toggleMinimapOverlay
} from './minimap-overlay'

let hudWin: BrowserWindow | null = null
let watcher: ClientLogWatcher | null = null

let state: NavHudState = {
  open: false,
  clickThrough: false,
  opacity: 0.92,
  logPath: '',
  logExists: false,
  detectedZone: null,
  areaId: 'G1_2', // 默认展示皆伐方便首次开窗即见样例，进图后自动覆盖
  lang: 'cn'
}

function clampOpacity(v: number | undefined): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 0.92
  return Math.max(0.5, Math.min(1, v))
}

function broadcastState(): void {
  const snap: NavHudState = { ...state }
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send(IPC.navState, snap)
  }
}

function applyWindowProps(): void {
  if (!hudWin || hudWin.isDestroyed()) return
  hudWin.setIgnoreMouseEvents(state.clickThrough, { forward: true })
  hudWin.setOpacity(state.opacity)
}

function ensureWatcher(): void {
  if (!watcher) {
    watcher = new ClientLogWatcher({
      onZone: (zoneName) => {
        state.detectedZone = zoneName
        const hit = matchCampaignZone(zoneName)
        if (hit) state.areaId = hit.guide.areaId
        // 切换新区域自动清除上一张图的 Tab 小地图叠加标注，避免错位残留
        clearMinimapOverlay()
        broadcastState()
      },
      onStatus: ({ logPath, exists }) => {
        state.logPath = logPath
        state.logExists = exists
        broadcastState()
      }
    })
  }
}

/** 按当前设置重新绑定 Client.txt 路径、语言与浮窗参数。 */
export function reconfigureNavHud(): void {
  const s = loadSettings()
  const hud = s.campaignHud ?? {}
  state.lang = s.displayLang
  state.clickThrough = !!hud.clickThrough
  state.opacity = clampOpacity(hud.opacity)
  const nextLog = resolveClientLogPath(s.gamePath, hud.logPathOverride)
  ensureWatcher()
  if (nextLog !== state.logPath) {
    state.logPath = nextLog
    watcher!.start(nextLog)
  }
  applyWindowProps()
  broadcastState()
}

function createHudWindow(shotPath?: string): BrowserWindow {
  const s = loadSettings()
  const bounds = s.campaignHud?.bounds
  const win = new BrowserWindow({
    width: 356,
    height: 410,
    minWidth: 280,
    minHeight: 160,
    x: bounds?.x,
    y: bounds?.y,
    show: false,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    resizable: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: shotPath ? false : true
    }
  })

  // 置于游戏全屏窗口化（Borderless Windowed）之上
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })

  if (shotPath) {
    win.webContents.once('did-finish-load', async () => {
      const wait = Number(process.env['POT_SHOT_WAIT']) || 1200
      await new Promise((r) => setTimeout(r, wait))
      const img = await win.webContents.capturePage()
      const { writeFileSync } = await import('fs')
      writeFileSync(shotPath, img.toPNG())
      console.log(`[shot] ${shotPath}`)
      app.quit()
    })
  } else {
    win.once('ready-to-show', () => {
      applyWindowProps()
      win.showInactive()
    })
  }

  let moveTimer: ReturnType<typeof setTimeout> | null = null
  win.on('moved', () => {
    if (moveTimer) clearTimeout(moveTimer)
    moveTimer = setTimeout(() => {
      if (win.isDestroyed()) return
      const [x, y] = win.getPosition()
      const cur = loadSettings()
      saveSettings({ ...cur, campaignHud: { ...(cur.campaignHud ?? {}), bounds: { x, y } } })
    }, 300)
  })

  win.on('closed', () => {
    if (moveTimer) clearTimeout(moveTimer)
    hudWin = null
    state.open = false
    broadcastState()
  })

  const shotArea = process.env['POT_SHOT_AREA']
  const query = `?mode=hud&lang=${s.displayLang}${shotArea ? `&area=${encodeURIComponent(shotArea)}` : ''}`
  if (process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'] + query)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'), { search: query })
  }
  return win
}

/** 打开 HUD 浮窗（若已打开则置顶）。 */
export function openNavHud(shotPath?: string): NavHudState {
  reconfigureNavHud()
  if (shotPath && process.env['POT_SHOT_AREA']) {
    state.areaId = process.env['POT_SHOT_AREA']
  }
  if (hudWin && !hudWin.isDestroyed()) {
    if (!shotPath) hudWin.showInactive()
  } else {
    hudWin = createHudWindow(shotPath)
  }
  state.open = true
  broadcastState()
  return { ...state }
}

/** 关闭 HUD 浮窗与 Tab 小地图覆盖层。 */
export function closeNavHud(): NavHudState {
  clearMinimapOverlay()
  if (hudWin && !hudWin.isDestroyed()) hudWin.close()
  hudWin = null
  state.open = false
  broadcastState()
  return { ...state }
}

/** 切换 HUD 显隐。 */
export function toggleNavHud(): NavHudState {
  return state.open ? closeNavHud() : openNavHud()
}

/** 注册导航 HUD IPC 与全局快捷键。 */
export function registerNavIpc(): void {
  reconfigureNavHud()

  // 全局热键：游戏内一键切换 HUD 显隐 / 鼠标穿透锁定（系统被占时静默忽略，不抛异常）
  try {
    globalShortcut.register('Alt+Shift+N', () => {
      toggleNavHud()
    })
    globalShortcut.register('Alt+Shift+L', () => {
      const next = !state.clickThrough
      const cur = loadSettings()
      saveSettings({ ...cur, campaignHud: { ...(cur.campaignHud ?? {}), clickThrough: next } })
      state.clickThrough = next
      applyWindowProps()
      broadcastState()
    })
    globalShortcut.register('Alt+Shift+M', () => {
      void toggleMinimapOverlay(state.areaId, state.detectedZone, state.lang)
    })
  } catch {
    /* 忽略受限环境快捷键注册失败 */
  }

  ipcMain.handle(IPC.navStatus, (): NavHudState => ({ ...state }))
  ipcMain.handle(IPC.navOpen, (): NavHudState => openNavHud())
  ipcMain.handle(IPC.navClose, (): NavHudState => closeNavHud())
  ipcMain.handle(IPC.navToggle, (): NavHudState => toggleNavHud())
  ipcMain.handle(IPC.navOverlayStatus, () => getMinimapOverlayState())
  ipcMain.handle(IPC.navOverlayScan, (_e, overrideAreaId?: string | null) =>
    scanMinimapOverlay(overrideAreaId ?? state.areaId, state.detectedZone, state.lang)
  )
  ipcMain.handle(IPC.navOverlayClear, () => clearMinimapOverlay())

  ipcMain.handle(IPC.navSetOptions, (_e, patch: NavHudUpdate): NavHudState => {
    const cur = loadSettings()
    const nextHud = { ...(cur.campaignHud ?? {}) }
    if (patch.clickThrough !== undefined) {
      state.clickThrough = !!patch.clickThrough
      nextHud.clickThrough = state.clickThrough
    }
    if (patch.opacity !== undefined) {
      state.opacity = clampOpacity(patch.opacity)
      nextHud.opacity = state.opacity
    }
    if (patch.logPathOverride !== undefined) {
      nextHud.logPathOverride = patch.logPathOverride.trim() || undefined
    }
    if (patch.areaId !== undefined) {
      state.areaId = patch.areaId
    }
    saveSettings({ ...cur, campaignHud: nextHud })
    const nextLog = resolveClientLogPath(cur.gamePath, nextHud.logPathOverride)
    if (nextLog !== state.logPath) {
      state.logPath = nextLog
      ensureWatcher()
      watcher!.start(nextLog)
    }
    applyWindowProps()
    broadcastState()
    return { ...state }
  })

  ipcMain.handle(IPC.navBrowseLog, async (): Promise<string | null> => {
    const res = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [{ name: 'PoE2 Client Log', extensions: ['txt', 'log'] }]
    })
    if (res.canceled || res.filePaths.length === 0) return null
    const filePath = res.filePaths[0]
    const cur = loadSettings()
    saveSettings({ ...cur, campaignHud: { ...(cur.campaignHud ?? {}), logPathOverride: filePath } })
    state.logPath = filePath
    ensureWatcher()
    watcher!.start(filePath)
    broadcastState()
    return filePath
  })
}

/** 退出前释放监听器、快捷键与浮窗。 */
export function disposeNavHud(): void {
  try {
    globalShortcut.unregisterAll()
  } catch {
    /* ignore */
  }
  watcher?.stop()
  watcher = null
  disposeMinimapOverlay()
  if (hudWin && !hudWin.isDestroyed()) hudWin.destroy()
  hudWin = null
}
