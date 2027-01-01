import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'path'
import { IPC, type WindowAction } from '@shared/ipc'
import { registerRegexPresetsIpc } from './regex-presets'
import { registerFilterIpc } from './filter'
import { registerBuildsIpc } from './builds'
import { registerPatchesIpc } from './patches'
import { registerPricesIpc, sync as pricesSync } from './prices'
import { registerSettingsIpc } from './settings'
import { registerGameIpc } from './game'
import { registerGameDataIpc, ensureGameData } from './gamedata'
import { registerGamefilesIpc, warmFxCache } from './gamefiles'
import { registerDataSyncIpc } from './datasync'
import { registerIconScheme, registerIconProtocol } from './icons'
import { registerNavIpc, reconfigureNavHud, openNavHud, closeNavHud, disposeNavHud } from './nav/hud-window'
import { registerCraftWorkshopIpc, openCraftHud, closeCraftHud, disposeCraftWorkshop } from './craft-workshop'
import {
  registerAtlasNavIpc,
  reconfigureAtlasNav,
  openAtlasHud,
  closeAtlasHud,
  disposeAtlasNav
} from './atlas-nav'
import {
  registerPriceCheckIpc,
  reconfigurePriceCheck,
  openPriceCheckOverlay,
  closePriceCheckOverlay,
  disposePriceCheckOverlay
} from './price-check'

// scheme 必须在 app ready 前声明
registerIconScheme()

/** 开发静默截图模式：POT_SHOT=输出路径 [POT_SHOT_VIEW=视图] [POT_SHOT_HUD=1] [POT_SHOT_CRAFT_HUD=1] [POT_SHOT_ATLAS_HUD=1] [POT_SHOT_PRICE_CHECK=1] 离屏渲染截图后退出，不弹窗 */
const SHOT_PATH = process.env['POT_SHOT']
const SHOT_HUD = process.env['POT_SHOT_HUD'] === '1'
const SHOT_CRAFT_HUD = process.env['POT_SHOT_CRAFT_HUD'] === '1'
const SHOT_ATLAS_HUD = process.env['POT_SHOT_ATLAS_HUD'] === '1'
const SHOT_PRICE_CHECK = process.env['POT_SHOT_PRICE_CHECK'] === '1'
let mainWindow: BrowserWindow | null = null

function createMainWindow(): BrowserWindow {
  const iconPath =
    process.platform === 'darwin'
      ? undefined
      : app.isPackaged
        ? join(process.resourcesPath, 'app.asar.unpacked/resources/brand/pot-titlebar-mark.ico')
        : join(process.cwd(), 'build/icon.ico')

  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1120,
    minHeight: 720,
    show: false,
    frame: false,
    icon: iconPath,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : undefined,
    backgroundColor: '#F2F4F7',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      // 静默截图窗口 show:false 时 Chromium 后台节流会冻结 rAF——canvas 视图（技能树等）
      // 一帧不画导致 capturePage 全黑；仅 shot 模式关节流，正常运行保持默认节流。
      backgroundThrottling: SHOT_PATH ? false : true
    }
  })

  if (SHOT_PATH) {
    // 静默截图：不 show，渲染完成后 capturePage 落盘并退出
    win.webContents.once('did-finish-load', async () => {
      // 等字体与首帧；POT_SHOT_WAIT 可显式覆盖（慢数据源页用）
      const wait = Number(process.env['POT_SHOT_WAIT']) || 1800
      await new Promise((r) => setTimeout(r, wait))
      const image = await win.webContents.capturePage()
      const { writeFileSync } = await import('fs')
      writeFileSync(SHOT_PATH, image.toPNG())
      console.log(`[shot] ${SHOT_PATH}`)
      app.quit()
    })
  } else {
    win.on('ready-to-show', () => win.show())
  }

  // 关主窗口即退出：隐藏窗口或浮窗还在时 window-all-closed 不触发，同步关闭 HUD 防残留后台
  win.on('closed', () => {
    mainWindow = null
    closeNavHud()
    closeCraftHud()
    closeAtlasHud(false)
    closePriceCheckOverlay()
    if (process.platform !== 'darwin') app.quit()
  })

  // 外部链接只放行 http/https 并走系统浏览器
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })

  const shotView = process.env['POT_SHOT_VIEW']
  const shotLang = process.env['POT_SHOT_LANG']
  // POT_SHOT_LANG 验证多语言显示；POT_SHOT_ARGS 原样附加（如 &rscene=waystone，供视图深链截取交互态）
  const query = shotView
    ? `?view=${shotView}${shotLang ? `&lang=${shotLang}` : ''}${process.env['POT_SHOT_ARGS'] ?? ''}`
    : ''
  if (process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'] + query)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'), shotView ? { search: query } : undefined)
  }
  return win
}

// 两个主进程会同时维护浮窗、快捷键与同一个探索缓存。截图进程使用隔离目录，不接管主窗口。
if (!SHOT_PATH && !app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  })
  void app.whenReady().then(startApp)
}

function startApp(): void {
  registerIconProtocol()
  registerRegexPresetsIpc()
  registerPatchesIpc()
  registerPricesIpc()
  // 保存设置后重新调度物价同步 + 导航 HUD 监听路径 + 异界导航探针 + 查价热键：改设置即生效（无需重启）
  registerSettingsIpc(() => {
    pricesSync.schedule()
    reconfigureNavHud()
    reconfigureAtlasNav()
    reconfigurePriceCheck()
  })
  registerGameIpc()
  registerGameDataIpc()
  registerGamefilesIpc()
  registerNavIpc()
  registerCraftWorkshopIpc()
  registerAtlasNavIpc()
  registerPriceCheckIpc()
  // 空闲预热 fx 缓存：用户首开特效屏蔽/技能库前主缓存已就绪，省掉首开两次全量开库
  warmFxCache()
  registerDataSyncIpc()
  registerFilterIpc()
  registerBuildsIpc()
  // 启动即预热游戏数据单例（不 await，不阻塞窗口创建）
  ensureGameData().catch(() => {})
  // 物价后台同步调度：读 settings，缺失/超 4h 立即异步同步 + 30min tick（autoSyncPrices=false 不调度）
  pricesSync.schedule()
  if (SHOT_PATH && SHOT_HUD) {
    openNavHud(SHOT_PATH)
  } else if (SHOT_PATH && SHOT_CRAFT_HUD) {
    openCraftHud(undefined, SHOT_PATH)
  } else if (SHOT_PATH && SHOT_ATLAS_HUD) {
    openAtlasHud(SHOT_PATH)
  } else if (SHOT_PATH && SHOT_PRICE_CHECK) {
    openPriceCheckOverlay({ pinned: true, shotPath: SHOT_PATH })
  } else {
    mainWindow = createMainWindow()
  }

  ipcMain.on(IPC.windowAction, (event, action: WindowAction) => {
    const target = BrowserWindow.fromWebContents(event.sender)
    if (!target || target.isDestroyed()) return
    if (action === 'minimize') target.minimize()
    else if (action === 'maximize') target.isMaximized() ? target.unmaximize() : target.maximize()
    else if (action === 'close') target.close()
  })

  app.on('activate', () => {
    if (!mainWindow || mainWindow.isDestroyed()) mainWindow = createMainWindow()
  })

  app.on('will-quit', () => {
    disposeNavHud()
    disposeCraftWorkshop()
    disposeAtlasNav()
    disposePriceCheckOverlay()
  })
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
