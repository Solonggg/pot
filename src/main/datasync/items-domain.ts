/**
 * 物品图鉴同步域（应用内数据同步 · 第三阶段）。
 * 复用构建管线抽出的抓取+解析+组装纯模块（../../../pipeline/lib/items.mjs buildItemDetails）
 * 与写库器（../../../pipeline/build-items/write-db.mjs writeItemDetails），运行时形态与管线等价：
 *   抓 CLASS_GROUPS 全部分类三语页 →「物品」标签页基础物品网格 → items[slug]={cls,group,icon?,en,cn?,tw?}
 *   → 素材本地化（图标下载到 userData/fx-assets/item-icons/，icon 改写为 "item-icons/<文件名>"）
 *   → DROP+重建 item_detail 表回灌。
 *
 * 抓取：不落磁盘缓存（每次取 poe2db 最新数据；单类某语言页失败重试一次，仍失败计入失败率不中止整域）。
 *   零产出 或 抓取失败率 >5% → 整域中止不落盘（withWritableDb 未触发，磁盘副本不变）。
 * 素材双根：新物品图标下载到 userData/fx-assets/item-icons；已存在于 userData 或打包 resources/fx-assets
 *   的不重复下载。读侧 icons/index.ts 按 userData 优先→resources 回退解析。
 * 缓存失效：由注册表 runDomain 换库后统一调 invalidateGameDb()→invalidateFxCache()（含 itemCache），
 *   本域不自行处理。
 * author: wangjie
 */
import { app } from 'electron'
import { createHash } from 'crypto'
import { existsSync, mkdirSync, statSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { pool } from '../../../pipeline/lib/pool.mjs'
import { buildItemDetails } from '../../../pipeline/lib/items.mjs'
import { writeItemDetails } from '../../../pipeline/build-items/write-db.mjs'
import { withWritableDb } from './db-writer'
import type { DataSyncProgress } from '@shared/ipc'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36'
/** 抓取失败率上限：超过即整域中止不落盘。 */
const MAX_FAIL_RATE = 0.05
/** 素材分类子目录（与 build-items 契约一致，读侧 icons/index.ts ASSET_DIRS 已含）。 */
const CAT_ITEM = 'item-icons'

/** userData 侧素材根（运行时同步下载目标，读侧优先）。 */
function userFxAssetsDir(): string {
  return join(app.getPath('userData'), 'fx-assets')
}
/** 打包侧素材根（读侧回退；与 icons/index.ts fxAssetsDir 一致）。 */
function bundledFxAssetsDir(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'fx-assets')
    : join(app.getAppPath(), 'resources', 'fx-assets')
}

/**
 * 抓单页文本（不缓存，取最新）。失败重试一次后抛错——由 buildItemDetails 逐语言 try/catch 捕获
 * 计入 fetchErrors（不中止整域），系统性故障由失败率阈值拦截。
 */
async function fetchText(url: string): Promise<{ text: string; cached: boolean }> {
  let lastErr = ''
  for (let attempt = 0; attempt <= 1; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml', 'accept-language': 'en-US,en;q=0.9' }
      })
      if (res.ok) return { text: await res.text(), cached: false }
      lastErr = `HTTP ${res.status}`
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e)
    }
  }
  throw new Error(lastErr || '抓取失败')
}

/** 下载二进制素材（图标）；失败重试一次，仍失败返回 null（该字段回退省略）。 */
async function fetchBinary(url: string): Promise<Buffer | null> {
  for (let attempt = 0; attempt <= 1; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          'user-agent': UA,
          accept: 'image/webp,image/*,*/*;q=0.8',
          // CDN 防盗链：无同源 Referer 返回 403。
          referer: 'https://poe2db.tw/'
        }
      })
      if (!res.ok) continue
      const buf = Buffer.from(await res.arrayBuffer())
      if (buf.length > 0) return buf
    } catch {
      /* 重试 */
    }
  }
  return null
}

/** 某素材相对路径是否已存在于任一根（userData 优先 / 打包回退），非空即视作已就绪。 */
function assetExists(rel: string): boolean {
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

/**
 * icon URL 集合 → "item-icons/<文件名>" 映射（basename 全小写；同名不同 URL 撞名加 sha1 前 8 位前缀）。
 * 与 pipeline/build-items/index.mjs mapItemIcons 逻辑一致（素材文件名契约零漂移）。
 */
function mapItemIcons(urls: Iterable<string>): Map<string, string> {
  const byBn = new Map<string, string[]>()
  for (const u of urls) {
    const bn = (u.split('/').pop() ?? '').toLowerCase()
    if (!byBn.has(bn)) byBn.set(bn, [])
    byBn.get(bn)!.push(u)
  }
  const urlToRel = new Map<string, string>()
  for (const [bn, us] of byBn) {
    if (us.length === 1) {
      urlToRel.set(us[0], `${CAT_ITEM}/${bn}`)
    } else {
      for (const u of us) {
        const h = createHash('sha1').update(u).digest('hex').slice(0, 8)
        urlToRel.set(u, `${CAT_ITEM}/${h}_${bn}`)
      }
    }
  }
  return urlToRel
}

/**
 * 执行物品图鉴域同步。push 上报进度（抓取按分类页 done/total，随后 assets/write 阶段标记）。
 * @param push 进度回调（datasync 注册表注入，广播到全部窗口）
 */
export async function runItemsSync(push: (ev: DataSyncProgress) => void): Promise<void> {
  // 1) 抓取 + 解析 + 组装（每分类一格）
  const result = await buildItemDetails({
    fetchText,
    pool,
    onProgress: ({ done, total }) => push({ domain: 'items', phase: 'fetch', done, total })
  })
  const { items, iconUrls, fetchErrors, perClass } = result

  // 抓取失败率 / 零产出守卫（超阈值即整域中止，磁盘副本不变）
  const attempts = perClass.length * 3 // 每分类三语页
  if (Object.keys(items).length === 0) {
    throw new Error('物品图鉴：零产出，疑似 poe2db 结构变化或网络故障，整域中止')
  }
  if (attempts > 0 && fetchErrors.length / attempts > MAX_FAIL_RATE) {
    const pct = ((fetchErrors.length / attempts) * 100).toFixed(1)
    throw new Error(`物品图鉴：抓取失败率 ${pct}% 超过 ${MAX_FAIL_RATE * 100}%，整域中止`)
  }

  // 2) 素材双根本地化：物品图标下载到 userData/fx-assets/item-icons
  push({ domain: 'items', phase: 'assets' })
  const urlToRel = mapItemIcons(iconUrls)
  const failedUrls = new Set<string>()
  await pool([...urlToRel.keys()], async (url: string) => {
    const rel = urlToRel.get(url) as string
    if (assetExists(rel)) return // 两根任一已有非空文件即跳过，不重复下载
    const buf = await fetchBinary(url)
    if (!buf) {
      failedUrls.add(url)
      return
    }
    const target = join(userFxAssetsDir(), rel)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, buf)
  })

  // 改写 icon：URL → "item-icons/<文件名>"；下载失败且两根均无 → 删字段（回退省略）
  for (const slug in items) {
    const it = items[slug] as { icon?: string }
    if (!it.icon) continue
    const rel = urlToRel.get(it.icon)
    if (rel && !failedUrls.has(it.icon)) it.icon = rel
    else delete it.icon
  }

  // 3) 写库：重建 item_base_detail + UPSERT item 脊柱(base/currency) + item_ref('poe2db-item') 回灌
  push({ domain: 'items', phase: 'write' })
  await withWritableDb((db) => {
    writeItemDetails(db, items)
  })
}
