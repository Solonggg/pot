/**
 * 图内小地图导航（第二层 · 全屏透明点击穿透覆盖层管理器，零读内存）：
 *
 * 机制：
 *   - 读取 `shared/data/campaign-layouts.json`（88 个 1–6 章战役区域、447 套官方 .dgr/.tgr 模板）；
 *   - 玩家按全局热键 `Alt+Shift+M` 或在开荒 HUD 点击「扫描小地图」时，通过 Electron `desktopCapturer`
 *     截取当前游戏画面（优先匹配 PoE2 窗口，回退主显示器），送入 `matchMinimapFrame` 做 16 姿态轮廓匹配；
 *   - 匹配成功后打开/刷新全屏透明且完全点击穿透（`setIgnoreMouseEvents(true)`、`focusable: false`）的
 *     覆盖窗口，直接在 Tab 小地图的出入口、永久奖励、首领与传送点位置悬浮标注；
 *   - 切换区域（Client.txt 新进图）或再次按 `Alt+Shift+M` 时自动清除过期标注。
 *
 * author: wangjie
 */
import { app, BrowserWindow, desktopCapturer, screen } from 'electron'
import { existsSync, readFileSync } from 'fs'
import { join, resolve } from 'path'
import type {
  CampaignLayoutsFile,
  CampaignLayoutTemplate,
  MinimapOverlayMarker,
  MinimapOverlayState
} from '@shared/campaign-layouts'
import { IPC } from '@shared/ipc'
import { sharedPath } from '../lib/paths'
import { LAYOUT_TRANSFORMS, matchMinimapFrame, projectTemplate } from './minimap-matcher'

let overlayWin: BrowserWindow | null = null
let layoutsCache: CampaignLayoutsFile | null | undefined

let overlayState: MinimapOverlayState = {
  active: false,
  scanning: false,
  areaId: null,
  zoneName: null,
  lang: 'cn',
  status: 'idle',
  matchedTemplateId: null,
  transformLabel: null,
  confidence: 0,
  bbox: null,
  markers: [],
  updatedAt: 0
}

/** 加载随包战役地形模板库（单次缓存，兼容打包态/开发态/测试态）。 */
export function loadCampaignLayouts(): CampaignLayoutsFile | null {
  if (layoutsCache !== undefined) return layoutsCache
  const candidates: string[] = []
  try {
    if (app && typeof app.getPath === 'function') {
      candidates.push(sharedPath('data', 'campaign-layouts.json'))
    }
  } catch {
    /* ignore */
  }
  candidates.push(resolve(__dirname, '../../../../shared/data/campaign-layouts.json'))
  candidates.push(resolve(process.cwd(), '../shared/data/campaign-layouts.json'))
  candidates.push(resolve(process.cwd(), 'shared/data/campaign-layouts.json'))

  for (const p of candidates) {
    try {
      if (!existsSync(p)) continue
      const parsed = JSON.parse(readFileSync(p, 'utf8')) as CampaignLayoutsFile
      if (parsed && parsed.areas && typeof parsed.areas === 'object') {
        layoutsCache = parsed
        return layoutsCache
      }
    } catch {
      /* continue */
    }
  }
  layoutsCache = null
  return null
}

/** 查询指定区域（如 G1_11）的官方布局模板列表。 */
export function templatesForArea(areaId: string | null | undefined): CampaignLayoutTemplate[] {
  if (!areaId) return []
  const db = loadCampaignLayouts()
  if (!db) return []
  return db.areas[areaId] ?? db.areas[areaId.replace(/[ab]$/i, '')] ?? []
}

function broadcastOverlay(): void {
  const snap: MinimapOverlayState = { ...overlayState, markers: [...overlayState.markers] }
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send(IPC.navOverlayState, snap)
  }
}

export function getMinimapOverlayState(): MinimapOverlayState {
  return { ...overlayState, markers: [...overlayState.markers] }
}

function ensureOverlayWindow(lang: 'cn' | 'tw' | 'en', shotPath?: string): BrowserWindow {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()) ?? screen.getPrimaryDisplay()
  const bounds = shotPath ? { x: 0, y: 0, width: 1280, height: 720 } : display.bounds

  if (overlayWin && !overlayWin.isDestroyed()) {
    if (!shotPath) {
      overlayWin.setBounds(bounds)
      overlayWin.setIgnoreMouseEvents(true)
      overlayWin.showInactive()
    }
    return overlayWin
  }

  const win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    show: false,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    hasShadow: false,
    resizable: false,
    movable: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: shotPath ? false : true
    }
  })

  win.setIgnoreMouseEvents(true)
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })

  if (shotPath) {
    win.webContents.once('did-finish-load', async () => {
      broadcastOverlay()
      const wait = Number(process.env['POT_SHOT_WAIT']) || 900
      await new Promise((r) => setTimeout(r, wait))
      const img = await win.webContents.capturePage()
      const { writeFileSync } = await import('fs')
      writeFileSync(shotPath, img.toPNG())
      console.log(`[shot] ${shotPath}`)
      app.quit()
    })
  } else {
    win.once('ready-to-show', () => {
      win.setIgnoreMouseEvents(true)
      win.showInactive()
      broadcastOverlay()
    })
  }

  win.on('closed', () => {
    overlayWin = null
    overlayState = { ...overlayState, active: false, scanning: false }
    broadcastOverlay()
  })

  const query = `?mode=minimap-overlay&lang=${lang}${shotPath ? '&shot=1' : ''}`
  if (process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL'] + query)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'), { search: query })
  }

  overlayWin = win
  return win
}

/** 清除当前小地图标注并隐藏透明覆盖层。 */
export function clearMinimapOverlay(): MinimapOverlayState {
  overlayState = {
    ...overlayState,
    active: false,
    scanning: false,
    status: 'idle',
    matchedTemplateId: null,
    transformLabel: null,
    confidence: 0,
    bbox: null,
    markers: [],
    error: undefined,
    updatedAt: Date.now()
  }
  if (overlayWin && !overlayWin.isDestroyed()) {
    overlayWin.hide()
  }
  broadcastOverlay()
  return getMinimapOverlayState()
}

/** 抓取一帧游戏画面并匹配当前战役区域的官方地形模板，在全屏透明覆盖层上绘制标注。 */
export async function scanMinimapOverlay(
  areaId: string | null,
  zoneName: string | null,
  lang: 'cn' | 'tw' | 'en'
): Promise<MinimapOverlayState> {
  const templates = templatesForArea(areaId)
  overlayState = {
    ...overlayState,
    active: true,
    scanning: true,
    areaId,
    zoneName,
    lang,
    status: 'scanning',
    error: undefined,
    updatedAt: Date.now()
  }
  ensureOverlayWindow(lang)
  broadcastOverlay()

  if (templates.length === 0) {
    overlayState = {
      ...overlayState,
      active: true,
      scanning: false,
      status: 'no-template',
      matchedTemplateId: null,
      transformLabel: null,
      confidence: 0,
      bbox: null,
      markers: [],
      updatedAt: Date.now()
    }
    broadcastOverlay()
    return getMinimapOverlayState()
  }

  try {
    const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()) ?? screen.getPrimaryDisplay()
    const targetW = 960
    const targetH = Math.max(360, Math.round((display.bounds.height / Math.max(1, display.bounds.width)) * targetW))

    // 优先捕获 PoE2 游戏窗口，未找到则退回当前显示器全屏画面（零读内存）
    const sources = await desktopCapturer.getSources({
      types: ['window', 'screen'],
      thumbnailSize: { width: targetW, height: targetH }
    })
    const poeWin = sources.find((s) => /path of exile 2|流亡黯道|流放之路/i.test(s.name))
    const screenSrc =
      sources.find((s) => s.display_id && String(s.display_id) === String(display.id)) ??
      sources.find((s) => s.id.startsWith('screen:'))
    const picked = poeWin ?? screenSrc

    if (!picked || picked.thumbnail.isEmpty()) {
      throw new Error('未能获取游戏画面，请确认已开启窗口化全屏（Borderless）并授予录屏权限')
    }

    const sz = picked.thumbnail.getSize()
    const bmp = picked.thumbnail.toBitmap()
    const scaleX = display.bounds.width / Math.max(1, sz.width)
    const scaleY = display.bounds.height / Math.max(1, sz.height)

    const res = matchMinimapFrame(
      { width: sz.width, height: sz.height, data: new Uint8Array(bmp), format: 'bgra' },
      templates,
      scaleX,
      scaleY
    )

    overlayState = {
      active: true,
      scanning: false,
      areaId,
      zoneName,
      lang,
      status: res.reason,
      matchedTemplateId: res.templateId,
      transformLabel: res.transformLabel,
      confidence: res.confidence,
      bbox: res.bbox,
      markers: res.markers,
      updatedAt: Date.now()
    }
    broadcastOverlay()
    return getMinimapOverlayState()
  } catch (err) {
    overlayState = {
      ...overlayState,
      active: true,
      scanning: false,
      status: 'error',
      matchedTemplateId: null,
      transformLabel: null,
      confidence: 0,
      bbox: null,
      markers: [],
      error: err instanceof Error ? err.message : String(err),
      updatedAt: Date.now()
    }
    broadcastOverlay()
    return getMinimapOverlayState()
  }
}

/** 快捷键 `Alt+Shift+M` 切换：已显示标注时清除关闭，否则立即扫描并叠加标注。 */
export async function toggleMinimapOverlay(
  areaId: string | null,
  zoneName: string | null,
  lang: 'cn' | 'tw' | 'en'
): Promise<MinimapOverlayState> {
  if (overlayState.active && !overlayState.scanning) {
    return clearMinimapOverlay()
  }
  return scanMinimapOverlay(areaId, zoneName, lang)
}

/** POT_SHOT 视觉核验专用：用真实战役模板合成一帧命中态覆盖层并截图落盘。 */
export function openMinimapOverlayShot(shotPath: string, areaId = 'G1_11', lang: 'cn' | 'tw' | 'en' = 'cn'): void {
  const templates = templatesForArea(areaId)
  const tpl = templates[0]
  const bbox = { x: 260, y: 120, w: 760, h: 480 }
  let markers: MinimapOverlayMarker[] = []
  if (tpl) {
    const proj = projectTemplate(tpl, LAYOUT_TRANSFORMS[0])
    markers = proj.pois.map((p) => ({
      kind: p.k,
      label: p.l,
      nx: p.nx,
      ny: p.ny,
      x: Math.round(bbox.x + p.nx * bbox.w),
      y: Math.round(bbox.y + p.ny * bbox.h)
    }))
  }
  overlayState = {
    active: true,
    scanning: false,
    areaId,
    zoneName: areaId === 'G1_11' ? '狩猎场 · Hunting Grounds' : areaId,
    lang,
    status: 'matched',
    matchedTemplateId: tpl?.id ?? 'huntinggroundse_n',
    transformLabel: 'iso-0',
    confidence: 0.88,
    bbox,
    markers,
    updatedAt: Date.now()
  }
  ensureOverlayWindow(lang, shotPath)
}

/** 退出前销毁覆盖层窗口。 */
export function disposeMinimapOverlay(): void {
  if (overlayWin && !overlayWin.isDestroyed()) overlayWin.destroy()
  overlayWin = null
}
