/**
 * 正则速取浮层（需求 20260716-regex-v3 热键速取）：
 * 全局热键（settings.regexQuickHotkey，''=禁用）→ 游戏上方置顶小窗列出收藏（内置+我的），
 * 点击 → main 侧 clipboard 写入 → 隐藏；blur/Esc 自动隐藏。窗口形态仿 Overlay 查价浮层。
 * author: wangjie
 */
import { app, BrowserWindow, clipboard, globalShortcut, ipcMain, screen } from 'electron'
import { join } from 'path'
import { IPC } from '@shared/ipc'
import { REGEX_QUICK_HOTKEY_DEFAULT } from '@shared/auth'
import { loadSettings } from '../settings'

let quickWin: BrowserWindow | null = null
/** 当前已注册的热键（重注册时先注销旧值） */
let registeredAccel: string | null = null

function createQuickWindow(): BrowserWindow {
  const { workArea } = screen.getPrimaryDisplay()
  const width = 400
  const height = 520
  const win = new BrowserWindow({
    width,
    height,
    x: workArea.x + Math.round((workArea.width - width) / 2),
    y: workArea.y + Math.round((workArea.height - height) / 3),
    show: false,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    focusable: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })
  win.setAlwaysOnTop(true, 'screen-saver') // 游戏无边框窗口之上
  const query = '?quick=regex'
  if (process.env['ELECTRON_RENDERER_URL']) win.loadURL(process.env['ELECTRON_RENDERER_URL'] + query)
  else win.loadFile(join(__dirname, '../renderer/index.html'), { search: query })
  win.on('blur', () => win.hide())
  return win
}

async function toggleQuickPanel(): Promise<void> {
  if (!quickWin || quickWin.isDestroyed()) {
    quickWin = createQuickWindow()
    await new Promise<void>((r) => quickWin!.webContents.once('did-finish-load', () => setTimeout(r, 200)))
  }
  if (quickWin.isVisible()) {
    quickWin.hide()
    return
  }
  // 列表点击需要窗口可聚焦（点击本身会给焦点），show 而非 showInactive
  quickWin.show()
}

/** 按当前设置（重新）注册全局热键：设置保存后由 main 回调触发，''=禁用 */
export function rescheduleRegexQuick(): void {
  if (registeredAccel) {
    globalShortcut.unregister(registeredAccel)
    registeredAccel = null
  }
  const accel = loadSettings().regexQuickHotkey ?? REGEX_QUICK_HOTKEY_DEFAULT
  if (!accel) return
  const ok = globalShortcut.register(accel, () => void toggleQuickPanel())
  if (ok) registeredAccel = accel
  else console.warn(`[regex-quick] 快捷键注册失败: ${accel}`)
}

export function registerRegexQuick(): void {
  ipcMain.on(IPC.regexQuickHide, () => quickWin?.hide())
  ipcMain.on(IPC.regexQuickCopy, (_e, text: string) => {
    if (typeof text === 'string' && text) clipboard.writeText(text)
    quickWin?.hide()
  })
  rescheduleRegexQuick()
  app.on('will-quit', () => {
    if (registeredAccel) globalShortcut.unregister(registeredAccel)
  })
}
