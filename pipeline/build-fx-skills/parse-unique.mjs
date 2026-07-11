/**
 * poe2db 暗金（Unique_item）列表页与详情页 popup 解析。
 *
 * 列表页：https://poe2db.tw/{us|tw|cn}/Unique_item
 *   每个暗金两个锚点：
 *     图标锚 <a class="UniqueItems UniqueItem" href="<slug>">（无文本，取此得 slug 全集）
 *     名称锚 <a class="UniqueItem" href="/us/<slug>">名称 基底</a>（本管线不需显示名）
 *   仅取图标锚的 slug 去重集合即可。
 *
 * 详情页：https://poe2db.tw/{us|tw|cn}/{slug}
 *   页内首个 <div class="newItemPopup UniquePopup ..."> 与游戏内暗金 tooltip 同构：
 *     .itemHeader.doubleLine 内两个 .itemName>span.lc：
 *       第一个 = 物品名，第二个（.itemName.typeLine）= 基底名
 *     .content > .Stats 内按文档序：
 *       .property     → k:'prop'（类别行 + 物理/元素伤害 / 暴击 / 攻速 / 射程，值逐值着色）
 *       .separator    → sep
 *       .requirements → k:'req'（Requires: Level N, X Str …）
 *       .implicitMod  → k:'implicit'（隐式词缀，蓝）
 *       .explicitMod  → k:'explicit'（显式词缀，蓝）
 *       .enchantMod   → k:'enchant'（附魔，暗金页实测无，仍保留兼容）
 *       .corrupted    → k:'corrupted'（腐化标记「Corrupted」，红；12 件暗金有此行）
 *     Stats 之后同级的 .FlavourText → k:'flavour'（传奇文本，按 <br> 拆多行）
 *
 * 行模型与通货 / 宝石一致：
 *   Line = { k:'prop'|'req'|'sep'|'implicit'|'explicit'|'enchant'|'corrupted'|'flavour', s?: Seg[] }
 *   Seg  = { t, hl?:1, u?:1, v?:'aug'|'fire'|'cold'|'lightning'|'chaos' }
 * sep 归并规则（去首尾 / 连续）照抄 parse-currency.mjs。
 * 逐段容错：popup / 名称解析不到返回 null，由调用方跳过并记入 report。
 *
 * author: wangjie
 */
import { stripText, toSegs } from './html.mjs'

/**
 * 解析一张暗金列表页 → slug 有序去重数组（取图标锚 UniqueItems UniqueItem）。
 * @param {string} html
 * @returns {string[]}
 */
export function parseUniqueList(html) {
  const seen = new Set()
  const out = []
  const re = /<a class="UniqueItems UniqueItem"[^>]*href="([^"]+)"/g
  let m
  while ((m = re.exec(html))) {
    const slug = m[1].replace(/^\/+/, '').replace(/^(?:us|cn|tw)\//, '')
    if (!slug || seen.has(slug)) continue
    seen.add(slug)
    out.push(slug)
  }
  return out
}

// 按文档顺序识别 popup Stats 内各叶子块的组合分词器（与 parse-currency 同套路）。
const TOKEN_RE = new RegExp(
  [
    '<div class="property">([\\s\\S]*?)<\\/div>', // 1 prop
    '<div class="separator"><\\/div>', // sep
    '<div class="requirements">([\\s\\S]*?)<\\/div>', // 2 req
    '<div class="implicitMod">([\\s\\S]*?)<\\/div>', // 3 implicit
    '<div class="explicitMod">([\\s\\S]*?)<\\/div>', // 4 explicit
    '<div class="enchantMod">([\\s\\S]*?)<\\/div>', // 5 enchant
    '<div class="corrupted">([\\s\\S]*?)<\\/div>' // 6 corrupted
  ].join('|'),
  'g'
)

/**
 * 解析单语详情页首个 UniquePopup → { name, base?, lines }；
 * 找不到 popup 或物品名返回 null。
 * @param {string} html
 * @returns {null | {name:string, base?:string, lines:object[]}}
 */
export function parseUniquePopup(html) {
  const popM = html.match(/newItemPopup\s+UniquePopup/)
  if (!popM) return null
  const start = popM.index

  // 头部两个 itemName：第一个物品名、第二个（typeLine）基底名。
  const header = html.slice(start, html.indexOf('<div class="content"', start))
  const names = [...header.matchAll(/<div class="itemName(?: typeLine)?">\s*<span class="lc">([\s\S]*?)<\/span>/g)]
  if (!names.length) return null
  const name = stripText(names[0][1])
  if (!name) return null
  const base = names[1] ? stripText(names[1][1]) || undefined : undefined

  // content 区域：<div class="content"> 到本 popup 的 itemboximage（或下一个 popup）。
  const contentStart = html.indexOf('<div class="content"', start)
  if (contentStart < 0) return { name, base, lines: [] }
  let region = html.indexOf('itemboximage', contentStart)
  if (region < 0) {
    const next = html.slice(start + 1).match(/newItemPopup\s+UniquePopup/)
    region = next ? start + 1 + next.index : html.length
  }
  const body = html.slice(contentStart, region)

  const lines = []
  // FlavourText 独立于 Stats（content 直属），先摘出并从 body 中剔除，避免误入 Stats 分词。
  const flavM = body.match(/<div class="FlavourText">([\s\S]*?)<\/div>/)
  const statsBody = flavM ? body.slice(0, flavM.index) : body

  TOKEN_RE.lastIndex = 0
  let m
  while ((m = TOKEN_RE.exec(statsBody))) {
    if (m[1] !== undefined) {
      const s = toSegs(m[1])
      if (s.length) lines.push({ k: 'prop', s })
    } else if (m[2] !== undefined) {
      const s = toSegs(m[2])
      if (s.length) lines.push({ k: 'req', s })
    } else if (m[3] !== undefined) {
      const s = toSegs(m[3])
      if (s.length) lines.push({ k: 'implicit', s })
    } else if (m[4] !== undefined) {
      const s = toSegs(m[4])
      if (s.length) lines.push({ k: 'explicit', s })
    } else if (m[5] !== undefined) {
      const s = toSegs(m[5])
      if (s.length) lines.push({ k: 'enchant', s })
    } else if (m[6] !== undefined) {
      const s = toSegs(m[6])
      if (s.length) lines.push({ k: 'corrupted', s })
    } else {
      lines.push({ k: 'sep' })
    }
  }

  // FlavourText：源码以 <br> / 换行分行，对应游戏内多行传奇文本，逐行拆开。
  if (flavM) {
    for (const part of flavM[1].split(/<br\s*\/?>|\r?\n/)) {
      const t = stripText(part)
      if (t) lines.push({ k: 'flavour', s: [{ t }] })
    }
  }

  // 归并分隔线：去掉行首行尾 sep 与连续 sep。
  const compact = []
  for (const l of lines) {
    if (l.k === 'sep' && (!compact.length || compact[compact.length - 1].k === 'sep')) continue
    compact.push(l)
  }
  while (compact.length && compact[compact.length - 1].k === 'sep') compact.pop()

  return { name, base, lines: compact }
}
