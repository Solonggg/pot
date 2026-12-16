/**
 * 商店（Vendor）筛选正则：把结构化条件（物品类别/稀有度/品质/插槽/物等）编译成
 * 游戏内商店物品行匹配片段，同时支持英文客户端（en）与繁中原版客户端（tw，基于 1.0.0 实机字串）。
 * 数字区间复用 number.ts。每片段 = 一个带引号 token（空格分隔即 AND）。
 * 纯函数、零依赖。
 * author: wangjie
 */
import type { RegexClientLang } from '../regex-presets'
import { GAME_SEARCH_LIMIT } from './index'
import { numberGte, numberRange } from './number'

/** 稀有度（EN `y: n/m/r` · TW `度: 普/魔/稀`） */
export type VendorRarity = 'normal' | 'magic' | 'rare'

/**
 * 商店筛选结构化条件：
 * - categories：物品类别键（见 VENDOR_CATEGORIES），多选 = OR
 * - rarity：稀有度多选（全选/空 = 不筛）
 * - quality：品质 ≥min
 * - sockets：插槽 ≥min（匹配游戏内 `Sockets: S S` / `插槽: S S`）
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
 * PoE2 1.0.0 物品类别 → 商店物品行类别最短无碰撞前缀（EN `Item Class: XXX` / TW `物品種類: XXX`）。
 * key 为稳定标识（i18n 键 regex.vendor.cat.<key>），label 由 UI 三语取词。
 */
export const VENDOR_CATEGORIES: { key: string; abbr: string; tw: string }[] = [
  { key: 'amulet', abbr: 'am', tw: '項鍊' },
  { key: 'ring', abbr: 'ri', tw: '戒指' },
  { key: 'belt', abbr: 'be', tw: '腰帶' },
  { key: 'claw', abbr: 'cl', tw: '爪' },
  { key: 'dagger', abbr: 'da', tw: '匕首' },
  { key: 'flail', abbr: 'flai', tw: '鏈錘' },
  { key: 'wand', abbr: 'wan', tw: '法杖' },
  { key: 'oneHandSword', abbr: 'one hand s', tw: '單手劍' },
  { key: 'oneHandAxe', abbr: 'one hand a', tw: '單手斧' },
  { key: 'oneHandMace', abbr: 'one hand m', tw: '單手錘' },
  { key: 'sceptre', abbr: 'sc', tw: '權杖' },
  { key: 'bow', abbr: 'bow', tw: '弓' },
  { key: 'staff', abbr: 'stav', tw: '長杖' },
  { key: 'twoHandSword', abbr: 'two hand s', tw: '雙手劍' },
  { key: 'twoHandAxe', abbr: 'two hand a', tw: '雙手斧' },
  { key: 'twoHandMace', abbr: 'two hand m', tw: '雙手錘' },
  { key: 'quarterstaff', abbr: 'qua', tw: '細杖' },
  { key: 'spear', abbr: 'spe', tw: '長矛' },
  { key: 'crossbow', abbr: 'cro', tw: '十字弓' },
  { key: 'talisman', abbr: 'tal', tw: '魔符' },
  { key: 'trap', abbr: 'tr', tw: '陷阱' },
  { key: 'gloves', abbr: 'gl', tw: '手套' },
  { key: 'boots', abbr: 'boo', tw: '鞋子' },
  { key: 'bodyArmour', abbr: 'bod', tw: '胸甲' },
  { key: 'helmet', abbr: 'he', tw: '頭部' },
  { key: 'quiver', abbr: 'qui', tw: '箭袋' },
  { key: 'focus', abbr: 'fo', tw: '法器' },
  { key: 'towerShield', abbr: 'tow', tw: '塔盾' },
  { key: 'crestShield', abbr: 'cre', tw: '紋章' },
  { key: 'targe', abbr: 'tar', tw: '圓盾' },
  { key: 'buckler', abbr: 'bu', tw: '輕盾' }
]

const CAT_BY_KEY = new Map(VENDOR_CATEGORIES.map((c) => [c.key, c]))

/** 旧存档兼容：0.x 单一 `shield` 键展开为 1.0.0 三类常规盾牌 */
function expandCategoryKeys(keys: string[]): string[] {
  const out: string[] = []
  for (const k of keys) {
    if (k === 'shield') out.push('towerShield', 'crestShield', 'targe')
    else out.push(k)
  }
  return [...new Set(out)]
}

const RARITY_CODE_EN: Record<VendorRarity, string> = { normal: 'n', magic: 'm', rare: 'r' }
const RARITY_CODE_TW: Record<VendorRarity, string> = { normal: '普', magic: '魔', rare: '稀' }

/** 类别片段：EN `s: 缩写` / TW `類: 類別`；空/无效返回 null */
function categoryToken(keys: string[] | undefined, lang: RegexClientLang): string | null {
  if (!keys || keys.length === 0) return null
  const abbrs = expandCategoryKeys(keys)
    .map((k) => {
      const cat = CAT_BY_KEY.get(k)
      return cat ? (lang === 'tw' ? cat.tw : cat.abbr) : null
    })
    .filter((a): a is string => !!a)
  if (abbrs.length === 0) return null
  const prefix = lang === 'tw' ? '類: ' : 's: '
  return abbrs.length === 1 ? `${prefix}${abbrs[0]}` : `${prefix}(${abbrs.join('|')})`
}

/** 稀有度片段：EN `y: (n|m)` / TW `度: (普|魔)`；全选或空 = 不筛返回 null（换界石/碑牌场景复用） */
export function rarityToken(rarity: VendorRarity[] | undefined, lang: RegexClientLang = 'en'): string | null {
  if (!rarity || rarity.length === 0 || rarity.length >= 3) return null
  const map = lang === 'tw' ? RARITY_CODE_TW : RARITY_CODE_EN
  const prefix = lang === 'tw' ? '度: ' : 'y: '
  const codes = rarity.map((r) => map[r])
  return codes.length === 1 ? `${prefix}${codes[0]}` : `${prefix}(${codes.join('|')})`
}

/** 品质 ≥min 片段：EN `y: \+数字正则%` / TW `質: \+数字正则%`；min<=0 返回 null */
function qualityToken(quality: VendorFilters['quality'], lang: RegexClientLang): string | null {
  if (!quality || quality.min <= 0) return null
  const num = numberGte(quality.min)
  const prefix = lang === 'tw' ? '質: \\+' : 'y: \\+'
  return num ? `${prefix}${num}%` : prefix
}

/** 插槽 ≥min 片段：游戏内插槽行格式为 `Sockets: S S` / `插槽: S S`（连续 N 个 S），不是数字 */
function socketsToken(sockets: VendorFilters['sockets'], lang: RegexClientLang): string | null {
  if (!sockets || sockets.min <= 0) return null
  const n = Math.min(6, Math.max(1, Math.floor(sockets.min)))
  const slots = Array(n).fill('S').join(' ')
  return lang === 'tw' ? `槽: ${slots}` : `ts: ${slots}`
}

/** 物等区间片段：EN `m level: 数字正则` / TW `品等級: 数字正则`；min/max 皆缺省或无效返回 null */
function itemLevelToken(itemLevel: VendorFilters['itemLevel'], lang: RegexClientLang): string | null {
  if (!itemLevel) return null
  const hasMin = typeof itemLevel.min === 'number' && itemLevel.min > 0
  const hasMax = typeof itemLevel.max === 'number' && itemLevel.max > 0
  let num = ''
  if (hasMin && hasMax) num = numberRange(itemLevel.min!, itemLevel.max!)
  else if (hasMin) num = numberGte(itemLevel.min!)
  else if (hasMax) num = numberRange(0, itemLevel.max!)
  if (!num) return null
  return lang === 'tw' ? `品等級: ${num}` : `m level: ${num}`
}

/**
 * 编译商店筛选为片段数组（结构化条件部分，不含词缀高亮/排除）。
 * 顺序：类别 → 稀有度 → 品质 → 插槽 → 物等。每片段是一个未加引号的 token 内容。
 */
export function buildVendorRegex(filters: VendorFilters, lang: RegexClientLang = 'en'): string[] {
  return [
    categoryToken(filters.categories, lang),
    rarityToken(filters.rarity, lang),
    qualityToken(filters.quality, lang),
    socketsToken(filters.sockets, lang),
    itemLevelToken(filters.itemLevel, lang)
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

/** 把 vendor 片段内容包装成搜索 token（含引号——结构化 token 均含空格/特殊字符） */
export function quoteVendorFragment(content: string): string {
  return `"${content}"`
}
