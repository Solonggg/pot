/**
 * 暗金三语详情构建（poe2db Unique_item 三语列表 + 逐暗金详情页 UniquePopup）——纯抓取+解析+组装层，
 * 无 node:sqlite / 固定磁盘缓存依赖；fetchText / pool 由调用方注入，供构建管线（build-fx-skills/uniques.mjs）
 * 与运行时应用内同步（datasync gamedetails 域）共用。写库（unique_detail）由调用方各自处理。
 * 产出 details[nameEn] = { base?, en, cn?, tw? }（键序固定），与 write-db.mjs 的 writeUniqueDetails 入参形状一致。
 * author: wangjie
 */
import { parseUniqueList, parseUniqueListGrouped, parseUniquePopup } from '../build-fx-skills/parse-unique.mjs'

const LANGS = ['us', 'cn', 'tw']
const LIST_URL = (lang) => `https://poe2db.tw/${lang}/Unique_item`
const DETAIL_URL = (lang, slug) => `https://poe2db.tw/${lang}/${slug}`

/**
 * 构建暗金详情对象（不写库）。
 *
 * 每条 details[nameEn] 含分组 grp（weapon/armour/other/cultivated，单值；栽培卡与前三卡完全重叠，
 * 取文档序末卡即栽培覆盖）与图标 CDN URL（本地化下载/改写由调用方处理，见 iconUrls）。
 * @param {object} opts
 * @param {(url:string)=>Promise<{text:string,cached:boolean}>} opts.fetchText
 * @param {(items:any[], worker:(x:any)=>Promise<any>)=>Promise<any[]>} opts.pool
 * @param {(msg:string)=>void} [opts.log]
 * @param {(info:{done:number,total:number})=>void} [opts.onProgress]
 * @returns {Promise<{details:Record<string,any>, iconUrls:Set<string>, report:object}>}
 */
export async function buildUniqueDetailsData({ fetchText, pool, log = () => {}, onProgress } = {}) {
  // 1) 列表页 → slug 并集 + 分组/图标。us 页走分组解析（英文卡头稳定）拿 grp+icon；
  //    cn/tw 页仅补 slug 并集（grp 兜底 'other'，无图标——正常不会触发，us 已全收 445）。
  let listCacheHits = 0
  const slugMeta = new Map() // slug → { icon?, grp }
  const order = []
  const addSlug = (slug, meta) => {
    if (!slugMeta.has(slug)) {
      slugMeta.set(slug, meta)
      order.push(slug)
    }
  }
  {
    const { text, cached } = await fetchText(LIST_URL('us'))
    if (cached) listCacheHits++
    for (const e of parseUniqueListGrouped(text)) addSlug(e.slug, { icon: e.icon, grp: e.grp })
  }
  for (const lang of ['cn', 'tw']) {
    const { text, cached } = await fetchText(LIST_URL(lang))
    if (cached) listCacheHits++
    for (const slug of parseUniqueList(text)) addSlug(slug, { grp: 'other' })
  }
  const slugs = order

  // 2) 逐暗金抓三语详情页并解析 popup
  let cacheHits = 0
  let fetches = 0
  const fails = [] // {slug, lang?, reason}
  const rows = []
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
      const tt = parseUniquePopup(text, lang === 'us' ? 'en' : lang)
      if (!tt) {
        fails.push({ slug, lang, reason: 'UniquePopup 解析失败' })
        continue
      }
      per[lang] = tt
    }
    done++
    onProgress?.({ done, total })
    if (!per.us) {
      fails.push({ slug, reason: '缺英文数据，整条跳过' })
      return
    }
    const meta = slugMeta.get(slug) ?? { grp: 'other' }
    const entry = { grp: meta.grp, icon: meta.icon, en: { lines: per.us.lines } }
    const base = per.us.base ?? per.cn?.base ?? per.tw?.base
    if (base !== undefined) entry.base = base
    if (per.cn?.base) entry.baseCn = per.cn.base
    if (per.tw?.base) entry.baseTw = per.tw.base
    if (per.cn?.name) entry.nameCn = per.cn.name
    if (per.tw?.name) entry.nameTw = per.tw.name
    if (per.cn) entry.cn = { lines: per.cn.lines }
    if (per.tw) entry.tw = { lines: per.tw.lines }
    rows.push({ slug, nameEn: per.us.name, entry })
  })

  // 3) 组装（nameEn 撞键：保留先到者）。键序固定，与 writeUniqueDetails 入参形状一致。
  rows.sort((a, b) => a.nameEn.localeCompare(b.nameEn))
  const details = {}
  const iconUrls = new Set()
  for (const { slug, nameEn, entry } of rows) {
    if (details[nameEn]) {
      fails.push({ slug, reason: `nameEn 撞键（${nameEn}），保留先到者` })
      continue
    }
    const ordered = { grp: entry.grp }
    if (entry.icon) {
      ordered.icon = entry.icon
      iconUrls.add(entry.icon)
    }
    if (entry.nameCn) ordered.nameCn = entry.nameCn
    if (entry.nameTw) ordered.nameTw = entry.nameTw
    if (entry.base !== undefined) ordered.base = entry.base
    if (entry.baseCn) ordered.baseCn = entry.baseCn
    if (entry.baseTw) ordered.baseTw = entry.baseTw
    ordered.en = entry.en
    if (entry.cn) ordered.cn = entry.cn
    if (entry.tw) ordered.tw = entry.tw
    details[nameEn] = ordered
  }

  const ok = Object.keys(details).length
  const grpDist = {}
  for (const k in details) grpDist[details[k].grp] = (grpDist[details[k].grp] || 0) + 1
  const skipped = new Set(fails.filter((f) => !f.lang || f.lang === 'us').map((f) => f.slug)).size
  const report = {
    total: slugs.length,
    ok,
    skipped,
    grpDist,
    iconCount: iconUrls.size,
    failCount: fails.length,
    fails,
    fetch: { cacheHits, fetches, listCacheHits }
  }
  return { details, iconUrls, report }
}
