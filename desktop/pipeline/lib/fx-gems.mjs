/**
 * 宝石三语详情构建（poe2db Skill_Gems + Spirit_Gems + Support_Gems 列表 + 逐宝石详情页）——
 * 纯抓取+解析+组装层，无 node:sqlite / 固定磁盘缓存依赖；抓取（fetchText）与并发池（pool）由调用方注入，
 * 供构建管线（pipeline/build-fx-skills/index.mjs）与运行时应用内同步（datasync gamedetails 域）共用。
 *
 * 产出 details[gemId] = { icon?, hoverBg?, color?, attr, kind, en, cn?, tw? }，其中 en/cn/tw =
 * { name, lines, headTag? }（GemTooltip 去 hoverBg 后的精简）；attr∈str/dex/int/spirit/none，
 * kind∈active/support/lineage/meta。与 write-db.mjs 的 writeFxGemDetails 入参形状一致（tt_* JSON 由 writer 序列化）。
 * icon/hoverBg 在本模块仍为 CDN URL，素材本地化（下载+改写为文件名）由调用方各自处理（管线→resources，
 * 运行时→userData）。fx_skill 目录匹配不在此（需 sidecar），由管线入口另做。
 * author: wangjie
 */
import { inferAttrFromTooltip, parseGemList, parseSupportGemList, parseSlugSet } from '../build-fx-skills/parse-list.mjs'
import { parseGemTooltip } from '../build-fx-skills/parse-detail.mjs'

const LANGS = ['us', 'cn', 'tw']
const LIST_URL = (lang) => `https://poe2db.tw/${lang}/Skill_Gems`
const SPIRIT_URL = 'https://poe2db.tw/us/Spirit_Gems'
const SUPPORT_URL = (lang) => `https://poe2db.tw/${lang}/Support_Gems`
// 血脉辅助宝石（暗金级专属辅助）列表页——Support_Gems 页把它们混排在普通辅助中，需据此剥离为 kind='lineage'。
// 该 URL 已被 fx-currency 管线抓过，http.mjs 磁盘缓存命中，近零流量。
const LINEAGE_URL = 'https://poe2db.tw/us/Lineage_Supports'
// 元技能宝石（触发/图腾载体等，如 Cast_on_Freeze、Spell_Totem、Blasphemy、Mirage_Archer）列表页——
// Skill_Gems 页把它们混排在普通主动宝石中，需据此剥离为 kind='meta'。
const META_URL = 'https://poe2db.tw/us/Meta_Skill_Gem'
const DETAIL_URL = (lang, raw) => `https://poe2db.tw/${lang}/${raw}`

/** 详情页属性表取值（<td>key</td><td>value</td>）。 */
const attrOf = (html, key) => html.match(new RegExp(`<td>${key}</td><td>([^<]+)</td>`))?.[1]?.trim()

/**
 * 抓取三语列表 + 逐宝石三语详情 → details 对象 + 素材 URL 集合 + 统计。
 * @param {object} opts
 * @param {(url:string)=>Promise<{text:string,cached:boolean}>} opts.fetchText  注入抓取（管线磁盘缓存 / 运行时无缓存）
 * @param {(items:any[], worker:(x:any)=>Promise<any>)=>Promise<any[]>} opts.pool  注入并发池
 * @param {(info:{done:number,total:number})=>void} [opts.onProgress]  宝石详情进度（每宝石一格）
 * @returns {Promise<{
 *   gems:any[], activeGems:any[], supportGems:any[], details:Record<string,any>,
 *   iconUrls:Set<string>, hoverUrls:Set<string>,
 *   parseFail:Array<{id:string,lang:string}>,
 *   listCacheHits:number, spiritCached:boolean, supportCacheHits:number,
 *   lineageCached:boolean, metaCached:boolean, detailCacheHits:number, detailFetches:number
 * }>}  lineageCached：Lineage_Supports 页是否磁盘缓存命中（血脉宝石剥离用）；
 *      metaCached：Meta_Skill_Gem 页是否磁盘缓存命中（元技能宝石剥离用）
 */
export async function buildGemDetails({ fetchText, pool, onProgress }) {
  // 1) 三语列表页（Skill_Gems）
  const listHtml = {}
  let listCacheHits = 0
  for (const lang of LANGS) {
    const { text, cached } = await fetchText(LIST_URL(lang))
    listHtml[lang] = text
    if (cached) listCacheHits++
  }
  // 精神宝石列表页（仅 us）→ raw-slug 集合，从 Skill_Gems 混排中剥离为 kind='meta'（精神宝石）
  const { text: spiritHtml, cached: spiritCached } = await fetchText(SPIRIT_URL)
  const spiritSlugs = parseSlugSet(spiritHtml)
  const activeGems = parseGemList({ us: listHtml.us, cn: listHtml.cn, tw: listHtml.tw })
  for (const g of activeGems) g.kind = spiritSlugs.has(g.raw) ? 'meta' : 'active'
  const metaCached = spiritCached

  // 辅助宝石三语列表页（Support_Gems）→ kind='support'，颜色即属性档
  const supportHtml = {}
  let supportCacheHits = 0
  for (const lang of LANGS) {
    const { text, cached } = await fetchText(SUPPORT_URL(lang))
    supportHtml[lang] = text
    if (cached) supportCacheHits++
  }
  const supportGems = parseSupportGemList({ us: supportHtml.us, cn: supportHtml.cn, tw: supportHtml.tw })
  // 血脉宝石列表页（仅 us）→ raw-slug 集合，从 Support_Gems 混排中剥离 kind='lineage'，其余仍为 'support'。
  const { text: lineageHtml, cached: lineageCached } = await fetchText(LINEAGE_URL)
  const lineageSlugs = parseSlugSet(lineageHtml)
  for (const g of supportGems) g.kind = lineageSlugs.has(g.raw) ? 'lineage' : 'support'

  // 全量宝石（详情抓取与写库合并；fx_skill 目录匹配只用 activeGems，由管线入口另做）
  const gems = [...activeGems, ...supportGems]

  // 2) 三语详情页 → GemTooltip → details
  const details = {}
  const parseFail = [] // {id, lang}
  let detailCacheHits = 0
  let detailFetches = 0
  const total = gems.length
  let done = 0

  const tick = () => {
    done++
    onProgress?.({ done, total })
  }
  await pool(gems, async (g) => {
    const per = {}
    for (const lang of LANGS) {
      const { text, cached } = await fetchText(DETAIL_URL(lang, g.raw))
      cached ? detailCacheHits++ : detailFetches++
      if (lang === 'us') {
        // ActiveSkillsCode / Id 是最贴近特效目录命名的键，供 fx_skill 匹配（管线入口用）。
        g.code = attrOf(text, 'ActiveSkillsCode')
        g.skillId = attrOf(text, 'Id')
      }
      const tt = parseGemTooltip(text, lang === 'us' ? 'en' : lang)
      if (!tt) {
        parseFail.push({ id: g.id, lang })
        continue
      }
      per[lang] = tt
    }
    if (!per.us) return tick() // 英文解析失败：无法建 details，跳过
    const hoverBg = per.us.hoverBg || per.cn?.hoverBg || per.tw?.hoverBg
    const strip = (tt) => {
      if (!tt) return undefined
      const o = { name: tt.name, lines: tt.lines }
      if (tt.headTag) o.headTag = tt.headTag
      return o
    }
    const fullEnText = (per.us.lines || []).map((l) => (l.s || []).map((x) => x.t).join('')).join('\n')
    const firstEnProp = (per.us.lines?.[0]?.s || []).map((x) => x.t).join('')
    let kind = g.kind
    if (kind === 'active' && /Reservation:\s*\d+\s*Spirit/i.test(fullEnText) && /\bPersistent\b/i.test(firstEnProp)) {
      kind = 'meta'
    }
    const attr =
      kind === 'support' || kind === 'lineage'
        ? g.attr !== 'none'
          ? g.attr
          : inferAttrFromTooltip(per.us, g.color)
        : inferAttrFromTooltip(per.us, g.color)
    const entry = {
      icon: g.icon,
      color: g.color,
      attr, // 属性档 → fx_gem_detail.attr
      kind, // 类别 → fx_gem_detail.kind
      en: strip(per.us)
    }
    if (hoverBg) entry.hoverBg = hoverBg
    if (per.cn) entry.cn = strip(per.cn)
    if (per.tw) entry.tw = strip(per.tw)
    // id 撞车（主动/元技能 与 辅助/血脉 slug 同名）时主动侧（active/meta，来自 Skill_Gems）优先，
    // 不被辅助侧（support/lineage，来自 Support_Gems）覆盖。
    const activeSide = (k) => k === 'active' || k === 'meta'
    const prev = details[g.id]
    if (prev && activeSide(prev.kind) && !activeSide(g.kind)) return tick()
    details[g.id] = entry
    tick()
  })

  // 3) 素材 URL 集合（仅取 details 内 icon/hoverBg；管线入口另 union matched skills 的 icon）
  const iconUrls = new Set()
  for (const id in details) if (details[id].icon) iconUrls.add(details[id].icon)
  const hoverUrls = new Set()
  for (const id in details) if (details[id].hoverBg) hoverUrls.add(details[id].hoverBg)

  return {
    gems,
    activeGems,
    supportGems,
    details,
    iconUrls,
    hoverUrls,
    parseFail,
    listCacheHits,
    spiritCached,
    supportCacheHits,
    lineageCached,
    metaCached,
    detailCacheHits,
    detailFetches
  }
}
