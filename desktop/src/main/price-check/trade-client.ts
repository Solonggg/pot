/**
 * 官方 trade2 实时查价客户端 + 本地 poe.ninja 零延迟参考价查询：
 *   - 走 Electron `net.fetch`（自动继承系统代理与 TLS 配置），测试可注入 fetchImpl；
 *   - 解析 GGG 官方 `X-Rate-Limit-Ip` / `X-Rate-Limit-Ip-State` 响应头，避免触发 429 封禁；
 *   - 90 秒按查询键缓存结果，自动按最新神圣石/混沌石汇率折算并去钓鱼计算中位价；
 *   - 完整兼容 PoE2 1.0 fetch 响应中的对象型词缀 `{ description, domain, hash }` 与旧字符串数组。
 * author: wangjie
 */
import { net } from 'electron'
import { gzipSync } from 'node:zlib'
import {
  buildPriceCheckWebUrl,
  buildTrade2PriceCheckPayload,
  computePriceDistribution,
  convertTradeCurrencyToEx,
  stripMarkupTags,
  type PriceCheckListing,
  type PriceCheckLocalEstimate,
  type PriceCheckQueryInput,
  type PriceCheckSearchResult
} from '@shared/price-check'
import { trendPct } from '@shared/prices'
import { readCache } from '../prices/sync'

const UA = 'Pot/0.1 (PoE2 Price Checker; contact: pot-desktop)'
const CACHE_TTL_MS = 90_000
const REQUEST_TIMEOUT_MS = 14_000
const MIN_GAP_MS = 1_100

/** 这些暗金珠宝的真实价值高度依赖具体词缀，本地 poe.ninja 参考价仅代表底价。 */
const VARIABLE_UNIQUE_NAMES = new Set([
  "Pale Sovereign's Demand",
  'From Nothing',
  'Megalomaniac',
  'Prism of Belief',
  'Controlled Metamorphosis',
  'Against the Darkness',
  'Heart of the Well',
  'Undying Hate',
  'Heroic Tragedy',
  'The Adorned',
  'Flesh Crucible',
  'Split Personality',
  'Voices'
])

/** 离线构造 PoE2 官方无状态查询路径 ID（gzip + OS=0x00 + base64url）。 */
export function encodeTrade2StatelessId(queryObj: unknown): string {
  const gz = gzipSync(Buffer.from(JSON.stringify(queryObj), 'utf8'))
  if (gz.length > 9) gz[9] = 0x00
  return gz.toString('base64url')
}

interface RateLimitBucket {
  used: number
  max: number
  periodSec: number
  penaltySec: number
}

function parseRateLimitBuckets(limitHdr: string | null, stateHdr: string | null): RateLimitBucket[] {
  if (!limitHdr || !stateHdr) return []
  const limits = limitHdr.split(',').map((s) => s.trim().split(':').map(Number))
  const states = stateHdr.split(',').map((s) => s.trim().split(':').map(Number))
  const out: RateLimitBucket[] = []
  for (let i = 0; i < Math.min(limits.length, states.length); i++) {
    const [max, periodSec] = limits[i]
    const [used, , penaltySec] = states[i]
    if (Number.isFinite(max) && Number.isFinite(used)) {
      out.push({ used, max, periodSec: periodSec || 10, penaltySec: penaltySec || 0 })
    }
  }
  return out
}

/** 从 PoE2 fetch 返回的单个词缀数组（支持 string 或 `{ description }` 对象）提取可读文本。 */
function extractModDescriptions(arr: unknown): string[] {
  if (!Array.isArray(arr)) return []
  const out: string[] = []
  for (const entry of arr) {
    if (typeof entry === 'string') {
      const clean = stripMarkupTags(entry).replace(/\n+/g, ' / ').trim()
      if (clean) out.push(clean)
    } else if (entry && typeof entry === 'object' && typeof (entry as { description?: unknown }).description === 'string') {
      const clean = stripMarkupTags((entry as { description: string }).description).replace(/\n+/g, ' / ').trim()
      if (clean) out.push(clean)
    }
  }
  return out
}

/** 读取本地 poe.ninja 缓存中的当前联盟神圣石与混沌石汇率（以崇高石计）。 */
export function getLocalCurrencyRates(league?: string): { divinePriceEx: number; chaosPriceEx: number } {
  const cache = readCache()
  if (!cache) return { divinePriceEx: 250, chaosPriceEx: 2.5 }
  const lg =
    (league ? cache.meta.leagues.find((l) => l.value === league) : undefined) ??
    cache.meta.leagues.find((l) => l.value === cache.league) ??
    cache.meta.leagues.find((l) => l.isCurrent) ??
    cache.meta.leagues[0]
  const divinePriceEx = lg && lg.divinePrice > 0 ? lg.divinePrice : 250

  let chaosPriceEx = 2.5
  for (const [k, entries] of Object.entries(cache.data)) {
    if (!k.startsWith('currency|')) continue
    const chaos = entries.find((e) => e.name.toLowerCase() === 'chaos orb')
    if (chaos && chaos.currentPrice > 0) {
      chaosPriceEx = chaos.currentPrice
      break
    }
  }
  return { divinePriceEx, chaosPriceEx }
}

/** 从本地 poe.ninja 缓存做 0ms 即时参考估价（通货 / 碎片 / 符文 / 未切割宝石 / 暗金底价）。 */
export function lookupLocalPriceEstimate(opts: {
  league: string
  nameEn: string | null
  baseTypeEn: string | null
  rarity: string
  gemLevel?: number | null
}): PriceCheckLocalEstimate | null {
  const cache = readCache()
  if (!cache) return null
  const { divinePriceEx } = getLocalCurrencyRates(opts.league)
  const dp = divinePriceEx > 0 ? divinePriceEx : 250

  const formatDiv = (ex: number): number | null => {
    if (!(dp > 0)) return null
    const raw = ex / dp
    return raw >= 10 ? Math.round(raw * 10) / 10 : Math.round(raw * 100) / 100
  }

  // 1) 暗金：按 nameEn 精确匹配，多底材时优先按 baseTypeEn 匹配（如 Grand Spectrum 红/绿/蓝、Runemastered）
  if (opts.rarity === 'unique' && opts.nameEn) {
    const targetName = opts.nameEn.trim().toLowerCase()
    const targetBase = opts.baseTypeEn?.trim().toLowerCase() ?? ''
    const hits: Array<{ entry: (typeof cache.data)[string][number] }> = []
    for (const [k, list] of Object.entries(cache.data)) {
      if (!k.startsWith('unique|')) continue
      for (const e of list) {
        if (e.name.trim().toLowerCase() === targetName) hits.push({ entry: e })
      }
    }
    if (hits.length > 0) {
      const picked =
        (targetBase ? hits.find((h) => (h.entry.baseType ?? '').trim().toLowerCase() === targetBase) : undefined) ??
        hits.find((h) => !/^Rune(?:forged|mastered)\s+/i.test(h.entry.baseType ?? '')) ??
        hits[0]
      const e = picked.entry
      return {
        kind: 'unique',
        matchedName: e.name,
        baseType: e.baseType,
        priceEx: e.currentPrice,
        priceDiv: formatDiv(e.currentPrice),
        trend7d: trendPct(e.history),
        quantity: e.quantity ?? null,
        syncedAt: cache.syncedAt ?? null,
        isVariableUnique: VARIABLE_UNIQUE_NAMES.has(e.name)
      }
    }
  }

  // 2) 通货 / 碎片 / 符文 / 预兆 / 未切割宝石：按 baseTypeEn（含未切割宝石等级后缀）匹配 currency 缓存
  const base = (opts.baseTypeEn || opts.nameEn || '').trim()
  if (!base) return null
  const candidates = [base]
  if (opts.gemLevel && opts.gemLevel > 0 && /^Uncut\s+/i.test(base)) {
    candidates.unshift(`${base} (Level ${opts.gemLevel})`)
  }
  const candLowers = candidates.map((c) => c.toLowerCase())

  for (const cand of candLowers) {
    for (const [k, list] of Object.entries(cache.data)) {
      if (!k.startsWith('currency|')) continue
      const hit = list.find((e) => e.name.trim().toLowerCase() === cand)
      if (hit) {
        return {
          kind: 'currency',
          matchedName: hit.name,
          priceEx: hit.currentPrice,
          priceDiv: formatDiv(hit.currentPrice),
          trend7d: trendPct(hit.history),
          quantity: hit.quantity ?? null,
          syncedAt: cache.syncedAt ?? null,
          isVariableUnique: false
        }
      }
    }
  }
  return null
}

const searchCache = new Map<string, { at: number; result: PriceCheckSearchResult }>()
let lastRequestAt = 0
let rateLimitBlockedUntil = 0

export function clearPriceCheckSearchCache(): void {
  searchCache.clear()
  lastRequestAt = 0
  rateLimitBlockedUntil = 0
}

/** 执行一次官方 trade2 查价（POST search + GET fetch 前 10 单）。 */
export async function searchTrade2PriceCheck(
  input: PriceCheckQueryInput,
  opts?: {
    fetchImpl?: typeof fetch
    bypassCache?: boolean
    divinePriceEx?: number
    chaosPriceEx?: number
  }
): Promise<PriceCheckSearchResult> {
  const payload = buildTrade2PriceCheckPayload(input)
  const fallbackWebUrl = buildPriceCheckWebUrl(input.league, payload, encodeTrade2StatelessId)
  const rates =
    opts?.divinePriceEx && opts.divinePriceEx > 0
      ? { divinePriceEx: opts.divinePriceEx, chaosPriceEx: opts.chaosPriceEx ?? 2.5 }
      : getLocalCurrencyRates(input.league)

  const cacheKey = `${input.league}|${JSON.stringify(payload.query)}`
  if (!opts?.bypassCache) {
    const hit = searchCache.get(cacheKey)
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
      return { ...hit.result, cached: true }
    }
  }

  const now = Date.now()
  if (now < rateLimitBlockedUntil) {
    const waitSec = Math.ceil((rateLimitBlockedUntil - now) / 1000)
    return {
      ok: false,
      total: 0,
      searchId: null,
      webUrl: fallbackWebUrl,
      listings: [],
      medianEx: null,
      medianDiv: null,
      minEx: null,
      minDiv: null,
      p25Ex: null,
      p75Ex: null,
      divinePriceEx: rates.divinePriceEx,
      cached: false,
      fetchedAt: new Date().toISOString(),
      error: `官方市集限流冷却中，请 ${waitSec} 秒后再试或点 ↗ 浏览器查看`
    }
  }

  if (!opts?.fetchImpl && now - lastRequestAt < MIN_GAP_MS) {
    await new Promise((r) => setTimeout(r, MIN_GAP_MS - (now - lastRequestAt)))
  }
  lastRequestAt = Date.now()

  const fn = opts?.fetchImpl ?? ((u: string, init?: RequestInit) => net.fetch(u, init))
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), REQUEST_TIMEOUT_MS)

  const fail = (error: string, webUrl = fallbackWebUrl): PriceCheckSearchResult => ({
    ok: false,
    total: 0,
    searchId: null,
    webUrl,
    listings: [],
    medianEx: null,
    medianDiv: null,
    minEx: null,
    minDiv: null,
    p25Ex: null,
    p75Ex: null,
    divinePriceEx: rates.divinePriceEx,
    cached: false,
    fetchedAt: new Date().toISOString(),
    error
  })

  try {
    const encLeague = encodeURIComponent(input.league || 'Standard')
    const searchRes = await fn(`https://www.pathofexile.com/api/trade2/search/poe2/${encLeague}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': UA
      },
      body: JSON.stringify(payload),
      signal: ac.signal
    })

    const buckets = parseRateLimitBuckets(
      searchRes.headers.get('x-rate-limit-ip'),
      searchRes.headers.get('x-rate-limit-ip-state')
    )
    const retryAfterSec = Number(searchRes.headers.get('retry-after') ?? 0)
    const nearLimit = buckets.find((b) => b.used >= b.max - 1)
    const rateLimitNote = nearLimit ? `${nearLimit.used}/${nearLimit.max}` : undefined

    if (searchRes.status === 429) {
      const cooldown = Math.max(5, retryAfterSec || 10)
      rateLimitBlockedUntil = Date.now() + cooldown * 1000
      return fail(`官方市集限流 (429)，请 ${cooldown} 秒后重试或点 ↗ 浏览器查看`)
    }
    if (searchRes.status === 403) {
      return fail('触发 Cloudflare 防护 (403)，请点击 ↗ 在浏览器查看')
    }
    if (!searchRes.ok) {
      let detail = `HTTP ${searchRes.status}`
      try {
        const errJson = (await searchRes.json()) as { error?: { message?: string } }
        if (errJson?.error?.message) detail = errJson.error.message
      } catch {
        /* ignore */
      }
      return fail(`市集查询失败：${detail}`)
    }

    const searchJson = (await searchRes.json()) as { id?: string; result?: string[]; total?: number }
    const total = Number(searchJson.total ?? 0)
    const searchId = searchJson.id ?? null
    const resolvedWebUrl = buildPriceCheckWebUrl(input.league, payload, encodeTrade2StatelessId, searchId)
    const ids = (searchJson.result ?? []).slice(0, 10)

    if (!searchId || ids.length === 0) {
      const emptyResult: PriceCheckSearchResult = {
        ok: true,
        total: 0,
        searchId,
        webUrl: resolvedWebUrl,
        listings: [],
        medianEx: null,
        medianDiv: null,
        minEx: null,
        minDiv: null,
        p25Ex: null,
        p75Ex: null,
        divinePriceEx: rates.divinePriceEx,
        cached: false,
        fetchedAt: new Date().toISOString(),
        rateLimitNote
      }
      searchCache.set(cacheKey, { at: Date.now(), result: emptyResult })
      return emptyResult
    }

    const fetchRes = await fn(
      `https://www.pathofexile.com/api/trade2/fetch/${ids.join(',')}?query=${encodeURIComponent(searchId)}&realm=poe2`,
      {
        headers: { Accept: 'application/json', 'User-Agent': UA },
        signal: ac.signal
      }
    )
    if (fetchRes.status === 429) {
      const cooldown = Math.max(5, Number(fetchRes.headers.get('retry-after') ?? 10))
      rateLimitBlockedUntil = Date.now() + cooldown * 1000
      return fail(`拉取挂单限流 (429)，请 ${cooldown} 秒后重试或点 ↗ 浏览器查看`, resolvedWebUrl)
    }
    if (!fetchRes.ok) {
      return fail(`拉取挂单详情失败 (HTTP ${fetchRes.status})`, resolvedWebUrl)
    }

    const fetchJson = (await fetchRes.json()) as {
      result?: Array<{
        id?: string
        listing?: {
          indexed?: string
          fee?: number
          account?: { name?: string }
          price?: { type?: string; amount?: number; currency?: string }
        }
        item?: {
          ilvl?: number
          corrupted?: boolean
          sanctified?: boolean
          mutated?: boolean
          implicitMods?: unknown
          enchantMods?: unknown
          fracturedMods?: unknown
          explicitMods?: unknown
          desecratedMods?: unknown
          runeMods?: unknown
          mutatedMods?: unknown
        }
      }>
    }

    const dp = rates.divinePriceEx > 0 ? rates.divinePriceEx : 250
    const listings: PriceCheckListing[] = []
    for (const r of fetchJson.result ?? []) {
      const p = r?.listing?.price
      if (!p || typeof p.amount !== 'number' || !Number.isFinite(p.amount) || typeof p.currency !== 'string') continue
      const priceEx = convertTradeCurrencyToEx(p.amount, p.currency, rates.divinePriceEx, rates.chaosPriceEx)
      const priceDiv =
        priceEx != null
          ? priceEx / dp >= 10
            ? Math.round((priceEx / dp) * 10) / 10
            : Math.round((priceEx / dp) * 100) / 100
          : null

      const it = r.item
      const modLines = [
        ...extractModDescriptions(it?.enchantMods),
        ...extractModDescriptions(it?.implicitMods),
        ...extractModDescriptions(it?.fracturedMods),
        ...extractModDescriptions(it?.explicitMods),
        ...extractModDescriptions(it?.desecratedMods),
        ...extractModDescriptions(it?.mutatedMods)
      ].slice(0, 8)

      listings.push({
        id: r.id ?? String(listings.length),
        amount: p.amount,
        currency: p.currency,
        priceEx: priceEx != null ? Math.round(priceEx * 10) / 10 : null,
        priceDiv,
        account: r.listing?.account?.name ?? '',
        indexedAt: r.listing?.indexed ?? '',
        buyoutType: p.type ?? '~price',
        fee: typeof r.listing?.fee === 'number' ? r.listing.fee : null,
        ilvl: typeof it?.ilvl === 'number' ? it.ilvl : null,
        corrupted: !!it?.corrupted,
        sanctified: !!it?.sanctified,
        mutated: !!it?.mutated,
        modLines
      })
    }

    const dist = computePriceDistribution(listings, rates.divinePriceEx)
    const result: PriceCheckSearchResult = {
      ok: true,
      total,
      searchId,
      webUrl: resolvedWebUrl,
      listings,
      ...dist,
      divinePriceEx: rates.divinePriceEx,
      cached: false,
      fetchedAt: new Date().toISOString(),
      rateLimitNote
    }
    searchCache.set(cacheKey, { at: Date.now(), result })
    return result
  } catch (err) {
    const msg =
      err instanceof Error && err.name === 'AbortError'
        ? '市集查询超时，请检查代理或点击 ↗ 在浏览器查看'
        : `市集请求失败：${err instanceof Error ? err.message : String(err)}`
    return fail(msg)
  } finally {
    clearTimeout(timer)
  }
}
