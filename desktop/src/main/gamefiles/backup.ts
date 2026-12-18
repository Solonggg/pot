/**
 * 补丁前备份 / 还原 + 游戏运行检测。
 * 备份目录：userData/gamefiles-backup/<indexSha256 前16位>/
 *   ├─ _.index.bin   （应用前的原始 index 全量副本）
 *   └─ meta.json     （BackupMeta）
 * 还原 = 写回备份 index + 删除自建 bundle 文件/目录。
 * author: wangjie
 */
import { execFile } from 'child_process'
import { createHash } from 'crypto'
import {
  copyFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync
} from 'fs'
import { join } from 'path'
import { writeJsonAtomic } from '../lib/storage'
import { readIndex, restoreGgpk } from './sidecar'
import type { BackupMeta } from './types'

/** 计算文件 sha256（十六进制小写全量，同步版本保留兼容）。 */
export function sha256File(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

/** 异步流式 sha256 + 按 (path, size, mtimeMs) 记忆化，避免 110MB _.index.bin 反复阻塞主线程。 */
const shaCache = new Map<string, { size: number; mtimeMs: number; sha: string }>()

export async function sha256FileAsync(file: string): Promise<string> {
  const st = statSync(file)
  const hit = shaCache.get(file)
  if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) return hit.sha
  const sha = await new Promise<string>((resolve, reject) => {
    const hash = createHash('sha256')
    const stream = createReadStream(file)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('end', () => resolve(hash.digest('hex')))
    stream.on('error', reject)
  })
  shaCache.set(file, { size: st.size, mtimeMs: st.mtimeMs, sha })
  return sha
}

/**
 * 规范化游戏路径用于备份匹配（Windows 语义）：反斜杠归一为正斜杠、去尾分隔符、统一小写。
 * 修复路径写法差异（大小写 / 斜杠方向 / 尾斜杠）导致找不到备份而误判基线失配的问题。
 * 定义在本模块（status.ts re-export 保持既有导入不破）：backupDirFor 需要它，而 status 已依赖 backup。
 */
export function normalizeGamePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

/** 备份根目录。传入 userData 路径以便测试注入。 */
export function backupRoot(userDataDir: string): string {
  return join(userDataDir, 'gamefiles-backup')
}

/**
 * 由 index sha256 + 游戏路径推导备份子目录：`<sha 前16位>-<归一化路径 sha256 前8位>`。
 * 目录键必须带路径指纹：同机 Steam(loose) 与独立客户端(ggpk) 同版本时官方基线 index sha 完全相同，
 * 仅按 sha 命名会撞目录——后应用的一方误复用先应用方的 meta（gamePath 不符），导致
 * findActiveBackup 恒 miss、patched 戳静默丢失，制造「补丁在身、记录失联」污染态（2026-07-18 实测）。
 */
export function backupDirFor(userDataDir: string, indexSha256: string, gamePath: string): string {
  const pathHash = createHash('sha256')
    .update(normalizeGamePath(gamePath))
    .digest('hex')
    .slice(0, 8)
  return join(backupRoot(userDataDir), `${indexSha256.slice(0, 16)}-${pathHash}`)
}

/** 旧版目录键（仅 sha 前 16 位，无路径指纹）。仅作复用候选，新建一律走 backupDirFor。 */
function legacyBackupDirFor(userDataDir: string, indexSha256: string): string {
  return join(backupRoot(userDataDir), indexSha256.slice(0, 16))
}

/**
 * 找可复用的既有备份：依次查 [新键目录, 旧 sha-only 目录]，仅当 meta.json 与 _.index.bin
 * 均存在且 meta.gamePath 归一化后与当前 gamePath 一致才复用（防同 sha 跨安装误复用）。
 * 旧 sha-only 目录不删不迁移：findActiveBackup 按 meta 内容扫描，目录命名不影响兼容。
 */
function findReusableBackup(
  userDataDir: string,
  indexSha256: string,
  gamePath: string
): { dir: string; meta: BackupMeta } | null {
  const candidates = [
    backupDirFor(userDataDir, indexSha256, gamePath),
    legacyBackupDirFor(userDataDir, indexSha256)
  ]
  for (const dir of candidates) {
    if (!existsSync(join(dir, 'meta.json')) || !existsSync(join(dir, '_.index.bin'))) continue
    const meta = readBackupMeta(dir)
    if (!meta) continue
    if (normalizeGamePath(meta.gamePath) === normalizeGamePath(gamePath)) return { dir, meta }
  }
  return null
}

/** 游戏根 → Bundles2 目录。 */
export function bundles2Dir(gamePath: string): string {
  return join(gamePath, 'Bundles2')
}

/** 游戏根 → _.index.bin 路径（loose 布局）。 */
export function indexPath(gamePath: string): string {
  return join(bundles2Dir(gamePath), '_.index.bin')
}

/** 存储布局解析结果：sidecar 的 root 参数与布局种类。 */
export interface Storage {
  kind: 'loose' | 'ggpk'
  /** sidecar root：loose 为 Bundles2 目录；ggpk 为 Content.ggpk 绝对路径。 */
  root: string
}

/**
 * 解析游戏安装布局（对照 tiny detect_install_layout：Content.ggpk 优先）。
 * <gamePath>/Content.ggpk 存在 → ggpk；否则 → loose Bundles2 目录。
 */
export function resolveStorage(gamePath: string): Storage {
  const ggpk = join(gamePath, 'Content.ggpk')
  if (existsSync(ggpk)) return { kind: 'ggpk', root: ggpk }
  return { kind: 'loose', root: bundles2Dir(gamePath) }
}

/**
 * 取当前生效 index 的 sha256（全量十六进制小写）。
 * loose：直接哈希磁盘 _.index.bin（缺失返回 ''）；ggpk：经 sidecar index 命令从容器内取。
 */
export async function currentIndexSha(gamePath: string): Promise<string> {
  const st = resolveStorage(gamePath)
  if (st.kind === 'ggpk') {
    return (await readIndex(st.root)).sha256
  }
  const idx = indexPath(gamePath)
  return existsSync(idx) ? await sha256FileAsync(idx) : ''
}

/** 副索引文件与对应的自建 bundle 名（随主索引一同备份与还原）。 */
export const AUX_INDEX_SPECS: ReadonlyArray<{ indexName: string; bundleName: string }> = [
  { indexName: '_.index.high.bin', bundleName: 'PotHighQ' },
  { indexName: '_.index.low.bin', bundleName: 'PotLowQ' }
]

/** 确保 loose 布局下的副索引基线（如 _.index.high.bin）已备份进备份目录（幂等，不覆盖既有干净基线）。 */
function ensureAuxIndexBackups(backupDir: string, gamePath: string): void {
  const b2 = bundles2Dir(gamePath)
  for (const { indexName } of AUX_INDEX_SPECS) {
    const src = join(b2, indexName)
    const dst = join(backupDir, indexName)
    if (existsSync(src) && !existsSync(dst)) {
      copyFileSync(src, dst)
    }
  }
}

/**
 * 应用前备份：把当前基线 index 落到备份目录并写 meta.json。
 * 返回备份目录路径。若同 hash 备份已存在则复用（不覆盖，保持首个干净基线）。
 * loose：复制磁盘 _.index.bin；ggpk：经 sidecar index --out 把容器内基线 index 字节落盘（sha 命令返回）。
 */
export async function createBackup(
  userDataDir: string,
  gamePath: string,
  patchedPaths: string[],
  bundleName: string
): Promise<{ dir: string; meta: BackupMeta }> {
  const st = resolveStorage(gamePath)
  if (st.kind === 'ggpk') {
    // 先取基线 sha 定备份目录，再据是否已有「同 sha 且同 gamePath」备份决定复用或新建。
    const sha = (await readIndex(st.root)).sha256
    const reusable = findReusableBackup(userDataDir, sha, gamePath)
    if (reusable) return reusable
    const dir = backupDirFor(userDataDir, sha, gamePath)
    const metaFile = join(dir, 'meta.json')
    const indexBak = join(dir, '_.index.bin')
    mkdirSync(dir, { recursive: true })
    await readIndex(st.root, indexBak) // 把容器内基线 index 字节原子写到备份目录。
    const meta: BackupMeta = {
      createdAt: new Date().toISOString(),
      gamePath,
      indexSha256: sha,
      files: patchedPaths,
      bundleName,
      storage: 'ggpk'
    }
    writeJsonAtomic(metaFile, meta)
    return { dir, meta }
  }

  // loose：现行为。
  const idx = indexPath(gamePath)
  if (!existsSync(idx)) {
    throw new Error(`找不到 _.index.bin：${idx}`)
  }
  const sha = await sha256FileAsync(idx)
  // 已有「同 sha 且同 gamePath」基线备份则复用（不覆盖首个干净基线）；同 sha 异路径不复用。
  const reusable = findReusableBackup(userDataDir, sha, gamePath)
  if (reusable) {
    ensureAuxIndexBackups(reusable.dir, gamePath)
    return reusable
  }
  const dir = backupDirFor(userDataDir, sha, gamePath)
  const metaFile = join(dir, 'meta.json')
  const indexBak = join(dir, '_.index.bin')

  mkdirSync(dir, { recursive: true })
  copyFileSync(idx, indexBak)
  ensureAuxIndexBackups(dir, gamePath)
  const meta: BackupMeta = {
    createdAt: new Date().toISOString(),
    gamePath,
    indexSha256: sha,
    files: patchedPaths,
    bundleName,
    storage: 'loose'
  }
  writeJsonAtomic(metaFile, meta)
  return { dir, meta }
}

/**
 * 应用写回完成后回填“应用后” index sha256 到 meta.json，供游戏更新检测。
 * ggpkMeta 存在时（ggpk 模式）一并写入 meta（供还原）。返回更新后的 meta。
 */
export async function stampPatchedHash(
  backupDir: string,
  gamePath: string,
  ggpkMeta?: BackupMeta['ggpkMeta']
): Promise<BackupMeta> {
  const metaFile = join(backupDir, 'meta.json')
  const meta = readBackupMeta(backupDir)
  if (!meta) throw new Error(`备份 meta 缺失：${backupDir}`)
  meta.patchedIndexSha256 = await currentIndexSha(gamePath)
  meta.patchedAt = new Date().toISOString()
  if (ggpkMeta) meta.ggpkMeta = ggpkMeta
  writeJsonAtomic(metaFile, meta)
  return meta
}

/**
 * 清理同一游戏目录下的过期备份：只保留 keepDir（本次写回所依据的基线）。
 * 游戏更新后 index 换新，旧版本的备份再也对不上，每份约 110MB（只存 _.index.bin），不清理会逐版本累积。
 * 其他游戏目录的备份（如同机另一个客户端）一律不动，否则那边的补丁将无法还原。
 * @returns 删除的备份目录。
 */
export function pruneStaleBackups(userDataDir: string, gamePath: string, keepDir: string): string[] {
  const root = backupRoot(userDataDir)
  if (!existsSync(root)) return []
  const target = normalizeGamePath(gamePath)
  const keep = normalizeGamePath(keepDir)
  const removed: string[] = []
  for (const name of readdirSync(root)) {
    const dir = join(root, name)
    if (normalizeGamePath(dir) === keep) continue
    const meta = readBackupMeta(dir)
    if (!meta || normalizeGamePath(meta.gamePath) !== target) continue
    rmSync(dir, { recursive: true, force: true })
    removed.push(dir)
  }
  return removed
}

/** 读取备份目录的 meta（不存在返回 null）。 */
export function readBackupMeta(backupDir: string): BackupMeta | null {
  const metaFile = join(backupDir, 'meta.json')
  if (!existsSync(metaFile)) return null
  try {
    return JSON.parse(readFileSync(metaFile, 'utf8')) as BackupMeta
  } catch {
    return null
  }
}

/**
 * 还原：把游戏文件恢复到备份基线，并清除自建 bundle。备份 index / ggpkMeta 缺失时抛错（避免误删）。
 * loose：写回备份 _.index.bin + 删 `Pot/` 子目录；
 * ggpk：调 sidecar restore-ggpk（翻指针 + 截断），自建包随截断消失；仍清理可能残留的 loose Pot 目录（防混装残留）。
 */
export async function restoreBackup(backupDir: string): Promise<void> {
  const meta = readBackupMeta(backupDir)
  if (!meta) throw new Error(`备份 meta 缺失：${backupDir}`)

  if (meta.storage === 'ggpk') {
    if (!meta.ggpkMeta) throw new Error(`ggpk 备份缺 ggpkMeta，拒绝还原：${backupDir}`)
    const st = resolveStorage(meta.gamePath)
    await restoreGgpk(st.root, meta.ggpkMeta)
    // 自建包随截断消失（ggpk 模式为 no-op），仍清理可能残留的 loose Pot 目录。
    removeCustomBundle(bundles2Dir(meta.gamePath), meta.bundleName)
    return
  }

  // loose：现行为。
  const indexBak = join(backupDir, '_.index.bin')
  if (!existsSync(indexBak)) throw new Error(`备份 index 缺失：${indexBak}`)
  const b2 = bundles2Dir(meta.gamePath)
  // 先删自建 bundle，再写回 index：即便中途失败，写回 index 也能让游戏回到无补丁指向。
  removeCustomBundle(b2, meta.bundleName)
  copyFileSync(indexBak, indexPath(meta.gamePath))
  // 同步还原副索引（_.index.high.bin / _.index.low.bin）并清理对应自建 bundle
  for (const { indexName, bundleName } of AUX_INDEX_SPECS) {
    removeCustomBundle(b2, bundleName)
    const auxBak = join(backupDir, indexName)
    if (existsSync(auxBak)) {
      copyFileSync(auxBak, join(b2, indexName))
    }
  }
}

/** 删除自建 bundle：`<name>/` 子目录（loose sidecar 默认布局）。ggpk 模式无 loose 目录时即 no-op。 */
export function removeCustomBundle(bundles2DirPath: string, bundleName: string): void {
  const subDir = join(bundles2DirPath, bundleName)
  if (existsSync(subDir)) {
    rmSync(subDir, { recursive: true, force: true })
  }
  // 兜底：清理直接落在 Bundles2 根、以 bundleName 开头的自建 bundle 文件。
  // （当前 loose sidecar 用 `<name>/N` 子目录布局，此分支主要为将来变更留冗余保护。）
}

/** 检测 PathOfExile 游戏进程是否在运行（win32 tasklist）。 */
export function isGameRunning(): Promise<boolean> {
  if (process.platform !== 'win32') return Promise.resolve(false)
  return new Promise((resolve) => {
    execFile(
      'tasklist',
      ['/fi', 'imagename eq PathOfExile.exe', '/nh'],
      { windowsHide: true },
      (err, stdout) => {
        if (err || !stdout) return resolve(false)
        resolve(/PathOfExile\.exe/i.test(stdout))
      }
    )
  })
}
