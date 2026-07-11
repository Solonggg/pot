/**
 * 通货详情数据构建（poe2db 三语，多分类列表页并集）。
 *
 * 覆盖面：poe2scout 通货大类下 17 子分类的全部条目——含 uncutgems（未切割宝石，NormalPopup）
 * 与 lineagesupportgems（血脉辅助宝石，GemPopup）两个宝石类。poe2db 按物品性质分散在多张
 * 列表页，逐页取 slug 并集去重后统一抓详情、解析 popup / gem tooltip、按英文名入库。
 *
 * 流程：
 *   1) 抓 LIST_PAGES 各分类列表页（仅 us，slug 跨语言一致）→ slug 并集；
 *      叠加 EXTRA_SLUGS（无列表页收录、但有独立详情页的少量物品：boss 变体圣殿钥匙、
 *      poe2scout 有价但列表页未收录的血脉/未切割等）；
 *   2) 抓每个 slug 的三语详情页：先试 CurrencyPopup / NormalPopup，返回 null 再试 GemPopup
 *      （血脉辅助宝石）；命中 gem 的条目标记 variant='gem'，各语言存 { lines, headTag? }；
 *   3) 记录各语言本地化名（cn/tw 页 itemName）供显示名链补全（poe2scout 别名缺失时兜底）；
 *   4) 写入 resources/game.db 的 currency_detail 表：
 *        (name_en PK, stack_max, name_cn, name_tw, variant, tt_en/tt_cn/tt_tw)，
 *        tt_* 存该语言 { lines, headTag? } 的 JSON。
 *      键 = 官方英文名（us popup 的 itemName，与 poe2scout 价格条目的 name 对齐；
 *      未切割条目 poe2scout 名带 " (Level N)" 后缀，键为 popup 基名，显示侧做后缀归一化）。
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
import { parseGemTooltip } from './parse-detail.mjs'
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
//   Lineage_Supports   血脉辅助宝石(lineagesupportgems)——GemPopup 页，锚点 class 为 gem_<色>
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
  'Breachstone',
  'Lineage_Supports'
]
// 无列表页收录、但有独立三语详情页的物品（poe2db 未把它们归入任一通货类列表页）。
// 键为 slug，抓取后同样按 popup 英文名入库：
//   圣殿钥匙(vaultkeys)——列表仅列基底变体，boss 专属变体单独成页；
//   Expedition_Logbook / Raven-Touched_Shard 为 poe2scout 归入 expedition/ritual、
//     但 poe2db 分类页未收录的散件；
//   Uncut_*_Gem 三页为未切割宝石(uncutgems)——NormalPopup，poe2scout 名带 " (Level N)" 后缀；
//   其余为血脉辅助宝石(lineagesupportgems)——poe2scout 有价、但 Lineage_Supports 列表页未收录，
//     独立 GemPopup 详情页均存在（slug = 名字去撇号、空格转下划线）。
const EXTRA_SLUGS = [
  'Tangmazus_Reliquary_Key',
  'Xeshts_Reliquary_Key',
  'Ritualistic_Reliquary_Key',
  'Twilight_Reliquary_Key',
  'Expedition_Logbook',
  'Raven-Touched_Shard',
  'Uncut_Skill_Gem',
  'Uncut_Support_Gem',
  'Uncut_Spirit_Gem',
  'Her_Declaration',
  'Seraphs_Heart',
  'Voranas_Siege',
  'Breachlords_Rift',
  'Olroths_Conviction',
  'Breachlords_Amalgam',
  'Eshs_Prowess',
  'Cathas_Brilliance',
  'Medveds_Felling',
  'Styrns_Mountain',
  'Mórrigans_Insight',
  'Uhtreds_Rite',
  'Arbiters_Reach',
  'Uhtreds_Constellation',
  'Tuls_Avalanche',
  'Styrns_Ferocity',
  'Tricksters_Shard',
  'Tangmazus_Thurible',
  'Prototype_Seventeen',
  'Vruuns_Aftermath',
  'Olroths_Hubris'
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
      // 通货 popup 优先；失败再试宝石 tooltip（血脉辅助宝石为 GemPopup 页）。
      let tt = parseCurrencyPopup(text)
      let isGem = false
      if (!tt) {
        tt = parseGemTooltip(text)
        isGem = true
      }
      if (!tt) {
        fails.push({ slug, lang, reason: 'CurrencyPopup / GemPopup 解析失败' })
        continue
      }
      per[lang] = { ...tt, isGem }
    }
    if (!per.us) {
      fails.push({ slug, reason: '缺英文数据，整条跳过' })
      return
    }
    const isGem = per.us.isGem
    // 单语正文：{ lines }；宝石另存该语言 headTag（有才存）。
    const body = (p) => {
      const b = { lines: p.lines }
      if (isGem && p.headTag) b.headTag = p.headTag
      return b
    }
    const entry = { en: body(per.us) }
    if (isGem) entry.variant = 'gem'
    else {
      // stackMax 以英文页为准，缺失时用其他语言兜底（三语数值一致；宝石无堆叠）
      const stackMax = per.us.stackMax ?? per.cn?.stackMax ?? per.tw?.stackMax
      if (stackMax !== undefined) entry.stackMax = stackMax
    }
    // 各语言本地化名（供显示名链补全 poe2scout 别名缺失的条目）
    if (per.cn?.name) entry.nameCn = per.cn.name
    if (per.tw?.name) entry.nameTw = per.tw.name
    if (per.cn) entry.cn = body(per.cn)
    if (per.tw) entry.tw = body(per.tw)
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
    // 键序固定：stackMax → variant → nameCn → nameTw → en → cn → tw
    const ordered = {}
    if (entry.stackMax !== undefined) ordered.stackMax = entry.stackMax
    if (entry.variant) ordered.variant = entry.variant
    if (entry.nameCn) ordered.nameCn = entry.nameCn
    if (entry.nameTw) ordered.nameTw = entry.nameTw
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
