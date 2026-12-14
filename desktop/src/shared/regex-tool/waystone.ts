/**
 * 换界石（Waystone）筛选正则：结构化条件 → 游戏搜索片段内容（未加引号，视图统一 quote）。
 * 属性行前缀与 tier/复活/腐化 token 逐字移植自 poe2.re WaystoneResult.ts（0.5 已验证）：
 * `m q.*`/`m rar.*`/`p c.*`/`r ef.*`/`r rar.*`/`k s.*`/`c m.*`/`e mo.*` + `er N\)` + `le: N` + corr。
 * 复活次数 0-0 = 六词缀满词图（游戏内无法直接数词缀，复活数是唯一代理指标，poe2.re #210）。
 * 词缀部分不在本模块——统一走条件组（groups.ts）。纯函数、零依赖。
 * author: wangjie
 */
import { numberGte } from './number'
import { rarityToken, type VendorRarity } from './vendor'

/** 换界石结构化条件（全部可缺省；数值 = ≥N 阈值） */
export interface WaystoneFilters {
  /** Item Quantity ≥N%（属性行 "m q.*"） */
  quantity?: number
  /** Item Rarity ≥N%（"m rar.*"） */
  rarity?: number
  /** Monster Pack Size ≥N%（"k s.*"） */
  packSize?: number
  /** Waystone Drop Chance ≥N%（"p c.*"） */
  dropChance?: number
  /** Magic Monsters ≥N%（"c m.*"） */
  magicMonsters?: number
  /** Rare Monsters ≥N%（"e mo.*"） */
  rareMonsters?: number
  /** 阶级区间（物品名行 "(Tier N)"，1-16） */
  tier?: { min?: number; max?: number }
  /** 复活次数区间（"Revives available: N"，0-6；0-0=六词缀满词图） */
  revives?: { min?: number; max?: number }
  /** true=仅腐化（corr）/ false=仅未腐化（!corr）/ 缺省=不限 */
  corrupted?: boolean
  /** 稀有度多选（复用商店 "y: n/m/r" 行 token；全选/空=不筛） */
  itemRarity?: VendorRarity[]
  /** 阈值向下取整到十位（省字符） */
  roundTo10?: boolean
}

/** 属性阈值 token：poe2.re 前缀 + 数字正则 + %；n<=0 不产出 */
function quantifier(prefix: string, n: number | undefined, round10: boolean): string | null {
  if (n == null || n <= 0) return null
  const num = numberGte(n, round10)
  return num ? `${prefix}${num}%` : null
}

/** 阶级区间 token：`er ${数字段}\)`（物品名行 "(Tier N)"，) 锚定避免两位数误配单位数模式） */
export function tierToken(tier: WaystoneFilters['tier']): string | null {
  if (!tier) return null
  const min = tier.min ?? 1
  const max = tier.max ?? 16
  if (min > max || min < 1 || max > 16) return null
  if (min <= 1 && max >= 16) return null // 全区间=不筛
  const parts: string[] = []
  // 单位数段与两位数段分开（"er 5)" 与 "er 15)" 位数不同，无法共用一段字符类）
  const loEnd = Math.min(max, 9)
  if (min <= 9) parts.push(loEnd === min ? `${min}\\)` : `[${min}-${loEnd}]\\)`)
  if (max >= 10) {
    const hiStart = Math.max(min, 10)
    parts.push(hiStart === max ? `${max}\\)` : `1[${hiStart % 10}-${max % 10}]\\)`)
  }
  return parts.length > 1 ? `er (${parts.join('|')})` : `er ${parts[0]}`
}

/** 复活次数区间 token：`le: N` / `le: [a-b]`（0-6；全区间=不筛） */
export function revivesToken(revives: WaystoneFilters['revives']): string | null {
  if (!revives || (revives.min == null && revives.max == null)) return null
  const min = revives.min ?? 0
  const max = revives.max ?? 6
  if (min > max || min < 0 || max > 6) return null
  if (min <= 0 && max >= 6) return null
  return `le: ${min === max ? `${min}` : `[${min}-${max}]`}`
}

/**
 * 编译换界石结构化条件为片段内容数组（不含词缀条件组）。
 * 顺序：稀有度 → 阶级 → 复活 → 腐化 → 六属性阈值。
 */
export function buildWaystoneRegex(f: WaystoneFilters): string[] {
  const round10 = f.roundTo10 ?? false
  return [
    rarityToken(f.itemRarity),
    tierToken(f.tier),
    revivesToken(f.revives),
    f.corrupted == null ? null : f.corrupted ? 'corr' : '!corr',
    quantifier('m q.*', f.quantity, round10),
    quantifier('m rar.*', f.rarity, round10),
    quantifier('p c.*', f.dropChance, round10),
    quantifier('k s.*', f.packSize, round10),
    quantifier('c m.*', f.magicMonsters, round10),
    quantifier('e mo.*', f.rareMonsters, round10)
  ].filter((s): s is string => s !== null)
}
