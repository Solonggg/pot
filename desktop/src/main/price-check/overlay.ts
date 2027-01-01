/**
 * 查价器浮窗与动态全局热键管理器（?mode=price-check）：
 *   - 仅在 PoE2 游戏窗口或 Pot 查价浮窗处于前台时动态注册 `Ctrl+D` / `Ctrl+Alt+D`，切到浏览器/编辑器立即释放，零快捷键冲突；
 *   - 按下热键时：保存旧剪贴板 → 自动向游戏前台发送 `Ctrl+Alt+C`（高级词缀，失败自动回退 `Ctrl+C`）→ 还原旧剪贴板 → 在鼠标旁秒弹查价浮窗；
 *   - 预热复用同一透明置顶 BrowserWindow，重复查价响应 < 30ms；非锁定态失焦自动隐藏，支持图钉锁定与 Esc 关闭；
 *   - 支持 `POT_SHOT_PRICE_CHECK=1` 静默截图验收（预置 3 词缀苍白王谕样例）。
 * author: wangjie
 */
import { app, BrowserWindow, clipboard, globalShortcut, screen } from 'electron'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { IPC } from '@shared/ipc'
import {
  normalizePriceCheckConfig,
  type PriceCheckConfig,
  type PriceCheckOverlaySnapshot
} from '@shared/price-check'
import { loadSettings, saveSettings } from '../settings/service'
import { getCatalogStatus, getPriceCheckCatalog } from './catalog-store'
import { getLocalCurrencyRates } from './trade-client'
import { Win32PriceCheckBridge } from './win32-input'

const DEFAULT_WIDTH = 396
const DEFAULT_HEIGHT = 480
const CLIP_SENTINEL = '__POT_PC_CLIP_WAIT__'

/** `POT_SHOT_PRICE_CHECK=1` 视觉验收样例：真实 PoE2 1.0 Ctrl+Alt+C 3 亲和苍白王谕（含 `(...) — 無法變動的值` 与物价注入后缀） */
export const DEMO_PALE_SOVEREIGN_CLIPBOARD = [
  'Item Class: Jewels',
  'Rarity: Unique',
  '蒼白君主的號令 39D',
  '鑽石',
  '--------',
  '僅限: 1',
  '--------',
  '物品等級: 82',
  '--------',
  '{ Unique Modifier }',
  '賦予低階衝擊親和(...) — 無法變動的值',
  '{ Unique Modifier }',
  '賦予中階傳導親和(...) — 無法變動的值',
  '{ Unique Modifier }',
  '賦予高階突襲親和(...) — 無法變動的值',
  '--------',
  '她為了阻止甦醒衰敗所做的努力需要鮮血，',
  '而各國爭先恐後地響應她的號召。'
].join('\n')

let overlayWin: BrowserWindow | null = null
let winReady = false
let pinned = false
let rawText: string | null = null
let scannedAt: string | null = null
let scanSeq = 0
let scanError: string | null = null
let busyTrigger = false

let registeredHotkey: string | null = null
let registeredPinHotkey: string | null = null
let fgTimer: ReturnType<typeof setInterval> | null = null
let lastFgIsGame = false

const win32Bridge = new Win32PriceCheckBridge()

function currentConfig(): PriceCheckConfig {
  return normalizePriceCheckConfig(loadSettings().priceCheck)
}

export function buildOverlaySnapshot(): PriceCheckOverlaySnapshot {
  const s = loadSettings()
  const config = normalizePriceCheckConfig(s.priceCheck)
  const league = s.defaultLeague?.trim() || 'Conquerors of Wraeclast'
  const rates = getLocalCurrencyRates(league)
  const shotLang = process.env['POT_SHOT'] ? process.env['POT_SHOT_LANG'] : undefined
  const lang = shotLang === 'cn' || shotLang === 'tw' || shotLang === 'en' ? shotLang : s.displayLang
  return {
    open: !!overlayWin && !overlayWin.isDestroyed() && overlayWin.isVisible(),
    pinned,
    lang,
    league,
    divinePriceEx: rates.divinePriceEx,
    chaosPriceEx: rates.chaosPriceEx,
    config,
    hotkeyActive: !!registeredHotkey,
    catalogStatus: getCatalogStatus(),
    rawText,
    scannedAt,
    scanSeq,
    scanError
  }
}

export function broadcastOverlayState(): void {
  const snap = buildOverlaySnapshot()
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send(IPC.priceCheckOverlayState, snap)
  }
}

function positionNearCursor(win: BrowserWindow, width: number, height: number): void {
  const cursor = screen.getCursorScreenPoint()
  const wa = screen.getDisplayNearestPoint(cursor).workArea
  // 优先弹在鼠标右侧 18px，空间不够自动翻到左侧，始终严格钳制在当前屏幕工作区内
  let x = cursor.x + 18
  if (x + width > wa.x + wa.width - 8) {
    x = cursor.x - width - 18
  }
  x = Math.max(wa.x + 8, Math.min(wa.x + wa.width - width - 8, x))

  let y = cursor.y - Math.round(height * 0.22)
  y = Math.max(wa.y + 8, Math.min(wa.y + wa.height - height - 8, y))
  win.setBounds({ x: Math.round(x), y: Math.round(y), width, height }, false)
}

function ensureOverlayWindow(shotPath?: string): BrowserWindow {
  if (overlayWin && !overlayWin.isDestroyed()) return overlayWin

  const cfg = currentConfig()
  const width = cfg.size?.width ?? DEFAULT_WIDTH
  const height = cfg.size?.height ?? DEFAULT_HEIGHT

  const win = new BrowserWindow({
    width,
    height,
    minWidth: 360,
    minHeight: 240,
    maxWidth: 640,
    maxHeight: 880,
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
      backgroundThrottling: false
    }
  })

  win.setAlwaysOnTop(true, 'screen-saver')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })

  let resizeTimer: ReturnType<typeof setTimeout> | null = null
  win.on('resized', () => {
    if (resizeTimer) clearTimeout(resizeTimer)
    resizeTimer = setTimeout(() => {
      if (win.isDestroyed()) return
      const b = win.getBounds()
      const s = loadSettings()
      const nextCfg = normalizePriceCheckConfig(s.priceCheck)
      saveSettings({ ...s, priceCheck: { ...nextCfg, size: { width: b.width, height: b.height } } })
    }, 300)
  })

  win.on('blur', () => {
    if (shotPath) return
    const c = currentConfig()
    if (!pinned && c.autoHideOnBlur && !win.isDestroyed() && win.isVisible()) {
      win.hide()
      broadcastOverlayState()
    }
  })

  win.on('closed', () => {
    if (resizeTimer) clearTimeout(resizeTimer)
    overlayWin = null
    winReady = false
    broadcastOverlayState()
  })

  winReady = false
  if (shotPath) {
    win.webContents.once('did-finish-load', async () => {
      winReady = true
      broadcastOverlayState()
      const wait = Number(process.env['POT_SHOT_WAIT']) || 2200
      await new Promise((r) => setTimeout(r, wait))
      const img = await win.webContents.capturePage()
      writeFileSync(shotPath, img.toPNG())
      console.log(`[shot] ${shotPath}`)
      app.quit()
    })
  } else {
    win.once('ready-to-show', () => {
      winReady = true
      broadcastOverlayState()
    })
  }

  const query = '?mode=price-check'
  if (process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'] + query)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'), { search: query })
  }

  overlayWin = win
  return win
}

function showOverlayAtCursor(win: BrowserWindow): void {
  const cfg = currentConfig()
  const b = win.getBounds()
  const w = Math.max(360, b.width || cfg.size?.width || DEFAULT_WIDTH)
  const h = Math.max(240, b.height || cfg.size?.height || DEFAULT_HEIGHT)
  positionNearCursor(win, w, h)
  win.show()
  win.focus()
}

export function openPriceCheckOverlay(opts?: { rawText?: string; pinned?: boolean; shotPath?: string }): PriceCheckOverlaySnapshot {
  if (opts?.pinned !== undefined) pinned = opts.pinned
  if (opts?.rawText !== undefined) {
    rawText = opts.rawText
    scannedAt = new Date().toISOString()
    scanSeq++
    scanError = null
  } else if (opts?.shotPath && !rawText) {
    rawText = DEMO_PALE_SOVEREIGN_CLIPBOARD
    scannedAt = new Date().toISOString()
    scanSeq++
    scanError = null
  }

  const win = ensureOverlayWindow(opts?.shotPath)
  if (!opts?.shotPath) {
    if (winReady) {
      showOverlayAtCursor(win)
      broadcastOverlayState()
    } else {
      win.once('ready-to-show', () => {
        if (!win.isDestroyed()) {
          showOverlayAtCursor(win)
          broadcastOverlayState()
        }
      })
    }
  }
  return buildOverlaySnapshot()
}

export function closePriceCheckOverlay(): PriceCheckOverlaySnapshot {
  if (overlayWin && !overlayWin.isDestroyed() && overlayWin.isVisible()) {
    overlayWin.hide()
  }
  broadcastOverlayState()
  return buildOverlaySnapshot()
}

export function setPriceCheckPinned(nextPinned: boolean): PriceCheckOverlaySnapshot {
  pinned = !!nextPinned
  broadcastOverlayState()
  return buildOverlaySnapshot()
}

/** 读取当前系统剪贴板并更新查价态（可选同步弹出浮窗）。 */
export function scanClipboardDirect(opts?: { openOverlay?: boolean; pinned?: boolean }): PriceCheckOverlaySnapshot {
  const text = clipboard.readText() ?? ''
  rawText = text
  scannedAt = new Date().toISOString()
  scanSeq++
  scanError = text.trim() ? null : '剪贴板为空，请先在游戏内对物品按 Ctrl+C 或直接使用查价热键'
  if (opts?.openOverlay) {
    return openPriceCheckOverlay({ pinned: opts.pinned })
  }
  broadcastOverlayState()
  return buildOverlaySnapshot()
}

async function waitForClipboardChange(maxMs: number): Promise<string | null> {
  const deadline = Date.now() + maxMs
  while (Date.now() < deadline) {
    const cur = clipboard.readText() ?? ''
    if (cur && cur !== CLIP_SENTINEL) return cur
    await new Promise((r) => setTimeout(r, 20))
  }
  return null
}

/** 游戏前台热键回调：向 PoE2 自动发送 `Ctrl+Alt+C`（回退 `Ctrl+C`）→ 还原旧剪贴板 → 鼠标旁弹出浮窗。 */
async function handleHotkeyTriggered(pinMode: boolean): Promise<void> {
  if (busyTrigger) return
  busyTrigger = true
  try {
    const fg = await win32Bridge.getForeground()
    let captured: string | null = null

    if (fg.isGame) {
      const prevClip = clipboard.readText() ?? ''
      clipboard.writeText(CLIP_SENTINEL)
      // 稍等 35ms 让触发键释放稳定，再发 Ctrl+Alt+C 获取完整 T 阶与实滚区间
      await new Promise((r) => setTimeout(r, 35))
      await win32Bridge.sendCopyShortcut(true)
      captured = await waitForClipboardChange(190)

      // 部分场景或自定义按键下若 Ctrl+Alt+C 未触发，自动回退标准 Ctrl+C
      if (!captured) {
        await win32Bridge.sendCopyShortcut(false)
        captured = await waitForClipboardChange(160)
      }

      // 还原玩家原剪贴板内容（不破坏平时复制的密语或正则）
      if (prevClip !== CLIP_SENTINEL) {
        clipboard.writeText(prevClip)
      }
    } else {
      // Pot 前台或非 Windows 平台：直接读取当前剪贴板
      const direct = clipboard.readText() ?? ''
      if (direct.trim()) captured = direct
    }

    pinned = pinMode
    if (captured && captured.trim()) {
      rawText = captured
      scannedAt = new Date().toISOString()
      scanSeq++
      scanError = null
      openPriceCheckOverlay({ pinned: pinMode })
    } else {
      scanError = '未检测到物品，请将鼠标悬停在游戏内物品上再按查价快捷键'
      scannedAt = new Date().toISOString()
      scanSeq++
      openPriceCheckOverlay({ pinned: pinMode })
    }
  } finally {
    busyTrigger = false
  }
}

function unregisterHotkeys(): void {
  if (registeredHotkey) {
    try {
      globalShortcut.unregister(registeredHotkey)
    } catch {
      /* ignore */
    }
    registeredHotkey = null
  }
  if (registeredPinHotkey) {
    try {
      globalShortcut.unregister(registeredPinHotkey)
    } catch {
      /* ignore */
    }
    registeredPinHotkey = null
  }
}

function registerHotkeys(cfg: PriceCheckConfig): void {
  unregisterHotkeys()
  if (!cfg.enabled) return
  const k1 = cfg.hotkey.trim()
  const k2 = cfg.pinHotkey.trim()
  if (k1) {
    try {
      if (globalShortcut.register(k1, () => void handleHotkeyTriggered(false))) {
        registeredHotkey = k1
      }
    } catch {
      /* ignore invalid accelerator */
    }
  }
  if (k2 && k2.toLowerCase() !== k1.toLowerCase()) {
    try {
      if (globalShortcut.register(k2, () => void handleHotkeyTriggered(true))) {
        registeredPinHotkey = k2
      }
    } catch {
      /* ignore */
    }
  }
}

function stopForegroundWatcher(): void {
  if (fgTimer) {
    clearInterval(fgTimer)
    fgTimer = null
  }
}

/** 按当前设置重新配置前台监听与热键（设置保存时调用，零重启生效）。 */
export function reconfigurePriceCheck(): void {
  if (process.env['POT_SHOT']) return
  const cfg = currentConfig()
  stopForegroundWatcher()
  unregisterHotkeys()

  if (!cfg.enabled) {
    broadcastOverlayState()
    return
  }

  // 启动即预热词典（不阻塞启动）
  void getPriceCheckCatalog(() => broadcastOverlayState()).catch(() => {})

  if (process.platform === 'win32') {
    win32Bridge.start()
    lastFgIsGame = false
    fgTimer = setInterval(async () => {
      const fg = await win32Bridge.getForeground()
      const shouldBeActive = fg.isGame || (!!overlayWin && !overlayWin.isDestroyed() && overlayWin.isFocused())
      if (shouldBeActive !== lastFgIsGame) {
        lastFgIsGame = shouldBeActive
        if (shouldBeActive) {
          registerHotkeys(currentConfig())
          // 首次进入游戏前台时顺带预热隐藏浮窗，确保第一次按热键零延迟弹出
          if (!overlayWin || overlayWin.isDestroyed()) ensureOverlayWindow()
        } else {
          unregisterHotkeys()
        }
        broadcastOverlayState()
      }
    }, 320)
  } else {
    registerHotkeys(cfg)
  }
  broadcastOverlayState()
}

export function disposePriceCheckOverlay(): void {
  stopForegroundWatcher()
  unregisterHotkeys()
  win32Bridge.dispose()
  if (overlayWin && !overlayWin.isDestroyed()) {
    overlayWin.destroy()
  }
  overlayWin = null
  winReady = false
}
