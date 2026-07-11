/**
 * 实时物价（poe2scout 第三方价格聚合）领域类型与展示纯函数
 * 数据源：poe2scout.com 公开 API（GET，只读），与官方 Trade 直连链路相互独立
 * author: wangjie
 */

export type PriceKind = 'currency' | 'unique'

/** 一个可选品类（通货分类 / 暗金物品分类） */
export interface PriceCategory {
  apiId: string
  label: string
  kind: PriceKind
}

/** poe2scout 联盟（含 1 神圣石折合多少崇高石，供价格换算） */
export interface PriceLeague {
  value: string
  isCurrent: boolean
  /** 1 Divine Orb = N Exalted Orb */
  divinePrice: number
}

/** 统一后的行情条目（通货与暗金共用） */
export interface PriceEntry {
  id: string
  name: string
  /** 暗金物品基底（通货为空） */
  baseType?: string
  iconUrl: string
  category: string
  /** 当前价，以崇高石（Exalted Orb）计 */
  currentPrice: number
  /** 近 24h 成交量，无则为 null */
  quantity: number | null
  /** 历史价序列（旧 → 新），用于计算 7 天趋势 */
  history: number[]
}

export interface PriceSnapshot {
  entries: PriceEntry[]
  fromCache: boolean
  /** 拉取时刻 ISO */
  fetchedAt: string
  /** 全量同步时刻 ISO（持久缓存的 syncedAt，供 UI 显示"上次同步时间"；按需网络拉取时为空） */
  syncedAt?: string
}

/** meta（联盟 + 分类），持久缓存内嵌一份供 UI 免二次请求 */
export interface PriceMeta {
  leagues: PriceLeague[]
  currency: PriceCategory[]
  unique: PriceCategory[]
}

/**
 * 持久化物价缓存（userData/prices-cache.json）：始终保留最新一份全量。
 * data 键为 `${kind}|${category}`，值为该分类行情条目（已按价格降序）。
 */
export interface PricesCache {
  version: number
  league: string
  /** 全量同步完成时刻 ISO */
  syncedAt: string
  meta: PriceMeta
  data: Record<string, PriceEntry[]>
}

/** prices-cache.json 当前结构版本（结构不兼容变更时递增，旧缓存视为缺失重新同步） */
export const PRICES_CACHE_VERSION = 1

/** 后台同步间隔下限：4 小时 */
export const SYNC_INTERVAL_MS = 4 * 60 * 60 * 1000

/** 缓存 data 的键：kind|category */
export function cacheKey(kind: PriceKind, category: string): string {
  return `${kind}|${category}`
}

/**
 * 是否到达同步时机：缓存缺失（syncedAt 空/非法）或距今 ≥ intervalMs 即应同步。
 * 纯函数，供 app ready 首判与 30min tick 复用。
 */
export function shouldSync(syncedAt: string | null | undefined, now: number, intervalMs = SYNC_INTERVAL_MS): boolean {
  if (!syncedAt) return true
  const t = Date.parse(syncedAt)
  if (Number.isNaN(t)) return true
  return now - t >= intervalMs
}

export type PricesErrorCode = 'NETWORK' | 'HTTP'
export interface PricesError {
  code: PricesErrorCode
  message: string
}

/** 通货分类中文名（缺失回退原始 apiId）。
    命名以分类实际内容的官方译名为准（对照 game.db currency 三语表核实）：
    ultimatum 内容为魂核、vaultkeys 为「宝库钥匙」（官方物名）、incursion 为穿越机制假说、
    verisium 为星耀矿石系锻材（poe2db 无 Verisium 独立中文类名，按主体内容命名）。 */
export const CURRENCY_CATEGORY_LABELS: Record<string, string> = {
  currency: '通货',
  fragments: '碎片',
  runes: '符文',
  essences: '精华',
  ultimatum: '魂核',
  expedition: '探险',
  ritual: '仪式',
  vaultkeys: '宝库钥匙',
  breach: '裂隙',
  abyss: '深渊',
  uncutgems: '未切割宝石',
  lineagesupportgems: '血脉辅助宝石',
  delirium: '谵妄',
  incursion: '穿越',
  idol: '神像',
  verisium: '星耀矿石',
  vaal: '瓦尔'
}

/** 暗金分类中文名 */
export const UNIQUE_CATEGORY_LABELS: Record<string, string> = {
  accessory: '饰品',
  armour: '护甲',
  flask: '药剂',
  jewel: '珠宝',
  map: '地图',
  weapon: '武器',
  sanctum: '圣域'
}

/** 分类显示名：优先本地映射（改名即时生效，不受缓存 meta 里旧 label 影响），退缓存 label，最后 apiId */
export function categoryLabel(kind: PriceKind, apiId: string, cached?: string): string {
  const map = kind === 'currency' ? CURRENCY_CATEGORY_LABELS : UNIQUE_CATEGORY_LABELS
  return map[apiId] ?? cached ?? apiId
}

/** 数字精简：大额取整带千分位，小额留小数 */
function trimNum(n: number): string {
  if (n >= 100) return Math.round(n).toLocaleString('en-US')
  if (n >= 10) return n.toFixed(1)
  return n.toFixed(2)
}

/** 崇高石价格按额度自动选用 div / ex 展示 */
export function formatPrice(exalted: number, divinePrice: number): string {
  if (divinePrice > 0 && exalted >= divinePrice) return `${trimNum(exalted / divinePrice)} div`
  return `${trimNum(exalted)} ex`
}

/** 历史序列（旧→新）首尾涨跌百分比，样本不足返回 null */
export function trendPct(history: number[]): number | null {
  const valid = history.filter((p) => typeof p === 'number' && p > 0)
  if (valid.length < 2) return null
  const first = valid[0]
  const last = valid[valid.length - 1]
  return ((last - first) / first) * 100
}
