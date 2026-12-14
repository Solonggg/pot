/**
 * game.db 只读打开工具（sql.js WASM 零构建）：供 gamedata / gamefiles / prices 三处复用，
 * 避免重复 initSqlJs + 文件定位代码。sql.js 一次性把整库读入内存，调用方查询完须 close() 释放。
 *
 * 工作副本（应用内数据同步 · 第一阶段）：运行时同步（datasync）把更新后的 game.db 落到
 * userData/game.db（工作副本），并在 userData/datasync-meta.json 记录「生成副本时打包库的指纹」。
 * openGameDb 优先读副本——仅当副本存在且记录指纹与当前打包库实测指纹一致时；否则读打包库，
 * 且当指纹不一致（App 更新换了打包库）时删除过期副本 + 清 meta.bundledFingerprint（domains 记录保留），
 * 副本随下次同步重建。sql-wasm.wasm 恒读桌面 resources/。
 * author: wangjie
 */
import { app } from 'electron'
import { join } from 'path'
import { existsSync, statSync, rmSync } from 'fs'
import { readFile } from 'fs/promises'
import initSqlJs from 'sql.js'
import type { SqlJsDatabase } from '@shared/gamedb/load'
import { readJson, writeJsonAtomic } from '../lib/storage'
import { sharedPath } from '../lib/paths'

/** 打开的 game.db 句柄（含 close 释放）。 */
export interface OpenedGameDb extends SqlJsDatabase {
  close(): void
}

/** 文件指纹（size + mtimeMs）：判定打包库是否随 App 更新换新。 */
export interface DbFingerprint {
  size: number
  mtimeMs: number
}

/** datasync 元数据（userData/datasync-meta.json）。 */
export interface DataSyncMeta {
  /** 生成工作副本时所依据的打包库指纹；缺失表示当前无有效副本。 */
  bundledFingerprint?: DbFingerprint
  /** 各同步域记录（上次同步时刻 / 上次错误）。 */
  domains: Record<string, { lastSyncAt: string; lastError?: string }>
}

/**
 * 打包库路径（shared/data/game.db）。打包后位于 Resources/shared/ 下的真实文件（不在 asar 内），
 * stat 拿到的 mtime 是真实文件时间，指纹守卫据此判定打包库是否换新。
 */
export function bundledDbPath(): string {
  return sharedPath('data', 'game.db')
}

/** userData 工作副本路径（运行时同步产物）。 */
export function workingDbPath(): string {
  return join(app.getPath('userData'), 'game.db')
}

/** datasync 元数据文件路径。 */
export function metaPath(): string {
  return join(app.getPath('userData'), 'datasync-meta.json')
}

/** 读 datasync 元数据（缺文件/损坏回退空 domains）。 */
export function readMeta(): DataSyncMeta {
  return readJson<DataSyncMeta>(metaPath(), { domains: {} })
}

/** 原子写 datasync 元数据。 */
export function writeMeta(meta: DataSyncMeta): void {
  writeJsonAtomic(metaPath(), meta)
}

/** 取文件指纹；文件不存在返回 null。 */
export function fingerprintOf(file: string): DbFingerprint | null {
  try {
    const s = statSync(file)
    return { size: s.size, mtimeMs: s.mtimeMs }
  } catch {
    return null
  }
}

/** 指纹相等判定（两者皆有且 size+mtimeMs 一致）。 */
export function fingerprintMatches(a: DbFingerprint | null | undefined, b: DbFingerprint | null | undefined): boolean {
  return !!a && !!b && a.size === b.size && a.mtimeMs === b.mtimeMs
}

/**
 * 纯判定：给定「副本是否存在」「meta 记录指纹」「当前打包库指纹」，决定读哪个库、是否需重置副本。
 * 抽出便于单测（无 I/O）。
 */
export function decideEffectiveDb(input: {
  workingExists: boolean
  recordedFingerprint: DbFingerprint | null | undefined
  currentBundledFingerprint: DbFingerprint | null
}): { use: 'working' | 'bundled'; resetWorking: boolean } {
  const { workingExists, recordedFingerprint, currentBundledFingerprint } = input
  if (workingExists && fingerprintMatches(recordedFingerprint, currentBundledFingerprint)) {
    return { use: 'working', resetWorking: false }
  }
  // 副本存在但指纹不符（App 更新）或无记录：读打包库，并标记需清理过期副本。
  return { use: 'bundled', resetWorking: workingExists }
}

/**
 * 解析当前生效的 game.db 路径（副本优先，指纹守卫）。副作用：指纹不符时删除过期副本 +
 * 清 meta.bundledFingerprint（保留 domains）。
 */
export function resolveEffectiveDbPath(): string {
  const working = workingDbPath()
  const bundled = bundledDbPath()
  const meta = readMeta()
  const decision = decideEffectiveDb({
    workingExists: existsSync(working),
    recordedFingerprint: meta.bundledFingerprint,
    currentBundledFingerprint: fingerprintOf(bundled)
  })
  if (decision.resetWorking) {
    try {
      rmSync(working, { force: true })
    } catch {
      /* 删除失败忽略：仍回退打包库 */
    }
    if (meta.bundledFingerprint) {
      delete meta.bundledFingerprint
      writeMeta(meta)
    }
  }
  return decision.use === 'working' ? working : bundled
}

/** sql.js 实例单例（wasm 只初始化一次，跨多次 openGameDb 复用；失败清缓存允许重试）。 */
let sqlPromise: Promise<{ Database: new (bytes: Uint8Array) => OpenedGameDb }> | null = null

function getSql(): Promise<{ Database: new (bytes: Uint8Array) => OpenedGameDb }> {
  if (!sqlPromise) {
    sqlPromise = readFile(join(app.getAppPath(), 'resources/sql-wasm.wasm'))
      .then((wasmBinary) => initSqlJs({ wasmBinary }) as unknown as { Database: new (bytes: Uint8Array) => OpenedGameDb })
      .catch((err) => {
        sqlPromise = null
        throw err
      })
  }
  return sqlPromise
}

/**
 * 打开当前生效的 game.db（工作副本优先，异步读盘，全量读入内存）。用完必须 db.close()。
 * 失败（缺文件/wasm 加载失败）由调用方 try/catch 处理并回退。
 */
export async function openGameDb(): Promise<OpenedGameDb> {
  const [SQL, dbBytes] = await Promise.all([getSql(), readFile(resolveEffectiveDbPath())])
  return new SQL.Database(dbBytes)
}

/**
 * 短生命周期只读共享句柄池：启动与切页的多个 IPC 并发/连续读库时共用同一份 WASM 实例
 * （避免 7-9 次重复读 21MB 盘 + 重复 WASM 分配），空闲 10s 或 datasync 换库时自动释放。
 * 每条句柄独立持有引用计数与 retired 标记，避免换库与在途 openGameDb 并发竞态导致的句柄泄漏或提前关闭。
 */
const SHARED_IDLE_MS = 10_000

interface SharedHandle {
  promise: Promise<OpenedGameDb>
  db: OpenedGameDb | null
  users: number
  retired: boolean
  closed: boolean
}

let currentHandle: SharedHandle | null = null
let sharedIdleTimer: ReturnType<typeof setTimeout> | null = null

function clearSharedIdleTimer(): void {
  if (sharedIdleTimer) {
    clearTimeout(sharedIdleTimer)
    sharedIdleTimer = null
  }
}

function closeHandleDb(h: SharedHandle): void {
  if (h.closed || !h.db) return
  h.closed = true
  const inst = h.db
  h.db = null
  try {
    inst.close()
  } catch {
    /* 忽略重复关闭 */
  }
}

function scheduleSharedIdleClose(h: SharedHandle): void {
  clearSharedIdleTimer()
  sharedIdleTimer = setTimeout(() => {
    sharedIdleTimer = null
    if (currentHandle === h && h.users === 0) {
      h.retired = true
      currentHandle = null
      closeHandleDb(h)
    }
  }, SHARED_IDLE_MS)
  sharedIdleTimer.unref?.()
}

/** 立即关闭/失效共享只读句柄（datasync 换库后调用，保证下次读到新库；在途查询结束后自行释放旧句柄）。 */
export function closeSharedGameDb(): void {
  clearSharedIdleTimer()
  const h = currentHandle
  if (!h) return
  h.retired = true
  currentHandle = null
  if (h.users === 0) closeHandleDb(h)
}

/** 借用共享只读 game.db 执行查询；无调用方后空闲自动关闭，换库时强制隔离并延迟安全关闭旧句柄。 */
export async function withGameDb<T>(fn: (db: OpenedGameDb) => T | Promise<T>): Promise<T> {
  clearSharedIdleTimer()
  let h = currentHandle
  if (!h || h.retired) {
    const created: SharedHandle = {
      promise: null as unknown as Promise<OpenedGameDb>,
      db: null,
      users: 0,
      retired: false,
      closed: false
    }
    created.promise = openGameDb()
      .then((db) => {
        created.db = db
        // 若在 openGameDb 完成前已 retired 且无活跃借用者，立即释放避免 25MB WASM 泄漏
        if (created.retired && created.users === 0) closeHandleDb(created)
        return db
      })
      .catch((err) => {
        created.retired = true
        if (currentHandle === created) currentHandle = null
        throw err
      })
    currentHandle = created
    h = created
  }
  // 在 await 之前先递增引用计数，确保换库并发时不会提前 close
  h.users++
  let db: OpenedGameDb
  try {
    db = await h.promise
  } catch (err) {
    h.users--
    throw err
  }
  try {
    return await fn(db)
  } finally {
    h.users--
    if (h.users === 0) {
      if (h.retired || currentHandle !== h) {
        closeHandleDb(h)
      } else {
        scheduleSharedIdleClose(h)
      }
    }
  }
}

/** sql.js Statement 的写侧最小接口（datasync db-writer 适配 node:sqlite DatabaseSync 用）。 */
export interface RawSqlJsStatement {
  bind(params: unknown[]): boolean
  step(): boolean
  getAsObject(): Record<string, unknown>
  reset(): void
  free(): boolean
}

/** sql.js Database 的写侧最小接口。 */
export interface RawSqlJsDatabase {
  exec(sql: string): unknown
  run(sql: string, params?: unknown[]): unknown
  prepare(sql: string): RawSqlJsStatement
  getRowsModified(): number
  export(): Uint8Array
  close(): void
}

/** 从字节打开一个可写 sql.js Database（复用 wasm 单例）；供运行时同步写库用。 */
export async function openWritableSqlJs(bytes: Uint8Array): Promise<RawSqlJsDatabase> {
  const SQL = await getSql()
  return new SQL.Database(bytes) as unknown as RawSqlJsDatabase
}
