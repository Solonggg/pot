/**
 * 实时物价后台全量同步器（§28）：
 * - 全量同步 = 当前全局联盟下全部 kind×category（串行 + 类间小延迟限流友好，单飞防并发）；
 * - 持久化 userData/prices-cache.json（writeJsonAtomic），始终保留最新一份全量；
 * - 调度：app ready 首判（缺失/超 4h 立即异步同步）+ 30min tick（elapsed ≥ 4h 触发）；
 * - 全局联盟变更时对新联盟立即触发一次同步。
 * 纯逻辑（同步/调度判定）与 I/O（fetch/落盘/定时器）分离，便于 mock 单测。
 * author: wangjie
 */
import { join } from 'path'
import { app } from 'electron'
import {
  cacheKey,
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

/** 类间延迟（ms）：串行拉取时类目之间等待，限流友好 */
const CATEGORY_DELAY_MS = 300
/** 定时检查节拍（ms）：30 分钟一次，内部按 elapsed ≥ 4h 判定是否触发 */
const TICK_MS = 30 * 60 * 1000

const cacheFile = (): string => join(app.getPath('userData'), 'prices-cache.json')

/** 读持久缓存（结构版本不符视为缺失，返回 null 触发重新同步） */
export function readCache(): PricesCache | null {
  const c = readJson<PricesCache | null>(cacheFile(), null)
  if (!c || c.version !== PRICES_CACHE_VERSION) return null
  return c
}

/** 原子落盘持久缓存 */
export function writeCache(cache: PricesCache): void {
  writeJsonAtomic(cacheFile(), cache)
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/**
 * 后台物价同步器：持有单飞 promise 与调度定时器。
 * 依赖 client（拉网络）与 getLeague（读当前全局联盟，即 settings.defaultLeague）、
 * isAutoEnabled（读 settings.autoSyncPrices）由构造注入，保持模块可测。
 */
export class PricesSync {
  private inFlight: Promise<PricesCache> | null = null
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(
    private readonly client: PricesClient,
    private readonly getLeague: () => string,
    private readonly isAutoEnabled: () => boolean,
    /** 同步间隔（ms）：读 settings.priceSyncHours * 3600_000，可配置（默认 3h）；缺省回退 SYNC_INTERVAL_MS */
    private readonly getIntervalMs: () => number = () => SYNC_INTERVAL_MS,
    /** 类间延迟，测试可注入 0 */
    private readonly categoryDelayMs: number = CATEGORY_DELAY_MS
  ) {}

  /**
   * 全量同步当前（或指定）联盟：串行 kind×category + 类间延迟，单飞。
   * 完成即原子落盘并返回缓存。并发调用复用同一在途 promise。
   */
  syncAll(leagueOverride?: string): Promise<PricesCache> {
    if (this.inFlight) return this.inFlight
    this.inFlight = this.doSync(leagueOverride ?? this.getLeague()).finally(() => {
      this.inFlight = null
    })
    return this.inFlight
  }

  private async doSync(league: string): Promise<PricesCache> {
    const meta: PriceMeta = await this.client.meta(league)
    // 若传入联盟不在 poe2scout 联盟表，回退当前联盟（Value 精确匹配，未命中取 IsCurrent）
    const target =
      meta.leagues.find((l) => l.value === league)?.value ??
      meta.leagues.find((l) => l.isCurrent)?.value ??
      meta.leagues[0]?.value ??
      league

    const data: Record<string, PriceEntry[]> = {}
    const kinds: { kind: PriceKind; cats: string[] }[] = [
      { kind: 'currency', cats: meta.currency.map((c) => c.apiId) },
      { kind: 'unique', cats: meta.unique.map((c) => c.apiId) }
    ]
    for (const { kind, cats } of kinds) {
      for (const cat of cats) {
        if (this.categoryDelayMs > 0) await sleep(this.categoryDelayMs)
        try {
          const snap = await this.client.list(target, kind, cat)
          data[cacheKey(kind, cat)] = snap.entries
        } catch {
          // 单类失败不中断全量：留空该键，下轮同步补齐（renderer 侧缺键按需兜底拉取）
        }
      }
    }

    const cache: PricesCache = {
      version: PRICES_CACHE_VERSION,
      league: target,
      syncedAt: new Date().toISOString(),
      meta,
      data
    }
    writeCache(cache)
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
