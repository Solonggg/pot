/**
 * 词库数据结构类型（modifier.json 各段）
 * author: wangjie
 */
export interface FilterOption {
  id: string
  en: string
  tw: string | null
  cn: string | null
}
export interface FilterDef {
  group: string
  id: string
  en: string | null
  tw: string | null
  cn: string | null
  options: FilterOption[] | null
}
export interface CurrencyDef {
  id: string
  en: string
  tw: string | null
  cn: string | null
  image: string | null
}
export interface LeagueDef {
  id: string
  realm: string
  text: string
}
export interface StatGroupDef {
  id: string
  en: string
  tw: string | null
  cn: string | null
}
