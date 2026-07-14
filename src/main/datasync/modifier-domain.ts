/**
 * 词缀词库同步域（应用内数据同步 · 第一阶段）。
 * 复用构建管线的抓取 + 变换纯模块（../../../pipeline/lib/*），运行时不含 poe2db 增强
 * （item cn 退化为 OpenCC 直译，够词缀检索用；名称精修仍以打包库为准，随 App 更新）。
 * 流程：fetch 五端点 → transform → withWritableDb 内 DROP modifier 11 表 + 重建 DDL + 回灌 writeModifierDb。
 * 任一端点失败即整域中止（withWritableDb 未触发，磁盘副本不变）。
 * author: wangjie
 */
import { fetchModifierEndpoints } from '../../../pipeline/lib/modifier-fetch.mjs'
import { transformModifier } from '../../../pipeline/lib/modifier-transform.mjs'
import { writeModifierDb } from '../../../pipeline/build-modifier/write-db.mjs'
import { MODIFIER_DDL, MODIFIER_TABLES } from '../../../pipeline/lib/schema.mjs'
import { tw2s } from '../l10n/opencc'
import { withWritableDb, type WriterDb } from './db-writer'
import type { DataSyncProgress } from '@shared/ipc'

/** DROP 前从库快照 craft-data 源的通货名（currency_alias source='craft-data'）——供 writeModifierDb 回灌。
 *  craft-data 现为构建期数据，运行时唯一来源即打包库；重建时原样保留（manual/poe2scout 由 writeModifierDb 硬编码补齐）。 */
function snapshotCraftNames(db: WriterDb): Record<string, { cn: string; tw: string }> {
  const out: Record<string, { cn: string; tw: string }> = {}
  for (const r of db.prepare("SELECT name_en, name_cn, name_tw FROM currency_alias WHERE source='craft-data'").all()) {
    out[String(r.name_en)] = { cn: (r.name_cn as string | null) ?? String(r.name_en), tw: (r.name_tw as string | null) ?? String(r.name_en) }
  }
  return out
}

/** DROP 前从库快照通货游戏内表述（currency_effect 表整表，全部 craft-data 源）——供 writeModifierDb 回灌。 */
function snapshotCraftEffects(db: WriterDb): Record<string, { en: string | null; cn: string | null; tw: string | null; source: string }> {
  const out: Record<string, { en: string | null; cn: string | null; tw: string | null; source: string }> = {}
  for (const r of db.prepare('SELECT name_en, effect_en, effect_cn, effect_tw, source FROM currency_effect').all()) {
    out[String(r.name_en)] = {
      en: (r.effect_en as string | null) ?? null,
      cn: (r.effect_cn as string | null) ?? null,
      tw: (r.effect_tw as string | null) ?? null,
      source: (r.source as string | null) ?? 'craft-data'
    }
  }
  return out
}

/**
 * 执行词库域同步。push 上报阶段进度（fetch 每端点一格 / write 一格）。
 * @param push 进度回调（datasync 注册表注入，广播到全部窗口）
 */
export async function runModifierSync(push: (ev: DataSyncProgress) => void): Promise<void> {
  // 1. 抓取五端点（EN + TW），任一失败抛错整域中止
  const raw = await fetchModifierEndpoints({
    onEndpoint: ({ done, total }) => push({ domain: 'modifier', phase: 'fetch', done, total })
  })

  // 2. 原始 JSON → modifierJson（运行时无 poe2db 词典，cn 走 OpenCC 繁→简）
  const cn = tw2s()
  const { modifierJson } = transformModifier(raw, { cn: (t: string | null) => (t == null ? null : cn(t)) })

  // 3. 写库：先快照 craft-data 源通货名/表述（DROP 前从现库读，运行时唯一来源即打包库）→
  //    DROP modifier 11 表 → 重建 DDL → 回灌（createSchema:false，不触做装/异界域与共享 meta 表）
  push({ domain: 'modifier', phase: 'write' })
  await withWritableDb((db) => {
    const craftNames = snapshotCraftNames(db)
    const craftEffects = snapshotCraftEffects(db)
    for (const t of MODIFIER_TABLES) db.exec(`DROP TABLE IF EXISTS ${t}`)
    db.exec(MODIFIER_DDL)
    writeModifierDb(db, modifierJson, craftNames, craftEffects, { createSchema: false })
  })
}
