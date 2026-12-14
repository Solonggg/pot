/**
 * 商店（Vendor）筛选正则：把结构化条件（物品类别/稀有度/品质/插槽/物等）编译成
 * 游戏内商店物品行匹配片段。token 语料移植自社区工具 poe2.re VendorResult.ts
 * （已在游戏内验证的最短片段：`y: (n|m|r)` 稀有度、`s: 类别缩写`、`m level:` 物等等），
 * 数字区间复用 number.ts。每片段 = 一个带引号 token（空格分隔即 AND）。
 * 纯函数、零依赖。
 * author: wangjie
 */
import { GAME_SEARCH_LIMIT } from './index'
import { numberGte, numberRange } from './number'

/** 稀有度（对应商店物品行 `y: n/m/r`） */
export type VendorRarity = 'normal' | 'magic' | 'rare'

/**
 * 商店筛选结构化条件：
 * - categories：物品类别键（见 VENDOR_CATEGORIES），多选 = OR
 * - rarity：稀有度多选（全选/空 = 不筛）
 * - quality：品质 ≥min
 * - sockets：插槽 ≥min
 * - itemLevel：物品等级区间（min/max 可缺省）
 */
export interface VendorFilters {
  categories?: string[]
  rarity?: VendorRarity[]
  quality?: { min: number }
  sockets?: { min: number }
  itemLevel?: { min?: number; max?: number }
}

/**
 * 物品类别 → 商店物品行类别缩写（`s: 缩写`）。
 * 缩写移植自竞品 VendorResult.itemClass（游戏内商店物品「类别: XXX」行的最短唯一前缀）。
 * key 为稳定标识（i18n 键 regex.vendor.cat.<key>），label 由 UI 三语取词。
 */
export const VENDOR_CATEGORIES: { key: string; abbr: string }[] = [
  { key: 'amulet', abbr: 'am' },
  { key: 'ring', abbr: 'ri' },
  { key: 'belt', abbr: 'be' },
  { key: 'dagger', abbr: 'da' },
  { key: 'flail', abbr: 'flai' },
  { key: 'wand', abbr: 'wa' },
  { key: 'oneHandSword', abbr: 'one hand s' },
  { key: 'oneHandAxe', abbr: 'one hand a' },
  { key: 'oneHandMace', abbr: 'one hand m' },
  { key: 'sceptre', abbr: 'sc' },
  { key: 'bow', abbr: 'bow' },
  { key: 'staff', abbr: 'st' },
  { key: 'twoHandSword', abbr: 'two hand s' },
  { key: 'twoHandAxe', abbr: 'two hand a' },
  { key: 'twoHandMace', abbr: 'two hand m' },
  { key: 'quarterstaff', abbr: 'qua' },
  { key: 'spear', abbr: 'spe' },
  { key: 'crossbow', abbr: 'cr' },
  { key: 'talisman', abbr: 'tal' },
  { key: 'trap', abbr: 'tr' },
  { key: 'gloves', abbr: 'gl' },
  { key: 'boots', abbr: 'boo' },
  { key: 'bodyArmour', abbr: 'bod' },
  { key: 'helmet', abbr: 'he' },
  { key: 'quiver', abbr: 'qui' },
  { key: 'focus', abbr: 'fo' },
  { key: 'shield', abbr: 'sh' },
  { key: 'buckler', abbr: 'bu' }
]

const CAT_ABBR = new Map(VENDOR_CATEGORIES.map((c) => [c.key, c.abbr]))

/** 稀有度 → 商店行 `y:` 值 */
const RARITY_CODE: Record<VendorRarity, string> = { normal: 'n', magic: 'm', rare: 'r' }

/** 类别片段：`s: 缩写`（单个）或 `s: (a|b|c)`（多选 OR）；空/无效返回 null */
function categoryToken(keys: string[] | undefined): string | null {
  if (!keys || keys.length === 0) return null
  const abbrs = keys.map((k) => CAT_ABBR.get(k)).filter((a): a is string => !!a)
  if (abbrs.length === 0) return null
  return abbrs.length === 1 ? `s: ${abbrs[0]}` : `s: (${abbrs.join('|')})`
}

/** 稀有度片段：`y: n`（单）或 `y: (n|m)`（多选）；全选或空 = 不筛返回 null（换界石场景复用） */
export function rarityToken(rarity: VendorRarity[] | undefined): string | null {
  if (!rarity || rarity.length === 0 || rarity.length >= 3) return null
  const codes = rarity.map((r) => RARITY_CODE[r])
  return codes.length === 1 ? `y: ${codes[0]}` : `y: (${codes.join('|')})`
}

/** 品质 ≥min 片段：`y: +数字正则`（品质行 `品质: +N%`）；min<=0 返回 null */
function qualityToken(quality: VendorFilters['quality']): string | null {
  if (!quality || quality.min <= 0) return null
  const num = numberGte(quality.min)
  return num ? `y: \\+${num}` : 'y: \\+'
}

/** 插槽 ≥min 片段：`s: 数字正则`（插槽数行）；min<=0 返回 null */
function socketsToken(sockets: VendorFilters['sockets']): string | null {
  if (!sockets || sockets.min <= 0) return null
  const num = numberGte(sockets.min)
  return num ? `s: ${num}` : null
}

/** 物等区间片段：`m level: 数字正则`；min/max 皆缺省或无效返回 null */
function itemLevelToken(itemLevel: VendorFilters['itemLevel']): string | null {
  if (!itemLevel) return null
  const hasMin = typeof itemLevel.min === 'number' && itemLevel.min > 0
  const hasMax = typeof itemLevel.max === 'number' && itemLevel.max > 0
  let num = ''
  if (hasMin && hasMax) num = numberRange(itemLevel.min!, itemLevel.max!)
  else if (hasMin) num = numberGte(itemLevel.min!)
  else if (hasMax) num = numberRange(0, itemLevel.max!)
  if (!num) return null
  return `m level: ${num}`
}

/**
 * 编译商店筛选为片段数组（结构化条件部分，不含词缀高亮/排除）。
 * 顺序：类别 → 稀有度 → 品质 → 插槽 → 物等。每片段是一个未加引号的 token 内容。
 */
export function buildVendorRegex(filters: VendorFilters): string[] {
  return [
    categoryToken(filters.categories),
    rarityToken(filters.rarity),
    qualityToken(filters.quality),
    socketsToken(filters.sockets),
    itemLevelToken(filters.itemLevel)
  ].filter((s): s is string => s !== null)
}

/** 单个搜索片段的占用明细（预算可视化用） */
export interface FragmentUsage {
  fragment: string
  length: number
}

/** composeSearchString 结果：拼接串 + 长度 + 是否超限 + 逐片段占用（降序，供"删哪个最划算"） */
export interface ComposeResult {
  output: string
  length: number
  overLimit: boolean
  usages: FragmentUsage[]
  /** 占用最大的片段（超限时提示删它最划算）；无片段为 null */
  largest: FragmentUsage | null
}

/**
 * 组装最终搜索串并统计每片段占用。
 * 入参 fragments 已是最终形态的搜索 token（含引号/!），空格分隔拼接。
 * length 计入片段间的空格（与游戏实际粘贴一致）。
 */
export function composeSearchString(fragments: string[]): ComposeResult {
  const clean = fragments.filter((f) => f && f.length > 0)
  const output = clean.join(' ')
  // 逐片段占用：片段自身长度 +（非首个）1 个前导空格
  const usages: FragmentUsage[] = clean.map((f, i) => ({
    fragment: f,
    length: f.length + (i > 0 ? 1 : 0)
  }))
  const sorted = [...usages].sort((a, b) => b.length - a.length)
  return {
    output,
    length: output.length,
    overLimit: output.length > GAME_SEARCH_LIMIT,
    usages,
    largest: sorted[0] ?? null
  }
}

/** 把 vendor 片段内容包装成搜索 token（含引号——vendor token 均含空格/特殊字符） */
export function quoteVendorFragment(content: string): string {
  return `"${content}"`
}
