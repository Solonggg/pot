/**
 * 手工词缀翻译补充表（模板级）——设计 §21 方案 3。
 *
 * 背景：官方词表（lexicon stat_base）存在真实缺口——某些做装词缀的英文模板在官方
 * trade2 stats 里根本没有对应译文源（非管线 bug，而是官方数据未覆盖）。预翻译（createTranslator）
 * 对这类模板必然 miss → 落库 NULL。本表按"去数值归一化模板"补录 poe2db 官方中文文案。
 *
 * 键：去数值归一化模板（normTemplate）——把所有数值/区间（含小数、正负、括号）归一为占位符 `#`，
 * 合并相邻空白。与运行时 modTemplate / 管线 normWeightKey 同族语义，但保留原大小写与标点结构。
 * 值：{ cn, tw }（poe2db 官方文案，`#` 为数值占位符，回填时按原文数值逐一替换）。
 *
 * 回填时机：createTranslator 返回 null（预翻译未命中）后，按归一化模板查本表；命中则用原文
 * 的数值序列填回 `#` 槽位（槽位数须与原文数值数一致，否则视为不匹配放弃，避免错填）。
 *
 * 收录原则：只收语义明确、poe2db 有官方中文文案的高频缺口；拿不准的不编造（列入交付未收录清单）。
 * author: wangjie
 */

/**
 * 去数值归一化模板：数值/区间→`#`，与运行时 modTemplate 同款语义。
 * 保留文字结构与标点（前导 +、括号注记等），仅折叠数值与多余空白。
 */
export function normTemplate(s) {
  return s
    .replace(/[+-]?\(?\d+(?:\.\d+)?(?:[–—-]\d+(?:\.\d+)?)?\)?/g, '#')
    .replace(/#(?:\s*#)+/g, '#') // 合并相邻占位符（如 (a)–(b) 被拆成两 #）
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * 手工补充表：归一化 en 模板 → { cn, tw }。来源 poe2db（/cn/ 与 /tw/ 对应词缀页官方文案）。
 * 首批：#% reduced Attribute Requirements（官方词表无 reduced 变体，仅有 increased；
 * 游戏内文案见 poe2db，设计 §21 定案 cn/tw 均「属性需求降低 #%」繁体「屬性需求降低 #%」）。
 */
export const MANUAL_MOD_TRANSLATIONS = {
  '#% reduced Attribute Requirements': {
    cn: '属性需求降低 #%',
    tw: '屬性需求降低 #%'
  }
}

/**
 * 构造手工回填器：返回 fill(textEn, lang) —— lang ∈ {'cn','tw'}。
 * 命中手工表且数值槽位可对齐时返回译文，否则返回 null（交回预翻译的 NULL 结论）。
 */
export function createManualFiller(table = MANUAL_MOD_TRANSLATIONS) {
  // 预归一化键，避免每次查表重复计算
  const norm = new Map()
  for (const [k, v] of Object.entries(table)) norm.set(normTemplate(k), v)

  return function fill(textEn, lang) {
    if (lang === 'en') return textEn
    const key = normTemplate(textEn)
    const hit = norm.get(key)
    if (!hit) return null
    const target = lang === 'tw' ? hit.tw : (hit.cn ?? hit.tw)
    if (!target) return null
    // 从原文按出现序抽取全部数值串，逐一回填模板 `#`
    const values = textEn.match(/[+-]?\(?\d+(?:\.\d+)?(?:[–—-]\d+(?:\.\d+)?)?\)?/g) ?? []
    const slots = (target.match(/#/g) ?? []).length
    if (slots !== values.length) return null // 槽位不匹配则放弃，避免错填
    let i = 0
    return target.replace(/#/g, () => values[i++] ?? '#')
  }
}
