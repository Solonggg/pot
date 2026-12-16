/**
 * 通货三语详情构建（poe2db 多分类列表页并集 + 逐通货详情页 popup）——纯抓取+解析+组装层，
 * 无 node:sqlite / 固定磁盘缓存依赖；fetchText / pool 由调用方注入，供构建管线（build-fx-skills/currency.mjs）
 * 与运行时应用内同步（datasync gamedetails 域）共用。写库（currency_detail）由调用方各自处理。
 * 产出 details[nameEn] = { stackMax?, variant?, nameCn?, nameTw?, category?, en, cn?, tw? }（键序固定；
 * category 为详情页类别行三语 {en, cn?, tw?}，如 Rune / Soul Core / Idol），
 * 与 write-db.mjs 的 writeCurrencyDetails 入参形状一致。
 * author: wangjie
 */
import { parseCurrencyList, parseCurrencyPopup } from '../build-fx-skills/parse-currency.mjs'
import { parseGemTooltip } from '../build-fx-skills/parse-detail.mjs'

const LANGS = ['us', 'cn', 'tw']

// poe2db 通货类列表页（覆盖 poe2scout 各子分类；slug 跨语言一致，只需抓 us 发现 slug）。
export const LIST_PAGES = [
  'Stackable_Currency', 'Soul_Core', 'Omen', 'Rune', 'Idol', 'Abyss',
  'Map_Fragments', 'Pinnacle_Keys', 'Vaal', 'Breachstone', 'Lineage_Supports'
]
// 无列表页收录、但有独立三语详情页的物品（poe2db 未把它们归入任一通货类列表页）。
export const EXTRA_SLUGS = [
  'Tangmazus_Reliquary_Key', 'Xeshts_Reliquary_Key', 'Ritualistic_Reliquary_Key', 'Twilight_Reliquary_Key',
  'Expedition_Logbook', 'Raven-Touched_Shard',
  'Uncut_Skill_Gem', 'Uncut_Support_Gem', 'Uncut_Spirit_Gem',
  'Her_Declaration', 'Seraphs_Heart', 'Voranas_Siege', 'Breachlords_Rift', 'Olroths_Conviction',
  'Breachlords_Amalgam', 'Eshs_Prowess', 'Cathas_Brilliance', 'Medveds_Felling', 'Styrns_Mountain',
  'Mórrigans_Insight', 'Uhtreds_Rite', 'Arbiters_Reach', 'Uhtreds_Constellation', 'Tuls_Avalanche',
  'Styrns_Ferocity', 'Tricksters_Shard', 'Tangmazus_Thurible', 'Prototype_Seventeen',
  'Vruuns_Aftermath', 'Olroths_Hubris'
]

const LIST_URL = (page) => `https://poe2db.tw/us/${page}`
const DETAIL_URL = (lang, slug) => `https://poe2db.tw/${lang}/${slug}`

/**
 * 构建通货详情对象（不写库）。
 * @param {object} opts
 * @param {(url:string)=>Promise<{text:string,cached:boolean}>} opts.fetchText
 * @param {(items:any[], worker:(x:any)=>Promise<any>)=>Promise<any[]>} opts.pool
 * @param {(msg:string)=>void} [opts.log]
 * @param {(info:{done:number,total:number})=>void} [opts.onProgress]
 * @returns {Promise<{details:Record<string,any>, report:object}>}
 */
export async function buildCurrencyDetailsData({ fetchText, pool, log = () => {}, onProgress } = {}) {
  // 1) 多分类列表页（仅 us）→ slug 并集；叠加 EXTRA_SLUGS
  let listCacheHits = 0
  const perPage = {}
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

  // 2) 逐通货抓三语详情页并解析 popup
  let cacheHits = 0
  let fetches = 0
  const fails = [] // {slug, lang?, reason}
  const rows = [] // {slug, nameEn, entry}
  const total = slugs.length
  let done = 0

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
      const normLang = lang === 'us' ? 'en' : lang
      let tt = parseCurrencyPopup(text, normLang)
      let isGem = false
      if (!tt) {
        tt = parseGemTooltip(text, normLang)
        isGem = true
      }
      if (!tt) {
        fails.push({ slug, lang, reason: 'CurrencyPopup / GemPopup 解析失败' })
        continue
      }
      per[lang] = { ...tt, isGem }
    }
    done++
    onProgress?.({ done, total })
    if (!per.us) {
      fails.push({ slug, reason: '缺英文数据，整条跳过' })
      return
    }
    const isGem = per.us.isGem
    const body = (p) => {
      const b = { lines: p.lines }
      if (isGem && p.headTag) b.headTag = p.headTag
      return b
    }
    const entry = { en: body(per.us) }
    if (isGem) entry.variant = 'gem'
    else {
      const stackMax = per.us.stackMax ?? per.cn?.stackMax ?? per.tw?.stackMax
      if (stackMax !== undefined) entry.stackMax = stackMax
    }
    if (per.cn?.name) entry.nameCn = per.cn.name
    if (per.tw?.name) entry.nameTw = per.tw.name
    if (per.us.category) entry.category = { en: per.us.category, cn: per.cn?.category, tw: per.tw?.category }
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
    const ordered = {}
    if (entry.stackMax !== undefined) ordered.stackMax = entry.stackMax
    if (entry.variant) ordered.variant = entry.variant
    if (entry.nameCn) ordered.nameCn = entry.nameCn
    if (entry.nameTw) ordered.nameTw = entry.nameTw
    if (entry.category) ordered.category = entry.category
    ordered.en = entry.en
    if (entry.cn) ordered.cn = entry.cn
    if (entry.tw) ordered.tw = entry.tw
    details[nameEn] = ordered
  }

  const ok = Object.keys(details).length
  const skipped = new Set(fails.filter((f) => !f.lang || f.lang === 'us').map((f) => f.slug)).size
  const report = {
    total: slugs.length,
    ok,
    skipped,
    failCount: fails.length,
    fails,
    listPages: LIST_PAGES,
    perPage,
    extraSlugs: EXTRA_SLUGS.length,
    fetch: { cacheHits, fetches, listCacheHits, listPages: LIST_PAGES.length },
    extraAdded
  }
  return { details, report }
}
