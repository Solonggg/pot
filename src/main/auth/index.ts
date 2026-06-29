/**
 * 官方网站登录：调起网页登录窗，直接进 trade2 市场页（未登录时官方会跳转登录，登录后跳回）
 * 全程由用户手动完成（Cloudflare 人机校验 → 登录 → 账密）；窗口不主动导航、不打断用户
 * 后台静默用 /api/profile 探测，只有真正登录成功（200 + 账号名）才抓全量 cookie 存本地
 * 不涉及账号密码
 * author: wangjie
 */
import { app, ipcMain, session, BrowserWindow } from 'electron'
import { join } from 'path'
import { IPC } from '@shared/ipc'
import type { AuthStatus } from '@shared/auth'
import { readJson, writeJsonAtomic } from '../lib/storage'
import { cookieHeader, hasSession, profileLoggedIn, type SessionCookie } from './cookie'

const PARTITION = 'persist:poe'
const UA = 'Pot/0.1 (contact: qq723201931@gmail.com)'
/** 登录窗入口：直接进 trade2，未登录官方自动跳登录，登录后跳回（同时拿 cf_clearance） */
const ENTRY_URL = 'https://www.pathofexile.com/trade2'
const PROFILE_URL = 'https://www.pathofexile.com/api/profile'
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

/** 用一组 cookie 探 /api/profile，确认是否真正登录（游客返回 401） */
async function verifyLoggedIn(cookies: SessionCookie[]): Promise<boolean> {
  if (!hasSession(cookies)) return false
  try {
    const res = await fetch(PROFILE_URL, { headers: { 'User-Agent': UA, Cookie: cookieHeader(cookies) } })
    return profileLoggedIn(res.status, await res.text())
  } catch {
    return false
  }
}

/** 供 TradeClient 注入：本地会话 cookie 的请求头串（未登录为空串） */
export function getCookieHeader(): string {
  return cookieHeader(load())
}

export async function status(): Promise<AuthStatus> {
  return { loggedIn: await verifyLoggedIn(load()) }
}

/** 调起登录窗（单飞）：已有登录窗时聚焦并复用同一 Promise，避免多次点击弹出多个窗口 */
let activeLogin: Promise<AuthStatus> | null = null
let loginWin: BrowserWindow | null = null
function login(): Promise<AuthStatus> {
  if (activeLogin) {
    if (loginWin && !loginWin.isDestroyed()) loginWin.focus()
    return activeLogin
  }
  activeLogin = new Promise((resolve) => {
    const ses = session.fromPartition(PARTITION)
    const win = new BrowserWindow({
      width: 1040,
      height: 820,
      title: '登录 pathofexile.com（进入 trade2、完成登录后将自动保存）',
      autoHideMenuBar: true,
      webPreferences: { partition: PARTITION }
    })
    loginWin = win
    let done = false
    let checking = false

    const onCookieChanged = (): void => void tryFinish()

    const tryFinish = async (): Promise<void> => {
      if (done || checking || win.isDestroyed()) return
      checking = true
      try {
        const cookies = await captureCookies()
        if (!(await verifyLoggedIn(cookies))) return // 尚未登录（游客态 / Cloudflare 校验中），继续等
        done = true
        persist(cookies)
        ses.cookies.removeListener('changed', onCookieChanged)
        if (!win.isDestroyed()) win.close()
        resolve({ loggedIn: true })
      } finally {
        checking = false
      }
    }

    // 仅监听、不主动导航（避免打断 Cloudflare 人机校验或账密输入）
    win.webContents.on('did-navigate', () => void tryFinish())
    win.webContents.on('did-finish-load', () => void tryFinish())
    ses.cookies.on('changed', onCookieChanged)
    win.on('closed', () => {
      ses.cookies.removeListener('changed', onCookieChanged)
      if (!done) void status().then(resolve) // 用户手动关窗：返回当前真实登录态
    })

    void win.loadURL(ENTRY_URL)
  })
  void activeLogin.finally(() => { activeLogin = null; loginWin = null })
  return activeLogin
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
