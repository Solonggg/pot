/**
 * 补丁编排：把汉化三开关 + 特效开关集 + 定向技能列表合并为「一次写回」。
 *
 * 关键纪律（对照设计文档 §架构 / IPC）：
 *   - 汉化与特效的启用项合并为一个 PatchPlan，一次 sidecar.apply 写回；
 *   - 每次应用「先还原到基线，再应用全量 plan」，避免多次应用叠加漂移；
 *   - 应用前检查：游戏进程运行 → 结构化拒绝；无 gamePath → 引导设置；
 *   - 备份基线：首次应用备份原始 index（createBackup 复用首个干净基线），
 *     应用后 stampPatchedHash 串上 status.ts 的游戏更新检测；
 *   - 进度四阶段（extract/transform/pack/write）经注入的 onProgress 推送。
 *
 * 纯编排逻辑与真实 IO（sidecar / electron / 文件系统）经 ApplyDeps 注入解耦，
 * 便于单测覆盖「开关组合→plan 合并、先还原后应用顺序、进度序列、拒绝分支」。
 * author: wangjie
 */
import type { ApplyRequest, GamePatchResult, GamePatchStatus, ProgressEvent } from '@shared/gamefiles'
import type { PatchPlan, Replacement } from './types'
import type { L10nToggles } from '../l10n/plan'
import type { FxCategory } from '../fx/categories'

/** 进度回调（推送给 renderer）。 */
export type OnProgress = (ev: ProgressEvent) => void

/** 编排依赖（真实实现在 index.ts 注入；测试注入 mock）。 */
export interface ApplyDeps {
  /** userData 目录（备份 / 缓存根）。 */
  userDataDir: string
  /** 已配置的游戏路径（''=未配置）。 */
  gamePath: string
  /** 游戏进程是否在运行。 */
  isGameRunning(): Promise<boolean>
  /** 综合状态（未应用/已应用/游戏已更新 + 外来补丁 + 运行中 + 基线 hash + 备份时间）。 */
  getStatus(): Promise<GamePatchStatus>
  /** 若已有备份则还原到基线（写回备份 index + 删自建 bundle）。无备份则 no-op。 */
  restoreToBaseline(): void
  /** 生成汉化 plan（内部完成 extract→转换→写临时→组 plan）。 */
  buildL10nPlan(toggles: L10nToggles): Promise<PatchPlan>
  /** 生成特效 plan（内部完成 list→过滤→extract→变换→写临时→组 plan）。 */
  buildFxPlan(categories: FxCategory[], skillDirs: string[]): Promise<PatchPlan>
  /** 把合并后的 plan 写回游戏（sidecar.apply），返回成功替换数。 */
  writePlan(plan: PatchPlan): Promise<number>
  /** 首次应用时备份原始 index（复用首个干净基线）。plan 内路径与 bundle 名入 meta。 */
  createBackup(paths: string[], bundleName: string): void
  /** 应用完成后回填「应用后」index hash，供游戏更新检测。 */
  stampPatched(): void
  /** 持久化开关状态到 AppSettings。 */
  persistOptions(req: ApplyRequest): void
  /** 进度推送。 */
  onProgress: OnProgress
}

/** 合并两个 plan 的 replacements（同路径去重，后者覆盖前者——本流程无重叠，仅防御）。 */
export function mergePlans(a: PatchPlan, b: PatchPlan, bundleName = 'Pot'): PatchPlan {
  const byPath = new Map<string, Replacement>()
  for (const r of a.replacements) byPath.set(r.path, r)
  for (const r of b.replacements) byPath.set(r.path, r)
  return { replacements: [...byPath.values()], bundleName }
}

/** 汉化开关是否有任一启用。 */
function anyL10n(req: ApplyRequest): boolean {
  return req.l10n.simplified || req.l10n.tierGold || req.l10n.priceInject
}

/** 特效开关是否有任一启用。 */
function anyFx(req: ApplyRequest): boolean {
  return req.fx.categories.length > 0 || req.skillDirs.length > 0
}

/**
 * 应用补丁（汉化 + 特效一次写回）。
 * 顺序：校验 → 先还原基线 → 生成两侧 plan → 合并 → 写回 → 备份/戳基线 → 持久化开关。
 */
export async function applyPatches(req: ApplyRequest, deps: ApplyDeps): Promise<GamePatchResult> {
  // --- 应用前校验 ---
  if (!deps.gamePath) {
    return { ok: false, errorCode: 'no-game-path' }
  }
  if (await deps.isGameRunning()) {
    return { ok: false, errorCode: 'game-running' }
  }
  if (!anyL10n(req) && !anyFx(req)) {
    return { ok: false, errorCode: 'nothing-to-apply' }
  }

  try {
    // --- 先还原到基线：避免在旧补丁之上叠加导致 index 漂移 ---
    deps.restoreToBaseline()

    // --- 提取 + 转换（两侧 plan 内部各自完成 extract→变换→写临时） ---
    deps.onProgress({ stage: 'extract', done: 0, total: 1 })
    const l10nPlan = anyL10n(req)
      ? await deps.buildL10nPlan(req.l10n)
      : { replacements: [] as Replacement[] }
    deps.onProgress({ stage: 'transform', done: 0, total: 1 })
    const fxPlan = anyFx(req)
      ? await deps.buildFxPlan(req.fx.categories as FxCategory[], req.skillDirs)
      : { replacements: [] as Replacement[] }

    const merged = mergePlans(l10nPlan, fxPlan)
    if (merged.replacements.length === 0) {
      // 开关虽开但无实际改动（如全繁中已是简体 / 无命中文件）——按空处理，仍视为成功但不写回。
      deps.persistOptions(req)
      return { ok: true, replaced: 0 }
    }

    // --- 打包 + 写回 ---
    deps.onProgress({ stage: 'pack', done: 0, total: merged.replacements.length })
    // 备份必须在写回前完成（此刻 index 仍是基线）。
    deps.createBackup(merged.replacements.map((r) => r.path), merged.bundleName ?? 'Pot')
    deps.onProgress({ stage: 'write', done: 0, total: merged.replacements.length })
    const replaced = await deps.writePlan(merged)
    // 写回后回填「应用后」hash，供后续游戏更新检测。
    deps.stampPatched()
    deps.onProgress({ stage: 'write', done: merged.replacements.length, total: merged.replacements.length })

    deps.persistOptions(req)
    return { ok: true, replaced }
  } catch (e) {
    return { ok: false, errorCode: 'failed', errorMessage: e instanceof Error ? e.message : String(e) }
  }
}

/** 还原到官方原始文件。 */
export async function restorePatches(deps: ApplyDeps): Promise<GamePatchResult> {
  if (!deps.gamePath) {
    return { ok: false, errorCode: 'no-game-path' }
  }
  if (await deps.isGameRunning()) {
    return { ok: false, errorCode: 'game-running' }
  }
  try {
    deps.restoreToBaseline()
    return { ok: true }
  } catch (e) {
    return { ok: false, errorCode: 'failed', errorMessage: e instanceof Error ? e.message : String(e) }
  }
}
