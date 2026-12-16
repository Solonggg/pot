/**
 * 石板 / 碑牌（Tablet）筛选正则：类型 + 剩余次数 + 腐化 + 稀有度 → 游戏搜索片段内容（未加引号，视图统一 quote）。
 * 同时支持英文客户端（en）与繁中原版客户端（tw，1.0.0 实机 `剩餘10次使用` / `裂痕碑牌` 校验）。
 * 1.0.0 剩余次数上限放宽至 20。词缀部分统一走条件组（groups.ts）。纯函数、零依赖。
 * author: wangjie
 */
import type { RegexClientLang } from '../regex-presets'
import { rarityToken, type VendorRarity } from './vendor'

/** 石板结构化条件 */
export interface TabletFilters {
  /** 类型（item_class code 多选=OR；空/全选=不筛） */
  types?: string[]
  /** 剩余使用次数 ≥N（1-20） */
  usesRemaining?: number
  /** true=仅腐化 / false=仅未腐化 / 缺省=不限 */
  corrupted?: boolean
  /** 稀有度多选（全选/空=不筛） */
  itemRarity?: VendorRarity[]
}

/** item_class code → 英文物品名行缩写 */
export const TABLET_TYPE_ABBR: Record<string, string> = {
  'Irradiated Tablet': 'rra',
  'Ritual Tablet': 'tual',
  'Delirium Tablet': 'liri',
  'Breach Tablet': 'eac',
  'Abyss Tablet': 'byss',
  'Temple Tablet': 'empl',
  'Overseer Tablet': 'eer',
  'Expedition Tablet': 'xped'
}

/** item_class code → 繁中原版碑牌类型前缀（拼「碑牌」精准锁定底材行，不与词缀正文碰撞） */
export const TABLET_TYPE_TW: Record<string, string> = {
  'Irradiated Tablet': '輻照',
  'Ritual Tablet': '祭祀',
  'Delirium Tablet': '譫妄',
  'Breach Tablet': '裂痕',
  'Abyss Tablet': '深淵',
  'Temple Tablet': '神廟',
  'Overseer Tablet': '總督',
  'Expedition Tablet': '探險'
}

/** 类型片段：EN `rra` / `(rra|tual)`；TW `輻照碑牌` / `(輻照|祭祀)碑牌`；空或全选（8 类）=不筛 */
export function tabletTypeToken(types: string[] | undefined, lang: RegexClientLang = 'en'): string | null {
  if (!types || types.length === 0) return null
  const table = lang === 'tw' ? TABLET_TYPE_TW : TABLET_TYPE_ABBR
  const abbrs = types.map((t) => table[t]).filter((a): a is string => !!a)
  if (abbrs.length === 0 || abbrs.length >= Object.keys(table).length) return null
  const core = abbrs.length === 1 ? abbrs[0] : `(${abbrs.join('|')})`
  return lang === 'tw' ? `${core}碑牌` : core
}

/** 剩余次数 ≥N 片段（上限 20）：EN `([n-9]|1\d|20) us` / TW `剩餘([n-9]|1\d|20)次` */
export function usesToken(n: number | undefined, lang: RegexClientLang = 'en'): string | null {
  if (n == null || n < 1 || n > 20) return null
  const q = Math.floor(n)
  let expr: string
  if (q < 10) {
    const unit = q === 9 ? '9' : `[${q}-9]`
    expr = `(${unit}|1\\d|20)`
  } else if (q === 10) {
    expr = '(1\\d|20)'
  } else if (q < 20) {
    const d = q % 10
    expr = `(${d === 9 ? '19' : `1[${d}-9]`}|20)`
  } else {
    expr = '20'
  }
  return lang === 'tw' ? `剩餘${expr}次` : `${expr} us`
}

/** 编译石板结构化条件为片段内容数组（不含词缀条件组） */
export function buildTabletRegex(f: TabletFilters, lang: RegexClientLang = 'en'): string[] {
  const tw = lang === 'tw'
  return [
    tabletTypeToken(f.types, lang),
    usesToken(f.usesRemaining, lang),
    rarityToken(f.itemRarity, lang),
    f.corrupted == null ? null : f.corrupted ? (tw ? '已汙染' : 'corr') : (tw ? '!已汙染' : '!corr')
  ].filter((s): s is string => s !== null)
}
