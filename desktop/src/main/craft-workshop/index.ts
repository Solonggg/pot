/**
 * 做装工坊主进程服务：
 *   - 实盘做装账本、估价记忆与 HUD 偏好持久化（userData/craft-workshop.json，原子写盘）
 *   - 双向官方 trade2 查价（方案 1 白名单直达官网 + 方案 2 单次点击限流拉取前 10 单去钓鱼中位价，5 分钟缓存）
 *   - 实操做装置顶半透明 HUD 窗口（?mode=craft-hud，零读内存，支持键鼠全局热键单次读剪贴板 + 手柄渲染层轮询）
 *
 * author: wangjie
 */
import { app, BrowserWindow, clipboard, globalShortcut, ipcMain, shell } from 'electron'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { IPC } from '@shared/ipc'
import {
  DEFAULT_CRAFT_HUD_PREFS,
  DEFAULT_WORKSHOP_STATE,
  type CraftHudPrefs,
  type CraftHudSession,
  type CraftHudStateSnapshot,
  type WorkshopPersistedState,
  type WorkshopTradePriceResult
} from '@shared/workshop'
import {
  buildTrade2SearchPayload,
  buildTrade2WebUrl,
  buildTrade2WebUrlFromId,
  computeTradeMedianEx,
  type TradeQueryRequest
} from '@shared/craft-solver/workshop/trade-query'
import { loadSettings } from '../settings/service'

/** 将 PoE2 trade2 query 对象离线编码为官方原生无状态路径 ID（gzip + OS=0x00 + base64url，与官网接口完全同构）。 */
export function encodeTrade2QueryId(queryObj: unknown): string {
  const gz = gzipSync(Buffer.from(JSON.stringify(queryObj), 'utf8'))
  if (gz.length > 9) gz[9] = 0x00
  return gz.toString('base64url')
}

/** 若传入 `?q=` 形式的 trade2 链接，自动升级为 PoE2 官方原生无状态路径链接 `/{league}/{id}`，彻底避免网页端 `?q=` 解析失败。 */
export function normalizeTrade2BrowserUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl)
  if (!ALLOWED_TRADE_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error('仅允许打开官方 pathofexile.com 市集链接')
  }
  const qRaw = parsed.searchParams.get('q')
  const m = /^\/trade2\/search\/poe2\/([^/]+)\/?$/.exec(parsed.pathname)
  if (qRaw && m) {
    try {
      const obj = JSON.parse(qRaw) as Record<string, unknown>
      const queryBody = obj && typeof obj === 'object' && 'query' in obj && obj.query ? obj.query : obj
      if (queryBody && typeof queryBody === 'object') {
        const league = decodeURIComponent(m[1])
        return buildTrade2WebUrlFromId(league, encodeTrade2QueryId(queryBody))
      }
    } catch {
      /* 非 JSON 时保留原链接 */
    }
  }
  return parsed.toString()
}

const UA = 'Pot/0.1 (PoE2 Craft Workshop; contact: pot-desktop)'
const ALLOWED_TRADE_HOSTS = new Set(['pathofexile.com', 'www.pathofexile.com'])
const CACHE_TTL_MS = 5 * 60 * 1000
const MIN_REQUEST_INTERVAL_MS = 3500

let craftHudWin: BrowserWindow | null = null
let activeSession: CraftHudSession | null = null
let lastClipboardText: string | null = null
let lastScanAt: string | null = null
let lastTradeFetchAt = 0
let registeredScanKey: string | null = null
let registeredToggleKey: string | null = null

const tradeCache = new Map<string, { at: number; result: WorkshopTradePriceResult }>()

function statePath(): string {
  return join(app.getPath('userData'), 'craft-workshop.json')
}

export function loadWorkshopState(): WorkshopPersistedState {
  const p = statePath()
  if (!existsSync(p)) {
    return {
      ledger: [],
      priceMemory: {},
      hudPrefs: { ...DEFAULT_CRAFT_HUD_PREFS }
    }
  }
  try {
    const raw = JSON.parse(readFileSync(p, 'utf8')) as Partial<WorkshopPersistedState>
    return {
      ledger: Array.isArray(raw.ledger) ? raw.ledger : [],
      priceMemory: raw.priceMemory && typeof raw.priceMemory === 'object' ? { ...raw.priceMemory } : {},
      hudPrefs: {
        ...DEFAULT_CRAFT_HUD_PREFS,
        ...(raw.hudPrefs && typeof raw.hudPrefs === 'object' ? raw.hudPrefs : {})
      }
    }
  } catch {
    return { ...DEFAULT_WORKSHOP_STATE, hudPrefs: { ...DEFAULT_CRAFT_HUD_PREFS } }
  }
}

export function saveWorkshopState(next: WorkshopPersistedState): WorkshopPersistedState {
  const normalized: WorkshopPersistedState = {
    ledger: Array.isArray(next.ledger) ? next.ledger.slice(0, 500) : [],
    priceMemory: next.priceMemory && typeof next.priceMemory === 'object' ? next.priceMemory : {},
    hudPrefs: { ...DEFAULT_CRAFT_HUD_PREFS, ...(next.hudPrefs ?? {}) }
  }
  const p = statePath()
  const tmp = `${p}.tmp`
  writeFileSync(tmp, JSON.stringify(normalized, null, 2))
  renameSync(tmp, p)
  return normalized
}

function clampOpacity(v: number | undefined): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 0.94
  return Math.max(0.55, Math.min(1, v))
}

function buildHudSnapshot(): CraftHudStateSnapshot {
  const persisted = loadWorkshopState()
  const settings = loadSettings()
  return {
    open: !!craftHudWin && !craftHudWin.isDestroyed(),
    lang: settings.displayLang,
    prefs: persisted.hudPrefs,
    session: activeSession,
    lastClipboardText,
    lastScanAt
  }
}

function broadcastHudState(): void {
  const snap = buildHudSnapshot()
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send(IPC.workshopHudState, snap)
  }
}

function applyCraftHudWindowProps(prefs: CraftHudPrefs): void {
  if (!craftHudWin || craftHudWin.isDestroyed()) return
  craftHudWin.setIgnoreMouseEvents(!!prefs.clickThrough, { forward: true })
  craftHudWin.setOpacity(clampOpacity(prefs.opacity))
}

function unregisterWorkshopShortcuts(): void {
  if (registeredScanKey) {
    try {
      globalShortcut.unregister(registeredScanKey)
    } catch {
      /* ignore */
    }
    registeredScanKey = null
  }
  if (registeredToggleKey) {
    try {
      globalShortcut.unregister(registeredToggleKey)
    } catch {
      /* ignore */
    }
    registeredToggleKey = null
  }
}

function registerWorkshopShortcuts(prefs: CraftHudPrefs): void {
  unregisterWorkshopShortcuts()
  if (!craftHudWin || craftHudWin.isDestroyed()) return

  const scanKey = prefs.keyboardHotkey?.trim() || 'Alt+C'
  const toggleKey = prefs.toggleHotkey?.trim() || 'Alt+Shift+H'
  try {
    if (globalShortcut.register(scanKey, () => {
      triggerClipboardScan()
    })) {
      registeredScanKey = scanKey
    }
  } catch {
    /* invalid accelerator ignored */
  }
  try {
    if (globalShortcut.register(toggleKey, () => {
      if (craftHudWin && !craftHudWin.isDestroyed()) {
        if (craftHudWin.isVisible()) craftHudWin.hide()
        else craftHudWin.showInactive()
      }
    })) {
      registeredToggleKey = toggleKey
    }
  } catch {
    /* ignore */
  }
}

/** 单次读剪贴板并广播给 HUD 与主窗口（零内存读取、严格单次按键触发）。 */
function triggerClipboardScan(): { text: string; scannedAt: string } {
  const text = clipboard.readText() ?? ''
  const scannedAt = new Date().toISOString()
  lastClipboardText = text
  lastScanAt = scannedAt
  broadcastHudState()
  return { text, scannedAt }
}

function createCraftHudWindow(shotPath?: string): BrowserWindow {
  const persisted = loadWorkshopState()
  const prefs = persisted.hudPrefs
  const bounds = prefs.bounds
  const win = new BrowserWindow({
    width: bounds?.width ?? 360,
    height: bounds?.height ?? 320,
    minWidth: 300,
    minHeight: 200,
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
      backgroundThrottling: false // 保证游戏全屏窗口化时手柄轮询与广播不被节流
    }
  })

  win.setAlwaysOnTop(true, 'screen-saver')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })

  const persistBounds = (): void => {
    if (win.isDestroyed()) return
    const b = win.getBounds()
    const cur = loadWorkshopState()
    saveWorkshopState({
      ...cur,
      hudPrefs: { ...cur.hudPrefs, bounds: { x: b.x, y: b.y, width: b.width, height: b.height } }
    })
  }
  win.on('moved', persistBounds)
  win.on('resized', persistBounds)

  win.on('closed', () => {
    craftHudWin = null
    unregisterWorkshopShortcuts()
    broadcastHudState()
  })

  if (shotPath) {
    win.webContents.once('did-finish-load', async () => {
      const wait = Number(process.env['POT_SHOT_WAIT']) || 1200
      await new Promise((r) => setTimeout(r, wait))
      const img = await win.webContents.capturePage()
      writeFileSync(shotPath, img.toPNG())
      console.log(`[shot] ${shotPath}`)
      app.quit()
    })
  } else {
    win.once('ready-to-show', () => {
      applyCraftHudWindowProps(prefs)
      win.showInactive()
      registerWorkshopShortcuts(prefs)
      broadcastHudState()
    })
  }

  const query = '?mode=craft-hud'
  if (process.env['ELECTRON_RENDERER_URL']) {
    win.loadURL(process.env['ELECTRON_RENDERER_URL'] + query)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'), { search: query })
  }
  return win
}

export function openCraftHud(session?: CraftHudSession, shotPath?: string): CraftHudStateSnapshot {
  if (session) activeSession = session
  if (!craftHudWin || craftHudWin.isDestroyed()) {
    craftHudWin = createCraftHudWindow(shotPath)
  } else {
    craftHudWin.showInactive()
    broadcastHudState()
  }
  return buildHudSnapshot()
}

export function closeCraftHud(): CraftHudStateSnapshot {
  if (craftHudWin && !craftHudWin.isDestroyed()) {
    craftHudWin.close()
  }
  craftHudWin = null
  unregisterWorkshopShortcuts()
  return buildHudSnapshot()
}

export function disposeCraftWorkshop(): void {
  closeCraftHud()
}

/** 单次按需请求官方 trade2 前 10 单去钓鱼中位价（5 分钟缓存 + 3.5s 限流护栏，遇 403/429 优雅回退官网直链）。 */
export async function fetchTrade2MedianPrice(
  req: TradeQueryRequest,
  divinePriceEx: number
): Promise<WorkshopTradePriceResult> {
  const webUrl = buildTrade2WebUrl(req, encodeTrade2QueryId)
  const payload = buildTrade2SearchPayload(req)
  const cacheKey = `${req.league}|${JSON.stringify(payload.query)}`
  const hit = tradeCache.get(cacheKey)
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    return { ...hit.result, cached: true }
  }

  const now = Date.now()
  if (now - lastTradeFetchAt < MIN_REQUEST_INTERVAL_MS) {
    const waitSec = Math.ceil((MIN_REQUEST_INTERVAL_MS - (now - lastTradeFetchAt)) / 1000)
    return { ok: false, webUrl, error: `查询过于频繁，请 ${waitSec} 秒后再试或直接打开官网` }
  }
  lastTradeFetchAt = now

  const league = encodeURIComponent(req.league || 'Standard')
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), 12_000)

  try {
    const searchRes = await fetch(`https://www.pathofexile.com/api/trade2/search/poe2/${league}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': UA
      },
      body: JSON.stringify(payload),
      signal: ac.signal
    })

    if (searchRes.status === 429) {
      return { ok: false, webUrl, error: '官方市集限流 (429)，请稍后重试或点击 ↗ 直接在官网查看' }
    }
    if (searchRes.status === 403) {
      return { ok: false, webUrl, error: '触发 Cloudflare 验证 (403)，请点击 ↗ 在浏览器查看后手填' }
    }
    if (!searchRes.ok) {
      return { ok: false, webUrl, error: `官方市集返回 HTTP ${searchRes.status}，请点击 ↗ 查看` }
    }

    const searchJson = (await searchRes.json()) as { id?: string; result?: string[] }
    const ids = (searchJson.result ?? []).slice(0, 10)
    if (!searchJson.id || !ids.length) {
      return { ok: false, webUrl, error: '市集暂无完全匹配挂单，可放宽 T 阶或点击 ↗ 手动微调' }
    }

    const fetchRes = await fetch(
      `https://www.pathofexile.com/api/trade2/fetch/${ids.join(',')}?query=${encodeURIComponent(searchJson.id)}&realm=poe2`,
      {
        headers: { Accept: 'application/json', 'User-Agent': UA },
        signal: ac.signal
      }
    )
    if (!fetchRes.ok) {
      return { ok: false, webUrl, error: `拉取挂单详情失败 (HTTP ${fetchRes.status})` }
    }

    const fetchJson = (await fetchRes.json()) as {
      result?: Array<{ listing?: { price?: { amount?: number; currency?: string } } }>
    }
    const listings = (fetchJson.result ?? [])
      .map((r) => r?.listing?.price)
      .filter((p): p is { amount: number; currency: string } => typeof p?.amount === 'number' && typeof p?.currency === 'string')

    const { medianEx, count } = computeTradeMedianEx(listings, divinePriceEx)
    if (medianEx == null) {
      return { ok: false, webUrl, error: '前 10 单未找到有效通货报价' }
    }
    const dp = divinePriceEx > 0 ? divinePriceEx : 250
    const rawDiv = medianEx / dp
    const medianDiv = rawDiv >= 1 ? Math.round(rawDiv * 10) / 10 : Math.max(0.01, Math.round(rawDiv * 100) / 100)
    const resolvedWebUrl = searchJson.id ? buildTrade2WebUrlFromId(req.league, searchJson.id) : webUrl
    const out: WorkshopTradePriceResult = {
      ok: true,
      medianEx,
      medianDiv,
      sampleCount: count,
      cached: false,
      webUrl: resolvedWebUrl
    }
    tradeCache.set(cacheKey, { at: Date.now(), result: out })
    return out
  } catch (err) {
    const msg = err instanceof Error && err.name === 'AbortError' ? '查价请求超时' : '网络请求失败，可点击 ↗ 打开官网'
    return { ok: false, webUrl, error: msg }
  } finally {
    clearTimeout(timer)
  }
}

export function registerCraftWorkshopIpc(): void {
  ipcMain.handle(IPC.workshopState, () => loadWorkshopState())
  ipcMain.handle(IPC.workshopSaveState, (_e, next: WorkshopPersistedState) => {
    const saved = saveWorkshopState(next)
    applyCraftHudWindowProps(saved.hudPrefs)
    if (craftHudWin && !craftHudWin.isDestroyed()) registerWorkshopShortcuts(saved.hudPrefs)
    broadcastHudState()
    return saved
  })
  ipcMain.handle(IPC.workshopFetchTradePrice, (_e, req: TradeQueryRequest, divinePriceEx: number) =>
    fetchTrade2MedianPrice(req, divinePriceEx)
  )
  ipcMain.handle(IPC.workshopOpenTradeUrl, async (_e, rawUrl: string) => {
    try {
      const targetUrl = normalizeTrade2BrowserUrl(rawUrl)
      await shell.openExternal(targetUrl)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : '无效链接' }
    }
  })
  ipcMain.handle(IPC.workshopHudStatus, () => buildHudSnapshot())
  ipcMain.handle(IPC.workshopHudOpen, (_e, session?: CraftHudSession) => openCraftHud(session))
  ipcMain.handle(IPC.workshopHudClose, () => closeCraftHud())
  ipcMain.handle(IPC.workshopHudToggle, (_e, session?: CraftHudSession) => {
    if (craftHudWin && !craftHudWin.isDestroyed()) return closeCraftHud()
    return openCraftHud(session)
  })
  ipcMain.handle(IPC.workshopHudSetSession, (_e, session: CraftHudSession) => {
    activeSession = session
    broadcastHudState()
    return buildHudSnapshot()
  })
  ipcMain.handle(IPC.workshopHudSetPrefs, (_e, patch: Partial<CraftHudPrefs>) => {
    const cur = loadWorkshopState()
    const nextPrefs: CraftHudPrefs = { ...cur.hudPrefs, ...patch }
    saveWorkshopState({ ...cur, hudPrefs: nextPrefs })
    applyCraftHudWindowProps(nextPrefs)
    if (craftHudWin && !craftHudWin.isDestroyed()) registerWorkshopShortcuts(nextPrefs)
    broadcastHudState()
    return buildHudSnapshot()
  })
  ipcMain.handle(IPC.workshopReadClipboard, () => triggerClipboardScan())
}
