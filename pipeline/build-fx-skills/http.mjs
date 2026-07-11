/**
 * 带磁盘缓存的 HTTP 抓取层。
 *
 * 设计要点：
 *   - 全局 fetch（Node 18+），桌面浏览器 UA，避免被简单反爬拦截。
 *   - 响应按 URL 的 sha1 落盘到 cache/ 下（<hash>.html），命中即不再发请求——
 *     重跑管线不产生任何网络流量。
 *   - 单请求 30s 超时，失败自动重试 2 次（指数退避）。
 *   - 并发池上限 6，礼貌抓取 poe2db。
 *
 * author: wangjie
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const CACHE_DIR = resolve(HERE, 'cache')

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36'

const TIMEOUT_MS = 30_000
const RETRIES = 2
const CONCURRENCY = 6

if (!existsSync(CACHE_DIR)) mkdirSync(CACHE_DIR, { recursive: true })

/** URL → 缓存文件路径（按 sha1 命名）。 */
function cachePath(url) {
  const h = createHash('sha1').update(url).digest('hex')
  return resolve(CACHE_DIR, `${h}.html`)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * 抓取单个 URL 文本，优先读缓存。
 * @returns {Promise<{text:string, cached:boolean}>}
 */
export async function fetchText(url) {
  const cp = cachePath(url)
  if (existsSync(cp)) return { text: readFileSync(cp, 'utf8'), cached: true }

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
 * 并发跑一批任务（上限 CONCURRENCY）。
 * @param {T[]} items
 * @param {(item:T, idx:number)=>Promise<R>} worker
 * @returns {Promise<R[]>}
 * @template T,R
 */
export async function pool(items, worker) {
  const results = new Array(items.length)
  let next = 0
  async function run() {
    while (true) {
      const i = next++
      if (i >= items.length) return
      results[i] = await worker(items[i], i)
    }
  }
  const runners = []
  for (let k = 0; k < Math.min(CONCURRENCY, items.length); k++) runners.push(run())
  await Promise.all(runners)
  return results
}
