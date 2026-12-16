/**
 * 换界石（Waystone）筛选正则：结构化条件 → 游戏搜索片段内容（未加引号，视图统一 quote）。
 * 同时支持英文客户端（en）与繁中原版客户端（tw，对照 1.0.0 实机字串校验）：
 * - EN：`m q.*`/`m rar.*`/`r ef.*`/`r rar.*`/`p c.*`/`k s.*`/`c m.*`/`e mo.*` + `er N\)` + `le: N` + corr/delir/unid
 * - TW：`品數.*`/`品稀.*`/`物效.*`/`物稀.*`/`落機.*`/`群大.*`/`法怪.*`/`有怪.*` + `階級 N[)）]` + `活數: N` + 已汙染/譫妄/未鑑定
 * 复活次数 0-0 = 六词缀满词图（游戏内无法直接数词缀，复活数是唯一代理指标）。
 * 词缀部分不在本模块——统一走条件组（groups.ts）。纯函数、零依赖。
 * author: wangjie
 */
import type { RegexClientLang } from '../regex-presets'
import { numberGte } from './number'
import { rarityToken, type VendorRarity } from './vendor'

/** 换界石结构化条件（全部可缺省；数值 = ≥N 阈值） */
export interface WaystoneFilters {
  /** Item Quantity ≥N%（EN "m q.*" / TW "品數.*"） */
  quantity?: number
  /** Item Rarity ≥N%（EN "m rar.*" / TW "品稀.*"） */
  rarity?: number
  /** 1.0.0 Monster Effectiveness ≥N%（EN "r ef.*" / TW "物效.*"） */
  monsterEffectiveness?: number
  /** 1.0.0 Monster Rarity ≥N%（EN "r rar.*" / TW "物稀.*"） */
  monsterRarity?: number
  /** Monster Pack Size ≥N%（EN "k s.*" / TW "群大.*"） */
  packSize?: number
  /** Waystone Drop Chance ≥N%（EN "p c.*" / TW "落機.*"） */
  dropChance?: number
  /** Magic Monsters ≥N%（EN "c m.*" / TW "法怪.*"） */
  magicMonsters?: number
  /** Rare Monsters ≥N%（EN "e mo.*" / TW "有怪.*"） */
  rareMonsters?: number
  /** 阶级区间（EN "(Tier N)" / TW "（階級 N）"，1-16） */
  tier?: { min?: number; max?: number }
  /** 复活次数区间（EN "Revives available: N" / TW "可用的復活數: N"，0-6；0-0=六词缀满词图） */
  revives?: { min?: number; max?: number }
  /** true=仅腐化 / false=仅未腐化 / 缺省=不限 */
  corrupted?: boolean
  /** true=仅已附魔谵妄 / false=仅未谵妄 / 缺省=不限 */
  delirious?: boolean
  /** true=仅未鉴定 / false=仅已鉴定 / 缺省=不限 */
  unidentified?: boolean
  /** 稀有度多选（复用商店行 token；全选/空=不筛） */
  itemRarity?: VendorRarity[]
  /** 阈值向下取整到十位（省字符） */
  roundTo10?: boolean
}

/** 属性阈值 token：前缀 + 数字正则 + %；n<=0 不产出 */
function quantifier(prefix: string, n: number | undefined, round10: boolean): string | null {
  if (n == null || n <= 0) return null
  const num = numberGte(n, round10)
  return num ? `${prefix}${num}%` : null
}

/** 阶级区间 token：EN `er ${数字段}\)` / TW `階級 ${数字段}[)）]` */
export function tierToken(tier: WaystoneFilters['tier'], lang: RegexClientLang = 'en'): string | null {
  if (!tier) return null
  const min = tier.min ?? 1
  const max = tier.max ?? 16
  if (min > max || min < 1 || max > 16) return null
  if (min <= 1 && max >= 16) return null // 全区间=不筛
  const close = lang === 'tw' ? '[)）]' : '\\)'
  const prefix = lang === 'tw' ? '階級 ' : 'er '
  const parts: string[] = []
  const loEnd = Math.min(max, 9)
  if (min <= 9) parts.push(loEnd === min ? `${min}${close}` : `[${min}-${loEnd}]${close}`)
  if (max >= 10) {
    const hiStart = Math.max(min, 10)
    parts.push(hiStart === max ? `${max}${close}` : `1[${hiStart % 10}-${max % 10}]${close}`)
  }
  return parts.length > 1 ? `${prefix}(${parts.join('|')})` : `${prefix}${parts[0]}`
}

/** 复活次数区间 token：EN `le: N` / TW `活數: N`（0-6；全区间=不筛） */
export function revivesToken(revives: WaystoneFilters['revives'], lang: RegexClientLang = 'en'): string | null {
  if (!revives || (revives.min == null && revives.max == null)) return null
  const min = revives.min ?? 0
  const max = revives.max ?? 6
  if (min > max || min < 0 || max > 6) return null
  if (min <= 0 && max >= 6) return null
  const prefix = lang === 'tw' ? '活數: ' : 'le: '
  return `${prefix}${min === max ? `${min}` : `[${min}-${max}]`}`
}

function boolFlag(val: boolean | undefined, on: string, off: string): string | null {
  if (val == null) return null
  return val ? on : off
}

/**
 * 编译换界石结构化条件为片段内容数组（不含词缀条件组）。
 * 顺序：稀有度 → 阶级 → 复活 → 腐化/谵妄/未鉴定 → 属性阈值。
 */
export function buildWaystoneRegex(f: WaystoneFilters, lang: RegexClientLang = 'en'): string[] {
  const round10 = f.roundTo10 ?? false
  const tw = lang === 'tw'
  return [
    rarityToken(f.itemRarity, lang),
    tierToken(f.tier, lang),
    revivesToken(f.revives, lang),
    boolFlag(f.corrupted, tw ? '已汙染' : 'corr', tw ? '!已汙染' : '!corr'),
    boolFlag(f.delirious, tw ? '譫妄' : 'delir', tw ? '!譫妄' : '!delir'),
    boolFlag(f.unidentified, tw ? '未鑑定' : 'unid', tw ? '!未鑑定' : '!unid'),
    quantifier(tw ? '物效.*' : 'r ef.*', f.monsterEffectiveness, round10),
    quantifier(tw ? '物稀.*' : 'r rar.*', f.monsterRarity, round10),
    quantifier(tw ? '品數.*' : 'm q.*', f.quantity, round10),
    quantifier(tw ? '品稀.*' : 'm rar.*', f.rarity, round10),
    quantifier(tw ? '落機.*' : 'p c.*', f.dropChance, round10),
    quantifier(tw ? '群大.*' : 'k s.*', f.packSize, round10),
    quantifier(tw ? '法怪.*' : 'c m.*', f.magicMonsters, round10),
    quantifier(tw ? '有怪.*' : 'e mo.*', f.rareMonsters, round10)
  ].filter((s): s is string => s !== null)
}
