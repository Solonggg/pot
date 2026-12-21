/**
 * 实时物价适配层：直连 poe.ninja PoE2 公开接口（GET 只读）+ 10 分钟内存缓存。
 *   - 联盟清单：/poe2/api/data/index-state（取 economyLeagues，过滤私有与早期测试永久服）；
 *   - 通货（15 类）：/poe2/api/economy/exchange/current/overview?league=...&type=...（游戏内通货交易所成交数据）；
 *   - 暗金（8 类）：/poe2/api/economy/stash/current/item/overview?league=...&type=...（按神圣石原生计价）。
 * 零 Electron 依赖（用全局 fetch），便于 Node 直接验证与单测。
 * author: wangjie
 */
import {
  CURRENCY_CATEGORY_LABELS,
  UNIQUE_CATEGORY_LABELS,
  normalizePriceLeagues,
  type PriceCategory,
  type PriceEntry,
  type PriceKind,
  type PriceLeague,
  type PriceMeta,
  type PriceSnapshot,
  type PricesError
} from '@shared/prices'
import { describeFetchError, fetchWithTimeout } from '../lib/http'

const BASE = 'https://poe.ninja'
const UA = 'Pot/0.1 (contact: qq723201931@gmail.com)'
const CACHE_TTL_MS = 10 * 60 * 1000

/** poe.ninja PoE2 全量通货交易所分类（顺序即 UI 展示顺序，15 类互斥零重复） */
export const NINJA_CURRENCY_CATEGORIES: readonly { apiId: string; ninjaType: string }[] = [
  { apiId: 'currency', ninjaType: 'Currency' },
  { apiId: 'conquerors', ninjaType: 'Forgemarks' },
  { apiId: 'fragments', ninjaType: 'Fragments' },
  { apiId: 'runes', ninjaType: 'Runes' },
  { apiId: 'essences', ninjaType: 'Essences' },
  { apiId: 'ultimatum', ninjaType: 'SoulCores' },
  { apiId: 'expedition', ninjaType: 'Expedition' },
  { apiId: 'ritual', ninjaType: 'Ritual' },
  { apiId: 'breach', ninjaType: 'Breach' },
  { apiId: 'abyss', ninjaType: 'Abyss' },
  { apiId: 'uncutgems', ninjaType: 'UncutGems' },
  { apiId: 'lineagesupportgems', ninjaType: 'LineageSupportGems' },
  { apiId: 'delirium', ninjaType: 'Delirium' },
  { apiId: 'idol', ninjaType: 'Idols' },
  { apiId: 'verisium', ninjaType: 'Verisium' }
]

/** poe.ninja PoE2 全量暗金分类（8 类，含独立咒符与碑牌） */
export const NINJA_UNIQUE_CATEGORIES: readonly { apiId: string; ninjaType: string }[] = [
  { apiId: 'weapon', ninjaType: 'UniqueWeapons' },
  { apiId: 'armour', ninjaType: 'UniqueArmours' },
  { apiId: 'accessory', ninjaType: 'UniqueAccessories' },
  { apiId: 'flask', ninjaType: 'UniqueFlasks' },
  { apiId: 'charm', ninjaType: 'UniqueCharms' },
  { apiId: 'jewel', ninjaType: 'UniqueJewels' },
  { apiId: 'sanctum', ninjaType: 'UniqueSanctumRelics' },
  { apiId: 'tablet', ninjaType: 'UniqueTablets' }
]

const CURRENCY_TYPE_BY_ID = new Map(NINJA_CURRENCY_CATEGORIES.map((c) => [c.apiId, c.ninjaType]))
const UNIQUE_TYPE_BY_ID = new Map(NINJA_UNIQUE_CATEGORIES.map((c) => [c.apiId, c.ninjaType]))

/** 非当季临时联盟名称：Standard/Hardcore 保留为永久联盟，Early Access 系列过滤不视作当季 */
const NON_CURRENT_LEAGUES = new Set(['Standard', 'Hardcore', 'Early Access', 'HC Early Access'])

export interface RawNinjaLeague {
  name: string
  hardcore?: boolean
  indexed?: boolean
  isPrivate?: boolean
}

export interface RawNinjaIndexState {
  economyLeagues?: RawNinjaLeague[]
}

export interface RawNinjaSparkline {
  totalChange?: number
  data?: (number | null)[]
}

export interface RawNinjaCore {
  primary?: string
  secondary?: string
  rates?: Record<string, number>
  items?: RawNinjaExchangeItem[]
}

export interface RawNinjaExchangeItem {
  id: string
  name: string
  image?: string
  category?: string
}

export interface RawNinjaExchangeLine {
  id: string
  primaryValue?: number
  volumePrimaryValue?: number
  sparkline?: RawNinjaSparkline | null
}

export interface RawNinjaExchangeOverview {
  core?: RawNinjaCore
  lines?: RawNinjaExchangeLine[]
  items?: RawNinjaExchangeItem[]
}

export interface RawNinjaUniqueLine {
  id: number | string
  name: string
  baseType?: string
  icon?: string
  primaryValue?: number
  listingCount?: number
  corrupted?: boolean
  /** poe.ninja stash 接口使用大写 L 的 sparkLine */
  sparkLine?: RawNinjaSparkline | null
  sparkline?: RawNinjaSparkline | null
}

export interface RawNinjaUniqueOverview {
  core?: RawNinjaCore
  lines?: RawNinjaUniqueLine[]
}

/** 构造静态分类清单（英文作缓存兜底 label，渲染层按当前语言经 categoryLabel 解析） */
export function ninjaPriceCategories(): { currency: PriceCategory[]; unique: PriceCategory[] } {
  return {
    currency: NINJA_CURRENCY_CATEGORIES.map((c) => ({
      apiId: c.apiId,
      label: CURRENCY_CATEGORY_LABELS[c.apiId]?.en ?? c.apiId,
      kind: 'currency'
    })),
    unique: NINJA_UNIQUE_CATEGORIES.map((c) => ({
      apiId: c.apiId,
      label: UNIQUE_CATEGORY_LABELS[c.apiId]?.en ?? c.apiId,
      kind: 'unique'
    }))
  }
}

/** 根据 poe.ninja core 计算 1 primary 折合多少 Exalted Orb；无法换算返回 0。
    preferDivineRate 为真时（暗金 stash 接口），优先使用当季 Currency 主汇率避免 stash/exchange 汇率漂移。 */
export function ninjaExPerPrimary(
  core: RawNinjaCore | undefined,
  leagueDivinePrice = 0,
  preferDivineRate = false
): number {
  const primary = core?.primary ?? 'divine'
  if (primary === 'exalted') return 1
  if (preferDivineRate && primary === 'divine' && Number.isFinite(leagueDivinePrice) && leagueDivinePrice > 0) {
    return leagueDivinePrice
  }
  const exRate = core?.rates?.exalted
  if (typeof exRate === 'number' && Number.isFinite(exRate) && exRate > 0) return exRate
  if (primary === 'divine' && Number.isFinite(leagueDivinePrice) && leagueDivinePrice > 0) return leagueDivinePrice
  const divRate = core?.rates?.divine
  if (typeof divRate === 'number' && Number.isFinite(divRate) && divRate > 0 && leagueDivinePrice > 0) {
    return divRate * leagueDivinePrice
  }
  return 0
}

/** 从 Currency overview 提取 1 Divine Orb = N Exalted Orb */
export function extractDivinePrice(raw: RawNinjaExchangeOverview): number {
  const primary = raw.core?.primary
  if (primary === 'divine') {
    const ex = raw.core?.rates?.exalted
    if (typeof ex === 'number' && Number.isFinite(ex) && ex > 0) return ex
  }
  if (primary === 'exalted') {
    const divLine = (raw.lines ?? []).find((l) => l.id === 'divine')
    if (divLine?.primaryValue && divLine.primaryValue > 0) return divLine.primaryValue
  }
  return 0
}

/**
 * 从 poe.ninja sparkline（相对第 0 天的涨跌百分比序列）还原 7 天价格序列（旧 → 新），
 * 使 shared/prices.ts trendPct(history) 精确复现 sparkline.totalChange。
 */
export function sparklineToHistory(
  currentPrice: number,
  sparkline: RawNinjaSparkline | null | undefined
): number[] {
  if (!(currentPrice > 0) || !Number.isFinite(currentPrice) || !sparkline) return []
  const pts = (sparkline.data ?? []).filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
  const endPct =
    typeof sparkline.totalChange === 'number' && Number.isFinite(sparkline.totalChange)
      ? sparkline.totalChange
      : pts[pts.length - 1]
  if (typeof endPct !== 'number' || !Number.isFinite(endPct)) return []
  const factor = 1 + endPct / 100
  if (factor <= 0.001) return []
  const base = currentPrice / factor
  if (!(base > 0) || !Number.isFinite(base)) return []
  if (pts.length === 0) return [base, currentPrice]
  return [base, ...pts.map((p) => Math.max(0, base * (1 + p / 100)))]
}

/** 解析 poe.ninja index-state 的 economyLeagues → 规范化后的 PriceLeague[]（暂不含 divinePrice，由 meta 补填） */
export function mapNinjaLeagues(raw: RawNinjaIndexState): PriceLeague[] {
  const list = (raw.economyLeagues ?? [])
    .filter((l) => !!l?.name && !l.isPrivate)
    .map((l) => ({
      value: l.name,
      isCurrent: !NON_CURRENT_LEAGUES.has(l.name),
      divinePrice: 0
    }))
  return normalizePriceLeagues(list)
}

/** 将单个 poe.ninja 通货交易所 overview 映射为统一 PriceEntry[]（以崇高石计价，按现价降序） */
export function mapExchangeOverview(
  raw: RawNinjaExchangeOverview,
  categoryApiId: string,
  leagueDivinePrice = 0
): PriceEntry[] {
  const exPerPrimary = ninjaExPerPrimary(raw.core, leagueDivinePrice, false)
  if (!(exPerPrimary > 0)) return []

  const itemsById = new Map<string, RawNinjaExchangeItem>()
  for (const it of raw.core?.items ?? []) {
    if (it?.id) itemsById.set(it.id, it)
  }
  for (const it of raw.items ?? []) {
    if (it?.id) itemsById.set(it.id, it)
  }

  const out: PriceEntry[] = []
  for (const line of raw.lines ?? []) {
    if (!line?.id || typeof line.primaryValue !== 'number' || !Number.isFinite(line.primaryValue) || line.primaryValue <= 0) {
      continue
    }
    const item = itemsById.get(line.id)
    if (!item?.name) continue
    const currentPrice = line.primaryValue * exPerPrimary
    if (!(currentPrice > 0) || !Number.isFinite(currentPrice)) continue
    const quantity =
      typeof line.volumePrimaryValue === 'number' && Number.isFinite(line.volumePrimaryValue) && line.volumePrimaryValue >= 0
        ? Math.round(line.volumePrimaryValue / line.primaryValue)
        : null
    out.push({
      id: line.id,
      name: item.name,
      iconUrl: item.image ?? '',
      category: categoryApiId,
      currentPrice,
      quantity,
      history: sparklineToHistory(currentPrice, line.sparkline)
    })
  }
  return out.sort((a, b) => b.currentPrice - a.currentPrice)
}

/** 将单个 poe.ninja 暗金 stash overview 映射为统一 PriceEntry[]（按当季统一神圣汇率折算崇高石，按现价降序） */
export function mapUniqueOverview(
  raw: RawNinjaUniqueOverview,
  categoryApiId: string,
  leagueDivinePrice = 0
): PriceEntry[] {
  // 暗金 stash 接口按神圣石原生计价，优先用当季 Currency 主汇率折算崇高石，避免 stash 缓存旧汇率导致神圣价偏移
  const exPerPrimary = ninjaExPerPrimary(raw.core, leagueDivinePrice, true)
  if (!(exPerPrimary > 0)) return []

  const out: PriceEntry[] = []
  for (const line of raw.lines ?? []) {
    if (
      line?.id == null ||
      !line.name ||
      typeof line.primaryValue !== 'number' ||
      !Number.isFinite(line.primaryValue) ||
      line.primaryValue <= 0
    ) {
      continue
    }
    const currentPrice = line.primaryValue * exPerPrimary
    if (!(currentPrice > 0) || !Number.isFinite(currentPrice)) continue
    const spark = line.sparkLine ?? line.sparkline
    out.push({
      id: String(line.id),
      name: line.name,
      baseType: line.baseType || undefined,
      iconUrl: line.icon ?? '',
      category: categoryApiId,
      currentPrice,
      quantity:
        typeof line.listingCount === 'number' && Number.isFinite(line.listingCount) && line.listingCount >= 0
          ? Math.round(line.listingCount)
          : null,
      history: sparklineToHistory(currentPrice, spark)
    })
  }
  return out.sort((a, b) => b.currentPrice - a.currentPrice)
}

/** 将 POT 分类 ApiId 解析为 poe.ninja 请求 type（支持兼容别名与未知分类透传） */
export function resolveNinjaType(kind: PriceKind, category: string): string {
  if (kind === 'currency') {
    if (category === 'forgemarks') return 'Forgemarks'
    return CURRENCY_TYPE_BY_ID.get(category) ?? category
  }
  if (category === 'map') return 'UniqueTablets'
  return UNIQUE_TYPE_BY_ID.get(category) ?? category
}

interface CacheEntry {
  ts: number
  snapshot: PriceSnapshot
}

export class PricesClient {
  private cache = new Map<string, CacheEntry>()
  /** 已观测到的联盟神圣石汇率（由 meta / currency 拉取更新，供暗金按需拉取保持同口径换算） */
  private divineByLeague = new Map<string, number>()

  private async get(path: string): Promise<unknown> {
    let res: Response
    try {
      res = await fetchWithTimeout(`${BASE}${path}`, { headers: { 'User-Agent': UA } })
    } catch (err) {
      throw <PricesError>{ code: 'NETWORK', message: `网络错误：${describeFetchError(err)}` }
    }
    if (!res.ok) throw <PricesError>{ code: 'HTTP', message: `poe.ninja 返回 ${res.status}` }
    if (!res.headers.get('content-type')?.includes('json')) {
      throw <PricesError>{ code: 'HTTP', message: `poe.ninja 返回非 JSON 响应（接口地址可能已变更）：${path}` }
    }
    try {
      return await res.json()
    } catch (err) {
      throw <PricesError>{ code: 'HTTP', message: `poe.ninja JSON 解析失败：${describeFetchError(err)}` }
    }
  }

  /**
   * 联盟 + 通货/暗金分类清单。
   * 从 poe.ninja /poe2/api/data/index-state 取活跃联盟，再顺带拉目标联盟 Currency 概览以获取实时 divinePrice
   * （同时预热 currency 内存缓存，避免随后首屏二次请求）。
   */
  async meta(preferLeague?: string): Promise<PriceMeta> {
    const rawState = (await this.get('/poe2/api/data/index-state')) as RawNinjaIndexState
    const leagues = mapNinjaLeagues(rawState)
    const target =
      leagues.find((l) => l.value === preferLeague) ?? leagues.find((l) => l.isCurrent) ?? leagues[0]

    if (target) {
      try {
        const rawCur = (await this.get(
          `/poe2/api/economy/exchange/current/overview?league=${encodeURIComponent(target.value)}&type=Currency`
        )) as RawNinjaExchangeOverview
        const dp = extractDivinePrice(rawCur)
        if (dp > 0) {
          target.divinePrice = dp
          this.divineByLeague.set(target.value, dp)
        }
        const entries = mapExchangeOverview(rawCur, 'currency', dp)
        const snapshot: PriceSnapshot = { entries, fromCache: false, fetchedAt: new Date().toISOString() }
        this.cache.set(`${target.value}|currency|currency`, { ts: Date.now(), snapshot })
      } catch {
        // 汇率预取失败不阻断 meta 返回（list 拉取时会再更新）
      }
    }

    const { currency, unique } = ninjaPriceCategories()
    return { leagues, currency, unique }
  }

  /**
   * 拉取某联盟某分类的行情（10 分钟内存缓存，按现价降序；bypassCache=true 跳过内存缓存，供全量同步用）。
   * leagueDivinePrice 可显式传入以固定神圣石折算基准（缺省取本实例已观测到的该联盟汇率）。
   */
  async list(
    league: string,
    kind: PriceKind,
    category: string,
    bypassCache = false,
    leagueDivinePrice?: number
  ): Promise<PriceSnapshot> {
    const key = `${league}|${kind}|${category}`
    if (!bypassCache) {
      const hit = this.cache.get(key)
      if (hit && Date.now() - hit.ts < CACHE_TTL_MS) return { ...hit.snapshot, fromCache: true }
    }

    const ninjaType = resolveNinjaType(kind, category)
    const ep =
      kind === 'currency'
        ? `/poe2/api/economy/exchange/current/overview?league=${encodeURIComponent(league)}&type=${encodeURIComponent(ninjaType)}`
        : `/poe2/api/economy/stash/current/item/overview?league=${encodeURIComponent(league)}&type=${encodeURIComponent(ninjaType)}`

    const raw = await this.get(ep)
    let knownDiv =
      leagueDivinePrice && leagueDivinePrice > 0 ? leagueDivinePrice : (this.divineByLeague.get(league) ?? 0)
    if (kind === 'currency') {
      const dp = extractDivinePrice(raw as RawNinjaExchangeOverview)
      if (dp > 0) {
        knownDiv = dp
        this.divineByLeague.set(league, dp)
      }
    }

    const entries =
      kind === 'currency'
        ? mapExchangeOverview(raw as RawNinjaExchangeOverview, category, knownDiv)
        : mapUniqueOverview(raw as RawNinjaUniqueOverview, category, knownDiv)

    const snapshot: PriceSnapshot = { entries, fromCache: false, fetchedAt: new Date().toISOString() }
    for (const [k, v] of this.cache) if (Date.now() - v.ts >= CACHE_TTL_MS) this.cache.delete(k)
    this.cache.set(key, { ts: Date.now(), snapshot })
    return snapshot
  }
}
