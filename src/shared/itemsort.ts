/**
 * 物品库组内排序纯函数：把 ItemsView 各桶的排序规则抽为可测的纯函数集合。
 *
 * 排序规则（设计定稿）：
 * - 基础物品分类桶内：按需求等级升序（低级基底在前，契合成长进阶序），同等级按显示名 numeric 比较。
 * - 传奇分组桶内：先按基底类型（映射回 poe2db 分类）在扁平分类序中的 rank 主排序，
 *   同基底类型内按需求等级升序，再按显示名 numeric 比较。
 * - 名称一律走 numeric 感知比较，修复 Waystone (Tier 2) 排在 (Tier 10) 之后的问题。
 *
 * 需求等级来源：tooltip 的 req 行（k==='req'）文本里的「Level N」。1 级基底与通货/地图类无 req 行，视为 0 级。
 * author: wangjie
 */
import type { Line } from './gamefiles'
import { ITEM_CLASS_GROUPS, ITEM_GROUP_ORDER } from './items'

/** 扁平分类序（组序 × 组内序）：搜索结果分组遍历序，也是传奇基底类型主排序的 rank 依据。 */
export const FLAT_ITEM_CLASSES: string[] = ITEM_GROUP_ORDER.flatMap((g) => ITEM_CLASS_GROUPS[g])

/** 分类 slug → 扁平序下标（模块级建一次，classRank 走 O(1) 查表，避免每次 indexOf）。 */
const CLASS_RANK = new Map<string, number>(FLAT_ITEM_CLASSES.map((cls, i) => [cls, i]))

/**
 * 解析 tooltip 的需求等级：找首个 k==='req' 的行，把各段 t join 后 match「Level N」。
 * 无 req 行 / 无 Level 字样 / lines 缺省 → 0（1 级基底与通货地图类按 0 级参与升序，排最前）。
 */
export function parseReqLevel(lines?: Line[]): number {
  if (!lines) return 0
  const req = lines.find((l) => l.k === 'req')
  if (!req?.s) return 0
  const text = req.s.map((seg) => seg.t).join('')
  const m = text.match(/Level (\d+)/)
  return m ? Number(m[1]) : 0
}

/**
 * 分类 slug 在扁平分类序中的 rank（越小越靠前）。
 * undefined 或未收录的 slug → FLAT_ITEM_CLASSES.length，统一排到最后。
 */
export function classRank(cls: string | undefined): number {
  if (cls === undefined) return FLAT_ITEM_CLASSES.length
  const r = CLASS_RANK.get(cls)
  return r === undefined ? FLAT_ITEM_CLASSES.length : r
}

/**
 * numeric 感知的显示名比较（统一入口）。
 * 用 { numeric: true } 让 "Waystone (Tier 2)" < "Waystone (Tier 10)"，修复纯字典序的 Tier 错位。
 */
export function compareNumericName(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true })
}
