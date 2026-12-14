/**
 * 词缀词库同步域（应用内数据同步 · 第一阶段）。
 * 复用构建管线的抓取 + 变换纯模块（../../../pipeline/lib/*），运行时不含 poe2db 增强
 * （item cn 退化为 OpenCC 直译，够词缀检索用；名称精修仍以打包库为准，随 App 更新）。
 * 流程：fetch 五端点 → transform → withWritableDb 内 DROP modifier 9 表 + 重建 DDL + 回灌 writeModifierDb。
 * 任一端点失败即整域中止（withWritableDb 未触发，磁盘副本不变）。
 * author: wangjie
 */
import { fetchModifierEndpoints } from '../../../pipeline/lib/modifier-fetch.mjs'
import { transformModifier } from '../../../pipeline/lib/modifier-transform.mjs'
import { writeModifierDb } from '../../../pipeline/build-modifier/write-db.mjs'
import { MODIFIER_DDL, MODIFIER_TABLES } from '../../../pipeline/lib/schema.mjs'
import { tw2s } from '../l10n/opencc'
import { fetchWithTimeout } from '../lib/http'
import { withWritableDb, type WriterDb } from './db-writer'
import type { DataSyncProgress } from '@shared/ipc'

/** DROP 前从库快照本地译名词典（item_term source='local'）——供 writeModifierDb 回灌。
 *  本地词典为构建期数据（pipeline/lib/data/currency-names-local.json），运行时唯一来源即打包库；
 *  重建时原样保留（poe2scout/manual 由 writeModifierDb 硬编码补齐）。 */
function snapshotCraftNames(db: WriterDb): Record<string, { cn: string; tw: string }> {
  const out: Record<string, { cn: string; tw: string }> = {}
  for (const r of db.prepare("SELECT term_en, term_cn, term_tw FROM item_term WHERE source='local'").all()) {
    out[String(r.term_en)] = { cn: (r.term_cn as string | null) ?? String(r.term_en), tw: (r.term_tw as string | null) ?? String(r.term_en) }
  }
  return out
}

/**
 * 执行词库域同步。push 上报阶段进度（fetch 每端点一格 / write 一格）。
 * @param push 进度回调（datasync 注册表注入，广播到全部窗口）
 */
export async function runModifierSync(push: (ev: DataSyncProgress) => void): Promise<void> {
  // 1. 抓取五端点（EN + TW，带 30s 超时），任一失败抛错整域中止
  const raw = await fetchModifierEndpoints({
    fetchImpl: (url, init) => fetchWithTimeout(String(url), init, 30_000),
    onEndpoint: ({ done, total }) => push({ domain: 'modifier', phase: 'fetch', done, total })
  })

  // 2. 原始 JSON → modifierJson（运行时无 poe2db 词典，cn 走 OpenCC 繁→简）
  const cn = tw2s()
  const { modifierJson } = transformModifier(raw, { cn: (t: string | null) => (t == null ? null : cn(t)) })

  // 3. 写库：先快照 craft-data 源通货名/表述（DROP 前从现库读，运行时唯一来源即打包库）→
  //    DROP modifier 9 表 → 重建 DDL → 回灌（createSchema:false，不触做装/异界域与共享 meta 表）
  push({ domain: 'modifier', phase: 'write' })
  await withWritableDb((db) => {
    const craftNames = snapshotCraftNames(db)
    for (const t of MODIFIER_TABLES) db.exec(`DROP TABLE IF EXISTS ${t}`)
    db.exec(MODIFIER_DDL)
    writeModifierDb(db, modifierJson, craftNames, { createSchema: false })
  })
}
