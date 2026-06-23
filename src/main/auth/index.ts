/**
 * 官方网站登录：调起网页登录窗 → 进入 trade2 市场页（过 Cloudflare）后抓全量 cookie 存本地
 * 后续 TradeClient 请求经 getCookieHeader 注入 Cookie，复用用户自己账号的会话
 * 全程不涉及账号密码，登录在官方页面由用户手动完成
 * author: wangjie
 */
import { app, ipcMain, session, BrowserWindow } from 'electron'
import { join } from 'path'
import { IPC } from '@shared/ipc'
import type { AuthStatus } from '@shared/auth'
import { readJson, writeJsonAtomic } from '../lib/storage'
import { cookieHeader, hasSession, isMarketUrl, type SessionCookie } from './cookie'

const PARTITION = 'persist:poe'
/** 直接进市场页：未登录会跳登录，登录后回市场页并触发 Cloudflare，cf_clearance 随之下发 */
const MARKET_URL = 'https://www.pathofexile.com/trade2'
const file = (): string => join(app.getPath('userData'), 'poe-session.json')

let cached: SessionCookie[] | null = null

function load(): SessionCookie[] {
  if (!cached) cached = readJson<SessionCookie[]>(file(), [])
  return cached
}

function persist(cookies: SessionCookie[]): void {
  cached = cookies
  writeJsonAtomic(file(), cookies)
}

/** 抓取 partition 内 pathofexile.com 全量 cookie（含 POESESSID + cf_clearance） */
async function captureCookies(): Promise<SessionCookie[]> {
  const cookies = await session.fromPartition(PARTITION).cookies.get({ domain: 'pathofexile.com' })
  return cookies.map((c) => ({ name: c.name, value: c.value }))
}

/** 供 TradeClient 注入：本地会话 cookie 的请求头串（未登录为空串） */
export function getCookieHeader(): string {
  return cookieHeader(load())
}

function statusOf(cookies: SessionCookie[]): AuthStatus {
  return { loggedIn: hasSession(cookies) }
}

export async function status(): Promise<AuthStatus> {
  return statusOf(load())
}

/** 调起登录窗；进入市场页且 cookie 含 POESESSID 时抓取并完成 */
function login(): Promise<AuthStatus> {
  return new Promise((resolve) => {
    const win = new BrowserWindow({
      width: 1040,
      height: 800,
      title: '登录 pathofexile.com（请在此完成登录，进入市场页后自动保存）',
      autoHideMenuBar: true,
      webPreferences: { partition: PARTITION }
    })
    let done = false

    const tryCapture = async (): Promise<void> => {
      if (done || win.isDestroyed()) return
      if (!isMarketUrl(win.webContents.getURL())) return
      const cookies = await captureCookies()
      if (!hasSession(cookies)) return // 已在市场页但尚未登录，继续等
      done = true
      persist(cookies)
      if (!win.isDestroyed()) win.close()
      resolve(statusOf(cookies))
    }

    // 市场页加载完成 / 导航完成时尝试抓取（Cloudflare 通过后页面 load 完才齐 cf_clearance）
    win.webContents.on('did-finish-load', () => void tryCapture())
    win.webContents.on('did-navigate', () => void tryCapture())
    win.webContents.on('did-frame-navigate', () => void tryCapture())

    win.on('closed', () => {
      // 用户手动关窗：若已进入过登录态则保留已抓 cookie，否则返回当前（可能未登录）态
      if (!done) resolve(statusOf(load()))
    })

    void win.loadURL(MARKET_URL)
  })
}

async function logout(): Promise<AuthStatus> {
  persist([])
  await session.fromPartition(PARTITION).clearStorageData({ storages: ['cookies'] })
  return { loggedIn: false }
}

export function registerAuthIpc(): void {
  load()
  ipcMain.handle(IPC.authLogin, () => login())
  ipcMain.handle(IPC.authStatus, () => status())
  ipcMain.handle(IPC.authLogout, () => logout())
}
