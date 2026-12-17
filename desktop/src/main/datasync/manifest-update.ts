/**
 * PC 桌面端 GitHub Manifest 手动热更新：
 *   - 只读公开 GitHub 仓库（https://raw.githubusercontent.com/Solonggg/pot/main/）的
 *     shared/data/data-manifest.json、shared/data/game.db、shared/data/dat-schema.json 与
 *     shared/data/assets-manifest.json，无需任何自建后端或额外分发服务；
 *   - 严格校验：schemaVersion 兼容门控（≤ SUPPORTED_SCHEMA_VERSION）、SHA-256 逐字节校验、
 *     sql.js 打开验证 PRAGMA quick_check === 'ok' 与 user_version，全部通过后才原子替换 userData/game.db；
 *   - 差量图标同步：按 assets-manifest.json 的 16 位 sha256 仅下载本地缺失或哈希变化的新图标到 userData/fx-assets/
 *     （pot-icon:// 已原生优先读 userData/fx-assets/，新图标即时生效）。
 * author: wangjie
 */
import { app } from 'electron'
import { createHash } from 'crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import type { DataSyncProgress, ManifestApplyResult, ManifestCheckResult } from '@shared/ipc'
import {
  bundledDbPath,
  fingerprintMatches,
  fingerprintOf,
  openWritableSqlJs,
  readMeta,
  withGameDb,
  workingDbPath,
  writeMeta
} from '../gamedata/sqlite'
import { fetchWithTimeout } from '../lib/http'
import { invalidateDatSchemaCache } from '../l10n/dat-schema'
import { sharedPath } from '../lib/paths'

/** 当前客户端支持的最高 game.db PRAGMA user_version。 */
export const SUPPORTED_SCHEMA_VERSION = 8

const DEFAULT_RAW_BASE = 'https://raw.githubusercontent.com/Solonggg/pot/main'
const ALLOWED_ASSET_DIRS = new Set(['item-icons', 'unique-icons', 'skill-icons', 'class-icons', 'hover-art', 'passive-tree'])
const UA = 'Pot/0.1 (manifest-updater)'

export interface RemoteManifest {
  manifestVersion: number
  gameVersion: string
  dataRev: string
  schemaVersion: number
  db: { path: string; sha256: string; size: number }
  datSchema?: { path: string; sha256: string; size: number } | null
  assets?: { indexPath: string; sha256: string; size: number; count: number } | null
}

export interface AssetsIndex {
  version: number
  dataRev: string
  count: number
  files: Record<string, string>
}

export interface LocalDbVersion {
  gameVersion: string
  dataRev: string
  schemaVersion: number
}

function rawBase(): string {
  return (process.env.POT_MANIFEST_RAW_BASE || DEFAULT_RAW_BASE).replace(/\/+$/, '')
}

function sha256Hex(buf: Uint8Array): string {
  return createHash('sha256').update(buf).digest('hex')
}

function writeBytesAtomic(file: string, bytes: Uint8Array): void {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`
  writeFileSync(tmp, bytes)
  renameSync(tmp, file)
}

/** 比较 YYYYMMDD.N 格式的 dataRev：仅当 remote 严格大于 local 时视为有更新，防止远端旧清单覆盖新版随包库。 */
export function isNewerDataRev(remote: string, local: string): boolean {
  if (!remote) return false
  if (!local) return true
  if (remote === local) return false
  const parse = (s: string): number[] | null => {
    const parts = s.split('.')
    if (parts.length < 1 || parts.some((p) => !/^\d+$/.test(p))) return null
    return parts.map(Number)
  }
  const r = parse(remote)
  const l = parse(local)
  if (r && l) {
    const len = Math.max(r.length, l.length)
    for (let i = 0; i < len; i++) {
      const a = r[i] ?? 0
      const b = l[i] ?? 0
      if (a !== b) return a > b
    }
    return false
  }
  return remote > local
}

/** 校验资产相对路径安全（只允许白名单一级目录/文件名，拒绝路径穿越）。 */
export function isSafeAssetRelPath(rel: string): boolean {
  if (!rel || /[\\:\0]|\.\./.test(rel)) return false
  const parts = rel.split('/')
  return parts.length === 2 && ALLOWED_ASSET_DIRS.has(parts[0]) && parts[1].length > 0 && parts[1] !== '.' && parts[1] !== '..'
}

/** 纯函数：根据本地与远端 manifest 计算检查结果（供单测直接调用）。 */
export function evaluateManifestCheck(
  local: LocalDbVersion,
  remote: RemoteManifest,
  maxSchema = SUPPORTED_SCHEMA_VERSION
): ManifestCheckResult {
  const schemaCompatible = remote.schemaVersion >= 1 && remote.schemaVersion <= maxSchema
  const hasUpdate = isNewerDataRev(remote.dataRev, local.dataRev)
  return {
    ok: true,
    localGameVersion: local.gameVersion,
    localDataRev: local.dataRev,
    localSchemaVersion: local.schemaVersion,
    remoteGameVersion: remote.gameVersion,
    remoteDataRev: remote.dataRev,
    remoteSchemaVersion: remote.schemaVersion,
    hasUpdate,
    schemaCompatible,
    dbSize: remote.db.size
  }
}

/** 纯函数：比对远端与本地资产哈希表，只挑出新增或变更且路径合法的文件列表。 */
export function diffAssetHashes(
  remoteFiles: Record<string, string>,
  localFiles: Record<string, string>
): string[] {
  const missing: string[] = []
  for (const [rel, hash] of Object.entries(remoteFiles)) {
    if (!isSafeAssetRelPath(rel)) continue
    if (localFiles[rel] !== hash) missing.push(rel)
  }
  return missing
}

async function readLocalDbVersion(): Promise<LocalDbVersion> {
  return withGameDb((db) => {
    const uvRes = db.exec('PRAGMA user_version')
    const schemaVersion = Number(uvRes[0]?.values?.[0]?.[0] ?? 0)
    const metaRes = db.exec("SELECT key, value FROM meta WHERE key IN ('game_version','data_rev')")
    const map = new Map<string, string>()
    for (const row of metaRes[0]?.values ?? []) {
      map.set(String(row[0] ?? ''), String(row[1] ?? ''))
    }
    return {
      gameVersion: map.get('game_version') ?? '',
      dataRev: map.get('data_rev') ?? '',
      schemaVersion
    }
  })
}

async function fetchRemoteManifest(): Promise<RemoteManifest> {
  const url = `${rawBase()}/shared/data/data-manifest.json`
  const res = await fetchWithTimeout(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, cache: 'no-store' }, 20_000)
  if (!res.ok) throw new Error(`拉取 Manifest 失败：HTTP ${res.status}`)
  const data = (await res.json()) as Partial<RemoteManifest>
  if (
    data.manifestVersion !== 1 ||
    !data.dataRev ||
    !/^[0-9A-Za-z._-]{1,64}$/.test(data.dataRev) ||
    data.dataRev.includes('..') ||
    !data.db?.path ||
    !data.db?.sha256 ||
    typeof data.schemaVersion !== 'number'
  ) {
    throw new Error('远端 data-manifest.json 格式无效')
  }
  return data as RemoteManifest
}

/**
 * 读取本地已记录的资产哈希：仅当工作副本仍在生效（bundledFingerprint 与当前随包库一致）时才合并 userData/assets-manifest.json，
 * 避免 App 升级更新了随包图标后被旧的 userData 清单遮蔽。
 */
function readLocalAssetHashes(): Record<string, string> {
  const bundledFile = sharedPath('data', 'assets-manifest.json')
  const userFile = join(app.getPath('userData'), 'assets-manifest.json')
  const readOne = (file: string): Record<string, string> => {
    if (!existsSync(file)) return {}
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8')) as Partial<AssetsIndex>
      if (parsed.files && typeof parsed.files === 'object') return parsed.files
    } catch {
      /* 忽略损坏文件 */
    }
    return {}
  }
  const bundled = readOne(bundledFile)
  const meta = readMeta()
  const workingActive = existsSync(workingDbPath()) && fingerprintMatches(meta.bundledFingerprint, fingerprintOf(bundledDbPath()))
  return workingActive ? { ...bundled, ...readOne(userFile) } : bundled
}

/** 检查 GitHub 上是否有新版数据包。 */
export async function checkManifestUpdate(): Promise<ManifestCheckResult> {
  try {
    const [local, remote] = await Promise.all([readLocalDbVersion(), fetchRemoteManifest()])
    return evaluateManifestCheck(local, remote)
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/**
 * 手动拉取 GitHub 最新 game.db + 差量图标，完成 SHA-256 与 SQLite 完整性校验后原子切换。
 * 注意：调用方（datasync/index.ts）负责单飞锁、缓存失效与广播。
 */
export async function applyManifestUpdate(push: (ev: DataSyncProgress) => void): Promise<ManifestApplyResult> {
  push({ domain: 'manifest', phase: 'checking' })
  const remote = await fetchRemoteManifest()
  if (remote.schemaVersion < 1 || remote.schemaVersion > SUPPORTED_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `远端数据结构 v${remote.schemaVersion} 不在当前客户端支持范围（v1–v${SUPPORTED_SCHEMA_VERSION}），请先升级 Pot 客户端`
    }
  }

  // 1. 下载 game.db 并逐字节校验 SHA-256
  push({ domain: 'manifest', phase: 'downloading-db' })
  const dbUrl = `${rawBase()}/${remote.db.path.replace(/^\/+/, '')}`
  const dbRes = await fetchWithTimeout(dbUrl, { headers: { 'User-Agent': UA }, cache: 'no-store' }, 90_000)
  if (!dbRes.ok) throw new Error(`下载 game.db 失败：HTTP ${dbRes.status}`)
  const dbBytes = new Uint8Array(await dbRes.arrayBuffer())
  const actualSha = sha256Hex(dbBytes)
  if (actualSha !== remote.db.sha256) {
    throw new Error(`game.db SHA-256 校验失败（预期 ${remote.db.sha256.slice(0, 12)}，实际 ${actualSha.slice(0, 12)}）`)
  }

  // 2. 用 sql.js 打开校验 PRAGMA quick_check 与 user_version
  push({ domain: 'manifest', phase: 'verifying' })
  const rawDb = await openWritableSqlJs(dbBytes)
  try {
    const uv = rawDb.prepare('PRAGMA user_version')
    uv.step()
    const uvObj = uv.getAsObject()
    uv.free()
    const uvVal = Number(uvObj.user_version ?? Object.values(uvObj)[0] ?? 0)
    if (uvVal < 1 || uvVal > SUPPORTED_SCHEMA_VERSION || uvVal !== remote.schemaVersion) {
      throw new Error(`下载的 game.db 结构版本 v${uvVal} 与清单 v${remote.schemaVersion} 不匹配或不兼容`)
    }
    const qc = rawDb.prepare('PRAGMA quick_check')
    qc.step()
    const qcObj = qc.getAsObject()
    qc.free()
    const qcVal = String(qcObj.quick_check ?? Object.values(qcObj)[0] ?? '')
    if (qcVal !== 'ok') throw new Error(`game.db 完整性检查失败：${qcVal}`)
  } finally {
    try {
      rawDb.close()
    } catch {
      /* 忽略 */
    }
  }

  // 3. 可选同步 dat-schema.json（让大版本后客户端列偏移可免发版更新）
  if (remote.datSchema?.path && remote.datSchema?.sha256) {
    try {
      const dsRes = await fetchWithTimeout(`${rawBase()}/${remote.datSchema.path.replace(/^\/+/, '')}`, { headers: { 'User-Agent': UA }, cache: 'no-store' }, 20_000)
      if (dsRes.ok) {
        const dsBytes = new Uint8Array(await dsRes.arrayBuffer())
        if (sha256Hex(dsBytes) === remote.datSchema.sha256) {
          writeBytesAtomic(join(app.getPath('userData'), 'dat-schema.json'), dsBytes)
          invalidateDatSchemaCache()
        }
      }
    } catch {
      /* dat-schema 同步失败不阻塞主库更新 */
    }
  }

  // 4. 差量下载新增/变更图标到 userData/fx-assets/
  let assetsUpdated = 0
  if (remote.assets?.indexPath) {
    try {
      const idxRes = await fetchWithTimeout(`${rawBase()}/${remote.assets.indexPath.replace(/^\/+/, '')}`, { headers: { 'User-Agent': UA }, cache: 'no-store' }, 30_000)
      if (idxRes.ok) {
        const idxBuf = new Uint8Array(await idxRes.arrayBuffer())
        if (!remote.assets.sha256 || sha256Hex(idxBuf) === remote.assets.sha256) {
          const remoteIdx = JSON.parse(Buffer.from(idxBuf).toString('utf8')) as AssetsIndex
          const localHashes = readLocalAssetHashes()
          const userAssetsRoot = join(app.getPath('userData'), 'fx-assets')
          const toFetch = diffAssetHashes(remoteIdx.files ?? {}, localHashes)

          if (toFetch.length > 0) {
            const total = toFetch.length
            let done = 0
            let cursor = 0
            const CONCURRENCY = 6
            const nextHashes: Record<string, string> = { ...localHashes }
            const worker = async (): Promise<void> => {
              while (cursor < toFetch.length) {
                const rel = toFetch[cursor++]
                const expectedHash = remoteIdx.files[rel]
                try {
                  const encodedRel = rel.split('/').map(encodeURIComponent).join('/')
                  const r = await fetchWithTimeout(`${rawBase()}/shared/assets/${encodedRel}`, { headers: { 'User-Agent': UA }, cache: 'no-store' }, 20_000)
                  if (r.ok) {
                    const bytes = new Uint8Array(await r.arrayBuffer())
                    if (bytes.length > 0 && (!expectedHash || sha256Hex(bytes).startsWith(expectedHash))) {
                      writeBytesAtomic(join(userAssetsRoot, rel), bytes)
                      nextHashes[rel] = expectedHash
                      assetsUpdated++
                    }
                  }
                } catch {
                  /* 单图标失败不中断整体更新 */
                }
                done++
                push({ domain: 'manifest', phase: 'assets', done, total })
              }
            }
            await Promise.all(Array.from({ length: Math.min(CONCURRENCY, toFetch.length) }, () => worker()))
            writeBytesAtomic(
              join(app.getPath('userData'), 'assets-manifest.json'),
              Buffer.from(JSON.stringify({ version: 1, dataRev: remote.dataRev, count: Object.keys(nextHashes).length, files: nextHashes }))
            )
          }
        }
      }
    } catch {
      /* 差量图标拉取异常不阻断主库落盘 */
    }
  }

  // 5. 原子落盘 userData/game.db 并写回指纹与同步记录
  push({ domain: 'manifest', phase: 'writing' })
  writeBytesAtomic(workingDbPath(), dbBytes)
  const meta = readMeta()
  const fp = fingerprintOf(bundledDbPath())
  if (fp) meta.bundledFingerprint = fp
  meta.domains.manifest = { lastSyncAt: new Date().toISOString() }
  writeMeta(meta)

  return { ok: true, dataRev: remote.dataRev, gameVersion: remote.gameVersion, assetsUpdated }
}
