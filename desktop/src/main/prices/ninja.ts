/**
 * poe.ninja PoE2 Exchange 补充行情适配层：
 * poe2scout 在新赛季初期会漏收部分通货（如 1.0 Conquerors 的 Forgemarks / Bloodvials / 新碎片 / 新灵核 / 新血脉宝石），
 * 而 poe.ninja Exchange 接口完整收录游戏内 Currency Exchange 的全部活跃通货且名称与 BaseItemTypes.Name 100% 对齐。
 *
 * 本模块零 Electron 依赖（用全局 fetch），专用于以「只增不覆、全局按英文名去重」方式补齐 poe2scout 缺失条目，
 * 同时作为 poe2scout 未收录分类（conquerors）的直拉源；任何网络失败均优雅降级，不影响主链路。
 * author: wangjie
 */
import {
  CURRENCY_CATEGORY_LABELS,
  cacheKey,
  type PriceCategory,
  type PriceEntry,
  type PriceMeta
} from '@shared/prices'
import { fetchWithTimeout } from '../lib/http'

const NINJA_BASE = 'https://poe.ninja/poe2/api/economy/exchange/current/overview'
const UA = 'Pot/0.1 (contact: qq723201931@gmail.com)'
/** 并发批大小：15 类分 3 批拉取，兼顾速度（~1s）与限流友好 */
const BATCH_SIZE = 5

/** poe.ninja PoE2 全量 Exchange 分类与 POT 通货分类 ApiId 映射（对齐 poe.ninja 官方 manifest） */
export const NINJA_EXCHANGE_CATEGORIES: readonly { ninjaType: string; categoryApiId: string }[] = [
  { ninjaType: 'Currency', categoryApiId: 'currency' },
  { ninjaType: 'Fragments', categoryApiId: 'fragments' },
  { ninjaType: 'Runes', categoryApiId: 'runes' },
  { ninjaType: 'Essences', categoryApiId: 'essences' },
  { ninjaType: 'SoulCores', categoryApiId: 'ultimatum' },
  { ninjaType: 'Expedition', categoryApiId: 'expedition' },
  { ninjaType: 'Ritual', categoryApiId: 'ritual' },
  { ninjaType: 'Delirium', categoryApiId: 'delirium' },
  { ninjaType: 'Breach', categoryApiId: 'breach' },
  { ninjaType: 'Abyss', categoryApiId: 'abyss' },
  { ninjaType: 'Idols', categoryApiId: 'idol' },
  { ninjaType: 'UncutGems', categoryApiId: 'uncutgems' },
  { ninjaType: 'LineageSupportGems', categoryApiId: 'lineagesupportgems' },
  { ninjaType: 'Verisium', categoryApiId: 'verisium' },
  { ninjaType: 'Forgemarks', categoryApiId: 'conquerors' }
]

/** 仅由 poe.ninja 补充提供的新赛季专属分类（poe2scout 未列出时用于冷缓存补齐分类条与直拉） */
export const NINJA_EXTRA_CATEGORY_ID = 'conquerors'

export interface RawNinjaItem {
  id: string
  name: string
  image?: string
  category?: string
}

export interface RawNinjaLine {
  id: string
  primaryValue?: number
  volumePrimaryValue?: number
  sparkline?: {
    totalChange?: number
    data?: (number | null)[]
  } | null
}

export interface RawNinjaOverview {
  core?: {
    primary?: string
    rates?: Record<string, number>
    items?: RawNinjaItem[]
  }
  lines?: RawNinjaLine[]
  items?: RawNinjaItem[]
}

export interface NinjaSupplementBatch {
  categoryApiId: string
  entries: PriceEntry[]
}

/** 根据 poe.ninja core 计算 1 primary 折合多少 Exalted Orb；无法换算返回 0 */
export function ninjaExPerPrimary(core: RawNinjaOverview['core'], fallbackDivinePrice = 0): number {
  if (!core) return fallbackDivinePrice > 0 ? fallbackDivinePrice : 0
  if (core.primary === 'exalted') return 1
  const rate = core.rates?.exalted
  if (typeof rate === 'number' && Number.isFinite(rate) && rate > 0) return rate
  if (core.primary === 'divine' && Number.isFinite(fallbackDivinePrice) && fallbackDivinePrice > 0) {
    return fallbackDivinePrice
  }
  return 0
}

/**
 * 从 poe.ninja sparkline（相对第 0 天的涨跌百分比序列）还原 7 天价格序列（旧 → 新），
 * 使 shared/prices.ts trendPct(history) 精确复现 sparkline.totalChange。
 */
export function ninjaSparklineToHistory(
  currentPrice: number,
  sparkline: RawNinjaLine['sparkline']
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

/** 将单个 poe.ninja Exchange overview 映射为统一 PriceEntry[]（以崇高石计价，按现价降序） */
export function mapNinjaOverview(
  raw: RawNinjaOverview,
  categoryApiId: string,
  fallbackDivinePrice = 0
): PriceEntry[] {
  const exPerPrimary = ninjaExPerPrimary(raw.core, fallbackDivinePrice)
  if (!(exPerPrimary > 0)) return []

  const itemsById = new Map<string, RawNinjaItem>()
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
      id: `ninja:${line.id}`,
      name: item.name,
      iconUrl: item.image ?? '',
      category: categoryApiId,
      currentPrice,
      quantity,
      history: ninjaSparklineToHistory(currentPrice, line.sparkline)
    })
  }
  return out.sort((a, b) => b.currentPrice - a.currentPrice)
}

function normName(name: string): string {
  return name.trim().toLowerCase()
}

/**
 * 若 meta.currency 尚无 conquerors / forgemarks 分类，则在末尾追加 conquerors 分类芯片
 * （冷缓存直接打开物价页时也可立即可见「征服者」分类）。
 */
export function ensureSupplementCategories(meta: PriceMeta): PriceMeta {
  const hasConquerors = meta.currency.some((c) => c.apiId === 'conquerors' || c.apiId === 'forgemarks')
  if (hasConquerors) return meta
  const extra: PriceCategory = {
    apiId: NINJA_EXTRA_CATEGORY_ID,
    label: CURRENCY_CATEGORY_LABELS[NINJA_EXTRA_CATEGORY_ID]?.en ?? NINJA_EXTRA_CATEGORY_ID,
    kind: 'currency'
  }
  return { ...meta, currency: [...meta.currency, extra] }
}

/**
 * 将 poe.ninja 补充批次合并进 poe2scout 拉取的 meta + data：
 * - 全局按英文名（大小写不敏感）去重：凡 poe2scout 任一通货分类已有有效报价的物品一律保留原值，避免跨分类重复
 *   （例如 Ancient Infuser 在 poe2scout 归入 incursion/vaal，在 poe.ninja 归入 Currency）；
 * - 若某补充分类在 meta.currency 中尚不存在（如 conquerors）且有新增条目，自动追加该分类；
 * - 若 poe2scout 后续自行新增了 forgemarks 分类，自动并入 forgemarks 避免出现两个重复标签。
 */
export function mergeNinjaSupplement(
  meta: PriceMeta,
  data: Record<string, PriceEntry[]>,
  batches: readonly NinjaSupplementBatch[]
): { meta: PriceMeta; data: Record<string, PriceEntry[]>; addedCount: number } {
  const nextCurrency: PriceCategory[] = [...meta.currency]
  const nextData: Record<string, PriceEntry[]> = { ...data }

  const seen = new Set<string>()
  for (const [k, list] of Object.entries(nextData)) {
    if (!k.startsWith('currency|') || !list) continue
    for (const e of list) {
      if (e?.name && e.currentPrice > 0) seen.add(normName(e.name))
    }
  }

  const hasScoutForgemarks = nextCurrency.some((c) => c.apiId === 'forgemarks') && !nextCurrency.some((c) => c.apiId === 'conquerors')
  let addedCount = 0

  for (const batch of batches) {
    if (!batch.entries.length) continue
    const targetCat = batch.categoryApiId === 'conquerors' && hasScoutForgemarks ? 'forgemarks' : batch.categoryApiId
    const fresh: PriceEntry[] = []
    for (const e of batch.entries) {
      if (!e?.name || !(e.currentPrice > 0)) continue
      const key = normName(e.name)
      if (seen.has(key)) continue
      seen.add(key)
      fresh.push(e.category === targetCat ? e : { ...e, category: targetCat })
    }
    if (fresh.length === 0) continue

    if (!nextCurrency.some((c) => c.apiId === targetCat)) {
      nextCurrency.push({
        apiId: targetCat,
        label: CURRENCY_CATEGORY_LABELS[targetCat]?.en ?? targetCat,
        kind: 'currency'
      })
    }
    const ck = cacheKey('currency', targetCat)
    const existing = nextData[ck] ?? []
    nextData[ck] = [...existing, ...fresh].sort((a, b) => b.currentPrice - a.currentPrice)
    addedCount += fresh.length
  }

  return {
    meta: { ...meta, currency: nextCurrency },
    data: nextData,
    addedCount
  }
}

/** 拉取单个 poe.ninja Exchange 分类；任意异常或非 JSON 返回空数组，不抛错 */
export async function fetchNinjaCategory(
  league: string,
  ninjaType: string,
  categoryApiId: string,
  fallbackDivinePrice = 0
): Promise<PriceEntry[]> {
  const url = `${NINJA_BASE}?league=${encodeURIComponent(league)}&type=${encodeURIComponent(ninjaType)}`
  try {
    const res = await fetchWithTimeout(url, { headers: { 'User-Agent': UA } })
    if (!res.ok) return []
    if (!res.headers.get('content-type')?.includes('json')) return []
    const raw = (await res.json()) as RawNinjaOverview
    return mapNinjaOverview(raw, categoryApiId, fallbackDivinePrice)
  } catch {
    return []
  }
}

/** 按目标 POT 分类 ApiId 查对应的 poe.ninja Exchange type（未映射返回 null） */
export function ninjaTypeForCategory(categoryApiId: string): string | null {
  if (categoryApiId === 'forgemarks') return 'Forgemarks'
  return NINJA_EXCHANGE_CATEGORIES.find((c) => c.categoryApiId === categoryApiId)?.ninjaType ?? null
}

/** 分批并发拉取全部 15 个 poe.ninja PoE2 Exchange 分类（单类失败忽略，始终返回已完成批次） */
export async function fetchNinjaSupplement(
  league: string,
  fallbackDivinePrice = 0
): Promise<NinjaSupplementBatch[]> {
  const batches: NinjaSupplementBatch[] = []
  for (let i = 0; i < NINJA_EXCHANGE_CATEGORIES.length; i += BATCH_SIZE) {
    const slice = NINJA_EXCHANGE_CATEGORIES.slice(i, i + BATCH_SIZE)
    const results = await Promise.all(
      slice.map(async ({ ninjaType, categoryApiId }) => ({
        categoryApiId,
        entries: await fetchNinjaCategory(league, ninjaType, categoryApiId, fallbackDivinePrice)
      }))
    )
    for (const r of results) {
      if (r.entries.length > 0) batches.push(r)
    }
  }
  return batches
}
