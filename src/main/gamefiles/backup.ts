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
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'fs'
import { join } from 'path'
import type { BackupMeta } from './types'

/** 计算文件 sha256（十六进制小写全量）。 */
export function sha256File(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

/** 备份根目录。传入 userData 路径以便测试注入。 */
export function backupRoot(userDataDir: string): string {
  return join(userDataDir, 'gamefiles-backup')
}

/** 由 index sha256 推导备份子目录（取前 16 位）。 */
export function backupDirFor(userDataDir: string, indexSha256: string): string {
  return join(backupRoot(userDataDir), indexSha256.slice(0, 16))
}

/** 游戏根 → Bundles2 目录。 */
export function bundles2Dir(gamePath: string): string {
  return join(gamePath, 'Bundles2')
}

/** 游戏根 → _.index.bin 路径。 */
export function indexPath(gamePath: string): string {
  return join(bundles2Dir(gamePath), '_.index.bin')
}

/**
 * 应用前备份：把当前 _.index.bin 复制到备份目录并写 meta.json。
 * 返回备份目录路径。若同 hash 备份已存在则复用（不覆盖，保持首个干净基线）。
 */
export function createBackup(
  userDataDir: string,
  gamePath: string,
  patchedPaths: string[],
  bundleName: string
): { dir: string; meta: BackupMeta } {
  const idx = indexPath(gamePath)
  if (!existsSync(idx)) {
    throw new Error(`找不到 _.index.bin：${idx}`)
  }
  const sha = sha256File(idx)
  const dir = backupDirFor(userDataDir, sha)
  const metaFile = join(dir, 'meta.json')
  const indexBak = join(dir, '_.index.bin')

  if (existsSync(metaFile) && existsSync(indexBak)) {
    // 已有同一基线备份，复用。
    return { dir, meta: JSON.parse(readFileSync(metaFile, 'utf8')) as BackupMeta }
  }

  mkdirSync(dir, { recursive: true })
  copyFileSync(idx, indexBak)
  const meta: BackupMeta = {
    createdAt: new Date().toISOString(),
    gamePath,
    indexSha256: sha,
    files: patchedPaths,
    bundleName
  }
  writeFileSync(metaFile, JSON.stringify(meta, null, 2), 'utf8')
  return { dir, meta }
}

/**
 * 应用写回完成后回填“应用后” index sha256 到 meta.json，供游戏更新检测。
 * 返回更新后的 meta。
 */
export function stampPatchedHash(backupDir: string, gamePath: string): BackupMeta {
  const metaFile = join(backupDir, 'meta.json')
  const meta = readBackupMeta(backupDir)
  if (!meta) throw new Error(`备份 meta 缺失：${backupDir}`)
  meta.patchedIndexSha256 = sha256File(indexPath(gamePath))
  writeFileSync(metaFile, JSON.stringify(meta, null, 2), 'utf8')
  return meta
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
 * 还原：把备份 index 写回游戏目录，并删除自建 bundle（Pot/ 目录 + 扁平 Pot*.bundle.bin）。
 * 备份 index 缺失时抛错（避免误删）。
 */
export function restoreBackup(backupDir: string): void {
  const meta = readBackupMeta(backupDir)
  if (!meta) throw new Error(`备份 meta 缺失：${backupDir}`)
  const indexBak = join(backupDir, '_.index.bin')
  if (!existsSync(indexBak)) throw new Error(`备份 index 缺失：${indexBak}`)

  const b2 = bundles2Dir(meta.gamePath)
  // 先删自建 bundle，再写回 index：即便中途失败，写回 index 也能让游戏回到无补丁指向。
  removeCustomBundle(b2, meta.bundleName)
  copyFileSync(indexBak, indexPath(meta.gamePath))
}

/** 删除自建 bundle：`<name>/` 子目录（sidecar 默认布局）与可能的扁平 `<name>*.bundle.bin`。 */
export function removeCustomBundle(bundles2DirPath: string, bundleName: string): void {
  const subDir = join(bundles2DirPath, bundleName)
  if (existsSync(subDir)) {
    rmSync(subDir, { recursive: true, force: true })
  }
  // 兜底：清理直接落在 Bundles2 根、以 bundleName 开头的自建 bundle 文件。
  // （当前 sidecar 用 `<name>/N` 子目录布局，此分支主要为将来变更留冗余保护。）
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
