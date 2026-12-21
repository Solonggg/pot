/**
 * 图标本地缓存协议 pot-icon://
 * 两个分支：
 *  - `i/<b64url>`：官方 CDN 图标（货币 / 行情）首次访问时下载到 userData/icon-cache，
 *    之后离线读本地文件，渲染进程不再直接引用网络链接。白名单 web.poecdn.com（官方 CDN）、
 *    cdn.poe2db.tw（技能宝石图床）与 assets.poe.ninja（poe.ninja 行情图标），防协议被滥用拉取任意地址。
 *  - `r/<name>`：随包分发的本地素材（shared/assets/）。name 为裸文件名或
 *    一级分类子目录路径 `<dir>/<file>`（dir ∈ {skill-icons, hover-art, ui, ui-kit, item-icons, unique-icons}）；直接读盘
 *    返回，不走网络。技能/宝石图标、UI 头框/分隔线素材均由此分支承载。
 * author: wangjie
 */
import { app, net, protocol } from 'electron'
import { createHash } from 'crypto'
import { join } from 'path'
import { existsSync, mkdirSync } from 'fs'
import { readFile, rename, writeFile } from 'fs/promises'
import { DEFAULT_TIMEOUT_MS } from '../lib/http'
import { sharedPath } from '../lib/paths'

export const ICON_SCHEME = 'pot-icon'
// 严格锚定 https + 主机名：官方 CDN、poe2db 图床与 poe.ninja 行情图床。
const ALLOW = /^https:\/\/(web\.poecdn\.com|cdn\.poe2db\.tw|assets\.poe\.ninja)\//

const cacheDir = (): string => join(app.getPath('userData'), 'icon-cache')

/** 随包素材目录（shared/assets）。 */
function fxAssetsDir(): string {
  return sharedPath('assets')
}

/**
 * 运行时同步（datasync gamedetails 域）下载的新素材根（userData/fx-assets）。
 * 读侧双根：userData 优先→随包 shared/assets 回退，使同步补入的新宝石图标/悬浮底图即时生效，
 * 打包库随 App 更新时旧素材仍可回退。
 */
function userFxAssetsDir(): string {
  return join(app.getPath('userData'), 'fx-assets')
}

/** 解析素材相对路径到实际文件：userData 优先，其次随包 shared/assets；均无则返回 null。 */
function resolveAssetFile(name: string): string | null {
  const userFile = join(userFxAssetsDir(), name)
  if (existsSync(userFile)) return userFile
  const bundledFile = join(fxAssetsDir(), name)
  if (existsSync(bundledFile)) return bundledFile
  return null
}

/** 允许作为一级子目录的分类名（与 shared/assets 结构一致）。 */
const ASSET_DIRS = new Set(['skill-icons', 'hover-art', 'ui', 'ui-kit', 'item-icons', 'unique-icons', 'class-icons', 'passive-tree'])

/**
 * 校验本地素材相对路径，防路径穿越：拒绝 `\` `:` `..`；
 * 只放行裸文件名或恰好一级白名单子目录（`<dir>/<file>`），多级斜杠一律拒绝。
 */
function safeAssetName(name: string): boolean {
  if (/[\\:]|\.\./.test(name)) return false
  const parts = name.split('/')
  if (parts.length === 1) return parts[0].length > 0
  if (parts.length === 2) return ASSET_DIRS.has(parts[0]) && parts[1].length > 0
  return false
}

/** 按扩展名给 content-type（默认 webp）；.json/.woff 等经此分支加载时需正确类型。 */
function assetContentType(name: string): string {
  const ext = name.slice(name.lastIndexOf('.')).toLowerCase()
  if (ext === '.json') return 'application/json'
  if (ext === '.png') return 'image/png'
  if (ext === '.woff') return 'font/woff'
  if (ext === '.woff2') return 'font/woff2'
  return 'image/webp'
}

/** 按文件头魔数识别缓存图片类型（避免 webp/jpeg 被硬标为 image/png）。 */
function sniffImageContentType(buf: Buffer): string {
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp'
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg'
  if (buf.length >= 6 && buf.toString('ascii', 0, 3) === 'GIF') return 'image/gif'
  return 'image/png'
}

/**
 * 处理 `pot-icon://r/<name>` 本地素材请求：
 * decodeURIComponent 还原路径，safeAssetName 校验（裸名或一级白名单子目录），
 * 命中异步读盘返回（长缓存 + 按扩展名 content-type），不存在返回 404。
 */
async function handleLocalAsset(request: Request): Promise<Response> {
  const enc = request.url.replace(new RegExp(`^${ICON_SCHEME}://r/`), '')
  const name = decodeURIComponent(enc)
  if (!safeAssetName(name)) return new Response('forbidden', { status: 403 })
  const file = resolveAssetFile(name) // userData 优先→随包 shared/assets 回退
  if (!file) return new Response('not found', { status: 404 })
  const data = await readFile(file)
  return new Response(new Uint8Array(data), {
    headers: { 'content-type': assetContentType(name), 'cache-control': 'max-age=31536000' }
  })
}

/** CDN 下载在途单飞：同一 URL 并发请求只发一次网络并原子落盘，避免半截文件。 */
const cdnInFlight = new Map<string, Promise<{ buf: Buffer; contentType: string } | null>>()

async function fetchAndCacheCdn(url: string, file: string): Promise<{ buf: Buffer; contentType: string } | null> {
  const existing = cdnInFlight.get(url)
  if (existing) return existing
  const p = (async () => {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), DEFAULT_TIMEOUT_MS)
    try {
      // 走 Electron net.fetch：复用系统代理与 Chromium TLS 栈，避免 web.poecdn.com 在部分网络直连超时/重置
      const res = await net.fetch(url, { signal: ctrl.signal })
      if (!res.ok) return null
      const buf = Buffer.from(await res.arrayBuffer())
      const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`
      await writeFile(tmp, buf)
      await rename(tmp, file)
      return { buf, contentType: res.headers.get('content-type') ?? sniffImageContentType(buf) }
    } finally {
      clearTimeout(timer)
    }
  })().finally(() => {
    cdnInFlight.delete(url)
  })
  cdnInFlight.set(url, p)
  return p
}

/** app ready 前声明 scheme（standard + secure，使其可被 CSP img-src 接受） */
export function registerIconScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: ICON_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }
  ])
}

/** app ready 后接管协议请求：本地命中直返，否则下载并原子落盘 */
export function registerIconProtocol(): void {
  const dir = cacheDir()
  mkdirSync(dir, { recursive: true })
  protocol.handle(ICON_SCHEME, async (request) => {
    try {
      // 本地素材分支：`r/<name>` 直接读盘，不走网络缓存逻辑。
      if (new RegExp(`^${ICON_SCHEME}://r/`).test(request.url)) return await handleLocalAsset(request)

      const enc = request.url.replace(new RegExp(`^${ICON_SCHEME}://i/`), '')
      const url = Buffer.from(enc, 'base64').toString('utf8')
      if (!ALLOW.test(url)) return new Response('forbidden', { status: 403 })

      const file = join(dir, createHash('sha1').update(url).digest('hex') + '.img')
      if (existsSync(file)) {
        const buf = await readFile(file)
        return new Response(new Uint8Array(buf), {
          headers: { 'content-type': sniffImageContentType(buf), 'cache-control': 'max-age=31536000' }
        })
      }

      const fetched = await fetchAndCacheCdn(url, file)
      if (!fetched) return new Response('upstream error', { status: 502 })
      return new Response(new Uint8Array(fetched.buf), {
        headers: { 'content-type': fetched.contentType, 'cache-control': 'max-age=31536000' }
      })
    } catch (err) {
      return new Response(`icon error: ${(err as Error).message}`, { status: 500 })
    }
  })
}
