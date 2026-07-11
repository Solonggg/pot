/**
 * 图标本地缓存协议 pot-icon://
 * 两个分支：
 *  - `i/<b64url>`：官方 CDN 图标（货币 / 行情）首次访问时下载到 userData/icon-cache，
 *    之后离线读本地文件，渲染进程不再直接引用网络链接。白名单 web.poecdn.com（货币/行情）
 *    与 cdn.poe2db.tw（历史技能宝石图床），防协议被滥用拉取任意地址。
 *  - `r/<name>`：随包分发的本地特效素材（resources/fx-assets/），name 为全小写文件名、
 *    无子目录；直接读盘返回，不走网络。技能/宝石图标改由此分支承载。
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
 * 特效素材目录（区分开发 / 打包，与 gamefiles/index.ts 的双路径规则一致）。
 * electron-builder.yml 已有 `files: resources/**` + `asarUnpack: resources/**`，
 * 素材随包落到 app.asar.unpacked/resources/fx-assets，无需额外配置。
 */
function fxAssetsDir(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'fx-assets')
    : join(app.getAppPath(), 'resources', 'fx-assets')
}

/**
 * 处理 `pot-icon://r/<name>` 本地素材请求：
 * decodeURIComponent 还原文件名，拒绝含 `/` `\` `..` `:` 的输入（防路径穿越），
 * 命中读盘返回（长缓存），不存在返回 404。
 */
function handleLocalAsset(request: Request): Response {
  const enc = request.url.replace(new RegExp(`^${ICON_SCHEME}://r/`), '')
  const name = decodeURIComponent(enc)
  if (/[/\\:]|\.\./.test(name)) return new Response('forbidden', { status: 403 })
  const file = join(fxAssetsDir(), name)
  if (!existsSync(file)) return new Response('not found', { status: 404 })
  return new Response(readFileSync(file), {
    headers: { 'content-type': 'image/webp', 'cache-control': 'max-age=31536000' }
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
