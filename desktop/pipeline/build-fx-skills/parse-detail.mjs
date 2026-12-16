/**
 * poe2db 宝石详情页 GemPopup 解析 → GemTooltip。
 *
 * 详情页：https://poe2db.tw/{us|tw|cn}/{slug}
 * 页内首个 <div class="newItemPopup GemPopup ..."> 即游戏内同构 tooltip，取它、忽略其余。
 *
 * 产出 GemTooltip = { name, headTag?, lines: Line[] }
 *   Line = { k:'prop'|'req'|'sep'|'desc'|'title'|'mod'|'qhead'|'hint', s?: Seg[] }
 *   Seg  = { t, hl?:1 }
 *
 * 各段来源：
 *   div.property        → prop
 *   div.requirements    → req
 *   div.separator       → sep（无 s）
 *   div.secDescrText    → desc
 *   span.ItemType       → title（分段标题栏，如 Projectile / Beam）
 *   div.explicitMod     → mod（蓝色词缀）
 *   div.quality-text    → qhead（“Additional Effects From Quality:” 或其译文）
 *   div.qualityMod / div.secondaryQualityMod → mod（品质区词缀）
 *   div.default.fst-italic → hint（斜体提示）
 * 缺段全部容错。
 *
 * author: wangjie
 */
import { cleanTooltipLines, stripCollapsedHtml, stripText, toSegs } from './html.mjs'

/** 从 popup 开标签 style 里取 gemhoverimage 背景图 URL。 */
function extractHoverBg(openTag) {
  const m = openTag.match(/background-image:\s*url\(([^)]+)\)/i)
  if (!m) return undefined
  const url = m[1].trim().replace(/^['"]|['"]$/g, '')
  return /gemhoverimage/i.test(url) ? url : url || undefined
}

// 按文档顺序识别各叶子块的组合分词器。
const TOKEN_RE = new RegExp(
  [
    '<div class="property">([\\s\\S]*?)<\\/div>', // 1 prop
    '<div class="requirements">([\\s\\S]*?)<\\/div>', // 2 req
    '<div class="separator"><\\/div>', // sep
    '<div class="secDescrText">([\\s\\S]*?)<\\/div>', // 3 desc
    '<span class="ItemType[^"]*">([\\s\\S]*?)<\\/span>', // 4 title
    '<div class="explicitMod">([\\s\\S]*?)<\\/div>', // 5 mod
    '<div class="quality-text">([\\s\\S]*?)<\\/div>', // 6 qhead
    '<div class="(?:qualityMod|secondaryQualityMod)">([\\s\\S]*?)<\\/div>', // 7 mod(quality)
    '<div class="default fst-italic">([\\s\\S]*?)<\\/div>' // 8 hint
  ].join('|'),
  'g'
)

/**
 * 解析单语详情页 → GemTooltip；解析不到 popup 或名称返回 null。
 * @param {string} html
 * @returns {null | {name:string, headTag?:string, lines:object[], hoverBg?:string}}
 */
export function parseGemTooltip(html, lang) {
  const start = html.indexOf('newItemPopup GemPopup')
  if (start < 0) return null
  // popup 开标签：从 '<div' 到第一个 '>'
  const tagStart = html.lastIndexOf('<div', start)
  const tagEnd = html.indexOf('>', start)
  const openTag = html.slice(tagStart, tagEnd + 1)
  const hoverBg = extractHoverBg(openTag)

  // 头部名称与主标签
  const nameM = html
    .slice(start)
    .match(/<div class="itemName">\s*<span class="lc">([\s\S]*?)<\/span>/)
  if (!nameM) return null
  const name = stripText(nameM[1])
  const headM = html
    .slice(start)
    .match(/<div class="itemName typeLine">\s*<span class="lc">([\s\S]*?)<\/span>/)
  const headTag = headM ? stripText(headM[1]) || undefined : undefined

  // content 区域：<div class="content"> 到本 popup 的 itemboximage（每个 popup 各自一份）
  const contentStart = html.indexOf('<div class="content"', start)
  if (contentStart < 0) return { name, headTag, lines: [], hoverBg }
  let region = html.indexOf('itemboximage', contentStart)
  if (region < 0) {
    const nextPopup = html.indexOf('newItemPopup GemPopup', start + 1)
    region = nextPopup < 0 ? html.length : nextPopup
  }
  const body = stripCollapsedHtml(html.slice(contentStart, region))

  const lines = []
  TOKEN_RE.lastIndex = 0
  let m
  while ((m = TOKEN_RE.exec(body))) {
    if (m[1] !== undefined) lines.push({ k: 'prop', s: toSegs(m[1]) })
    else if (m[2] !== undefined) lines.push({ k: 'req', s: toSegs(m[2]) })
    else if (m[3] !== undefined) lines.push({ k: 'desc', s: toSegs(m[3]) })
    else if (m[4] !== undefined) {
      const t = stripText(m[4])
      if (t) lines.push({ k: 'title', s: [{ t }] })
    } else if (m[5] !== undefined) lines.push({ k: 'mod', s: toSegs(m[5]) })
    else if (m[6] !== undefined) {
      const t = stripText(m[6])
      if (t) lines.push({ k: 'qhead', s: [{ t }] })
    } else if (m[7] !== undefined) lines.push({ k: 'mod', s: toSegs(m[7]) })
    else if (m[8] !== undefined) {
      const t = stripText(m[8])
      if (t) lines.push({ k: 'hint', s: [{ t }] })
    } else {
      // separator（无捕获组）
      lines.push({ k: 'sep' })
    }
  }
  return { name, headTag, lines: cleanTooltipLines(lines, lang), hoverBg }
}
