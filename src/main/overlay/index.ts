/**
 * Overlay 快捷键查价（implementation-plan §2.6 / D10）：
 * 全局快捷键 → 模拟 Ctrl+C（零 native：win32 PowerShell SendKeys / darwin 读现有剪贴板）
 * → 解析 → 词库匹配 → 真实查价（共用限流器）→ Overlay 浮层展示
 * author: wangjie
 */
import { app, BrowserWindow, globalShortcut, clipboard, screen, ipcMain } from 'electron'
import { exec } from 'child_process'
import { join } from 'path'
import { readFileSync } from 'fs'
import { IPC } from '@shared/ipc'
import { parseItemText } from '@shared/parser'
import { buildItemQuery, type LexStatRow } from '@shared/parser/to-query'
import type { TradeClient } from '../trade/client'
import { loadSettings } from '../settings'

let overlayWin: BrowserWindow | null = null
let lexStats: LexStatRow[] | null = null

let defaultSeasonLeague = 'Standard'

function loadLexStats(): LexStatRow[] {
  if (!lexStats) {
    const json = JSON.parse(readFileSync(join(app.getAppPath(), 'resources/lexicon.json'), 'utf8'))
    lexStats = json.stats as LexStatRow[]
    const leagues = (json.leagues ?? []) as { id: string; realm: string }[]
    defaultSeasonLeague = leagues.find((l) => l.realm === 'poe2')?.id ?? 'Standard'
  }
  return lexStats!
}

function createOverlayWindow(): BrowserWindow {
  const { workArea } = screen.getPrimaryDisplay()
  const width = 460
  const height = 640
  const win = new BrowserWindow({
    width,
    height,
    x: workArea.x + workArea.width - width - 24,
    y: workArea.y + Math.round((workArea.height - height) / 2),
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
  const query = '?overlay=1'
  if (process.env['ELECTRON_RENDERER_URL']) win.loadURL(process.env['ELECTRON_RENDERER_URL'] + query)
  else win.loadFile(join(__dirname, '../renderer/index.html'), { search: query })
  win.on('blur', () => win.hide())
  return win
}

/**
 * 模拟 Ctrl+C 后读剪贴板；darwin 调试模式直接读现有剪贴板。
 * win32 下先清空剪贴板再发 Ctrl+C，据「之后是否有内容」可靠区分
 * 「复制成功（含重复复制同一物品）」与「复制失败（焦点不在游戏/非可复制对象）」；
 * 真失败时还原用户原剪贴板，不误清空。changed=false 时调用方提示未捕获、不拿旧内容查价。
 */
function copyFromGame(): Promise<{ text: string; changed: boolean }> {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      // macOS 调试：读用户已复制的文本（游戏不在 macOS）
      resolve({ text: clipboard.readText(), changed: true })
      return
    }
    const before = clipboard.readText()
    clipboard.writeText('')
    exec(
      `powershell -NoProfile -Command "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('^c')"`,
      () => {
        let tries = 0
        const poll = (): void => {
          const after = clipboard.readText()
          if (after) {
            resolve({ text: after, changed: true })
          } else if (++tries >= 5) {
            clipboard.writeText(before) // 未捕获到内容 → 还原原剪贴板
            resolve({ text: '', changed: false })
          } else {
            setTimeout(poll, 80) // Ctrl+C 可能略慢，最多轮询约 400ms
          }
        }
        setTimeout(poll, 80)
      }
    )
  })
}

function send(channel: string, payload: unknown): void {
  overlayWin?.webContents.send(channel, payload)
}

let priceCheckBusy = false
async function triggerPriceCheck(trade: TradeClient): Promise<void> {
  // 重入守卫：首次创建窗口有 ~400ms 异步间隙，快捷键连按会并发进入、重复建窗/重复查价
  if (priceCheckBusy) return
  priceCheckBusy = true
  try {
    await runPriceCheck(trade)
  } finally {
    priceCheckBusy = false
  }
}

async function runPriceCheck(trade: TradeClient): Promise<void> {
  if (!overlayWin || overlayWin.isDestroyed()) {
    overlayWin = createOverlayWindow()
    // 等 renderer 挂载 onState 监听，否则首条消息丢失
    await new Promise<void>((r) => overlayWin!.webContents.once('did-finish-load', () => setTimeout(r, 400)))
  }
  // 再按一次快捷键 = 关闭
  if (overlayWin.isVisible()) {
    overlayWin.hide()
    return
  }
  overlayWin.showInactive() // 不抢游戏焦点
  send(IPC.overlayState, { phase: 'reading' })

  const { text, changed } = await copyFromGame()
  if (!changed) {
    // Ctrl+C 未捕获到内容（焦点不在游戏等）→ 提示未捕获，绝不拿旧剪贴板对错误物品查价
    send(IPC.overlayState, { phase: 'no-item' })
    return
  }
  const item = parseItemText(text)
  if (!item) {
    send(IPC.overlayState, { phase: 'no-item' })
    return
  }
  const q = buildItemQuery(item, loadLexStats())
  send(IPC.overlayState, {
    phase: 'searching',
    item: { name: item.name, baseType: item.baseType, rarity: item.rarity.toLowerCase() },
    matched: q.matched,
    total: q.total,
    unmatched: q.unmatched
  })
  try {
    const league = loadSettings().defaultLeague || defaultSeasonLeague
    const result = await trade.search(league, q.payload)
    send(IPC.overlayState, { phase: 'done', result, league })
  } catch (err) {
    send(IPC.overlayState, { phase: 'error', error: err })
  }
}

export function registerOverlay(trade: TradeClient): void {
  const accel = 'CommandOrControl+D'
  const ok = globalShortcut.register(accel, () => {
    void triggerPriceCheck(trade)
  })
  if (!ok) console.warn(`[overlay] 快捷键注册失败: ${accel}`)
  ipcMain.on(IPC.overlayHide, () => overlayWin?.hide())
  app.on('will-quit', () => globalShortcut.unregisterAll())

  // 开发验证钩子：POT_OVERLAY_SHOT=输出路径 → 用当前剪贴板内容触发一次查价，截浮层后退出
  const shotPath = process.env['POT_OVERLAY_SHOT']
  if (shotPath) {
    setTimeout(async () => {
      await triggerPriceCheck(trade)
      await new Promise((r) => setTimeout(r, 7000)) // 等真实搜索与渲染
      const image = await overlayWin!.webContents.capturePage()
      const { writeFileSync } = await import('fs')
      writeFileSync(shotPath, image.toPNG())
      console.log(`[overlay-shot] ${shotPath}`)
      app.quit()
    }, 3500)
  }
}
