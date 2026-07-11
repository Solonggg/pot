/**
 * 通货详情数据构建（poe2db 三语 Stackable_Currency）。
 *
 * 流程：
 *   1) 抓三语列表页 → slug 集合 + 三语显示名；
 *   2) 抓每个 slug 的三语详情页，解析首个 CurrencyPopup；
 *   3) 写入 resources/game.db 的 currency_detail 表：
 *        (name_en PK, stack_max, tt_en/tt_cn/tt_tw)，tt_* 存该语言 { lines } 的 JSON。
 *      键 = 官方英文名（us popup 的 itemName，与 poe2scout 价格条目的 name 对齐）。
 *
 * 容错约定：
 *   - us 详情页抓取 / 解析失败 → 无法建键，整个通货跳过并记入 fail 清单；
 *   - cn / tw 失败 → 仅缺该语言，同样记入 fail 清单（reason 带语言）；
 *   - nameEn 撞键（同名条目）→ 保留先到者，后到记入 fail 清单。
 *
 * 抓取复用 http.mjs（磁盘缓存 / 并发池 / UA），重跑零流量。
 * 可独立运行：node pipeline/build-fx-skills/currency.mjs（自开 game.db 写库）
 *
 * author: wangjie
 */
import { DatabaseSync } from 'node:sqlite'
import { existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fetchText, pool } from './http.mjs'
import { parseCurrencyList, parseCurrencyPopup } from './parse-currency.mjs'
import { writeCurrencyDetails } from './write-db.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const GAME_DB = resolve(ROOT, 'resources/game.db')

const LANGS = ['us', 'cn', 'tw']
const LIST_URL = (lang) => `https://poe2db.tw/${lang}/Stackable_Currency`
const DETAIL_URL = (lang, slug) => `https://poe2db.tw/${lang}/${slug}`

/**
 * 构建通货详情并写入 game.db 的 currency_detail 表。
 * @param {{log?: (...args:any[])=>void, db?: import('node:sqlite').DatabaseSync}} [opts]
 *        db 省略时自开 game.db（供独立运行）；orchestrated 由 index.mjs 传入共用句柄。
 * @returns {Promise<{report:object}>}
 */
export async function buildCurrencyDetails({ log = console.log, db } = {}) {
  // 1) 三语列表页 → slug + 三语显示名
  log('抓取通货三语列表页 …')
  const listMaps = {}
  let listCacheHits = 0
  for (const lang of LANGS) {
    const { text, cached } = await fetchText(LIST_URL(lang))
    if (cached) listCacheHits++
    listMaps[lang] = parseCurrencyList(text)
  }
  const slugs = [...listMaps.us.keys()]
  log(`通货总数: ${slugs.length}（列表页缓存命中 ${listCacheHits}/3）`)

  // 2) 逐通货抓三语详情页并解析 popup
  log(`抓取通货详情页并解析 tooltip（${slugs.length} 通货 × 3 语言）…`)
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
      const tt = parseCurrencyPopup(text)
      if (!tt) {
        fails.push({ slug, lang, reason: 'CurrencyPopup 解析失败' })
        continue
      }
      per[lang] = tt
    }
    if (!per.us) {
      fails.push({ slug, reason: '缺英文数据，整条跳过' })
      return
    }
    const entry = { en: { lines: per.us.lines } }
    // stackMax 以英文页为准，缺失时用其他语言兜底（三语数值一致）
    const stackMax = per.us.stackMax ?? per.cn?.stackMax ?? per.tw?.stackMax
    if (stackMax !== undefined) entry.stackMax = stackMax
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
    // 键序固定：stackMax → en → cn → tw
    const ordered = {}
    if (entry.stackMax !== undefined) ordered.stackMax = entry.stackMax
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
    written = writeCurrencyDetails(db, details)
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
    output: { currency_detail: `${written} 行` }
  }
  log(
    `通货：成功 ${ok}/${slugs.length}（跳过 ${skipped}，容错记录 ${fails.length} 条）；` +
      `详情页缓存命中 ${cacheHits} / 新抓 ${fetches}`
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
