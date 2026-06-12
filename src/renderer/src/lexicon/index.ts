/**
 * 词库加载与访问（G2 管线产物 lexicon.json，构建期打包进 renderer）
 * author: wangjie
 */
import raw from '../assets/lexicon.json'
import type { StatRow, DisplayLang } from './match'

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

export const lexicon = raw as unknown as {
  version: string
  stats: StatRow[]
  filters: FilterDef[]
  currencies: CurrencyDef[]
  leagues: LeagueDef[]
}

/** 取多语言文本，回退链 cn→tw→en */
export function pick(lang: DisplayLang, en: string | null, tw: string | null, cn: string | null): string {
  if (lang === 'cn' && cn) return cn
  if (lang === 'tw' && tw) return tw
  return en ?? tw ?? cn ?? ''
}

/** 货币 id → 显示名与官方图标 URL（官方 CDN 相对路径） */
const CURRENCY_CDN = 'https://web.poecdn.com'
export function currencyDisplay(id: string, lang: DisplayLang): { text: string; image: string | null } {
  const c = lexicon.currencies.find((x) => x.id === id)
  if (!c) return { text: id, image: null }
  return { text: pick(lang, c.en, c.tw, c.cn), image: c.image ? CURRENCY_CDN + c.image : null }
}
