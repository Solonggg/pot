/**
 * poe2db 通货类物品列表页与详情页 popup 解析（多分类通用）。
 *
 * 列表页：https://poe2db.tw/{us|tw|cn}/{Stackable_Currency|Soul_Core|Omen|Rune|Idol|…}
 *   同一站点，不同分类页里物品锚点的稀有度 class 各异，但结构一致：
 *     图标锚 <a class="<稀有度>" data-hover=… href="<slug>"><img …/></a>（无文本）
 *     名称锚 <a class="<稀有度>" data-hover=… href="<slug>"><显示名></a>
 *   稀有度 class 目前见到四类：
 *     item_currency StackableCurrency（Stackable_Currency 页）
 *     whiteitem <基底>（SoulCore / Omen / Rune / MapFragment / VaultKey …）
 *     NormalItem（Ultimatum 修饰等，本管线未接入的页也可能出现）
 *     gem_<色> …（Lineage_Supports 页血脉辅助宝石，class 以 gem_green/gem_blue… 起头、后可跟他类）
 *   仅取名称锚（</a> 前有非标签文本）得 slug→显示名；slug 归一去 /us|cn|tw 前缀。
 *
 * 详情页：https://poe2db.tw/{us|tw|cn}/{slug}
 *   页内首个 <div class="newItemPopup (Currency|Normal)Popup …"> 与游戏内 tooltip 同构。
 *   .content > .Stats 内按文档序出现下列叶子块（跨分类的并集）：
 *     div.property     → 属性行（类别行 + "Stack Size: N / M"）
 *     div.separator    → 分隔线
 *     div.requirements → 需求行（Requires…；魂核/论文类有）
 *     div.implicitMod  → 隐式效果（魂核 / 符文 / 神像 / 论文的主效果，蓝）
 *     div.explicitMod  → 显式效果（预兆等的主效果，蓝）
 *     div.bondedMod    → 绑定效果（符文/神像装甲侧的附加效果段，蓝）
 *     div.secDescrText → 次级描述
 *     div.FlavourText  → 传奇/风味文本（钥匙 / 碎片 / 论文，斜体，按 <br> 拆行）
 *     div.default.fst-italic → 用法提示（斜体灰，按换行拆多行）
 *   游戏内 tooltip 只显示堆叠数量属性行，故 property 仅保留含 "N / M" 的堆叠行，
 *   类别行（Soul Core / Omen / Vault Keys …）不进 tooltip，另存为 category；由此产生的多余分隔线归并。
 *   各效果块（implicit/explicit/bonded）统一归为 mod 行（渲染同蓝色词缀风格），
 *   段间 separator 保留以维持分组。
 *
 * 行模型与宝石 / 暗金一致：
 *   Line = { k:'prop'|'req'|'sep'|'mod'|'desc'|'hint'|'flavour', s?: Seg[] }
 *   Seg  = { t, hl?:1, u?:1, v?:'aug'|'fire'|'cold'|'lightning'|'chaos' }
 * 逐段容错：popup / 名称解析不到返回 null，由调用方跳过并记入 report。
 *
 * author: wangjie
 */
import { stripText, toSegs } from './html.mjs'

/** slug 归一：去前导 / 与 us|cn|tw 语言前缀（不同页 href 或相对或含语言段）。 */
function normSlug(raw) {
  return raw.replace(/^\/+/, '').replace(/^(?:us|cn|tw)\//, '')
}

/**
 * 解析一张通货类列表页 → Map<slug, 显示名>。
 * 覆盖 item_currency / whiteitem <基底> / NormalItem / gem_<色> 四类稀有度锚点；
 * 图标锚（</a> 前是 <img> 无文本）自然被过滤，只留名称锚。
 * @param {string} html
 * @returns {Map<string, string>}
 */
export function parseCurrencyList(html) {
  const map = new Map()
  const re =
    /<a class="(?:item_currency[^"]*|whiteitem [A-Za-z0-9]+|NormalItem|gem_[a-z]+[^"]*)"[^>]*href="([^"#\s]+)"[^>]*>(?:<img[^>]*\/?>)?\s*([^<][\s\S]*?)<\/a>/g
  let m
  while ((m = re.exec(html))) {
    const slug = m[1]
    if (/^https?:/i.test(slug)) continue // 外链跳过
    const name = stripText(m[2])
    if (!name || /^\d/.test(name)) continue // 空名 / 纯数字（价格片段）跳过
    const key = normSlug(slug)
    if (key && !map.has(key)) map.set(key, name)
  }
  return map
}

// 按文档顺序识别 popup 内各叶子块的组合分词器（跨分类并集，与 parse-unique 同套路）。
const TOKEN_RE = new RegExp(
  [
    '<div class="property">([\\s\\S]*?)<\\/div>', // 1 prop
    '<div class="separator"><\\/div>', // sep
    '<div class="requirements">([\\s\\S]*?)<\\/div>', // 2 req
    '<div class="(?:implicitMod|explicitMod|bondedMod)">([\\s\\S]*?)<\\/div>', // 3 mod（隐式/显式/绑定统一）
    '<div class="secDescrText">([\\s\\S]*?)<\\/div>', // 4 desc
    '<div class="FlavourText">([\\s\\S]*?)<\\/div>', // 5 flavour
    '<div class="default fst-italic">([\\s\\S]*?)<\\/div>' // 6 hint
  ].join('|'),
  'g'
)

/** 属性行是否为堆叠数量行（含 "N / M" 数值对，如 Stack Size: 1 / 10）。 */
const STACK_RE = /(\d[\d,]*)\s*\/\s*(\d[\d,]*)/

// 「最低词缀等级」属性行（Ancient 遗骨保底 mod level≥40）：游戏内 tooltip 会显示这一条，
// 锚在 data-keyword 属性上（跨语言稳定，us/cn/tw 三语页同结构，文本本地化各异），随堆叠行一并保留。
const MIN_MOD_LEVEL_RE = /data-keyword="BetterCurrencyMinimumLevel"/

/**
 * 解析单语详情页首个 CurrencyPopup / NormalPopup → { name, stackMax?, category?, lines }；
 * 找不到 popup 或名称返回 null。
 * @param {string} html
 * @returns {null | {name:string, stackMax?:number, category?:string, lines:object[]}}
 */
export function parseCurrencyPopup(html) {
  const popM = html.match(/newItemPopup\s+(?:[Cc]urrency|Normal)Popup/)
  if (!popM) return null
  const start = popM.index

  const nameM = html
    .slice(start)
    .match(/<div class="itemName(?: typeLine)?">\s*<span class="lc">([\s\S]*?)<\/span>/)
  if (!nameM) return null
  const name = stripText(nameM[1])
  if (!name) return null

  // content 区域：<div class="content"> 到本 popup 的 itemboximage（或下一个 popup）
  const contentStart = html.indexOf('<div class="content"', start)
  if (contentStart < 0) return { name, lines: [] }
  let region = html.indexOf('itemboximage', contentStart)
  if (region < 0) {
    const next = html.slice(start + 1).match(/newItemPopup\s+(?:[Cc]urrency|Normal)Popup/)
    region = next ? start + 1 + next.index : html.length
  }
  const body = html.slice(contentStart, region)

  let stackMax
  let category
  const lines = []
  TOKEN_RE.lastIndex = 0
  let m
  while ((m = TOKEN_RE.exec(body))) {
    if (m[1] !== undefined) {
      // 属性行：保留堆叠数量行与「最低词缀等级」行（游戏内 tooltip 显示这两条属性）；
      // 类别行（Rune / Soul Core / Idol …）不进 tooltip，取首条存为 category
      const segs = toSegs(m[1])
      const plain = segs.map((s) => s.t).join('')
      const sm = plain.match(STACK_RE)
      if (sm) {
        stackMax = parseInt(sm[2].replace(/,/g, ''), 10)
        lines.push({ k: 'prop', s: segs })
      } else if (MIN_MOD_LEVEL_RE.test(m[1])) {
        lines.push({ k: 'prop', s: segs })
      } else if (category === undefined && !/[:：]/.test(plain)) {
        category = plain.trim() || undefined
      }
    } else if (m[2] !== undefined) {
      const s = toSegs(m[2])
      if (s.length) lines.push({ k: 'req', s })
    } else if (m[3] !== undefined) {
      // 效果块里的 <br> 是游戏内换行：分段解析后以换行段相连，同一条效果仍是一行
      const s = m[3]
        .split(/<br\s*\/?>/i)
        .map(toSegs)
        .filter((x) => x.length)
        .flatMap((x, i) => (i ? [{ t: '\n' }, ...x] : x))
      if (s.length) lines.push({ k: 'mod', s })
    } else if (m[4] !== undefined) {
      const s = toSegs(m[4])
      if (s.length) lines.push({ k: 'desc', s })
    } else if (m[5] !== undefined) {
      // 传奇文本：源码以 <br> / 换行分行，对应游戏内多行斜体，逐行拆开
      for (const part of m[5].split(/<br\s*\/?>|\r?\n/)) {
        const t = stripText(part)
        if (t) lines.push({ k: 'flavour', s: [{ t }] })
      }
    } else if (m[6] !== undefined) {
      // 用法提示：源码里以换行 / <br> 分行，对应游戏内多行斜体，逐行拆开
      for (const part of m[6].split(/<br\s*\/?>|\r?\n/)) {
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
  if (category) out.category = category
  return out
}
