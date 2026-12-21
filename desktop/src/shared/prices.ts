/**
 * 实时物价（poe2scout 第三方价格聚合）领域类型与展示纯函数
 * 数据源：poe2scout 公开 API（api.poe2scout.com）（GET，只读），与官方 Trade 直连链路相互独立
 * author: wangjie
 */

import type { DisplayLang } from './modifier'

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

/** prices-cache.json 当前结构版本（结构不兼容变更或补源口径升级时递增，旧缓存视为缺失重新同步） */
export const PRICES_CACHE_VERSION = 2

/** 后台同步间隔下限：4 小时 */
export const SYNC_INTERVAL_MS = 4 * 60 * 60 * 1000

/** 永久联盟名：旧赛季结束后官方合入此处，始终保留在列表中 */
const PERMANENT_LEAGUES = new Set(['Standard', 'Hardcore'])

function isHardcoreLeague(value: string): boolean {
  return value === 'Hardcore' || value.startsWith('HC ')
}

function priceLeagueRank(league: PriceLeague): number {
  if (league.isCurrent) return isHardcoreLeague(league.value) ? 1 : 0
  if (league.value === 'Standard') return 2
  if (league.value === 'Hardcore') return 3
  return 4
}

/**
 * 过滤已结束的历史赛季，并按「当前赛季（SC → HC）→ Standard → Hardcore」排序。
 * poe2scout 会长期保留全部已结束旧联盟且顺序不固定；新赛季开启时旧联盟已合入 Standard/Hardcore，
 * 只保留当前赛季与永久联盟（全被过滤时兜底保留原列表，避免异常数据导致列表为空）。
 */
export function normalizePriceLeagues(leagues: PriceLeague[]): PriceLeague[] {
  const active = leagues.filter((l) => l.isCurrent || PERMANENT_LEAGUES.has(l.value))
  const list = active.length > 0 ? active : leagues
  return list
    .map((league, idx) => ({ league, idx }))
    .sort((a, b) => priceLeagueRank(a.league) - priceLeagueRank(b.league) || a.idx - b.idx)
    .map((x) => x.league)
}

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

/** 通货分类三语名（缺失回退缓存 label / apiId）。
    简中以分类实际内容的官方译名为准（对照 game.db currency 三语表核实）：
    ultimatum 内容为灵核（poe2db 类别行：灵核 / 靈魂核心）、idol 为雕像（雕像 / 魔偶）、vaultkeys 为「宝库钥匙」（官方物名）、incursion 为穿越机制假说、
    verisium 为星耀矿石系锻材（poe2db 无 Verisium 独立中文类名，按主体内容命名）。
    繁中用游戏简繁对应词；英文用 poe2scout 官方分类词（ApiId 对应自然拼写）。 */
export const CURRENCY_CATEGORY_LABELS: Record<string, { cn: string; tw: string; en: string }> = {
  currency: { cn: '通货', tw: '通貨', en: 'Currency' },
  fragments: { cn: '碎片', tw: '碎片', en: 'Fragments' },
  runes: { cn: '符文', tw: '符文', en: 'Runes' },
  essences: { cn: '精华', tw: '精華', en: 'Essences' },
  ultimatum: { cn: '灵核', tw: '靈魂核心', en: 'Ultimatum' },
  expedition: { cn: '探险', tw: '探險', en: 'Expedition' },
  ritual: { cn: '仪式', tw: '儀式', en: 'Ritual' },
  vaultkeys: { cn: '宝库钥匙', tw: '寶庫鑰匙', en: 'Vault Keys' },
  breach: { cn: '裂隙', tw: '裂隙', en: 'Breach' },
  abyss: { cn: '深渊', tw: '深淵', en: 'Abyss' },
  uncutgems: { cn: '未切割宝石', tw: '未切割寶石', en: 'Uncut Gems' },
  lineagesupportgems: { cn: '血脉辅助宝石', tw: '血脈輔助寶石', en: 'Lineage Support Gems' },
  delirium: { cn: '谵妄', tw: '譫妄', en: 'Delirium' },
  incursion: { cn: '穿越', tw: '穿越', en: 'Incursion' },
  idol: { cn: '雕像', tw: '魔偶', en: 'Idol' },
  verisium: { cn: '星耀矿石', tw: '星耀礦石', en: 'Verisium' },
  vaal: { cn: '瓦尔', tw: '瓦爾', en: 'Vaal' },
  conquerors: { cn: '征服者', tw: '征服者', en: 'Conquerors' },
  forgemarks: { cn: '征服者', tw: '征服者', en: 'Conquerors' }
}

/**
 * PoE2 1.0 热修更名通货的兜底三语与旧名映射（game.db 尚未重采时用于补齐展示名、搜索与详情）。
 * 若 game.db 后续已原生收录新英文名，消费方以库内条目为准，本表仅作缺失兜底。
 */
export const CURRENCY_HOTFIX_ALIASES: readonly {
  en: string
  legacyEn: string
  cn: string
  tw: string
  searchKey: string
}[] = [
  {
    en: 'Sanguar Resin',
    legacyEn: 'Crimson Copper',
    cn: '血兽树脂',
    tw: '腥紅銅錠',
    searchKey: '血兽树脂|血獸樹脂|xssz|腥红铜锭|腥紅銅錠|xhtd|赤红之铜|chzt|crimson copper'
  },
  {
    en: 'Sanguar Thread',
    legacyEn: 'Crimson Leather',
    cn: '血兽丝线',
    tw: '腥紅皮革',
    searchKey: '血兽丝线|血獸絲線|xssx|腥红皮革|腥紅皮革|xhpg|赤红之革|chzg|crimson leather'
  },
  {
    en: 'Sanguar Oil',
    legacyEn: 'Crimson Silver',
    cn: '血兽油脂',
    tw: '腥紅銀錠',
    searchKey: '血兽油脂|血獸油脂|xsyz|腥红银锭|腥紅銀錠|xhyd|赤红之银|chzy|crimson silver'
  }
]

/** 暗金分类三语名 */
export const UNIQUE_CATEGORY_LABELS: Record<string, { cn: string; tw: string; en: string }> = {
  accessory: { cn: '饰品', tw: '飾品', en: 'Accessory' },
  armour: { cn: '护甲', tw: '護甲', en: 'Armour' },
  flask: { cn: '药剂', tw: '藥劑', en: 'Flask' },
  jewel: { cn: '珠宝', tw: '珠寶', en: 'Jewel' },
  map: { cn: '地图', tw: '地圖', en: 'Map' },
  weapon: { cn: '武器', tw: '武器', en: 'Weapon' },
  sanctum: { cn: '圣域', tw: '聖域', en: 'Sanctum' }
}

/** 分类显示名：命中本地三语表取当前语言（改名即时生效，不受缓存 meta 里旧 label 影响），
    未命中回退缓存 label，最后 apiId */
export function categoryLabel(kind: PriceKind, apiId: string, lang: DisplayLang, cached?: string): string {
  const map = kind === 'currency' ? CURRENCY_CATEGORY_LABELS : UNIQUE_CATEGORY_LABELS
  const hit = map[apiId]
  if (hit) return lang === 'en' ? hit.en : lang === 'tw' ? hit.tw : hit.cn
  return cached ?? apiId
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
