/**
 * 实时物价后台全量同步器（§28）：
 * - 全量同步 = 当前全局联盟下全部 kind×category（4 路小并发分批 + 批间小延迟限流友好，单飞防并发）；
 * - 持久化 userData/prices-cache.json（writeJsonAtomic），始终保留最新一份全量；
 * - 调度：app ready 首判（缺失/超 4h 立即异步同步）+ 30min tick（elapsed ≥ 4h 触发）；
 * - 全局联盟变更时对新联盟立即触发一次同步。
 * 纯逻辑（同步/调度判定）与 I/O（fetch/落盘/定时器）分离，便于 mock 单测。
 * author: wangjie
 */
import { join } from 'path'
import { statSync } from 'fs'
import { app } from 'electron'
import {
  cacheKey,
  normalizePriceLeagues,
  shouldSync,
  PRICES_CACHE_VERSION,
  SYNC_INTERVAL_MS,
  type PriceEntry,
  type PriceKind,
  type PriceMeta,
  type PricesCache
} from '@shared/prices'
import { readJson, writeJsonAtomic } from '../lib/storage'
import type { PricesClient } from './client'

/** 批间延迟（ms）：4 路小并发分批拉取时批间等待，兼顾速度与限流友好 */
const CATEGORY_DELAY_MS = 100
/** 单批并发数：23 个分类约 6 批完成（~4s），既避免长耗时也对 poe.ninja 友好 */
const SYNC_BATCH_SIZE = 4
/** 定时检查节拍（ms）：30 分钟一次，内部按 elapsed ≥ 4h 判定是否触发 */
const TICK_MS = 30 * 60 * 1000

const cacheFile = (): string => join(app.getPath('userData'), 'prices-cache.json')

/** 内存缓存（按 path + mtimeMs + size 校验），避免 PricesView 打开时 17 次同步重读解析大 JSON。 */
let memCache: { file: string; mtimeMs: number; size: number; value: PricesCache } | null = null

/** 读持久缓存（结构版本不符视为缺失，返回 null 触发重新同步） */
export function readCache(): PricesCache | null {
  const file = cacheFile()
  try {
    const st = statSync(file)
    if (memCache && memCache.file === file && memCache.mtimeMs === st.mtimeMs && memCache.size === st.size) {
      return memCache.value
    }
    const c = readJson<PricesCache | null>(file, null)
    if (!c || c.version !== PRICES_CACHE_VERSION) {
      memCache = null
      return null
    }
    const normalizedLeagues = normalizePriceLeagues(c.meta?.leagues ?? [])
    // 旧赛季缓存已下线（不在有效联盟清单中）视为失效，触发重新同步最新赛季
    if (normalizedLeagues.length > 0 && !normalizedLeagues.some((l) => l.value === c.league)) {
      memCache = null
      return null
    }
    const normalized: PricesCache = { ...c, meta: { ...c.meta, leagues: normalizedLeagues } }
    memCache = { file, mtimeMs: st.mtimeMs, size: st.size, value: normalized }
    return normalized
  } catch {
    memCache = null
    return null
  }
}

/** 原子落盘持久缓存 */
export function writeCache(cache: PricesCache): void {
  const file = cacheFile()
  writeJsonAtomic(file, cache)
  try {
    const st = statSync(file)
    memCache = { file, mtimeMs: st.mtimeMs, size: st.size, value: cache }
  } catch {
    memCache = null
  }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/**
 * 后台物价同步器：持有单飞 promise 与调度定时器。
 * 依赖 client（拉网络）与 getLeague（读当前全局联盟，即 settings.defaultLeague）、
 * isAutoEnabled（读 settings.autoSyncPrices）由构造注入，保持模块可测。
 */
export class PricesSync {
  private inFlight: Promise<PricesCache> | null = null
  private inFlightLeague: string | null = null
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(
    private readonly client: PricesClient,
    private readonly getLeague: () => string,
    private readonly isAutoEnabled: () => boolean,
    /** 同步间隔（ms）：读 settings.priceSyncHours * 3600_000，可配置（默认 3h）；缺省回退 SYNC_INTERVAL_MS */
    private readonly getIntervalMs: () => number = () => SYNC_INTERVAL_MS,
    /** 类间延迟，测试可注入 0 */
    private readonly categoryDelayMs: number = CATEGORY_DELAY_MS,
    /** 同步完成回调（供主进程广播给渲染层即时刷新） */
    private readonly onSynced?: (cache: PricesCache) => void
  ) {}

  /**
   * 全量同步当前（或指定）联盟：串行 kind×category + 类间延迟，单飞。
   * 同联盟并发调用复用同一在途 promise；若切换了联盟，则等在途结束后自动对新联盟执行一次同步。
   */
  syncAll(leagueOverride?: string): Promise<PricesCache> {
    const requested = leagueOverride ?? this.getLeague()
    if (this.inFlight) {
      if (this.inFlightLeague === requested) return this.inFlight
      const prev = this.inFlight
      return prev.catch(() => null).then(() => this.syncAll(requested))
    }
    this.inFlightLeague = requested
    this.inFlight = this.doSync(requested).finally(() => {
      this.inFlight = null
      this.inFlightLeague = null
    })
    return this.inFlight
  }

  private async doSync(league: string): Promise<PricesCache> {
    const meta: PriceMeta = await this.client.meta(league)
    // 若传入联盟不在 poe.ninja 联盟表，回退当前联盟（value 精确匹配，未命中取 isCurrent）
    const target =
      meta.leagues.find((l) => l.value === league)?.value ??
      meta.leagues.find((l) => l.isCurrent)?.value ??
      meta.leagues[0]?.value ??
      league
    const divinePrice = meta.leagues.find((l) => l.value === target)?.divinePrice ?? 0

    const prev = readCache()
    // 同联盟增量兜底：单类失败时保留上次有效缓存，不把已有物价清成空白
    const data: Record<string, PriceEntry[]> = prev && prev.league === target ? { ...prev.data } : {}
    let succeeded = 0
    let attempted = 0
    const tasks: { kind: PriceKind; cat: string }[] = [
      ...meta.currency.map((c) => ({ kind: 'currency' as const, cat: c.apiId })),
      ...meta.unique.map((c) => ({ kind: 'unique' as const, cat: c.apiId }))
    ]
    for (let i = 0; i < tasks.length; i += SYNC_BATCH_SIZE) {
      if (i > 0 && this.categoryDelayMs > 0) await sleep(this.categoryDelayMs)
      const batch = tasks.slice(i, i + SYNC_BATCH_SIZE)
      attempted += batch.length
      const settled = await Promise.allSettled(
        batch.map((t) => this.client.list(target, t.kind, t.cat, true, divinePrice))
      )
      settled.forEach((res, idx) => {
        if (res.status === 'fulfilled') {
          const t = batch[idx]
          data[cacheKey(t.kind, t.cat)] = res.value.entries
          succeeded++
        }
      })
    }

    // 全部类目都失败时绝不覆盖旧缓存或刷新 syncedAt
    if (attempted > 0 && succeeded === 0) {
      throw { code: 'NETWORK', message: '所有物价分类同步均失败，已保留原有缓存' }
    }

    const cache: PricesCache = {
      version: PRICES_CACHE_VERSION,
      league: target,
      syncedAt: new Date().toISOString(),
      meta,
      data
    }
    writeCache(cache)
    this.onSynced?.(cache)
    return cache
  }

  /**
   * app ready 首判 + 常驻 tick 调度。autoSyncPrices=false 时不调度（既有缓存仍可读）。
   * 幂等：重复调用先清旧 tick。
   */
  schedule(): void {
    this.stop()
    if (!this.isAutoEnabled()) return
    // 首判：缺失或超配置间隔立即后台同步（不 await，不阻塞）
    const cache = readCache()
    if (shouldSync(cache?.syncedAt, Date.now(), this.getIntervalMs())) void this.syncAll().catch(() => {})
    // 常驻 tick：每 30min 检查 elapsed ≥ 配置间隔
    this.timer = setInterval(() => {
      if (!this.isAutoEnabled()) return
      const c = readCache()
      if (shouldSync(c?.syncedAt, Date.now(), this.getIntervalMs())) void this.syncAll().catch(() => {})
    }, TICK_MS)
    // 定时器不应阻止进程退出
    this.timer.unref?.()
  }

  /** 联盟变更：新联盟与缓存联盟不同则立即后台同步一次（autoSyncPrices=false 也执行，属显式意图外的被动切换——
   * 仅在开启自动同步时联动，关闭时由用户手动同步，避免关自动却仍触发网络） */
  onLeagueChanged(league: string): void {
    if (!this.isAutoEnabled()) return
    const cache = readCache()
    if (cache?.league === league && !shouldSync(cache?.syncedAt, Date.now(), this.getIntervalMs())) return
    void this.syncAll(league).catch(() => {})
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }
}
