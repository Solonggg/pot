/**
 * 实时物价服务 IPC 接线（§28）：
 * - pricesList 优先读持久缓存（含 syncedAt 供 UI 显示"上次同步"）；缓存缺该分类按需网络拉一次并入缓存；
 * - pricesSync 手动触发全量同步（走同一单飞）；
 * - pricesLeagueChanged 全局联盟变更 → 新联盟后台同步。
 * 调度实例 sync 由 index.ts 在 app ready 后 schedule()。
 * author: wangjie
 */
import { app, ipcMain } from 'electron'
import { readFileSync } from 'fs'
import { join } from 'path'
import { IPC } from '@shared/ipc'
import type { CurrencyDetails, UniqueDetails } from '@shared/gamefiles'
import { cacheKey, type PriceKind, type PriceSnapshot } from '@shared/prices'
import { PricesClient } from './client'
import { PricesSync, readCache, writeCache } from './sync'
import { loadSettings } from '../settings'

/** currency-details.json 路径（区分开发 / 打包，与 fx-gem-details.json 同规则）。 */
function currencyDetailsPath(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'currency-details.json')
    : join(app.getAppPath(), 'resources', 'currency-details.json')
}

/** 读取 currency-details.json（容错：文件缺失/解析失败均返回空表，不影响物价列表）。 */
function readCurrencyDetails(): CurrencyDetails {
  try {
    return JSON.parse(readFileSync(currencyDetailsPath(), 'utf8')) as CurrencyDetails
  } catch {
    return {}
  }
}

/** unique-details.json 路径（区分开发 / 打包，与 currency-details.json 同规则）。 */
function uniqueDetailsPath(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'app.asar.unpacked', 'resources', 'unique-details.json')
    : join(app.getAppPath(), 'resources', 'unique-details.json')
}

/** 读取 unique-details.json（容错：文件缺失/解析失败均返回空表，不影响物价列表）。 */
function readUniqueDetails(): UniqueDetails {
  try {
    return JSON.parse(readFileSync(uniqueDetailsPath(), 'utf8')) as UniqueDetails
  } catch {
    return {}
  }
}

export const client = new PricesClient()
export const sync = new PricesSync(
  client,
  () => loadSettings().defaultLeague,
  () => loadSettings().autoSyncPrices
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
  const snap = await client.list(league, kind, category)
  // 命中同联盟缓存则并入该键（保留全量最新一份），落盘
  if (cache && cache.league === league) {
    cache.data[key] = snap.entries
    writeCache(cache)
    return { ...snap, syncedAt: cache.syncedAt }
  }
  return snap
}

export function registerPricesIpc(): void {
  ipcMain.handle(IPC.pricesMeta, async () => {
    try {
      // 有缓存优先返回缓存 meta（免二次网络），否则实时拉
      return readCache()?.meta ?? (await client.meta())
    } catch (err) {
      throw new Error('PRICES_ERR:' + JSON.stringify(err))
    }
  })
  ipcMain.handle(IPC.pricesList, async (_e, league: string, kind: PriceKind, category: string) => {
    try {
      return await listWithCache(league, kind, category)
    } catch (err) {
      throw new Error('PRICES_ERR:' + JSON.stringify(err))
    }
  })
  ipcMain.handle(IPC.pricesSync, async (_e, league: string) => {
    try {
      const cache = await sync.syncAll(league)
      return { syncedAt: cache.syncedAt, league: cache.league }
    } catch (err) {
      throw new Error('PRICES_ERR:' + JSON.stringify(err))
    }
  })
  ipcMain.on(IPC.pricesLeagueChanged, (_e, league: string) => {
    sync.onLeagueChanged(league)
  })
  ipcMain.handle(IPC.pricesCurrencyDetails, (): CurrencyDetails => readCurrencyDetails())
  ipcMain.handle(IPC.pricesUniqueDetails, (): UniqueDetails => readUniqueDetails())
}
