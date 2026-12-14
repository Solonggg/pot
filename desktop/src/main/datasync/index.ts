/**
 * 应用内数据同步 · IPC 接线与域注册表（第一阶段）。
 * - 域注册表：leagues / modifier / craft / gamedetails / items（prices/patches 走各自既有通道，不并入此处）；
 * - 单飞：同一时刻至多一个同步任务，重复触发返回进行中错误；
 * - 进度：datasync:progress 广播全部窗口（照 gamefiles onProgress 先例）；
 * - 成功后：失效游戏数据相关缓存（invalidateGameDb）+ 广播 datasync:changed（渲染层按需刷新）。
 * author: wangjie
 */
import { BrowserWindow, ipcMain } from 'electron'
import {
  IPC,
  type DataSyncDomainStatus,
  type DataSyncProgress,
  type DataSyncRunResult,
  type ManifestApplyResult,
  type ManifestCheckResult
} from '@shared/ipc'
import { readMeta, writeMeta, closeSharedGameDb } from '../gamedata/sqlite'
import { invalidateGameData } from '../gamedata'
import { invalidatePricesDetailCache } from '../prices'
import { invalidateFxCache } from '../gamefiles'
import { invalidateFilterCatalogCache } from '../filter/service'
import { runModifierSync } from './modifier-domain'
import { runCraftSync } from './craft-domain'
import { runGameDetailsSync } from './gamedetails-domain'
import { runItemsSync } from './items-domain'
import { runLeaguesSync } from './leagues-domain'
import { applyManifestUpdate, checkManifestUpdate } from './manifest-update'

/** 域注册表：domain key → 执行器（接收进度回调）。 */
const DOMAINS: Record<string, (push: (ev: DataSyncProgress) => void) => Promise<void>> = {
  leagues: runLeaguesSync,
  modifier: runModifierSync,
  craft: runCraftSync,
  gamedetails: runGameDetailsSync,
  items: runItemsSync
}

/** 单飞：当前进行中的域 key（null 表示空闲）。 */
let inFlight: string | null = null

/**
 * 失效全部依赖 game.db 的运行时缓存（同步换库后调用）：
 * GameData 单例 + 物价详情表缓存 + fx 详情表缓存（含 itemCache）。
 * 逐处 reset 函数统一在此调用——任一域换库后所有 game.db 读缓存均需失效。
 */
export function invalidateGameDb(): void {
  closeSharedGameDb()
  invalidateGameData()
  invalidatePricesDetailCache()
  invalidateFxCache()
  invalidateFilterCatalogCache()
}

/** 广播进度到全部窗口。 */
function broadcastProgress(ev: DataSyncProgress): void {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.webContents.isDestroyed()) w.webContents.send(IPC.datasyncProgress, ev)
  }
}

/** 广播「生效库已换新」。 */
function broadcastChanged(domain: string): void {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.webContents.isDestroyed()) w.webContents.send(IPC.datasyncChanged, domain)
  }
}

/** 记录某域同步成功（更新 lastSyncAt，清 lastError）。 */
function recordSuccess(domain: string): void {
  const meta = readMeta()
  meta.domains[domain] = { lastSyncAt: new Date().toISOString() }
  writeMeta(meta)
}

/** 记录某域同步失败（保留既有 lastSyncAt，写 lastError）。 */
function recordError(domain: string, error: string): void {
  const meta = readMeta()
  const prev = meta.domains[domain]
  meta.domains[domain] = { lastSyncAt: prev?.lastSyncAt ?? '', lastError: error }
  writeMeta(meta)
}

/** 执行一次域同步（单飞 + 记录 + 失效缓存 + 广播）。导出供测试直接驱动。 */
export async function runDomain(domain: string): Promise<DataSyncRunResult> {
  const runner = DOMAINS[domain]
  if (!runner) return { ok: false, error: 'UNKNOWN_DOMAIN' }
  if (inFlight) return { ok: false, error: 'IN_PROGRESS' }
  inFlight = domain
  try {
    await runner(broadcastProgress)
    recordSuccess(domain)
    invalidateGameDb()
    broadcastChanged(domain)
    return { ok: true }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    recordError(domain, msg)
    return { ok: false, error: msg }
  } finally {
    inFlight = null
  }
}

/** 手动执行 GitHub Manifest 热更新（与单域同步共用 inFlight 互斥锁，成功后全量失效缓存并广播）。 */
export async function runManifestApply(): Promise<ManifestApplyResult> {
  if (inFlight) return { ok: false, error: 'IN_PROGRESS' }
  inFlight = 'manifest'
  try {
    const res = await applyManifestUpdate(broadcastProgress)
    if (res.ok) {
      invalidateGameDb()
      broadcastChanged('manifest')
    } else if (res.error) {
      recordError('manifest', res.error)
    }
    return res
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    recordError('manifest', msg)
    return { ok: false, error: msg }
  } finally {
    inFlight = null
  }
}

/** 注册数据同步 IPC。 */
export function registerDataSyncIpc(): void {
  ipcMain.handle(IPC.datasyncRun, (_e, domain: string): Promise<DataSyncRunResult> => runDomain(domain))
  ipcMain.handle(IPC.datasyncStatus, (): Record<string, DataSyncDomainStatus> => readMeta().domains)
  ipcMain.handle(IPC.datasyncCheckManifest, (): Promise<ManifestCheckResult> => checkManifestUpdate())
  ipcMain.handle(IPC.datasyncApplyManifest, (): Promise<ManifestApplyResult> => runManifestApply())
}
