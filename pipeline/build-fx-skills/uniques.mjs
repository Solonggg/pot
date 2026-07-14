/**
 * 暗金详情写库编排（poe2db 三语 Unique_item）。抓取+解析+组装已上移至 ../lib/fx-uniques.mjs
 * （与 datasync gamedetails 运行时域共用同一实现）；本文件仅注入 http.mjs 的 fetchText/pool、
 * 把产出写入 game.db 的 unique_detail 表并汇总 report，保持既有 buildUniqueDetails({log,db}) 签名不变。
 *
 * 可独立运行：node pipeline/build-fx-skills/uniques.mjs（自开 game.db 写库）。
 * author: wangjie
 */
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fetchBinary, fetchText, pool } from './http.mjs'
import { writeUniqueDetails } from './write-db.mjs'
import { buildUniqueDetailsData } from '../lib/fx-uniques.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const GAME_DB = resolve(ROOT, 'resources/game.db')
const ASSETS_DIR = resolve(ROOT, 'resources/fx-assets')
/** 暗金图标分类子目录（与运行时 datasync + 读侧 icons/index.ts ASSET_DIRS 契约一致）。 */
const CAT_UNIQUE = 'unique-icons'

/**
 * icon URL 集合 → "unique-icons/<文件名>" 映射（basename 全小写；同名不同 URL 撞名加 sha1 前 8 位前缀）。
 * 与 build-items/index.mjs mapItemIcons、items-domain.ts 同套素材文件名契约（零漂移）。
 * @param {Iterable<string>} urls
 * @returns {Map<string,string>}
 */
export function mapUniqueIcons(urls) {
  const byBn = new Map()
  for (const u of urls) {
    const bn = (u.split('/').pop() ?? '').toLowerCase()
    if (!byBn.has(bn)) byBn.set(bn, [])
    byBn.get(bn).push(u)
  }
  const urlToRel = new Map()
  for (const [bn, us] of byBn) {
    if (us.length === 1) {
      urlToRel.set(us[0], `${CAT_UNIQUE}/${bn}`)
    } else {
      for (const u of us) {
        const h = createHash('sha1').update(u).digest('hex').slice(0, 8)
        urlToRel.set(u, `${CAT_UNIQUE}/${h}_${bn}`)
      }
    }
  }
  return urlToRel
}

/**
 * 构建暗金详情并写入 game.db 的 unique_detail 表；图标本地化下载到 resources/fx-assets/unique-icons/。
 * @param {{log?: (...args:any[])=>void, db?: import('node:sqlite').DatabaseSync}} [opts]
 *        db 省略时自开 game.db（供独立运行）；orchestrated 由 index.mjs 传入共用句柄。
 * @returns {Promise<{report:object}>}
 */
export async function buildUniqueDetails({ log = console.log, db } = {}) {
  const { details, iconUrls, report: buildReport } = await buildUniqueDetailsData({ fetchText, pool, log })
  const { total, ok, skipped, grpDist, failCount, fails, fetch } = buildReport
  log(`暗金总数: ${total}（列表页缓存命中 ${fetch.listCacheHits}/3）；分组 ${JSON.stringify(grpDist)}`)

  // 图标本地化：下载 unique-icons/，details.icon 由 CDN URL 改写为 "unique-icons/<文件名>"（下载失败删字段）。
  const iconDir = resolve(ASSETS_DIR, CAT_UNIQUE)
  if (!existsSync(iconDir)) mkdirSync(iconDir, { recursive: true })
  const urlToRel = mapUniqueIcons(iconUrls)
  let dlOk = 0
  let dlSkip = 0
  const dlFail = []
  await pool([...iconUrls], async (url) => {
    const rel = urlToRel.get(url)
    const target = resolve(ASSETS_DIR, rel)
    if (existsSync(target) && statSync(target).size > 0) {
      dlSkip++
      return
    }
    try {
      const { buffer } = await fetchBinary(url)
      writeFileSync(target, buffer)
      dlOk++
    } catch (e) {
      dlFail.push({ url, file: rel, error: e.message })
      urlToRel.delete(url)
    }
  })
  for (const nameEn in details) {
    const d = details[nameEn]
    if (!d.icon) continue
    const rel = urlToRel.get(d.icon)
    if (rel) d.icon = rel
    else delete d.icon
  }
  const iconCovered = Object.values(details).filter((d) => d.icon).length
  log(
    `暗金图标：下载 ${dlOk} / 跳过 ${dlSkip} / 失败 ${dlFail.length}；覆盖 ${iconCovered}/${ok}`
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
    written = writeUniqueDetails(db, details)
  } finally {
    if (ownDb) db.close()
  }

  const report = {
    total, ok, written, skipped, grpDist, failCount, fails, fetch,
    icons: { covered: iconCovered, downloaded: dlOk, skipped: dlSkip, failed: dlFail.length, failSample: dlFail.slice(0, 10) },
    output: { unique_detail: `${written} 行`, 'fx-assets/unique-icons/': `${iconCovered} 覆盖` }
  }
  log(
    `暗金：成功 ${ok}/${total}（跳过 ${skipped}，容错记录 ${failCount} 条）；` +
      `详情页缓存命中 ${fetch.cacheHits} / 新抓 ${fetch.fetches}`
  )
  log(`写入 game.db unique_detail：${written} 行`)
  return { report }
}

// 独立入口：node pipeline/build-fx-skills/uniques.mjs
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildUniqueDetails().catch((e) => {
    console.error('❌ 暗金管线失败:', e)
    process.exit(1)
  })
}
