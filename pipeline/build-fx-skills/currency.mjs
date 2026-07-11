/**
 * 通货详情数据构建（poe2db 三语，多分类列表页并集）。
 *
 * 覆盖面：poe2scout 通货大类下 17 子分类里除 uncutgems / lineagesupportgems
 * （二者是宝石不是通货，明确跳过）外的全部条目。poe2db 按物品性质分散在多张列表页，
 * 逐页取 slug 并集去重后统一抓详情、解析 popup、按英文名入库。
 *
 * 流程：
 *   1) 抓 LIST_PAGES 各分类列表页（仅 us，slug 跨语言一致）→ slug 并集；
 *      叠加 EXTRA_SLUGS（无列表页收录、但有独立详情页的少量物品，如 boss 变体圣殿钥匙）；
 *   2) 抓每个 slug 的三语详情页，解析首个 CurrencyPopup / NormalPopup；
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

// poe2db 通货类列表页（覆盖 poe2scout 各子分类；slug 跨语言一致，只需抓 us 发现 slug）。
// 说明各页主要贡献的 poe2scout 分类：
//   Stackable_Currency 基础通货 + 精华 + 催化剂(breach) + 谵妄蒸馏液 + 深渊部分 + 探险部分 + 星耀矿石 + 瓦尔 + 穿越orb
//   Soul_Core          魂核(ultimatum) + 论文(incursion)     Omen  预兆(ritual)
//   Rune               符文(runes)                           Idol  神像(idol) + 部分 ritual 神像
//   Abyss              深渊骨骼(abyss) 全量                   Map_Fragments 碎片(fragments)：邀请函/命运/拟像/boss碎
//   Pinnacle_Keys      碎片(fragments)：危机/灾祸碎片 + 起源核  Vaal  瓦尔补漏(Vaal Siphoner 等)
//   Breachstone        裂隙石(fragments 补漏)
const LIST_PAGES = [
  'Stackable_Currency',
  'Soul_Core',
  'Omen',
  'Rune',
  'Idol',
  'Abyss',
  'Map_Fragments',
  'Pinnacle_Keys',
  'Vaal',
  'Breachstone'
]
// 无列表页收录、但有独立三语详情页的物品（poe2db 未把它们归入任一通货类列表页）。
// 键为 slug，抓取后同样按 popup 英文名入库：
//   前 4 为圣殿钥匙(vaultkeys)——列表仅列基底变体，boss 专属变体单独成页；
//   后 2 为 poe2scout 归入 expedition/ritual、但 poe2db 分类页未收录的散件。
const EXTRA_SLUGS = [
  'Tangmazus_Reliquary_Key',
  'Xeshts_Reliquary_Key',
  'Ritualistic_Reliquary_Key',
  'Twilight_Reliquary_Key',
  'Expedition_Logbook',
  'Raven-Touched_Shard'
]

const LIST_URL = (page) => `https://poe2db.tw/us/${page}`
const DETAIL_URL = (lang, slug) => `https://poe2db.tw/${lang}/${slug}`

/**
 * 构建通货详情并写入 game.db 的 currency_detail 表。
 * @param {{log?: (...args:any[])=>void, db?: import('node:sqlite').DatabaseSync}} [opts]
 *        db 省略时自开 game.db（供独立运行）；orchestrated 由 index.mjs 传入共用句柄。
 * @returns {Promise<{report:object}>}
 */
export async function buildCurrencyDetails({ log = console.log, db } = {}) {
  // 1) 多分类列表页（仅 us）→ slug 并集；叠加 EXTRA_SLUGS
  log(`抓取通货列表页（${LIST_PAGES.length} 张）…`)
  let listCacheHits = 0
  const perPage = {} // 各页 slug 数（report 用）
  const slugSet = new Set()
  const order = []
  const addSlug = (slug) => {
    if (!slugSet.has(slug)) {
      slugSet.add(slug)
      order.push(slug)
    }
  }
  for (const page of LIST_PAGES) {
    let text
    try {
      const r = await fetchText(LIST_URL(page))
      if (r.cached) listCacheHits++
      text = r.text
    } catch (e) {
      log(`  列表页 ${page} 抓取失败：${e.message}`)
      perPage[page] = 0
      continue
    }
    const map = parseCurrencyList(text)
    perPage[page] = map.size
    for (const slug of map.keys()) addSlug(slug)
  }
  let extraAdded = 0
  for (const slug of EXTRA_SLUGS) {
    if (!slugSet.has(slug)) {
      addSlug(slug)
      extraAdded++
    }
  }
  const slugs = order
  log(
    `通货 slug 并集: ${slugs.length}（列表页缓存命中 ${listCacheHits}/${LIST_PAGES.length}，` +
      `额外 slug +${extraAdded}）`
  )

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
    listPages: LIST_PAGES,
    perPage,
    extraSlugs: EXTRA_SLUGS.length,
    fetch: { cacheHits, fetches, listCacheHits, listPages: LIST_PAGES.length },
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
