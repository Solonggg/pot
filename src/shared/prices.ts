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
}

export type PricesErrorCode = 'NETWORK' | 'HTTP'
export interface PricesError {
  code: PricesErrorCode
  message: string
}

/** 通货分类中文名（缺失回退原始 apiId） */
export const CURRENCY_CATEGORY_LABELS: Record<string, string> = {
  currency: '通货',
  fragments: '碎片',
  runes: '符文',
  essences: '精华',
  ultimatum: '终极',
  expedition: '探险',
  ritual: '仪式',
  vaultkeys: '保险库钥匙',
  breach: '裂隙',
  abyss: '深渊',
  uncutgems: '未切割宝石',
  lineagesupportgems: '血脉辅助宝石',
  delirium: '谵妄',
  incursion: '万神殿',
  idol: '神像',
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
