/**
 * 补丁编排：把「本页提交开关 + 另一页上次已应用开关」组合为「一次全量写回」。
 *
 * 关键纪律（对照设计文档 §架构 / IPC）：
 *   - 语义拆分：一页点「应用」只提交本页开关（domain），另一页沿用「上次实际应用」记录
 *     （getAppliedOptions），组合后仍合并为一个 PatchPlan、一次 sidecar.apply 写回；
 *   - 每次应用「先还原到基线，再应用全量 plan」，避免多次应用叠加漂移；
 *   - 应用前检查：游戏进程运行 → 结构化拒绝；无 gamePath → 引导设置；
 *     组合后两侧全空 → nothing-to-apply；
 *   - 备份基线：首次应用备份原始 index（createBackup 复用首个干净基线），
 *     应用后 stampPatchedHash 串上 status.ts 的游戏更新检测；
 *   - 进度四阶段（extract/transform/pack/write）经注入的 onProgress 推送；
 *   - 成功应用后把「组合后的两侧有效开关」写入 applied*（persistApplied）；
 *     还原成功后清空 applied*（clearApplied）。
 *
 * 纯编排逻辑与真实 IO（sidecar / electron / 文件系统）经 ApplyDeps 注入解耦，
 * 便于单测覆盖「域组合→plan 合并、先还原后应用顺序、进度序列、拒绝分支」。
 * author: wangjie
 */
import type { ApplyRequest, GamePatchResult, GamePatchStatus, ProgressEvent } from '@shared/gamefiles'
import type { PatchPlan, Replacement } from './types'
import type { L10nToggles } from '../l10n/plan'
import type { FxCategory } from '../fx/categories'

/** 组合后的两侧有效开关（本页提交值 + 另一页上次已应用值）。 */
export interface EffectiveOptions {
  l10n: L10nToggles
  fx: FxCategory[]
  skillDirs: string[]
}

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
  /** 读取「上次实际应用」的两侧开关（从 applied* 读，缺省全关 / 空）。 */
  getAppliedOptions(): EffectiveOptions
  /** 把组合后的两侧有效开关写入 applied*（记录「上次实际应用」状态）。 */
  persistApplied(effective: EffectiveOptions): void
  /** 还原成功后清空 applied*（回到「未应用任何补丁」记录）。 */
  clearApplied(): void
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
function anyL10n(l10n: L10nToggles): boolean {
  return l10n.simplified || l10n.tierGold || l10n.priceInject
}

/** 特效开关是否有任一启用（含定向技能）。 */
function anyFx(fx: FxCategory[], skillDirs: string[]): boolean {
  return fx.length > 0 || skillDirs.length > 0
}

/** 汉化全关默认值（domain==='l10n' 但未带 l10n 时的兜底）。 */
const L10N_ALL_OFF: L10nToggles = { simplified: false, tierGold: false, priceInject: false }

/**
 * 组合两侧有效开关：请求 domain 侧取请求值，另一侧取「上次已应用」记录。
 * 汉化侧仅由 l10n 域决定；特效大类与定向技能同属 fx 域，一并从请求或 applied 取。
 */
function resolveEffective(req: ApplyRequest, applied: EffectiveOptions): EffectiveOptions {
  if (req.domain === 'l10n') {
    return {
      l10n: req.l10n ?? L10N_ALL_OFF,
      fx: applied.fx,
      skillDirs: applied.skillDirs
    }
  }
  return {
    l10n: applied.l10n,
    fx: (req.fx?.categories ?? []) as FxCategory[],
    skillDirs: req.skillDirs ?? []
  }
}

/**
 * 应用补丁（按域提交，物理上一次全量写回）。
 * 顺序：校验 → 组合两侧有效开关 → 先还原基线 → 生成两侧 plan → 合并 → 写回 → 备份/戳基线 → 记录 applied*。
 */
export async function applyPatches(req: ApplyRequest, deps: ApplyDeps): Promise<GamePatchResult> {
  // --- 应用前校验 ---
  if (!deps.gamePath) {
    return { ok: false, errorCode: 'no-game-path' }
  }
  if (await deps.isGameRunning()) {
    return { ok: false, errorCode: 'game-running' }
  }

  // --- 组合有效开关：本页取请求值，另一页沿用上次已应用状态 ---
  const eff = resolveEffective(req, deps.getAppliedOptions())
  if (!anyL10n(eff.l10n) && !anyFx(eff.fx, eff.skillDirs)) {
    return { ok: false, errorCode: 'nothing-to-apply' }
  }

  try {
    // --- 先还原到基线：避免在旧补丁之上叠加导致 index 漂移 ---
    deps.restoreToBaseline()

    // --- 提取 + 转换（两侧 plan 内部各自完成 extract→变换→写临时） ---
    deps.onProgress({ stage: 'extract', done: 0, total: 1 })
    const l10nPlan = anyL10n(eff.l10n)
      ? await deps.buildL10nPlan(eff.l10n)
      : { replacements: [] as Replacement[] }
    deps.onProgress({ stage: 'transform', done: 0, total: 1 })
    const fxPlan = anyFx(eff.fx, eff.skillDirs)
      ? await deps.buildFxPlan(eff.fx, eff.skillDirs)
      : { replacements: [] as Replacement[] }

    const merged = mergePlans(l10nPlan, fxPlan)
    if (merged.replacements.length === 0) {
      // 开关虽开但无实际改动（如全繁中已是简体 / 无命中文件）——按空处理，仍视为成功但不写回。
      deps.persistApplied(eff)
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

    deps.persistApplied(eff)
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
    // 还原撤销两页全部补丁，applied* 记录随之作废。
    deps.clearApplied()
    return { ok: true }
  } catch (e) {
    return { ok: false, errorCode: 'failed', errorMessage: e instanceof Error ? e.message : String(e) }
  }
}
