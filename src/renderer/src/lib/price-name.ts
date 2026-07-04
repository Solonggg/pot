/**
 * 实时物价条目三语显示名（§28）：poe2scout 英文名/基底 → 当前语言显示名。
 *
 * 匹配链（纯查表，与 renderer 既有显示口径一致，精确 en 匹配）：
 *   en → currency_alias（currencyName，含 poe2scout-map 别名）
 *      → item.name_en（暗金名 displayItemName）
 *      → item.type_en（基底名 displayItemType）
 *      → miss 回退 en
 * 基底名（暗金 baseType）走「currency_alias → item.type_en → 回退」链。
 *
 * 搜索归一化 searchText：显示名 + en 双匹配用（normalizeForMatch，见 searchMatches）。
 * author: wangjie
 */
import type { DisplayLang } from '../lexicon/match'
import { normalizeForMatch } from '../lexicon/match'
import { currencyName } from '../lexicon/craft'
import { displayItemName, displayItemType, type ItemRow } from '../lexicon/items'

/**
 * 条目名（通货 Text / 暗金 Name）→ 当前语言显示名。
 * en 语言或空名直接回原文；否则依匹配链取译名，全 miss 回退 en。
 */
export function displayPriceName(rows: ItemRow[], en: string, lang: DisplayLang): string {
  if (lang === 'en' || !en) return en
  // 1) currency_alias（fallback=false：未命中返回空串，落下一环）
  const alias = currencyName(en, lang, false)
  if (alias) return alias
  // 2) item.name_en（暗金名）；3) item.type_en（基底名）——displayItemName 内部已含两级回退
  const item = displayItemName(rows, en, lang)
  return item || en
}

/**
 * 暗金基底（base_type）→ 当前语言显示名：currency_alias → item.type_en → 回退 en。
 */
export function displayPriceBase(rows: ItemRow[], en: string, lang: DisplayLang): string {
  if (lang === 'en' || !en) return en
  const alias = currencyName(en, lang, false)
  if (alias) return alias
  const type = displayItemType(rows, en, lang)
  return type || en
}

/**
 * 搜索匹配：查询串按 normalizeForMatch 归一后，与「显示名 + 英文原名」双匹配（包含）。
 * 空查询恒真（调用方直接跳过过滤）。
 */
export function priceSearchMatches(displayName: string, en: string, baseEn: string | undefined, query: string): boolean {
  const q = normalizeForMatch(query)
  if (!q) return true
  const hay = [displayName, en, baseEn ?? ''].map((s) => normalizeForMatch(s))
  return hay.some((h) => h.includes(q))
}
