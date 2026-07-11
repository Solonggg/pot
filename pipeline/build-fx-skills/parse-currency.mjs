/**
 * poe2db 通货（Stackable Currency）列表页与详情页 popup 解析。
 *
 * 列表页：https://poe2db.tw/{us|tw|cn}/Stackable_Currency
 *   每个通货两个锚点（图标 + 名称），取带文本的名称锚：
 *   <a class="item_currency StackableCurrency" ... href="<slug>"><img ... />显示名</a>
 *
 * 详情页：https://poe2db.tw/{us|tw|cn}/{slug}
 *   页内首个 <div class="newItemPopup CurrencyPopup ..."> 与游戏内通货 tooltip 同构：
 *     div.itemName typeLine  → 名称
 *     div.property           → 属性行（"Stackable Currency" 类别行 + "Stack Size: 1 / 10"）
 *     div.separator          → 分隔线
 *     div.explicitMod        → 效果行（蓝）
 *     div.secDescrText       → 描述行（备用）
 *     div.default.fst-italic → 用法提示（斜体灰，可含换行 → 拆成多行 hint）
 *
 * 行模型与 fx-gem-details 一致：
 *   Line = { k:'prop'|'sep'|'mod'|'hint'|'desc', s?: Seg[] }
 *   Seg  = { t, hl?:1, u?:1 }
 * 游戏内 tooltip 只显示堆叠数量属性行，故 property 仅保留含 "N / M" 的堆叠行，
 * 类别行（Stackable Currency）丢弃；由此产生的多余分隔线一并归并。
 * 逐段容错：popup / 名称解析不到返回 null，由调用方跳过并记入 report。
 *
 * author: wangjie
 */
import { stripText, toSegs } from './html.mjs'

/**
 * 解析一张通货列表页 → Map<slug, 显示名>。
 * 名称锚点与图标锚点 class 相同，靠 </a> 前存在非标签文本区分。
 * @param {string} html
 * @returns {Map<string, string>}
 */
export function parseCurrencyList(html) {
  const map = new Map()
  const re =
    /<a class="item_currency[^"]*"[^>]*href="([^"]+)">(?:<img[^>]*\/?>)?\s*([^<][\s\S]*?)<\/a>/g
  let m
  while ((m = re.exec(html))) {
    const slug = m[1]
    const name = stripText(m[2])
    if (!name) continue
    if (!map.has(slug)) map.set(slug, name)
  }
  return map
}

// 按文档顺序识别 popup 内各叶子块的组合分词器（与 parse-detail 同套路）。
const TOKEN_RE = new RegExp(
  [
    '<div class="property">([\\s\\S]*?)<\\/div>', // 1 prop
    '<div class="separator"><\\/div>', // sep
    '<div class="explicitMod">([\\s\\S]*?)<\\/div>', // 2 mod
    '<div class="secDescrText">([\\s\\S]*?)<\\/div>', // 3 desc
    '<div class="default fst-italic">([\\s\\S]*?)<\\/div>' // 4 hint
  ].join('|'),
  'g'
)

/** 属性行是否为堆叠数量行（含 "N / M" 数值对，如 Stack Size: 1 / 10）。 */
const STACK_RE = /(\d[\d,]*)\s*\/\s*(\d[\d,]*)/

/**
 * 解析单语详情页首个 CurrencyPopup → { name, stackMax?, lines }；
 * 找不到 popup 或名称返回 null。
 * @param {string} html
 * @returns {null | {name:string, stackMax?:number, lines:object[]}}
 */
export function parseCurrencyPopup(html) {
  const popM = html.match(/newItemPopup\s+[Cc]urrencyPopup/)
  if (!popM) return null
  const start = popM.index

  const nameM = html
    .slice(start)
    .match(/<div class="itemName(?: typeLine)?">\s*<span class="lc">([\s\S]*?)<\/span>/)
  if (!nameM) return null
  const name = stripText(nameM[1])
  if (!name) return null

  // content 区域：<div class="content"> 到本 popup 的 itemboximage
  const contentStart = html.indexOf('<div class="content"', start)
  if (contentStart < 0) return { name, lines: [] }
  let region = html.indexOf('itemboximage', contentStart)
  if (region < 0) {
    const next = html.slice(start + 1).match(/newItemPopup\s+[Cc]urrencyPopup/)
    region = next ? start + 1 + next.index : html.length
  }
  const body = html.slice(contentStart, region)

  let stackMax
  const lines = []
  TOKEN_RE.lastIndex = 0
  let m
  while ((m = TOKEN_RE.exec(body))) {
    if (m[1] !== undefined) {
      // 属性行：仅保留堆叠数量行（游戏内 tooltip 只显示这一条属性）
      const segs = toSegs(m[1])
      const plain = segs.map((s) => s.t).join('')
      const sm = plain.match(STACK_RE)
      if (sm) {
        stackMax = parseInt(sm[2].replace(/,/g, ''), 10)
        lines.push({ k: 'prop', s: segs })
      }
    } else if (m[2] !== undefined) {
      const s = toSegs(m[2])
      if (s.length) lines.push({ k: 'mod', s })
    } else if (m[3] !== undefined) {
      const s = toSegs(m[3])
      if (s.length) lines.push({ k: 'desc', s })
    } else if (m[4] !== undefined) {
      // 用法提示：源码里以换行 / <br> 分行，对应游戏内多行斜体，逐行拆开
      for (const part of m[4].split(/<br\s*\/?>|\r?\n/)) {
        const t = stripText(part)
        if (t) lines.push({ k: 'hint', s: [{ t }] })
      }
    } else {
      lines.push({ k: 'sep' })
    }
  }

  // 归并分隔线：去掉行首行尾 sep 与连续 sep（丢弃类别属性行后可能产生）
  const compact = []
  for (const l of lines) {
    if (l.k === 'sep' && (!compact.length || compact[compact.length - 1].k === 'sep')) continue
    compact.push(l)
  }
  while (compact.length && compact[compact.length - 1].k === 'sep') compact.pop()

  const out = { name, lines: compact }
  if (stackMax !== undefined && Number.isFinite(stackMax)) out.stackMax = stackMax
  return out
}
