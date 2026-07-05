/**
 * 补丁状态推导：未应用 / 已应用 / 游戏已更新 + 外来补丁检测 + 游戏运行检测。
 * 纯推导逻辑（foreign 检测、state 判定）与文件系统 IO 分离，便于单测。
 * author: wangjie
 */
import { existsSync, readdirSync } from 'fs'
import {
  backupRoot,
  bundles2Dir,
  indexPath,
  isGameRunning,
  readBackupMeta,
  sha256File
} from './backup'
import type { BackupMeta, GameFilesStatus, PatchState } from './types'

/** 外来补丁文件名前缀（本机实证：tiny-poe2smoother 与 LibGGPK3 词缀补丁）。 */
const FOREIGN_PREFIXES = ['Tiny.', 'Tiny.V', 'LibGGPK3']

/**
 * 从 Bundles2 目录条目名判断是否存在外来补丁，返回命中的文件名。
 * 纯函数：入参为目录条目名列表。
 */
export function detectForeignPatches(entryNames: string[]): string[] {
  return entryNames.filter((name) =>
    FOREIGN_PREFIXES.some((p) => name.startsWith(p))
  )
}

/**
 * 状态判定（纯函数）。
 * - 无 meta → unpatched
 * - meta 有 patchedIndexSha256 且与当前 index hash 一致 → patched
 * - 否则（当前 index 与“应用后”基线不符，或缺基线）→ game-updated
 */
export function deriveState(
  meta: BackupMeta | null,
  currentIndexSha256: string
): PatchState {
  if (!meta) return 'unpatched'
  if (meta.patchedIndexSha256 && meta.patchedIndexSha256 === currentIndexSha256) {
    return 'patched'
  }
  return 'game-updated'
}

/** 在备份根下找与当前游戏路径匹配、且 index 备份存在的最新备份目录。 */
export function findActiveBackup(
  userDataDir: string,
  gamePath: string
): { dir: string; meta: BackupMeta } | null {
  const root = backupRoot(userDataDir)
  if (!existsSync(root)) return null
  let best: { dir: string; meta: BackupMeta } | null = null
  for (const name of readdirSync(root)) {
    const dir = `${root}/${name}`
    const meta = readBackupMeta(dir)
    if (!meta || meta.gamePath !== gamePath) continue
    if (!existsSync(`${dir}/_.index.bin`)) continue
    if (!best || meta.createdAt > best.meta.createdAt) best = { dir, meta }
  }
  return best
}

/** 综合推导当前 gamefiles 状态。 */
export async function getStatus(
  userDataDir: string,
  gamePath: string
): Promise<GameFilesStatus> {
  const b2 = bundles2Dir(gamePath)
  const entryNames = existsSync(b2) ? readdirSync(b2) : []
  const foreignPatchFiles = detectForeignPatches(entryNames)

  const idx = indexPath(gamePath)
  const currentSha = existsSync(idx) ? sha256File(idx) : ''
  const active = findActiveBackup(userDataDir, gamePath)
  const state = deriveState(active?.meta ?? null, currentSha)
  const gameRunning = await isGameRunning()

  return {
    state,
    foreignPatch: foreignPatchFiles.length > 0,
    foreignPatchFiles,
    gameRunning,
    indexHashShort: currentSha.slice(0, 16),
    backupDir: active?.dir,
    backup: active?.meta
  }
}
