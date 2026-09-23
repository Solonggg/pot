/**
 * 带磁盘缓存的 HTTP 抓取层。
 *
 * 设计要点：
 *   - 全局 fetch（Node 18+），桌面浏览器 UA，避免被简单反爬拦截。
 *   - 文本响应按 URL 的 sha1 落盘到 cache/ 下（<hash>.html）；二进制素材（图标 /
 *     悬浮底图）落盘为 <hash>.bin。命中即不再发请求——重跑管线不产生任何网络流量。
 *   - 单请求 30s 超时，失败自动重试 2 次（指数退避）。
 *   - 并发池上限 6，礼貌抓取 poe2db。
 *
 * author: wangjie
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pool } from '../lib/pool.mjs'

// pool 已上移至 ../lib/pool.mjs（与 datasync gamedetails 运行时域共用）；此处 re-export 保持既有导入点不变。
export { pool }

const HERE = dirname(fileURLToPath(import.meta.url))
const CACHE_DIR = resolve(HERE, 'cache')

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36'

const TIMEOUT_MS = 30_000
const RETRIES = 2

if (!existsSync(CACHE_DIR)) mkdirSync(CACHE_DIR, { recursive: true })

/** URL → 文本缓存文件路径（按 sha1 命名）。 */
function cachePath(url) {
  const h = createHash('sha1').update(url).digest('hex')
  return resolve(CACHE_DIR, `${h}.html`)
}

/** URL → 二进制缓存文件路径（按 sha1 命名，.bin 与文本缓存区分）。 */
function cacheBinPath(url) {
  const h = createHash('sha1').update(url).digest('hex')
  return resolve(CACHE_DIR, `${h}.bin`)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// POT_REFRESH=1：游戏更新后重跑用，文本页面忽略旧缓存、每个 URL 本次运行重新抓一次并覆盖缓存
const REFRESH = process.env.POT_REFRESH === '1'
const refreshed = new Set()

/**
 * 抓取单个 URL 文本，优先读缓存（POT_REFRESH=1 时本次运行首次访问该 URL 不读缓存）。
 * @returns {Promise<{text:string, cached:boolean}>}
 */
export async function fetchText(url) {
  const cp = cachePath(url)
  if (existsSync(cp) && (!REFRESH || refreshed.has(url))) return { text: readFileSync(cp, 'utf8'), cached: true }

  let lastErr
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    if (attempt > 0) await sleep(500 * attempt)
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
    try {
      const res = await fetch(url, {
        headers: {
          'user-agent': UA,
          accept: 'text/html,application/xhtml+xml',
          'accept-language': 'en-US,en;q=0.9'
        },
        signal: ctrl.signal
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const text = await res.text()
      writeFileSync(cp, text)
      refreshed.add(url)
      return { text, cached: false }
    } catch (e) {
      lastErr = e
    } finally {
      clearTimeout(timer)
    }
  }
  throw new Error(`抓取失败 ${url}: ${lastErr && lastErr.message}`)
}

/**
 * 抓取单个 URL 的二进制内容（图标 / 悬浮底图），优先读缓存。
 * 空响应视为失败并触发重试；重试用尽后抛错，由调用方决定回退。
 * @returns {Promise<{buffer:Buffer, cached:boolean}>}
 */
export async function fetchBinary(url) {
  const cp = cacheBinPath(url)
  if (existsSync(cp)) {
    const buffer = readFileSync(cp)
    if (buffer.length > 0) return { buffer, cached: true }
    // 缓存为空文件（历史残留）：忽略缓存，重新抓取。
  }

  let lastErr
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    if (attempt > 0) await sleep(500 * attempt)
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
    try {
      const res = await fetch(url, {
        headers: {
          'user-agent': UA,
          accept: 'image/webp,image/*,*/*;q=0.8',
          'accept-language': 'en-US,en;q=0.9',
          // CDN 对图片启用防盗链：无同源 Referer 会返回 403，带上即放行。
          referer: 'https://poe2db.tw/'
        },
        signal: ctrl.signal
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const buffer = Buffer.from(await res.arrayBuffer())
      if (buffer.length === 0) throw new Error('空响应')
      writeFileSync(cp, buffer)
      return { buffer, cached: false }
    } catch (e) {
      lastErr = e
    } finally {
      clearTimeout(timer)
    }
  }
  throw new Error(`抓取失败 ${url}: ${lastErr && lastErr.message}`)
}
