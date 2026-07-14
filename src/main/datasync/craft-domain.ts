/**
 * 做装数据同步域（应用内数据同步 · 第二阶段）。
 * 复用构建管线的抓取+解析+聚合纯模块（../../../pipeline/lib/craft-scrape.mjs）与写库器
 * （../../../pipeline/build-craft/write-db.mjs），运行时形态等价于管线 `--community` 跑法：
 *   1. 读当前生效库：stat 流（英文模板→id）+ 导出社区三表 {weights,exclusions,tags}；
 *   2. poe2db 各类别页重抓（不落磁盘缓存，取最新数据；礼貌限速 + 单页失败重试）→ 聚合 classes；
 *   3. withWritableDb 内 writeCraftDb 清空做装 solver 域并重写，社区三表由第 1 步导出的快照回灌——
 *      modifier_weight/modifier_exclusion/modifier_tag(source='community') 数据只活在 game.db 里
 *      （assets 三 JSON 已删），绝不能丢，故先导出再合并回写。
 * 任一类别页网络失败即整域中止（withWritableDb 未触发，磁盘副本不变）；404 属正常缺页跳过。
 * author: wangjie
 */
import { aggregateCraftClasses, BASES, normKey } from '../../../pipeline/lib/craft-scrape.mjs'
import { writeCraftDb, type CraftCommunity } from '../../../pipeline/build-craft/write-db.mjs'
import { statStreamSql } from '../../../pipeline/lib/schema.mjs'
import { openGameDb } from '../gamedata/sqlite'
import { withWritableDb } from './db-writer'
import type { DataSyncProgress } from '@shared/ipc'

/** sql.js 只读结果最小结构。 */
type SqlValue = string | number | Uint8Array | null
interface SqlJsReadDb {
  exec(sql: string): { columns: string[]; values: SqlValue[][] }[]
}

const POE2DB = 'https://poe2db.tw/us'
const UA = 'pot/0.1'
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/**
 * 从当前生效库导出社区三表快照（等价管线 --community 输入形状）。
 * modifier_weight → { base:{ gen:{ tmplKey:[T1,T2,...] } } }；modifier_exclusion → string[][]；
 * modifier_tag(source='community') → { byStat, byFamily }。与 shared/gamedb/load.ts 的 loadCraft 展开逻辑一致（零漂移）。
 * 纯函数，供单测直接驱动。
 */
export function exportCraftCommunity(db: SqlJsReadDb): CraftCommunity {
  const rows = (sql: string): SqlValue[][] => {
    const r = db.exec(sql)
    return r.length ? r[0].values : []
  }
  const s = (v: SqlValue): string => (v == null ? '' : String(v))
  const num = (v: SqlValue): number => (v == null ? 0 : Number(v))

  // modifier_weight（v4：原 craft_weight 改名，社区快照原样保留）
  const weights: CraftCommunity['weights'] = {}
  for (const r of rows('SELECT base, gen, tmpl_key, tier, weight FROM modifier_weight ORDER BY base, gen, tmpl_key, tier')) {
    const base = s(r[0])
    const gen = s(r[1])
    const key = s(r[2])
    const tier = num(r[3])
    const w = num(r[4])
    const byGen = (weights[base] ??= {})
    const byKey = (byGen[gen] ??= {})
    const arr = (byKey[key] ??= [])
    arr[tier - 1] = w
  }

  // modifier_exclusion → string[][]（按 group_no 升序）
  const exclMap = new Map<number, string[]>()
  for (const r of rows('SELECT group_no, tmpl_key FROM modifier_exclusion ORDER BY group_no')) {
    const gno = num(r[0])
    const list = exclMap.get(gno)
    if (list) list.push(s(r[1]))
    else exclMap.set(gno, [s(r[1])])
  }
  const exclusions = [...exclMap.keys()].sort((a, b) => a - b).map((k) => exclMap.get(k) as string[])

  // modifier_tag（source='community'）→ { byStat, byFamily }。
  // 键格式还原：writeCraftDb 对 kind=stat 的纯数字键加了 'stat_' 前缀，导出时剥回原 bare 数字键（与 writeCraftDb 回填对称，零漂移）。
  const tags: { byStat: Record<string, string[]>; byFamily: Record<string, string[]> } = { byStat: {}, byFamily: {} }
  for (const r of rows("SELECT kind, key, tag FROM modifier_tag WHERE source='community'")) {
    const kind = s(r[0])
    let key = s(r[1])
    if (kind === 'stat' && /^stat_\d+$/.test(key)) key = key.slice(5)
    const bucket = kind === 'stat' ? tags.byStat : tags.byFamily
    ;(bucket[key] ??= []).push(s(r[2]))
  }

  return { weights, exclusions, tags }
}

/** 抓单类别页（不缓存，取最新）；404 视为正常缺页返回 null，网络/HTTP 错误重试后仍失败则抛错。 */
async function fetchCraftPage(page: string): Promise<string | null> {
  let lastErr = ''
  for (let attempt = 1; attempt <= 3; attempt++) {
    await sleep(400 * attempt) // 礼貌限速 + 退避
    let res: Response
    try {
      res = await fetch(`${POE2DB}/${page}`, { headers: { 'User-Agent': UA } })
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e)
      continue
    }
    if (res.status === 404) return null // 页面随版本增减，404 正常跳过
    if (res.ok) return await res.text()
    lastErr = `HTTP ${res.status}`
  }
  throw new Error(`抓取做装页失败 ${page}: ${lastErr}`)
}

/**
 * 执行做装域同步。push 上报进度（每类别页一格 fetch tick / 写入一格）。
 * @param push 进度回调（datasync 注册表注入，广播到全部窗口）
 */
export async function runCraftSync(push: (ev: DataSyncProgress) => void): Promise<void> {
  // 1. 读当前生效库：英文模板→stat id 索引 + 社区三表快照（写回前先导出，绝不丢）
  const enToStat = new Map<string, string>()
  let community: CraftCommunity
  const rdb = (await openGameDb()) as unknown as SqlJsReadDb & { close(): void }
  try {
    const res = rdb.exec(statStreamSql())
    if (res.length) {
      const { columns, values } = res[0]
      const iId = columns.indexOf('id')
      const iEn = columns.indexOf('text_en')
      for (const row of values) {
        const k = normKey(String(row[iEn] ?? ''))
        const id = String(row[iId] ?? '')
        if (k && !enToStat.has(k)) enToStat.set(k, id)
      }
    }
    community = exportCraftCommunity(rdb)
  } finally {
    rdb.close()
  }

  // 2. 抓取 poe2db 各类别页 + 聚合（任一网络失败抛错整域中止）
  const statId = (textEn: string): string | null => enToStat.get(normKey(textEn)) ?? null
  const { classes } = await aggregateCraftClasses({
    targets: BASES,
    fetchPage: fetchCraftPage,
    statId,
    onPage: ({ done, total }) => push({ domain: 'craft', phase: 'fetch', done, total })
  })

  // 3. 写库：清空做装 8 表 + 重写；社区三表由第 1 步导出快照回灌（等价管线 --community）
  push({ domain: 'craft', phase: 'write' })
  const version = `poe2-craft-${new Date().toISOString().slice(0, 10)}`
  await withWritableDb((db) => {
    db.exec('PRAGMA foreign_keys = ON')
    writeCraftDb(db, { version, builtAt: new Date().toISOString(), classes }, community)
  })
}
