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
 *
 * 技能库（SkillsView）组内排序：
 * - 属性分组（血脉/元技能）内：按「解锁阶级/需求等级」升序 → 显示名 numeric，
 *   无解锁键的装备赋予技（Axe Slash、Bow Shot 等武器/装备内建技）排组尾。排序键见 parseGemTier。
 * - 等阶分组（技能/辅助宝石）内：先按属性档聚类（力→敏→智→精神→其他，见 gemAttrRank），
 *   同属性内再按解锁阶级/需求等级升序 → 显示名 numeric。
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

/**
 * 宝石排序键：技能库属性分组内按此升序排列，越小越靠前。三级回退——
 * 1. 首个 k==='prop' 且 join 后文本以「Tier: N」开头的行 → 返回 N（宝石解锁阶级，
 *    support/active/meta 多数带此键；行首锚定 /^Tier: (\d+)/ 以区分同为 prop 的「Level: (1–20)」等级区间行）；
 * 2. 否则 parseReqLevel(lines) > 0（血脉宝石 req 为具体「Requires: Level 65」，及少量有具体等级的 active/support）→ 返回该等级；
 * 3. 否则 Number.MAX_SAFE_INTEGER（既无 Tier 又无可解析等级 = 武器/装备赋予技，排组尾）。
 *
 * 注意末档语义与 parseReqLevel 相反：parseReqLevel 缺省取 0（排最前），这里缺省取 MAX（排最后）——
 * 因为无解锁键的装备赋予技不属于可成长的宝石序列，置尾更贴合玩家浏览预期。
 * 主动/元技能的 req 行是区间文本「Requires: Level (1–90), ...」，parseReqLevel 的 /Level (\d+)/ 不命中区间返回 0，
 * 落入第 3 档，正好由 Tier 键接管排序。
 */
export function parseGemTier(lines?: Line[]): number {
  const tier = parseGemTierStrict(lines)
  if (tier !== Number.MAX_SAFE_INTEGER) return tier
  const req = parseReqLevel(lines)
  return req > 0 ? req : Number.MAX_SAFE_INTEGER
}

/**
 * 严格版宝石阶级：只认显式「Tier: N」prop 行，无则返回哨兵 Number.MAX_SAFE_INTEGER——
 * 不做需求等级回退。供技能库等阶分组的组键用：仅有「Requires: Level 65」而无显式阶级的
 * 宝石（阿兹里的呼唤、幻梦者的衷钟等）不再被等级回退当成伪「第 65 阶」组，一律归「其他」组置尾。
 * 排序仍用 parseGemTier（含等级回退），故「其他」组内部保持需求等级升序。
 */
export function parseGemTierStrict(lines?: Line[]): number {
  if (lines) {
    for (const l of lines) {
      if (l.k !== 'prop' || !l.s) continue
      const m = l.s.map((seg) => seg.t).join('').match(/^Tier: (\d+)/)
      if (m) return Number(m[1])
    }
  }
  return Number.MAX_SAFE_INTEGER
}

/**
 * 宝石属性档渲染/聚类序（力→敏→智→精神→其他），与技能库属性分组的组序一致。
 * 对应 FxGemDetail['attr'] 的五档取值 'str' | 'dex' | 'int' | 'spirit' | 'none'。
 */
export const GEM_ATTR_ORDER = ['str', 'dex', 'int', 'spirit', 'none'] as const

/** 属性 → 档序下标（模块级建一次，gemAttrRank 走 O(1) 查表）。 */
const GEM_ATTR_RANK = new Map<string, number>(GEM_ATTR_ORDER.map((attr, i) => [attr, i]))

/**
 * 属性在 GEM_ATTR_ORDER 中的 rank（越小越靠前）。
 * 未收录的属性值 → GEM_ATTR_ORDER.length，统一置尾。
 */
export function gemAttrRank(attr: string): number {
  const r = GEM_ATTR_RANK.get(attr)
  return r === undefined ? GEM_ATTR_ORDER.length : r
}
