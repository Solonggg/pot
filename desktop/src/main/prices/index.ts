/**
 * 实时物价服务 IPC 接线（§28）：
 * - pricesList 优先读持久缓存（含 syncedAt 供 UI 显示"上次同步"）；缓存缺该分类按需网络拉一次并入缓存；
 * - pricesSync 手动触发全量同步（走同一单飞）；
 * - pricesLeagueChanged 全局联盟变更 → 新联盟后台同步。
 * 调度实例 sync 由 index.ts 在 app ready 后 schedule()。
 * author: wangjie
 */
import { BrowserWindow, ipcMain } from 'electron'
import { IPC } from '@shared/ipc'
import type { CurrencyDetail, CurrencyDetails, UniqueDetail, UniqueDetails } from '@shared/gamefiles'
import {
  CURRENCY_HOTFIX_ALIASES,
  cacheKey,
  type PriceKind,
  type PriceSnapshot
} from '@shared/prices'
import { PricesClient, ninjaPriceCategories } from './client'
import { PricesSync, readCache, writeCache } from './sync'
import { loadSettings } from '../settings'
import { withGameDb } from '../gamedata/sqlite'
import type { SqlJsDatabase } from '@shared/gamedb/load'

/** sql.js 值类型（避免依赖缺失的 @types/sql.js）。 */
type SqlValue = string | number | Uint8Array | null

// game.db 读取结果模块级缓存 + 在途单飞去重
let currencyCache: CurrencyDetails | null = null
let currencyInFlight: Promise<CurrencyDetails> | null = null
let uniqueCache: UniqueDetails | null = null
let uniqueInFlight: Promise<UniqueDetails> | null = null

let pricesDetailEpoch = 0

/** 失效物价详情表缓存（运行时数据同步换库后调用）：下次读重新查生效库。 */
export function invalidatePricesDetailCache(): void {
  pricesDetailEpoch++
  currencyCache = null
  currencyInFlight = null
  uniqueCache = null
  uniqueInFlight = null
}

/** exec 取首结果集行（无结果=空数组）。 */
function dbRows(db: SqlJsDatabase, sql: string): SqlValue[][] {
  const r = db.exec(sql)
  return r.length ? r[0].values : []
}
const str = (v: SqlValue): string => (v == null ? '' : String(v))

/**
 * 读 game.db item_currency_detail 表（原 currency_detail，经 item_id JOIN item 取显示名）→ CurrencyDetails
 * （tt_* JSON 反序列化回 { lines }；缺文件返回空表）。首查后模块级缓存。
 */
async function readCurrencyDetails(): Promise<CurrencyDetails> {
  if (currencyCache) return currencyCache
  if (currencyInFlight) return currencyInFlight
  const epoch = pricesDetailEpoch
  const p = (async () => {
    try {
      const out = await withGameDb((db) => {
        const map: CurrencyDetails = {}
        for (const r of dbRows(
          db,
          `SELECT i.name_en, d.stack_max, i.name_cn, i.name_tw, d.variant, d.tt_en, d.tt_cn, d.tt_tw, i.icon
           FROM item_currency_detail d JOIN item i ON i.id = d.item_id`
        )) {
          const d: CurrencyDetail = { en: JSON.parse(str(r[5])) }
          if (r[1] != null) d.stackMax = Number(r[1])
          if (r[2] != null) d.nameCn = str(r[2])
          if (r[3] != null) d.nameTw = str(r[3])
          if (r[4] != null) d.variant = str(r[4]) as CurrencyDetail['variant']
          if (r[6] != null) d.cn = JSON.parse(str(r[6]))
          if (r[7] != null) d.tw = JSON.parse(str(r[7]))
          if (r[8] != null && str(r[8])) d.icon = str(r[8])
          map[str(r[0])] = d
        }
        // PoE2 1.0 热修更名通货（Sanguar Resin/Thread/Oil）在 game.db 未重采前复用旧名 tooltip 并填入现行三语名
        for (const a of CURRENCY_HOTFIX_ALIASES) {
          if (a.en in map) continue
          const legacy = map[a.legacyEn]
          if (legacy) {
            map[a.en] = { ...legacy, nameCn: a.cn, nameTw: a.tw }
          }
        }
        return map
      })
      if (pricesDetailEpoch === epoch) currencyCache = out
      return out
    } catch {
      return {}
    }
  })().finally(() => {
    if (pricesDetailEpoch === epoch) currencyInFlight = null
  })
  currencyInFlight = p
  return p
}

/**
 * 读 game.db item_unique_detail 表（原 unique_detail，经 item_id JOIN item 取显示名）→ UniqueDetails
 * （tt_* JSON 反序列化回 { lines }；缺文件返回空表）。首查后模块级缓存。
 */
async function readUniqueDetails(): Promise<UniqueDetails> {
  if (uniqueCache) return uniqueCache
  if (uniqueInFlight) return uniqueInFlight
  const epoch = pricesDetailEpoch
  const p = (async () => {
    try {
      const out = await withGameDb((db) => {
        const map: UniqueDetails = {}
        for (const r of dbRows(
          db,
          `SELECT i.name_en, u.base_en, u.tt_en, u.tt_cn, u.tt_tw, i.icon
           FROM item_unique_detail u JOIN item i ON i.id = u.item_id AND i.kind = 'unique'`
        )) {
          const d: UniqueDetail = { en: JSON.parse(str(r[2])) }
          if (r[1] != null) d.base = str(r[1])
          if (r[3] != null) d.cn = JSON.parse(str(r[3]))
          if (r[4] != null) d.tw = JSON.parse(str(r[4]))
          if (r[5] != null && str(r[5])) d.icon = str(r[5])
          map[str(r[0])] = d
        }
        return map
      })
      if (pricesDetailEpoch === epoch) uniqueCache = out
      return out
    } catch {
      return {}
    }
  })().finally(() => {
    if (pricesDetailEpoch === epoch) uniqueInFlight = null
  })
  uniqueInFlight = p
  return p
}

export const client = new PricesClient()
export const sync = new PricesSync(
  client,
  () => loadSettings().defaultLeague,
  () => loadSettings().autoSyncPrices,
  // 同步间隔 = 设置中的小时数 × 3600_000ms（可配置，默认 3h）
  () => loadSettings().priceSyncHours * 3600_000,
  undefined,
  (cache) => {
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed()) {
        w.webContents.send(IPC.pricesSynced, { syncedAt: cache.syncedAt, league: cache.league })
      }
    }
  }
)

/**
 * 读某分类行情：优先持久缓存（附带 syncedAt）；缓存无该键时网络拉一次并入缓存兜底。
 */
async function listWithCache(league: string, kind: PriceKind, category: string): Promise<PriceSnapshot> {
  const cache = readCache()
  const key = cacheKey(kind, category)
  if (cache && cache.league === league && cache.data[key]) {
    return { entries: cache.data[key], fromCache: true, fetchedAt: cache.syncedAt, syncedAt: cache.syncedAt }
  }
  // 缓存缺失/联盟不符/缺该分类：网络拉一次
  const divinePrice = cache?.meta.leagues.find((l) => l.value === league)?.divinePrice ?? 0
  const snap = await client.list(league, kind, category, false, divinePrice)
  // 命中同联盟缓存则并入该键（保留全量最新一份），落盘。
  // 写前重读合并：并发拉不同分类时各自持独立快照，直接整份覆盖会丢掉对方刚写入的键
  if (cache && cache.league === league) {
    const latest = readCache()
    const base = latest && latest.league === league ? latest : cache
    base.data[key] = snap.entries
    writeCache(base)
    return { ...snap, syncedAt: base.syncedAt }
  }
  return snap
}

function serializePricesErr(err: unknown): Error {
  if (err instanceof Error) return new Error('PRICES_ERR:' + JSON.stringify({ code: 'UNKNOWN', message: err.message }))
  return new Error('PRICES_ERR:' + JSON.stringify(err))
}

export function registerPricesIpc(): void {
  ipcMain.handle(IPC.pricesMeta, async () => {
    try {
      // 有缓存优先返回缓存 leagues + 最新静态分类清单（保证新增赛季分类立即可见，免二次网络）
      const cached = readCache()?.meta
      if (cached) {
        const cats = ninjaPriceCategories()
        return { leagues: cached.leagues, currency: cats.currency, unique: cats.unique }
      }
      return await client.meta(loadSettings().defaultLeague)
    } catch (err) {
      throw serializePricesErr(err)
    }
  })
  ipcMain.handle(IPC.pricesList, async (_e, league: string, kind: PriceKind, category: string) => {
    try {
      return await listWithCache(league, kind, category)
    } catch (err) {
      throw serializePricesErr(err)
    }
  })
  ipcMain.handle(IPC.pricesSync, async (_e, league: string) => {
    try {
      const cache = await sync.syncAll(league)
      return { syncedAt: cache.syncedAt, league: cache.league }
    } catch (err) {
      throw serializePricesErr(err)
    }
  })
  // 只读上次全量同步时刻（读持久缓存，不触发网络）；无缓存返回 null
  ipcMain.handle(IPC.pricesSyncStatus, () => {
    const cache = readCache()
    return { syncedAt: cache?.syncedAt ?? null, league: cache?.league ?? null }
  })
  ipcMain.on(IPC.pricesLeagueChanged, (_e, league: string) => {
    sync.onLeagueChanged(league)
  })
  ipcMain.handle(IPC.pricesCurrencyDetails, (): Promise<CurrencyDetails> => readCurrencyDetails())
  ipcMain.handle(IPC.pricesUniqueDetails, (): Promise<UniqueDetails> => readUniqueDetails())
}
