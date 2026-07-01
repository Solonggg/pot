/**
 * craft-data 聚合导出:6 类通货数据合并,供 lexicon 取官方双语名、供引擎(catalog/omens)派生。
 * 数据经 poe2wiki + poe2db 官方双源核对;简体由 opencc 繁转简。
 * author: wangjie
 */
import orbs from './orbs.json'
import essences from './essences.json'
import omens from './omens.json'
import bones from './bones.json'
import runes from './runes.json'
import special from './special.json'

export interface CraftCurrency {
  id: string
  name_en: string
  name_tw?: string
  name_cn?: string
  category: string
  subtype?: string
  deterministic?: boolean
  rarity_pre?: string[]
  slot?: string
  min_mod_level?: number
  direction?: string
  poe2db_metadata?: string
  confidence?: string
  [k: string]: unknown
}

/** 全部通货(orb/essence/omen/bone/rune/special) */
export const CURRENCIES: CraftCurrency[] = [
  ...(orbs.currencies as CraftCurrency[]),
  ...(essences.currencies as CraftCurrency[]),
  ...(omens.currencies as CraftCurrency[]),
  ...(bones.currencies as CraftCurrency[]),
  ...(runes.currencies as CraftCurrency[]),
  ...(special.currencies as CraftCurrency[]),
]

/** 通货英文名 → 官方双语显示名 {cn(繁转简), tw(poe2db 台服)};缺失回退英文 */
export const currencyNames: Record<string, { cn: string; tw: string }> = Object.fromEntries(
  CURRENCIES.filter((c) => c.name_en).map((c) => [c.name_en, { cn: c.name_cn || c.name_en, tw: c.name_tw || c.name_en }])
)
