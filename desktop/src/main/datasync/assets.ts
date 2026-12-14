/**
 * 运行时同步（datasync）共用素材下载与路径工具：
 * 供 items-domain 与 gamedetails-domain 共用，消除重复实现与非原子落盘风险。
 * author: wangjie
 */
import { app } from 'electron'
import { createHash } from 'crypto'
import { existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { fetchWithTimeout } from '../lib/http'
import { sharedPath } from '../lib/paths'

export const POE2DB_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36'

/** userData 侧素材根（运行时同步下载目标，读侧优先）。 */
export function userFxAssetsDir(): string {
  return join(app.getPath('userData'), 'fx-assets')
}

/** 随包素材根 shared/assets（读侧回退；与 icons/index.ts 一致）。 */
export function bundledFxAssetsDir(): string {
  return sharedPath('assets')
}

/** 某素材相对路径是否已存在于任一根（userData 优先 / 打包回退），非空即视作已就绪。 */
export function assetExists(rel: string): boolean {
  for (const root of [userFxAssetsDir(), bundledFxAssetsDir()]) {
    const p = join(root, rel)
    try {
      if (existsSync(p) && statSync(p).size > 0) return true
    } catch {
      /* 忽略 */
    }
  }
  return false
}

/** 下载二进制素材（图标 / 悬浮底图），带 25s 超时与 1 次重试；失败返回 null。 */
export async function fetchAssetBinary(url: string, timeoutMs = 25_000): Promise<Buffer | null> {
  for (let attempt = 0; attempt <= 1; attempt++) {
    try {
      const res = await fetchWithTimeout(
        url,
        {
          headers: {
            'user-agent': POE2DB_UA,
            accept: 'image/webp,image/*,*/*;q=0.8',
            referer: 'https://poe2db.tw/'
          }
        },
        timeoutMs
      )
      if (!res.ok) continue
      const buf = Buffer.from(await res.arrayBuffer())
      if (buf.length > 0) return buf
    } catch {
      /* 重试 */
    }
  }
  return null
}

/** 原子写素材字节到 userData/fx-assets/<rel>，避免半截文件永久跳过重试。 */
export function writeUserAssetAtomic(rel: string, buf: Buffer): void {
  const target = join(userFxAssetsDir(), rel)
  mkdirSync(dirname(target), { recursive: true })
  const tmp = `${target}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`
  writeFileSync(tmp, buf)
  renameSync(tmp, target)
}

/** 提取 URL 干净 basename（剥离 ?query / #hash 并转小写，防 Windows 非法文件名）。 */
function cleanBasename(url: string): string {
  const stripped = url.split(/[?#]/, 1)[0]
  return (stripped.split('/').pop() ?? '').toLowerCase()
}

/**
 * 图标 URL 集合 → "<cat>/<文件名>" 映射（basename 全小写；同名不同 URL 撞名加 sha1 前 8 位前缀）。
 * 与 pipeline/build-items 与 build-fx-skills 素材文件名契约一致。
 */
export function mapCategoryIcons(cat: string, urls: Iterable<string>): Map<string, string> {
  const byBn = new Map<string, string[]>()
  for (const u of urls) {
    const bn = cleanBasename(u)
    if (!bn) continue
    const list = byBn.get(bn)
    if (list) list.push(u)
    else byBn.set(bn, [u])
  }
  const urlToRel = new Map<string, string>()
  for (const [bn, us] of byBn) {
    if (us.length === 1) {
      urlToRel.set(us[0], `${cat}/${bn}`)
    } else {
      for (const u of us) {
        const h = createHash('sha1').update(u).digest('hex').slice(0, 8)
        urlToRel.set(u, `${cat}/${h}_${bn}`)
      }
    }
  }
  return urlToRel
}
