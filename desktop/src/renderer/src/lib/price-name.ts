/**
 * 实时物价条目三语显示名（§28）：poe.ninja 英文名/基底 → 当前语言显示名。
 *
 * 匹配链（纯查表，与 renderer 既有显示口径一致，精确 en 匹配）：
 *   en → currency_alias（currencyName，人工/官方源优先）
 *      → currency_detail 本地化名（nameCn/nameTw，poe2db 页；补行情别名缺失）
 *      → item.name_en（暗金名 displayItemName）
 *      → item.type_en（基底名 displayItemType）
 *      → miss 回退 en
 * 未切割宝石行情名带 " (Level N)" 后缀：基名走整条链，命中后拼本地化后缀
 *   （cn " (N级)" / tw " (N級)"）；基名 miss 则整体回退英文原文。
 * 基底名（暗金 baseType）走「currency_alias → item.type_en → 回退」链。
 *
 * 搜索归一化 searchText：显示名 + en 双匹配用（normalizeForMatch，见 searchMatches）。
 * author: wangjie
 */
import type { CurrencyDetails } from '@shared/gamefiles'
import type { DisplayLang } from '../modifier/match'
import { normalizeForMatch } from '../modifier/match'
import { currencyName, itemSearchKey } from '../modifier/craft'
import { displayItemName, displayItemType, type ItemRow } from '../modifier/items'

/**
 * 单条英文名 → 译名（无后缀归一化）；全链 miss 返回空串（供上层决定回退）。
 * displayItemName miss 时回 en，故与 en 相等视为 miss。
 */
function translatePriceName(
  rows: ItemRow[],
  en: string,
  lang: DisplayLang,
  details?: CurrencyDetails
): string {
  // 1) currency_alias（fallback=false：未命中返回空串，落下一环）
  const alias = currencyName(en, lang, false)
  if (alias) return alias
  // 2) currency_detail 本地化名（poe2db cn/tw 页 itemName）
  const d = details?.[en]
  const loc = d && (lang === 'cn' ? d.nameCn : d.nameTw)
  if (loc) return loc
  // 3) item.name_en（暗金名）；4) item.type_en（基底名）——displayItemName 内部已含两级回退，miss 回 en
  const item = displayItemName(rows, en, lang)
  return item && item !== en ? item : ''
}

/**
 * 条目名（通货 Text / 暗金 Name）→ 当前语言显示名。
 * en 语言或空名直接回原文；未切割宝石 " (Level N)" 后缀归一后取基名译名再拼本地化后缀；
 * 否则依匹配链取译名，全 miss 回退 en。
 */
export function displayPriceName(
  rows: ItemRow[],
  en: string,
  lang: DisplayLang,
  details?: CurrencyDetails
): string {
  if (lang === 'en' || !en) return en
  const lvl = en.match(/^(.+) \(Level (\d+)\)$/)
  if (lvl) {
    const base = translatePriceName(rows, lvl[1], lang, details)
    if (!base) return en // 基名未命中：整体回退英文原文
    return base + (lang === 'cn' ? ` (${lvl[2]}级)` : ` (${lvl[2]}級)`)
  }
  return translatePriceName(rows, en, lang, details) || en
}

/** PoE2 1.0 暗金符文重铸变体类型（Runemastered / Runeforged）。 */
export type UniqueVariantKind = 'runemastered' | 'runeforged'

/** 根据英文底材名识别 1.0 符文变体，常规底材返回 null。 */
export function uniqueVariantKind(baseEn?: string): UniqueVariantKind | null {
  if (!baseEn) return null
  const s = baseEn.trim().toLowerCase()
  if (s.startsWith('runemastered ')) return 'runemastered'
  if (s.startsWith('runeforged ')) return 'runeforged'
  return null
}

/** 符文变体三语标签（对齐游戏官译与 poe2db）。 */
export function uniqueVariantLabel(kind: UniqueVariantKind, lang: DisplayLang): string {
  if (kind === 'runemastered') return lang === 'cn' ? '符文师匠' : lang === 'tw' ? '符煉' : 'Runemastered'
  return lang === 'cn' ? '符文锻造' : lang === 'tw' ? '符鍛' : 'Runeforged'
}

export type BaseNameMap = ReadonlyMap<string, { cn?: string; tw?: string }>

/**
 * 暗金基底（base_type）→ 当前语言显示名：currency_alias → trade_item.type_en → item_base_detail 兜底 → 回退 en。
 */
export function displayPriceBase(
  rows: ItemRow[],
  en: string,
  lang: DisplayLang,
  baseFallback?: BaseNameMap
): string {
  if (lang === 'en' || !en) return en
  const alias = currencyName(en, lang, false)
  if (alias) return alias
  const type = displayItemType(rows, en, lang)
  if (type && type !== en) return type
  const fb = baseFallback?.get(en)
  if (fb) {
    const loc = lang === 'cn' ? (fb.cn ?? fb.tw) : fb.tw
    if (loc) return loc
  }
  return en
}

/**
 * 搜索匹配：查询串按 normalizeForMatch 归一后，与「显示名 + 英文原名 + 基底名（中英）+ 变体标签 + 物品搜索串」匹配（包含）。
 * 物品搜索串按英文名查（未切割宝石去掉等级后缀再查），含简繁互转写法与拼音首字母。
 * 空查询恒真（调用方直接跳过过滤）。
 */
export function priceSearchMatches(
  displayName: string,
  en: string,
  baseEn: string | undefined,
  query: string,
  baseDisplay?: string,
  variantLabel?: string
): boolean {
  const q = normalizeForMatch(query)
  if (!q) return true
  const hay = [displayName, en, baseEn ?? '', baseDisplay ?? '', variantLabel ?? ''].map((s) => normalizeForMatch(s))
  hay.push(itemSearchKey(en.replace(/ \(Level \d+\)$/, '')))
  if (baseEn) hay.push(itemSearchKey(baseEn))
  return hay.some((h) => h.includes(q))
}
