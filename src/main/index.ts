import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'path'
import { IPC, type WindowAction } from '@shared/ipc'
import { registerTradeIpc } from './trade'
import { registerFavoritesIpc } from './favorites'
import { registerAtlasIpc } from './atlas'
import { registerRegexPresetsIpc } from './regex-presets'
import { registerModifierIpc } from './modifier'
import { registerL10nUserIpc } from './l10n/user-overrides'
import { registerPatchesIpc } from './patches'
import { registerPricesIpc, sync as pricesSync } from './prices'
import { registerSettingsIpc } from './settings'
import { registerAuthIpc } from './auth'
import { registerGameIpc } from './game'
import { registerGameDataIpc, ensureGameData } from './gamedata'
import { registerHistoryIpc } from './history'
import { registerGamefilesIpc, warmFxCache } from './gamefiles'
import { registerDataSyncIpc } from './datasync'
import { registerOverlay } from './overlay'
import { registerRegexQuick, rescheduleRegexQuick } from './regex-quick'
import { registerIconScheme, registerIconProtocol } from './icons'
import { client as tradeClient } from './trade'

// scheme 必须在 app ready 前声明
registerIconScheme()

/** 开发静默截图模式：POT_SHOT=输出路径 [POT_SHOT_VIEW=视图] 离屏渲染截图后退出，不弹窗 */
const SHOT_PATH = process.env['POT_SHOT']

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
    backgroundColor: '#0A0806',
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
      // 等字体与首帧；autosearch 模式额外等真实搜索返回；POT_SHOT_WAIT 可显式覆盖（慢数据源页用）
      const wait = Number(process.env['POT_SHOT_WAIT']) || (process.env['POT_SHOT_VIEW'] === 'results' ? 6000 : 1800)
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

  // 外部链接一律走系统浏览器
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  const shotView = process.env['POT_SHOT_VIEW']
  const shotLang = process.env['POT_SHOT_LANG']
  // results 截图自动执行一次默认真实搜索（消耗一次官方配额）；POT_SHOT_LANG 验证多语言显示；
  // POT_SHOT_ARGS 原样附加（如 &rscene=waystone / &quick=regex，供视图深链截取交互态）
  const query = shotView
    ? `?view=${shotView}${shotView === 'results' ? '&autosearch=1' : ''}${shotLang ? `&lang=${shotLang}` : ''}${process.env['POT_SHOT_ARGS'] ?? ''}`
    : ''
  if (process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'] + query)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'), shotView ? { search: query } : undefined)
  }
  return win
}

app.whenReady().then(() => {
  registerIconProtocol()
  registerTradeIpc()
  registerFavoritesIpc()
  registerAtlasIpc()
  registerRegexPresetsIpc()
  registerModifierIpc()
  registerL10nUserIpc()
  registerPatchesIpc()
  registerPricesIpc()
  // 保存设置后重新调度物价同步与速取热键：改设置即生效（无需重启）
  registerSettingsIpc(() => {
    pricesSync.schedule()
    rescheduleRegexQuick()
  })
  registerAuthIpc()
  registerGameIpc()
  registerGameDataIpc()
  registerHistoryIpc()
  registerGamefilesIpc()
  // 空闲预热 fx 缓存：用户首开特效屏蔽/技能库前主缓存已就绪，省掉首开两次全量开库
  warmFxCache()
  registerDataSyncIpc()
  registerOverlay(tradeClient)
  registerRegexQuick()
  // 启动即预热游戏数据单例（不 await，不阻塞窗口创建）
  ensureGameData().catch(() => {})
  // 物价后台同步调度：读 settings，缺失/超 4h 立即异步同步 + 30min tick（autoSyncPrices=false 不调度）
  pricesSync.schedule()
  const win = createMainWindow()

  ipcMain.on(IPC.windowAction, (_event, action: WindowAction) => {
    if (action === 'minimize') win.minimize()
    else if (action === 'maximize') win.isMaximized() ? win.unmaximize() : win.maximize()
    else if (action === 'close') win.close()
  })
  ipcMain.handle(IPC.windowIsMaximized, () => win.isMaximized())

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
