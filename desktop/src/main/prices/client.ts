/**
 * 实时物价适配层：直连 poe2scout 公开 API（GET 只读）+ 10 分钟内存缓存
 * 零 Electron 依赖（用全局 fetch），便于 Node 直接验证与单测，与 main/trade/client 同构
 * author: wangjie
 */
import {
  CURRENCY_CATEGORY_LABELS,
  UNIQUE_CATEGORY_LABELS,
  normalizePriceLeagues,
  type PriceCategory,
  type PriceEntry,
  type PriceLeague,
  type PriceSnapshot,
  type PricesError,
  type PriceKind
} from '@shared/prices'
import { describeFetchError, fetchWithTimeout } from '../lib/http'
import {
  fetchNinjaCategory,
  fetchNinjaSupplement,
  ninjaTypeForCategory,
  type NinjaSupplementBatch
} from './ninja'

const BASE = 'https://api.poe2scout.com'
const REALM = 'poe2'
const UA = 'Pot/0.1 (contact: qq723201931@gmail.com)'
const PER_PAGE = 250
const CACHE_TTL_MS = 10 * 60 * 1000

interface RawLog {
  Price?: number
}
interface RawCurrency {
  ApiId: string
  Text: string
  IconUrl: string
  CategoryApiId: string
  CurrentPrice?: number
  CurrentQuantity?: number
  PriceLogs?: (RawLog | null)[]
}
interface RawUnique {
  UniqueItemId: number
  Text: string
  Name: string
  IconUrl: string
  CategoryApiId: string
  CurrentPrice?: number
  ItemMetadata?: { base_type?: string }
  PriceLogs?: (RawLog | null)[]
}

/** PriceLogs（新→旧）→ 历史价序列（旧→新） */
function toHistory(logs: (RawLog | null)[] | undefined): number[] {
  return (logs ?? [])
    .filter((l): l is RawLog => !!l && typeof l.Price === 'number')
    .map((l) => l.Price as number)
    .reverse()
}

export function mapCurrency(raw: RawCurrency): PriceEntry {
  const history = toHistory(raw.PriceLogs)
  return {
    id: raw.ApiId,
    name: raw.Text,
    iconUrl: raw.IconUrl,
    category: raw.CategoryApiId,
    currentPrice: raw.CurrentPrice ?? history[history.length - 1] ?? 0,
    quantity: raw.CurrentQuantity ?? null,
    history
  }
}

export function mapUnique(raw: RawUnique): PriceEntry {
  const history = toHistory(raw.PriceLogs)
  return {
    id: String(raw.UniqueItemId),
    name: raw.Name || raw.Text,
    baseType: raw.ItemMetadata?.base_type,
    iconUrl: raw.IconUrl,
    category: raw.CategoryApiId,
    currentPrice: raw.CurrentPrice ?? history[history.length - 1] ?? 0,
    quantity: null,
    history
  }
}

interface CacheEntry {
  ts: number
  snapshot: PriceSnapshot
}

export class PricesClient {
  private cache = new Map<string, CacheEntry>()

  private async get(path: string): Promise<unknown> {
    let res: Response
    try {
      res = await fetchWithTimeout(`${BASE}${path}`, { headers: { 'User-Agent': UA } })
    } catch (err) {
      throw <PricesError>{ code: 'NETWORK', message: `网络错误：${describeFetchError(err)}` }
    }
    if (!res.ok) throw <PricesError>{ code: 'HTTP', message: `poe2scout 返回 ${res.status}` }
    // 接口迁址时旧路径会回 200 + 前端 HTML，需显式识别，否则只剩 JSON 解析异常
    if (!res.headers.get('content-type')?.includes('json')) {
      throw <PricesError>{ code: 'HTTP', message: `poe2scout 返回非 JSON 响应（接口地址可能已变更）：${path}` }
    }
    try {
      return await res.json()
    } catch (err) {
      throw <PricesError>{ code: 'HTTP', message: `poe2scout JSON 解析失败：${describeFetchError(err)}` }
    }
  }

  /**
   * 联盟 + 通货/暗金分类。分类按 preferLeague 拉取（未命中回退 IsCurrent）：
   * poe2scout 可能同时标记多个 IsCurrent 联盟，且各联盟分类不一致（如暗金分类数不同），
   * 必须用实际要同步的联盟取分类，否则会漏类。
   */
  async meta(
    preferLeague?: string
  ): Promise<{ leagues: PriceLeague[]; currency: PriceCategory[]; unique: PriceCategory[] }> {
    const rawLeagues = (await this.get(`/${REALM}/Leagues`)) as {
      Value: string
      IsCurrent: boolean
      DivinePrice?: number
    }[]
    const leagues: PriceLeague[] = normalizePriceLeagues(
      rawLeagues.map((l) => ({
        value: l.Value,
        isCurrent: !!l.IsCurrent,
        divinePrice: l.DivinePrice ?? 0
      }))
    )
    const current =
      leagues.find((l) => l.value === preferLeague) ?? leagues.find((l) => l.isCurrent) ?? leagues[0]
    const cats = (await this.get(
      `/${REALM}/Leagues/${encodeURIComponent(current?.value ?? 'Standard')}/Items/Categories`
    )) as { CurrencyCategories?: { ApiId: string }[]; UniqueCategories?: { ApiId: string }[] }
    // label 只作缓存兜底显示名：存英文（或 apiId），三语显示交由 renderer categoryLabel 按语言解析，
    // 避免把某一语言烤进持久缓存 meta。
    const currency: PriceCategory[] = (cats.CurrencyCategories ?? []).map((c) => ({
      apiId: c.ApiId,
      label: CURRENCY_CATEGORY_LABELS[c.ApiId]?.en ?? c.ApiId,
      kind: 'currency'
    }))
    const unique: PriceCategory[] = (cats.UniqueCategories ?? []).map((c) => ({
      apiId: c.ApiId,
      label: UNIQUE_CATEGORY_LABELS[c.ApiId]?.en ?? c.ApiId,
      kind: 'unique'
    }))
    return { leagues, currency, unique }
  }

  /** 拉取某联盟某分类的行情（10 分钟缓存，按价格降序；bypassCache=true 跳过内存缓存，供手动/全量同步用） */
  async list(league: string, kind: PriceKind, category: string, bypassCache = false): Promise<PriceSnapshot> {
    const key = `${league}|${kind}|${category}`
    if (!bypassCache) {
      const hit = this.cache.get(key)
      if (hit && Date.now() - hit.ts < CACHE_TTL_MS) return { ...hit.snapshot, fromCache: true }
    }

    const seg = kind === 'currency' ? 'Currencies' : 'Uniques'
    const data = (await this.get(
      `/${REALM}/Leagues/${encodeURIComponent(league)}/${seg}/ByCategory?Category=${encodeURIComponent(category)}&Page=1&PerPage=${PER_PAGE}`
    )) as { Items?: unknown[] }
    const items = (data.Items ?? []) as (RawCurrency & RawUnique)[]
    const entries = items
      .map((it) => (kind === 'currency' ? mapCurrency(it) : mapUnique(it)))
      .sort((a, b) => b.currentPrice - a.currentPrice)

    const snapshot: PriceSnapshot = { entries, fromCache: false, fetchedAt: new Date().toISOString() }
    // 写入前顺带逐出过期条目：联盟×分类组合数有限但长会话下仍无回收路径
    for (const [k, v] of this.cache) if (Date.now() - v.ts >= CACHE_TTL_MS) this.cache.delete(k)
    this.cache.set(key, { ts: Date.now(), snapshot })
    return snapshot
  }

  /** 拉取 poe.ninja 全量 Exchange 通货补充批次（单类失败优雅跳过，不抛错，供全量同步合并用） */
  async supplementCurrency(league: string, divinePrice = 0): Promise<NinjaSupplementBatch[]> {
    return fetchNinjaSupplement(league, divinePrice)
  }

  /** 按分类直拉 poe.ninja 单类行情（供冷缓存按需访问 poe2scout 尚未收录的分类，如 conquerors） */
  async listNinjaCategory(league: string, category: string, divinePrice = 0): Promise<PriceSnapshot> {
    const ninjaType = ninjaTypeForCategory(category)
    const entries = ninjaType ? await fetchNinjaCategory(league, ninjaType, category, divinePrice) : []
    return { entries, fromCache: false, fetchedAt: new Date().toISOString() }
  }
}
