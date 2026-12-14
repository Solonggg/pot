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
 * 素材双根：新物品图标下载到 userData/fx-assets/item-icons；已存在于 userData 或随包 shared/assets
 *   的不重复下载。读侧 icons/index.ts 按 userData 优先→shared/assets 回退解析。
 * 缓存失效：由注册表 runDomain 换库后统一调 invalidateGameDb()→invalidateFxCache()（含 itemCache），
 *   本域不自行处理。
 * author: wangjie
 */
import { pool } from '../../../pipeline/lib/pool.mjs'
import { buildItemDetails } from '../../../pipeline/lib/items.mjs'
import { writeItemDetails } from '../../../pipeline/build-items/write-db.mjs'
import { fetchWithTimeout } from '../lib/http'
import {
  POE2DB_UA,
  assetExists,
  fetchAssetBinary,
  mapCategoryIcons,
  writeUserAssetAtomic
} from './assets'
import { withWritableDb } from './db-writer'
import type { DataSyncProgress } from '@shared/ipc'

/** 抓取失败率上限：超过即整域中止不落盘。 */
const MAX_FAIL_RATE = 0.05
/** 素材分类子目录（与 build-items 契约一致，读侧 icons/index.ts ASSET_DIRS 已含）。 */
const CAT_ITEM = 'item-icons'

/**
 * 抓单页文本（不缓存，带 25s 超时）。失败重试一次后抛错——由 buildItemDetails 逐语言 try/catch 捕获
 * 计入 fetchErrors（不中止整域），系统性故障由失败率阈值拦截。
 */
async function fetchText(url: string): Promise<{ text: string; cached: boolean }> {
  let lastErr = ''
  for (let attempt = 0; attempt <= 1; attempt++) {
    try {
      const res = await fetchWithTimeout(
        url,
        {
          headers: { 'user-agent': POE2DB_UA, accept: 'text/html,application/xhtml+xml', 'accept-language': 'en-US,en;q=0.9' }
        },
        25_000
      )
      if (res.ok) return { text: await res.text(), cached: false }
      lastErr = `HTTP ${res.status}`
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e)
    }
  }
  throw new Error(lastErr || '抓取失败')
}

/**
 * 执行物品图鉴域同步。push 上报进度（抓取按分类页 done/total，随后 assets/write 阶段标记）。
 * @param push 进度回调（datasync 注册表注入，广播到全部窗口）
 */
export async function runItemsSync(push: (ev: DataSyncProgress) => void): Promise<void> {
  // 1) 抓取 + 解析 + 组装（每分类一格；追踪真实请求数作为失败率分母，覆盖分类页与详情补抓页）
  let totalFetches = 0
  const trackedFetch = async (url: string): Promise<{ text: string; cached: boolean }> => {
    totalFetches++
    return fetchText(url)
  }
  const result = await buildItemDetails({
    fetchText: trackedFetch,
    pool,
    onProgress: ({ done, total }) => push({ domain: 'items', phase: 'fetch', done, total })
  })
  const { items, iconUrls, fetchErrors, perClass } = result

  // 抓取失败率 / 零产出守卫（超阈值即整域中止，磁盘副本不变）
  const attempts = Math.max(totalFetches, perClass.length * 3)
  if (Object.keys(items).length === 0) {
    throw new Error('物品图鉴：零产出，疑似 poe2db 结构变化或网络故障，整域中止')
  }
  if (attempts > 0 && fetchErrors.length / attempts > MAX_FAIL_RATE) {
    const pct = ((fetchErrors.length / attempts) * 100).toFixed(1)
    throw new Error(`物品图鉴：抓取失败率 ${pct}% 超过 ${MAX_FAIL_RATE * 100}%，整域中止`)
  }

  // 2) 素材双根本地化：物品图标下载到 userData/fx-assets/item-icons（原子落盘）
  push({ domain: 'items', phase: 'assets' })
  const urlToRel = mapCategoryIcons(CAT_ITEM, iconUrls)
  const failedUrls = new Set<string>()
  await pool([...urlToRel.keys()], async (url: string) => {
    const rel = urlToRel.get(url) as string
    if (assetExists(rel)) return // 两根任一已有非空文件即跳过，不重复下载
    const buf = await fetchAssetBinary(url)
    if (!buf) {
      failedUrls.add(url)
      return
    }
    writeUserAssetAtomic(rel, buf)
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
