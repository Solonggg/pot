/**
 * 补丁状态推导：未应用 / 已应用 / 游戏已更新 + 外来补丁检测 + 游戏运行检测。
 * 纯推导逻辑（foreign 检测、state 判定）与文件系统 IO 分离，便于单测。
 * author: wangjie
 */
import { existsSync, readdirSync } from 'fs'
import { join } from 'path'
import {
  backupRoot,
  bundles2Dir,
  currentIndexSha,
  isGameRunning,
  readBackupMeta,
  removeCustomBundle,
  resolveStorage,
  restoreBackup
} from './backup'
import type { BackupMeta, GameFilesStatus, PatchState } from './types'

/**
 * 外来补丁文件名前缀（本机实证）。
 * - 'Tiny.' 曾在列，但 Steam 官方 depot 自带 `Tiny.V*.bundle.bin`（游戏更新会重写），会误报官方文件；
 *   tiny-poe2smoother 实际自建包名为 `TinyPoe2Smoother`（对照参考源码 store.rs::remove_legacy_overlay_files），改用之。
 * - 'LibGGPK3'：A大词缀补丁（LibGGPK3 工具链）痕迹。
 */
const FOREIGN_PREFIXES = ['TinyPoe2Smoother', 'LibGGPK3']

/** 自建 bundle 默认名（与 types.ts PatchPlan / apply.ts 一致）。 */
const OWN_BUNDLE_NAME = 'Pot'

/**
 * 从 Bundles2 目录条目名判断是否存在外来补丁，返回命中的文件名。
 * 纯函数：入参为目录条目名列表。
 * 显式排除自家自建包（目录名 <own> 或扁平 <own>*.bundle.bin）：当前 'Pot' 天然不命中
 * FOREIGN_PREFIXES，此排除是防将来自建包改名撞前缀时误报的回归保护。
 */
export function detectForeignPatches(
  entryNames: string[],
  ownBundleName: string = OWN_BUNDLE_NAME
): string[] {
  return entryNames.filter((name) => {
    if (name === ownBundleName || name.startsWith(`${ownBundleName}.`)) return false
    return FOREIGN_PREFIXES.some((p) => name.startsWith(p))
  })
}

/**
 * 检测后再对已忽略文件名做差集，得到「仍需提示」的外来补丁文件（纯函数）。
 * 忽略语义按文件名记忆：用户确认忽略的痕迹不再提示；未来新出现（未忽略过）的痕迹仍会命中。
 */
export function activeForeignPatches(
  entryNames: string[],
  ownBundleName: string,
  ignored: string[]
): string[] {
  const ignoredSet = new Set(ignored)
  return detectForeignPatches(entryNames, ownBundleName).filter((n) => !ignoredSet.has(n))
}

/**
 * 规范化游戏路径用于备份匹配（Windows 语义）：反斜杠归一为正斜杠、去尾分隔符、统一小写。
 * 修复路径写法差异（大小写 / 斜杠方向 / 尾斜杠）导致找不到备份而恒判 game-updated 的误报。
 */
export function normalizeGamePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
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

/**
 * 构建期提取应使用的基线 index 文件路径判定（纯函数）。
 * - patched：现行 index 已指向补丁内容，必须从活跃备份的 _.index.bin 提原始字节 → 返回该绝对路径。
 * - game-updated：旧备份 index 已过期（与现行游戏版本不符），严禁使用 → null（现行 index 即新基线）。
 * - unpatched：无补丁，现行 index 就是基线 → null（不传 --index）。
 */
export function baselineIndexFileFor(state: PatchState, backupDir: string | null): string | null {
  if (state === 'patched' && backupDir) return join(backupDir, '_.index.bin')
  return null
}

/**
 * 还原到基线的安全执行：**只有 patched 态才允许写回备份 index**。
 * game-updated 态的旧备份 index 与现行数据 bundle 已不再配对（游戏更新重写了 bundle 布局），
 * 写回会产生偏移错乱的索引、游戏无法启动——此态下现行 index 就是新基线，只清自建 bundle。
 * unpatched / 无备份则 no-op。返回执行结果供调用方记录。
 */
export async function restoreToBaselineSafe(
  userDataDir: string,
  gamePath: string
): Promise<'restored' | 'cleaned' | 'noop'> {
  const active = findActiveBackup(userDataDir, gamePath)
  if (!active) return 'noop'
  const currentSha = await currentIndexSha(gamePath)
  const state = deriveState(active.meta, currentSha)
  if (state === 'patched') {
    await restoreBackup(active.dir)
    return 'restored'
  }
  removeCustomBundle(bundles2Dir(gamePath), active.meta.bundleName)
  return 'cleaned'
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
    if (!meta || normalizeGamePath(meta.gamePath) !== normalizeGamePath(gamePath)) continue
    if (!existsSync(`${dir}/_.index.bin`)) continue
    if (!best || meta.createdAt > best.meta.createdAt) best = { dir, meta }
  }
  return best
}

/**
 * 综合推导当前 gamefiles 状态。
 * ignoredForeign：用户已忽略的外来补丁文件名集合（差集后为空则 foreignPatch=false）。
 */
export async function getStatus(
  userDataDir: string,
  gamePath: string,
  ignoredForeign: string[] = []
): Promise<GameFilesStatus> {
  // sha 读取失败（如 sidecar 异常）降级为 ''：状态卡仍可渲染（hash 显示 —，state 按无基线推导），
  // 不让整个状态查询 reject——否则 UI 会停死在「正在读取补丁状态…」。
  let currentSha = ''
  try {
    currentSha = await currentIndexSha(gamePath)
  } catch (e) {
    console.error('[gamefiles] 读取当前 index sha 失败：', e)
  }
  const active = findActiveBackup(userDataDir, gamePath)
  const state = deriveState(active?.meta ?? null, currentSha)

  // ggpk 模式 foreignPatchFiles 恒为 []（目录条目检测对容器无意义）；loose 才读 Bundles2 目录条目。
  const st = resolveStorage(gamePath)
  const b2 = bundles2Dir(gamePath)
  const entryNames = st.kind === 'loose' && existsSync(b2) ? readdirSync(b2) : []
  // 排除自家自建包时以本次备份记录的 bundleName 为准（无备份时回退默认 'Pot'）。
  const ownBundleName = active?.meta.bundleName ?? OWN_BUNDLE_NAME
  const foreignPatchFiles = activeForeignPatches(entryNames, ownBundleName, ignoredForeign)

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
