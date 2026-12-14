/**
 * 做装数据同步域（应用内数据同步 · 第二阶段）。
 * 复用构建管线的抓取+解析+聚合纯模块（../../../pipeline/lib/craft-scrape.mjs）与写库器
 * （../../../pipeline/build-craft/write-db.mjs），运行时形态等价于管线正常抓取流：
 *   1. 读当前生效库：stat 流（英文模板→id）+ 导出互斥组快照（本地维护的游戏机制知识，只活在 game.db 里）；
 *   2. poe2db 各类别页重抓（不落磁盘缓存，取最新数据；礼貌限速 + 单页失败重试）→ 聚合 classes
 *      + tags/weights（逐条 fossil_no / 变体页维度 DropChance，v5 换源后随抓取活水更新）；
 *   3. withWritableDb 内 writeCraftDb 清空做装 solver 域并重写，互斥组由第 1 步导出快照回灌。
 * 任一类别页网络失败即整域中止（withWritableDb 未触发，磁盘副本不变）；404 属正常缺页跳过。
 * author: wangjie
 */
import { aggregateCraftClasses, BASES, normKey } from '../../../pipeline/lib/craft-scrape.mjs'
import { writeCraftDb, type CraftAux } from '../../../pipeline/build-craft/write-db.mjs'
import { statStreamSql } from '../../../pipeline/lib/schema.mjs'
import { fetchWithTimeout } from '../lib/http'
import { withGameDb } from '../gamedata/sqlite'
import { withWritableDb } from './db-writer'
import type { DataSyncProgress } from '@shared/ipc'

/** sql.js 只读结果最小结构。 */
type SqlValue = string | number | Uint8Array | null
interface SqlJsReadDb {
  exec(sql: string): { columns: string[]; values: SqlValue[][] }[]
}

const POE2DB = 'https://poe2db.tw'
const UA = 'pot/0.1'
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/**
 * 从当前生效库导出互斥组快照（modifier_exclusion → string[][]，按 group_no 升序）。
 * 互斥组是本地维护的游戏机制知识（跨 family 互斥，poe2db ModFamilyList 表达不了），只活在 game.db 里，
 * 写回前必须先导出。weights/tags 自 v5 起由 aggregateCraftClasses 聚合 poe2db 直出，不再快照回灌。
 * 纯函数，供单测直接驱动。
 */
export function exportCraftExclusions(db: SqlJsReadDb): string[][] {
  const rows = (sql: string): SqlValue[][] => {
    const r = db.exec(sql)
    return r.length ? r[0].values : []
  }
  const exclMap = new Map<number, string[]>()
  for (const r of rows('SELECT group_no, tmpl_key FROM modifier_exclusion ORDER BY group_no')) {
    const gno = r[0] == null ? 0 : Number(r[0])
    const key = r[1] == null ? '' : String(r[1])
    const list = exclMap.get(gno)
    if (list) list.push(key)
    else exclMap.set(gno, [key])
  }
  return [...exclMap.keys()].sort((a, b) => a - b).map((k) => exclMap.get(k) as string[])
}

/** 抓单类别页（不缓存，带 25s 超时）；404 视为正常缺页返回 null，网络/HTTP 错误重试后仍失败则抛错。 */
async function fetchCraftPage(page: string, lang = 'us'): Promise<string | null> {
  let lastErr = ''
  for (let attempt = 1; attempt <= 3; attempt++) {
    await sleep(400 * attempt) // 礼貌限速 + 退避
    let res: Response
    try {
      res = await fetchWithTimeout(`${POE2DB}/${lang}/${page}`, { headers: { 'User-Agent': UA } }, 25_000)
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
  // 1. 读当前生效库：英文模板→stat id 索引 + 互斥组快照（本地机制知识，写回前先导出，绝不丢）
  const enToStat = new Map<string, string>()
  const exclusions = await withGameDb((rdb) => {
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
    return exportCraftExclusions(rdb)
  })

  // 2. 抓取 poe2db 各类别页 + 聚合（任一网络失败抛错整域中止）；tags/weights 随聚合直出（v5 换源）
  const statId = (textEn: string): string | null => enToStat.get(normKey(textEn)) ?? null
  const { classes, tags, weights, textCn, pools } = await aggregateCraftClasses({
    targets: BASES,
    fetchPage: (page) => fetchCraftPage(page),
    fetchPageCn: (page) => fetchCraftPage(page, 'cn'),
    fetchPageTw: (page) => fetchCraftPage(page, 'tw'),
    statId,
    onPage: ({ done, total }) => push({ domain: 'craft', phase: 'fetch', done, total })
  })

  // 产出守卫：poe2db 结构变更导致空产出或大量类别缺失时中止，绝不把空库覆盖到 userData/game.db
  const totalMods = Object.values(classes as Record<string, { prefix?: unknown[]; suffix?: unknown[] }>).reduce(
    (sum, c) => sum + (c.prefix?.length ?? 0) + (c.suffix?.length ?? 0),
    0
  )
  if (Object.keys(classes).length < 10 || totalMods < 500) {
    throw new Error(`做装数据异常（仅 ${Object.keys(classes).length} 类 / ${totalMods} 条词缀），疑似 poe2db 页面改版，整域中止`)
  }

  // 3. 写库：清空做装 8 表 + 重写；tags/weights 用本次聚合，互斥组由第 1 步导出快照回灌
  push({ domain: 'craft', phase: 'write' })
  const version = `poe2-craft-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}`
  const aux: CraftAux = { weights, tags, exclusions, textCn, pools }
  await withWritableDb((db) => {
    db.exec('PRAGMA foreign_keys = ON')
    writeCraftDb(db, { version, builtAt: new Date().toISOString(), classes }, aux)
  })
}
