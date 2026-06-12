/**
 * OAuth 2.1 PKCE（implementation-plan §2.4 / D4）：
 * Public Client + loopback redirect；令牌经 safeStorage 加密落盘，永不进 renderer
 * client_id 由用户在设置页配置（向 GGG 申请：https://www.pathofexile.com/developer/docs/authorization）
 * author: wangjie
 */
import { app, ipcMain, shell, safeStorage } from 'electron'
import { createServer, type Server } from 'http'
import { createHash, randomBytes } from 'crypto'
import { readFileSync, writeFileSync, existsSync, rmSync } from 'fs'
import { join } from 'path'
import { IPC } from '@shared/ipc'
import type { AuthState, AppSettings } from '@shared/auth'

const AUTH_URL = 'https://www.pathofexile.com/oauth/authorize'
const TOKEN_URL = 'https://www.pathofexile.com/oauth/token'
const PROFILE_URL = 'https://api.pathofexile.com/profile'
const UA = 'PoePocket/0.1 (contact: qq723201931@gmail.com)'
const SCOPE = 'account:profile'

const TOKEN_FILE = (): string => join(app.getPath('userData'), 'auth.bin')
const SETTINGS_FILE = (): string => join(app.getPath('userData'), 'settings.json')

interface StoredToken {
  accessToken: string
  refreshToken: string | null
  expiresAt: string
  accountName: string
}

export function loadSettings(): AppSettings {
  try {
    return { oauthClientId: '', defaultLeague: '', displayLang: 'cn', ...JSON.parse(readFileSync(SETTINGS_FILE(), 'utf8')) }
  } catch {
    return { oauthClientId: '', defaultLeague: '', displayLang: 'cn' }
  }
}

function saveSettings(s: AppSettings): void {
  writeFileSync(SETTINGS_FILE(), JSON.stringify(s))
}

function loadToken(): StoredToken | null {
  try {
    if (!existsSync(TOKEN_FILE())) return null
    const raw = readFileSync(TOKEN_FILE())
    const json = safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString('utf8')
    return JSON.parse(json) as StoredToken
  } catch {
    return null
  }
}

function saveToken(t: StoredToken): void {
  const json = JSON.stringify(t)
  const data = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(json) : Buffer.from(json, 'utf8')
  writeFileSync(TOKEN_FILE(), data)
}

function authState(): AuthState {
  const t = loadToken()
  const valid = !!t && new Date(t.expiresAt).getTime() > Date.now()
  return {
    loggedIn: valid,
    accountName: valid ? t!.accountName : null,
    expiresAt: valid ? t!.expiresAt : null,
    clientConfigured: !!loadSettings().oauthClientId
  }
}

/** 完整登录流程：浏览器授权 → loopback 回调 → 换 token → 拉取账号名 */
async function login(): Promise<AuthState> {
  const clientId = loadSettings().oauthClientId
  if (!clientId) throw new Error('未配置 OAuth client_id')

  const verifier = randomBytes(48).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const state = randomBytes(16).toString('base64url')

  const code = await new Promise<string>((resolveCode, reject) => {
    let server: Server | null = null
    const timeout = setTimeout(() => {
      server?.close()
      reject(new Error('授权超时（120 秒）'))
    }, 120_000)
    server = createServer((req, res) => {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1')
      if (url.pathname !== '/callback') return res.end()
      const err = url.searchParams.get('error')
      const gotState = url.searchParams.get('state')
      const gotCode = url.searchParams.get('code')
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.end('<body style="background:#100d09;color:#e9dfc6;font-family:sans-serif;text-align:center;padding-top:120px">授权完成，请回到 PoePocket。</body>')
      clearTimeout(timeout)
      server!.close()
      if (err) reject(new Error(`授权被拒绝：${err}`))
      else if (gotState !== state) reject(new Error('state 校验失败'))
      else if (gotCode) resolveCode(gotCode)
      else reject(new Error('未收到授权码'))
    })
    server.listen(0, '127.0.0.1', () => {
      const port = (server!.address() as { port: number }).port
      const u = new URL(AUTH_URL)
      u.searchParams.set('client_id', clientId)
      u.searchParams.set('response_type', 'code')
      u.searchParams.set('scope', SCOPE)
      u.searchParams.set('state', state)
      u.searchParams.set('redirect_uri', `http://127.0.0.1:${port}/callback`)
      u.searchParams.set('code_challenge', challenge)
      u.searchParams.set('code_challenge_method', 'S256')
      ;(server as Server & { __redirect?: string }).__redirect = `http://127.0.0.1:${port}/callback`
      shell.openExternal(u.toString())
    })
    // 保存 redirect_uri 供 token 交换（闭包内重新构造端口一致的 uri）
    ;(login as { __server?: Server }).__server = server
  })

  const server = (login as { __server?: Server & { __redirect?: string } }).__server
  const redirectUri = server?.__redirect ?? ''
  const body = new URLSearchParams({
    client_id: clientId,
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    code_verifier: verifier
  })
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': UA },
    body
  })
  if (!res.ok) throw new Error(`token 交换失败 HTTP ${res.status}: ${(await res.text()).slice(0, 160)}`)
  const tk = (await res.json()) as { access_token: string; refresh_token?: string; expires_in: number }

  const profRes = await fetch(PROFILE_URL, {
    headers: { Authorization: `Bearer ${tk.access_token}`, 'User-Agent': UA }
  })
  const prof = profRes.ok ? ((await profRes.json()) as { name?: string }) : {}

  saveToken({
    accessToken: tk.access_token,
    refreshToken: tk.refresh_token ?? null,
    expiresAt: new Date(Date.now() + tk.expires_in * 1000).toISOString(),
    accountName: prof.name ?? '已授权账号'
  })
  return authState()
}

export function registerAuthIpc(): void {
  ipcMain.handle(IPC.authState, () => authState())
  ipcMain.handle(IPC.authLogin, async () => {
    try {
      return { ok: true, state: await login() }
    } catch (err) {
      return { ok: false, state: authState(), error: (err as Error).message }
    }
  })
  ipcMain.handle(IPC.authLogout, () => {
    if (existsSync(TOKEN_FILE())) rmSync(TOKEN_FILE())
    return authState()
  })
  ipcMain.handle(IPC.settingsGet, () => loadSettings())
  ipcMain.handle(IPC.settingsSave, (_e, s: AppSettings) => {
    saveSettings(s)
    return loadSettings()
  })
}
