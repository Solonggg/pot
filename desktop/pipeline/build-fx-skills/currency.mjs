/**
 * 通货详情写库编排（poe2db 三语）。抓取+解析+组装已上移至 ../lib/fx-currency.mjs（与 datasync
 * gamedetails 运行时域共用同一实现）；本文件仅注入 http.mjs 的 fetchText/pool、把产出写入
 * game.db 的 currency_detail 表并汇总 report，保持既有 buildCurrencyDetails({log,db}) 签名不变。
 *
 * 可独立运行：node pipeline/build-fx-skills/currency.mjs（自开 game.db 写库）。
 * author: wangjie
 */
import { DatabaseSync } from 'node:sqlite'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fetchText, pool } from './http.mjs'
import { writeCurrencyDetails } from './write-db.mjs'
import { buildCurrencyDetailsData } from '../lib/fx-currency.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const GAME_DB = resolve(ROOT, '../shared/data/game.db')

/**
 * 构建通货详情并写入 game.db 的 currency_detail 表。
 * @param {{log?: (...args:any[])=>void, db?: import('node:sqlite').DatabaseSync}} [opts]
 *        db 省略时自开 game.db（供独立运行）；orchestrated 由 index.mjs 传入共用句柄。
 * @returns {Promise<{report:object}>}
 */
export async function buildCurrencyDetails({ log = console.log, db } = {}) {
  const { details, report: buildReport } = await buildCurrencyDetailsData({ fetchText, pool, log })
  const { total, ok, skipped, failCount, fails, listPages, perPage, extraSlugs, fetch } = buildReport
  log(
    `通货 slug 并集: ${total}（列表页缓存命中 ${fetch.listCacheHits}/${listPages.length}，` +
      `额外 slug +${buildReport.extraAdded}）`
  )

  // 写库：db 由调用方传入则共用；独立运行时自开（写完自闭）
  const ownDb = !db
  if (ownDb) {
    if (!existsSync(GAME_DB)) {
      throw new Error(`找不到 ${GAME_DB}；请先运行 pipeline:modifier 建库`)
    }
    db = new DatabaseSync(GAME_DB)
  }
  let written
  try {
    written = writeCurrencyDetails(db, details)
  } finally {
    if (ownDb) db.close()
  }

  const report = {
    total, ok, written, skipped, failCount, fails, listPages, perPage, extraSlugs, fetch,
    output: { currency_detail: `${written} 行` }
  }
  log(
    `通货：成功 ${ok}/${total}（跳过 ${skipped}，容错记录 ${failCount} 条）；` +
      `详情页缓存命中 ${fetch.cacheHits} / 新抓 ${fetch.fetches}`
  )
  log(`写入 game.db currency_detail：${written} 行`)
  return { report }
}

// 独立入口：node pipeline/build-fx-skills/currency.mjs
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildCurrencyDetails().catch((e) => {
    console.error('❌ 通货管线失败:', e)
    process.exit(1)
  })
}
