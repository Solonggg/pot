/**
 * poe2db 技能宝石列表页解析。
 *
 * 目标页：https://poe2db.tw/{us|tw|cn}/Skill_Gems
 * 每个宝石一行：<tr data-filters="...">，行内含：
 *   - 两个同色锚点 <a class="gem_red|gem_green|gem_blue" href="/us/<slug>">
 *     第一个包 <img>（图标），第二个是显示名文本；
 *   - <div class="gem_tags small"> 标签列表。
 *
 * 从 us 页取：slug（href 末段，保留原始编码用于取详情）、id（解码后，作 gemId）、
 * 英文名、颜色、小图标 URL；再用 tw/cn 页按 slug 补繁中 / 简中显示名。
 *
 * author: wangjie
 */
import { stripText } from './html.mjs'

const COLOR_MAP = { gem_red: 'red', gem_green: 'green', gem_blue: 'blue' }

/** Summary 色表颜色 → 属性档（力/敏/智）。 */
const COLOR_TO_ATTR = { red: 'str', green: 'dex', blue: 'int' }

/**
 * 解析 Skill_Gems us 页 Summary 区 4 张 `col-md-4` 颜色分组表 → raw-slug → 'red'|'green'|'blue' 映射。
 *
 * 页面结构：主 tab（#SkillGems）顶部有一组 `clearfix row no-gutters` 内含 4 个 `col-md-4` 表——
 * 前三张分别是力量(gem_red)/敏捷(gem_green)/智慧(gem_blue)分组，第四张是无色（gemitem，怪物授予/
 * 混合/变身等），无颜色锚点。按每张表内彩色锚点的 class 直接判色（不依赖表顺序，且天然忽略无色表）。
 * 计数基准（本页快照）：red 31 / green 54 / blue 107 / 无色 221。
 *
 * @param {string} usHtml Skill_Gems us 页 HTML
 * @returns {Map<string,'red'|'green'|'blue'>} raw-slug（href 末段，保留原始编码）→ 颜色
 */
export function parseSummaryColors(usHtml) {
  const map = new Map()
  // 按 col-md-4 切块，逐块内读彩色锚点；每块单一色系，gemitem（无色）锚点无 class 命中，自然跳过。
  const blocks = usHtml.split(/col-md-4/).slice(1)
  for (const p of blocks) {
    const end = p.indexOf('</table>')
    const tbl = end >= 0 ? p.slice(0, end) : p
    const re = /<a class="(gem_red|gem_green|gem_blue)"[^>]*href="\/us\/([^"]+)"/g
    let m
    while ((m = re.exec(tbl))) {
      const raw = m[2]
      if (!map.has(raw)) map.set(raw, COLOR_MAP[m[1]])
    }
  }
  return map
}

/**
 * 解析 poe2db 宝石列表页 → 该页全部宝石 raw-slug 集合（去重）。slug 跨语言一致，仅取 us 页即可。
 *
 * 判定依据：页面内彩色/无色宝石锚点 `<a class="gem_red|gem_green|gem_blue|gemitem" ... href="/us/<slug>">`
 * （每颗宝石通常有图标 + 名称两个同 slug 锚点，Set 天然去重）。此法对两种版式都成立——
 * Spirit_Gems 的 `<tr data-filters="...">` 表格版式，与 Lineage_Supports 的 `row-cols` 卡片网格版式
 * （无 data-filters 行），故两页共用。计数基准（本页快照）：Spirit_Gems 53 / Lineage_Supports 77。
 *
 * 用于两页：Spirit_Gems（精神宝石判定，attr='spirit'）与 Lineage_Supports（血脉宝石判定，kind='lineage'）。
 *
 * @param {string} usHtml 列表页 us 页 HTML
 * @returns {Set<string>} raw-slug 集合
 */
export function parseSlugSet(usHtml) {
  const set = new Set()
  const re = /<a class="(?:gem_red|gem_green|gem_blue|gemitem)[^"]*"[^>]*href="\/us\/([^"]+)"/g
  let m
  while ((m = re.exec(usHtml))) set.add(m[1])
  return set
}

/**
 * 解析一张列表页，返回 raw-href → {name, color, icon} 映射。
 * color / icon 仅 us 页可靠，tw/cn 页取 name 即可。
 */
function parseOne(html) {
  const blocks = html.split(/<tr data-filters="/).slice(1)
  const map = new Map()
  for (const b of blocks) {
    // 三语页面 href 段分别为 /us/ /tw/ /cn/；slug 末段一致，用它作跨语言键。
    const href = b.match(/href="\/(?:us|tw|cn)\/([^"]+)"/)
    if (!href) continue
    const raw = href[1]
    // 显示名：带文本（非 <img>）的锚点。
    // 彩色宝石用 gem_red/green/blue，特殊宝石（随从 / meta / buff 等）用 gemitem，两者都收。
    const nameM = b.match(
      /<a class="(?:gem_red|gem_green|gem_blue|gemitem)[^"]*"[^>]*href="\/(?:us|tw|cn)\/[^"]+">([^<][^<]*?)<\/a>/
    )
    const name = nameM ? stripText(nameM[1]) : ''
    const colorM = b.match(/class="(gem_red|gem_green|gem_blue)"/)
    const color = colorM ? COLOR_MAP[colorM[1]] : undefined
    const iconM = b.match(/<img[^>]+src="([^"]+)"/)
    const icon = iconM ? iconM[1] : undefined
    if (!map.has(raw)) map.set(raw, { name, color, icon })
  }
  return map
}

/**
 * 由英文宝石 tooltip 的 Requires 行 + 列表锚点色推导主属性档（str/dex/int/none）。
 * poe2db 1.0 移除 Skill_Gems 顶部 col-md-4 Summary 色表后，单靠 Summary 会把全部主动技能判为 none；
 * 此函数优先读取 Requires 行中的 Str/Dex/Int，再回退锚点色，保证四类宝石均有准确主属性。
 */
export function inferAttrFromTooltip(ttEn, color) {
  const lines = ttEn?.lines || []
  const reqText = lines
    .filter((l) => l.k === 'req')
    .map((l) => (l.s || []).map((x) => x.t).join(''))
    .join(' ')
  const hasS = /\bStr\b/.test(reqText)
  const hasD = /\bDex\b/.test(reqText)
  const hasI = /\bInt\b/.test(reqText)
  const count = (hasS ? 1 : 0) + (hasD ? 1 : 0) + (hasI ? 1 : 0)
  if (count === 1) return hasS ? 'str' : hasD ? 'dex' : 'int'
  if (color && COLOR_TO_ATTR[color]) return COLOR_TO_ATTR[color]
  if (hasS && hasD) return 'dex'
  if (hasD && hasI) return 'dex'
  if (hasS && hasI) return 'int'
  return 'none'
}

/** 合并三语列表页，并给每颗宝石定属性档 attr（色表 → 行锚点色 → 无色）。 */
export function parseGemList({ us, tw, cn }) {
  const usMap = parseOne(us)
  const twMap = parseOne(tw)
  const cnMap = parseOne(cn)
  const summary = parseSummaryColors(us)

  const gems = []
  for (const [raw, u] of usMap) {
    const id = decodeURIComponent(raw)
    const color = u.color || summary.get(raw)
    const attr = color ? COLOR_TO_ATTR[color] : 'none'
    gems.push({
      raw,
      id,
      nameEn: u.name,
      nameTw: twMap.get(raw)?.name || undefined,
      nameCn: cnMap.get(raw)?.name || undefined,
      color,
      icon: u.icon,
      attr
    })
  }
  gems.sort((a, b) => a.id.localeCompare(b.id))
  return gems
}

/**
 * 合并三语辅助宝石列表页（Support_Gems）→ 辅助宝石数组。
 *
 * 与主动技能宝石不同，辅助宝石无 Summary 色表 / Spirit 判定：颜色即属性档，
 * 直接取 us 行锚点色（gem_red/green/blue → str/dex/int），无色行归 none。
 * 返回结构与 parseGemList 对齐（raw/id/三语名/color/icon/attr），供详情抓取与写库复用。
 *
 * @param {object} pages
 * @param {string} pages.us Support_Gems us 页 HTML
 * @param {string} pages.tw Support_Gems tw 页 HTML
 * @param {string} pages.cn Support_Gems cn 页 HTML
 * @returns {Array<{raw:string, id:string, nameEn:string, nameTw?:string, nameCn?:string, color?:string, icon?:string, attr:'str'|'dex'|'int'|'none'}>}
 */
export function parseSupportGemList({ us, tw, cn }) {
  const usMap = parseOne(us)
  const twMap = parseOne(tw)
  const cnMap = parseOne(cn)

  const gems = []
  for (const [raw, u] of usMap) {
    const id = decodeURIComponent(raw)
    // 辅助宝石属性档 = 行锚点色；无色（gemitem）归 none。
    const attr = u.color ? COLOR_TO_ATTR[u.color] : 'none'
    gems.push({
      raw,
      id,
      nameEn: u.name,
      nameTw: twMap.get(raw)?.name || undefined,
      nameCn: cnMap.get(raw)?.name || undefined,
      color: u.color,
      icon: u.icon,
      attr
    })
  }
  gems.sort((a, b) => a.id.localeCompare(b.id))
  return gems
}
