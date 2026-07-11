/**
 * 暗金详情数据构建（poe2db 三语 Unique_item）。
 *
 * 流程：
 *   1) 抓三语列表页 → slug 并集（图标锚 UniqueItems UniqueItem）；
 *   2) 抓每个 slug 的三语详情页，解析首个 UniquePopup；
 *   3) 写入 resources/game.db 的 unique_detail 表：
 *        (name_en PK, base_en, tt_en/tt_cn/tt_tw)，tt_* 存该语言 { lines } 的 JSON。
 *      键 = 官方英文名（us popup 的物品名，与 poe2scout 暗金条目 name 对齐）；
 *      base = us 页基底名。
 *
 * 容错约定：
 *   - us 详情页抓取 / 解析失败 → 无法建键，整个暗金跳过并记入 fail 清单；
 *   - cn / tw 失败 → 仅缺该语言，同样记入 fail 清单（reason 带语言）；
 *   - nameEn 撞键（同名条目）→ 保留先到者，后到记入 fail 清单。
 *
 * 抓取复用 http.mjs（磁盘缓存 / 并发池 / UA），重跑零流量。
 * 可独立运行：node pipeline/build-fx-skills/uniques.mjs（自开 game.db 写库）
 *
 * author: wangjie
 */
import { DatabaseSync } from 'node:sqlite'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fetchText, pool } from './http.mjs'
import { parseUniqueList, parseUniquePopup } from './parse-unique.mjs'
import { writeUniqueDetails } from './write-db.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const GAME_DB = resolve(ROOT, 'resources/game.db')

const LANGS = ['us', 'cn', 'tw']
const LIST_URL = (lang) => `https://poe2db.tw/${lang}/Unique_item`
const DETAIL_URL = (lang, slug) => `https://poe2db.tw/${lang}/${slug}`

/**
 * 构建暗金详情并写入 game.db 的 unique_detail 表。
 * @param {{log?: (...args:any[])=>void, db?: import('node:sqlite').DatabaseSync}} [opts]
 *        db 省略时自开 game.db（供独立运行）；orchestrated 由 index.mjs 传入共用句柄。
 * @returns {Promise<{report:object}>}
 */
export async function buildUniqueDetails({ log = console.log, db } = {}) {
  // 1) 三语列表页 → slug 并集（以 us 为主序，补入 cn/tw 独有 slug）
  log('抓取暗金三语列表页 …')
  let listCacheHits = 0
  const slugSet = new Set()
  const order = []
  for (const lang of LANGS) {
    const { text, cached } = await fetchText(LIST_URL(lang))
    if (cached) listCacheHits++
    for (const slug of parseUniqueList(text)) {
      if (!slugSet.has(slug)) {
        slugSet.add(slug)
        order.push(slug)
      }
    }
  }
  const slugs = order
  log(`暗金总数: ${slugs.length}（列表页缓存命中 ${listCacheHits}/3）`)

  // 2) 逐暗金抓三语详情页并解析 popup
  log(`抓取暗金详情页并解析 tooltip（${slugs.length} 暗金 × 3 语言）…`)
  let cacheHits = 0
  let fetches = 0
  const fails = [] // {slug, lang?, reason}
  const rows = [] // {slug, nameEn, entry} 保序收集，最后按 nameEn 排序写出

  await pool(slugs, async (slug) => {
    const per = {}
    for (const lang of LANGS) {
      let text
      try {
        const r = await fetchText(DETAIL_URL(lang, slug))
        r.cached ? cacheHits++ : fetches++
        text = r.text
      } catch (e) {
        fails.push({ slug, lang, reason: `抓取失败: ${e.message}` })
        continue
      }
      const tt = parseUniquePopup(text)
      if (!tt) {
        fails.push({ slug, lang, reason: 'UniquePopup 解析失败' })
        continue
      }
      per[lang] = tt
    }
    if (!per.us) {
      fails.push({ slug, reason: '缺英文数据，整条跳过' })
      return
    }
    const entry = { en: { lines: per.us.lines } }
    // base 以英文页为准，缺失时用其他语言兜底（各语言基底名不同，仅 us 缺失才回退）
    const base = per.us.base ?? per.cn?.base ?? per.tw?.base
    if (base !== undefined) entry.base = base
    if (per.cn) entry.cn = { lines: per.cn.lines }
    if (per.tw) entry.tw = { lines: per.tw.lines }
    rows.push({ slug, nameEn: per.us.name, entry })
  })

  // 3) 组装（nameEn 撞键：保留先到者）
  rows.sort((a, b) => a.nameEn.localeCompare(b.nameEn))
  const details = {}
  for (const { slug, nameEn, entry } of rows) {
    if (details[nameEn]) {
      fails.push({ slug, reason: `nameEn 撞键（${nameEn}），保留先到者` })
      continue
    }
    // 键序固定：base → en → cn → tw
    const ordered = {}
    if (entry.base !== undefined) ordered.base = entry.base
    ordered.en = entry.en
    if (entry.cn) ordered.cn = entry.cn
    if (entry.tw) ordered.tw = entry.tw
    details[nameEn] = ordered
  }

  // 写库：db 由调用方传入则共用；独立运行时自开（写完自闭）
  const ownDb = !db
  if (ownDb) {
    if (!existsSync(GAME_DB)) {
      throw new Error(`找不到 ${GAME_DB}；请先运行 pipeline:lexicon 建库`)
    }
    db = new DatabaseSync(GAME_DB)
  }
  let written
  try {
    written = writeUniqueDetails(db, details)
  } finally {
    if (ownDb) db.close()
  }

  const ok = Object.keys(details).length
  const skipped = new Set(
    fails.filter((f) => !f.lang || f.lang === 'us').map((f) => f.slug)
  ).size

  const report = {
    total: slugs.length,
    ok,
    written,
    skipped,
    failCount: fails.length,
    fails,
    fetch: { cacheHits, fetches, listCacheHits },
    output: { unique_detail: `${written} 行` }
  }
  log(
    `暗金：成功 ${ok}/${slugs.length}（跳过 ${skipped}，容错记录 ${fails.length} 条）；` +
      `详情页缓存命中 ${cacheHits} / 新抓 ${fetches}`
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
