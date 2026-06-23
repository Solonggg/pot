import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'path'
import { IPC, type WindowAction } from '@shared/ipc'
import { registerTradeIpc } from './trade'
import { registerFavoritesIpc } from './favorites'
import { registerLexiconIpc } from './lexicon'
import { registerPatchesIpc } from './patches'
import { registerPricesIpc } from './prices'
import { registerSettingsIpc } from './settings'
import { registerGameIpc } from './game'
import { registerHistoryIpc } from './history'
import { registerOverlay } from './overlay'
import { registerIconScheme, registerIconProtocol } from './icons'
import { client as tradeClient } from './trade'

// scheme 必须在 app ready 前声明
registerIconScheme()

/** 开发静默截图模式：POCKET_SHOT=输出路径 [POCKET_SHOT_VIEW=视图] 离屏渲染截图后退出，不弹窗 */
const SHOT_PATH = process.env['POCKET_SHOT']

function createMainWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1120,
    minHeight: 720,
    show: false,
    frame: false,
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : undefined,
    backgroundColor: '#0A0806',
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  if (SHOT_PATH) {
    // 静默截图：不 show，渲染完成后 capturePage 落盘并退出
    win.webContents.once('did-finish-load', async () => {
      // 等字体与首帧；autosearch 模式额外等真实搜索返回
      await new Promise((r) => setTimeout(r, process.env['POCKET_SHOT_VIEW'] === 'results' ? 6000 : 1800))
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

  const shotView = process.env['POCKET_SHOT_VIEW']
  // results 截图自动执行一次默认真实搜索（消耗一次官方配额）
  const query = shotView ? `?view=${shotView}${shotView === 'results' ? '&autosearch=1' : ''}` : ''
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    win.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL + query)
  } else {
    win.loadFile(join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`), shotView ? { search: query } : undefined)
  }
  return win
}

app.whenReady().then(() => {
  registerIconProtocol()
  registerTradeIpc()
  registerFavoritesIpc()
  registerLexiconIpc()
  registerPatchesIpc()
  registerPricesIpc()
  registerSettingsIpc()
  registerGameIpc()
  registerHistoryIpc()
  registerOverlay(tradeClient)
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
