/**
 * 图标本地缓存协议 pot-icon://
 * 两个分支：
 *  - `i/<b64url>`：官方 CDN 图标（货币 / 行情）首次访问时下载到 userData/icon-cache，
 *    之后离线读本地文件，渲染进程不再直接引用网络链接。白名单 web.poecdn.com（货币/行情）
 *    与 cdn.poe2db.tw（历史技能宝石图床），防协议被滥用拉取任意地址。
 *  - `r/<name>`：随包分发的本地特效素材（resources/fx-assets/）。name 为裸文件名或
 *    一级分类子目录路径 `<dir>/<file>`（dir ∈ {skill-icons, hover-art, ui, ui-kit, item-icons, unique-icons, tree-icons, tree-sprites}）；直接读盘
 *    返回，不走网络。技能/宝石图标、UI 头框/分隔线素材均由此分支承载。
 * author: wangjie
 */
import { app, protocol } from 'electron'
import { createHash } from 'crypto'
import { join } from 'path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { fetchWithTimeout } from '../lib/http'

export const ICON_SCHEME = 'pot-icon'
// 严格锚定 https + 主机名，两源分别为官方 CDN 与 poe2db 技能宝石图床。
const ALLOW = /^https:\/\/(web\.poecdn\.com|cdn\.poe2db\.tw)\//

const cacheDir = (): string => join(app.getPath('userData'), 'icon-cache')

/**
 * 特效素材打包目录（区分开发 / 打包，与 gamefiles/index.ts 的双路径规则一致）。
 * electron-builder.yml 已有 `files: resources/**` + `asarUnpack: resources/**`，
 * 素材随包落到 app.asar.unpacked/resources/fx-assets，无需额外配置。
 */
function fxAssetsDir(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'fx-assets')
    : join(app.getAppPath(), 'resources', 'fx-assets')
}

/**
 * 运行时同步（datasync gamedetails 域）下载的新素材根（userData/fx-assets）。
 * 读侧双根：userData 优先→打包 resources 回退，使同步补入的新宝石图标/悬浮底图即时生效，
 * 打包库随 App 更新时旧素材仍可回退。
 */
function userFxAssetsDir(): string {
  return join(app.getPath('userData'), 'fx-assets')
}

/** 解析素材相对路径到实际文件：userData 优先，其次打包 resources；均无则返回 null。 */
function resolveAssetFile(name: string): string | null {
  const userFile = join(userFxAssetsDir(), name)
  if (existsSync(userFile)) return userFile
  const bundledFile = join(fxAssetsDir(), name)
  if (existsSync(bundledFile)) return bundledFile
  return null
}

/** 允许作为一级子目录的分类名（与 resources/fx-assets 结构一致）。 */
const ASSET_DIRS = new Set(['skill-icons', 'hover-art', 'ui', 'ui-kit', 'item-icons', 'unique-icons', 'tree-icons', 'tree-sprites'])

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

/**
 * 处理 `pot-icon://r/<name>` 本地素材请求：
 * decodeURIComponent 还原路径，safeAssetName 校验（裸名或一级白名单子目录），
 * 命中读盘返回（长缓存 + 按扩展名 content-type），不存在返回 404。
 */
function handleLocalAsset(request: Request): Response {
  const enc = request.url.replace(new RegExp(`^${ICON_SCHEME}://r/`), '')
  const name = decodeURIComponent(enc)
  if (!safeAssetName(name)) return new Response('forbidden', { status: 403 })
  const file = resolveAssetFile(name) // userData 优先→打包 resources 回退
  if (!file) return new Response('not found', { status: 404 })
  return new Response(readFileSync(file), {
    headers: { 'content-type': assetContentType(name), 'cache-control': 'max-age=31536000' }
  })
}

/** app ready 前声明 scheme（standard + secure，使其可被 CSP img-src 接受） */
export function registerIconScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: ICON_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } }
  ])
}

/** app ready 后接管协议请求：本地命中直返，否则下载并落盘 */
export function registerIconProtocol(): void {
  const dir = cacheDir()
  mkdirSync(dir, { recursive: true })
  protocol.handle(ICON_SCHEME, async (request) => {
    try {
      // 本地素材分支：`r/<name>` 直接读盘，不走网络缓存逻辑。
      if (new RegExp(`^${ICON_SCHEME}://r/`).test(request.url)) return handleLocalAsset(request)

      const enc = request.url.replace(new RegExp(`^${ICON_SCHEME}://i/`), '')
      const url = Buffer.from(enc, 'base64').toString('utf8')
      if (!ALLOW.test(url)) return new Response('forbidden', { status: 403 })

      const file = join(dir, createHash('sha1').update(url).digest('hex') + '.img')
      const headers = { 'content-type': 'image/png', 'cache-control': 'max-age=31536000' }
      if (existsSync(file)) return new Response(readFileSync(file), { headers })

      const res = await fetchWithTimeout(url)
      if (!res.ok) return new Response('upstream error', { status: 502 })
      const buf = Buffer.from(await res.arrayBuffer())
      writeFileSync(file, buf)
      return new Response(buf, { headers: { ...headers, 'content-type': res.headers.get('content-type') ?? 'image/png' } })
    } catch (err) {
      return new Response(`icon error: ${(err as Error).message}`, { status: 500 })
    }
  })
}
