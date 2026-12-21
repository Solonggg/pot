/**
 * 补丁编排：把「本页提交开关 + 另一页上次已应用开关」组合为「一次全量写回」。
 *
 * 关键纪律（对照设计文档 §架构 / IPC）：
 *   - 语义拆分：一页点「应用」只提交本页开关（domain），另一页沿用「上次实际应用」记录
 *     （getAppliedOptions），组合后仍合并为一个 PatchPlan、一次 sidecar.apply 写回；
 *   - **先构建两侧 plan（零接触游戏文件），就绪后才在秒级短窗口内还原+写回**：
 *     消除旧顺序（先还原→再耗时构建）留下的「已还原、未写回」裸奔窗口——特效 plan 构建
 *     数万文件耗时若被用户中途退出，游戏文件将停在裸基线态（汉化被动撤销）。新顺序下
 *     构建期任何失败/中断，游戏文件从未被动过；只有写回短窗口（秒级）失败才可能留在基线态。
 *   - 构建期用「基线 index」提取原始内容：已 patched 态现行 index 指向补丁内容，
 *     经 getBaselineIndexFile() 取活跃备份的 _.index.bin 提原始字节，避免二次变换；
 *   - 应用前检查：游戏进程运行 → 结构化拒绝；无 gamePath → 引导设置；
 *     组合后两侧全空 → nothing-to-apply；
 *   - 写回短窗口：restoreToBaseline() → createBackup（此刻 index 为基线）→ writePlan → stampPatched；
 *   - 进度四阶段（extract/transform/pack/write）经注入的 onProgress 推送，
 *     transform 期间由 fx onProgress 增量推 {stage:'transform', done, total}；
 *   - 成功应用后把「组合后的两侧有效开关」写入 applied*（persistApplied）；
 *   - 还原按域进行（restorePatches domain）：只撤本域，另一页已应用补丁重建写回、互不影响；
 *     整体还原（缺省域）或剩余域全空时才回官方原始并清空 applied*（clearApplied）。
 *
 * 纯编排逻辑与真实 IO（sidecar / electron / 文件系统）经 ApplyDeps 注入解耦，
 * 便于单测覆盖「域组合→plan 合并、先还原后应用顺序、进度序列、拒绝分支」。
 * author: wangjie
 */
import type { ApplyRequest, FxDim, GamePatchResult, GamePatchStatus, ProgressEvent, RestoreDomain } from '@shared/gamefiles'
import type { AtlasMarksConfig } from '@shared/atlas-marks'
import type { PatchPlan, Replacement } from './types'
import type { L10nToggles } from '../l10n/plan'
import type { FxCategory } from '../fx/categories'

/** 组合后的各域有效开关（本页提交值 + 其余页上次已应用值）。 */
export interface EffectiveOptions {
  l10n: L10nToggles
  /** 异界标记配置；null = 未启用。 */
  atlas: AtlasMarksConfig | null
  fx: FxCategory[]
  skillDirs: string[]
  /** 每技能自定义屏蔽维度（key 与 skillDirs 同形）；缺条目走 DEFAULT_FX_DIMS。 */
  skillDims: Record<string, FxDim[]>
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
  /**
   * 应用/还原前自愈：修复「自补丁物理存在于 Content.ggpk 容器内，但 userData 备份记录失联」
   * 的假基线事故——此时现行 index 已是补丁态却无备份可溯，若直接续做会把污染态当基线并撞名失败。
   * 检测到该情形则翻回容器指针 + 截断补丁尾部（回到官方原始），并清掉指向污染 index 的假备份；
   * 无补丁 / 非 ggpk 布局 / 校验不通过则 no-op。抛错不吞：由调用方 catch 转 failed+errorMessage。
   */
  healSelfPatch(): Promise<void>
  /** 综合状态（未应用/已应用 + 运行中 + 备份时间）。 */
  getStatus(): Promise<GamePatchStatus>
  /** 若已有备份则还原到基线（写回备份 index + 删自建 bundle）。无备份则 no-op。 */
  restoreToBaseline(): Promise<void>
  /**
   * 构建期提取应使用的基线 index 文件路径（须在 restoreToBaseline 前调用）：
   * - 已 patched：返回活跃备份的 _.index.bin 绝对路径（现行 index 已是补丁态，须从此提原始字节）；
   * - 未应用 / 无备份 / 备份失配：返回 null（现行 index 即基线，不传 --index）。
   * async：ggpk 模式判定当前 index sha 需经 sidecar，故整体异步。
   */
  getBaselineIndexFile(): Promise<string | null>
  /** 生成汉化 plan（内部完成 extract→转换→写临时→组 plan）。indexFile 透传提取基线。 */
  buildL10nPlan(toggles: L10nToggles, indexFile: string | null): Promise<PatchPlan>
  /** 生成特效 plan（内部完成 list→过滤→extract→变换→写临时→组 plan）。indexFile 透传提取基线。 */
  buildFxPlan(
    categories: FxCategory[],
    skillDirs: string[],
    skillDims: Record<string, FxDim[]>,
    indexFile: string | null
  ): Promise<PatchPlan>
  /**
   * 生成补丁工具（qol：小地图/异界去雾、视距）plan。qol 属 l10n 域（toggles 即 eff.l10n，内含 qol 字段）。
   * overlay 传入已合并的 l10n+fx plan：qol 相机清场 / character.ot 以 overlay 中同路径 .ot/.otc 的变换产物
   * 为输入复合，配合调用方把 qol 放合并最后一位（qol 覆盖），避免 mergePlans 同路径互相丢弃。
   */
  buildQolPlan(toggles: L10nToggles, indexFile: string | null, overlay: PatchPlan): Promise<PatchPlan>
  /** 异界标记是否有需要写入的改动（依赖 game.db 词缀池）。 */
  anyAtlas(config: AtlasMarksConfig | null): Promise<boolean>
  /** 生成异界标记 plan（改描述文件、endgamemaps、探险原生贴图与光柱）；warnings 为非致命提示。 */
  buildAtlasPlan(
    config: AtlasMarksConfig,
    indexFile: string | null,
    overlay?: PatchPlan
  ): Promise<{ plan: PatchPlan; warnings: string[] }>
  /** 把合并后的 plan 写回游戏（sidecar.apply），返回成功替换数。 */
  writePlan(plan: PatchPlan): Promise<number>
  /** 首次应用时备份原始 index（复用首个干净基线）。plan 内路径与 bundle 名入 meta。 */
  createBackup(paths: string[], bundleName: string): Promise<void>
  /** 应用完成后回填「应用后」index hash（ggpk 模式一并归档 ggpkMeta），供自补丁识别。 */
  stampPatched(): Promise<void>
  /** 读取「上次实际应用」的两侧开关（从 applied* 读，缺省全关 / 空）。 */
  getAppliedOptions(): EffectiveOptions
  /** 把组合后的两侧有效开关写入 applied*（记录「上次实际应用」状态）。 */
  persistApplied(effective: EffectiveOptions): void
  /** 还原成功后清空 applied*（回到「未应用任何补丁」记录）。 */
  clearApplied(): void
  /** 进度推送。 */
  onProgress: OnProgress
  /** 本次编排的临时工作目录（提取源 + 转换产物；由调用方在操作结束后清理）。 */
  workDir?: string
}

/** 合并两个 plan 的替换、新增与副索引补丁（同路径后者覆盖；新增与替换同路径视为新增）。 */
export function mergePlans(a: PatchPlan, b: PatchPlan, bundleName = 'Pot'): PatchPlan {
  const byPath = new Map<string, Replacement>()
  for (const r of a.replacements) byPath.set(r.path, r)
  for (const r of b.replacements) byPath.set(r.path, r)
  const additions = new Map<string, Replacement>()
  for (const r of a.additions ?? []) additions.set(r.path, r)
  for (const r of b.additions ?? []) additions.set(r.path, r)
  for (const path of additions.keys()) byPath.delete(path)

  const auxByIndex = new Map<string, { bundleName: string; rep: Map<string, Replacement>; add: Map<string, Replacement> }>()
  for (const src of [a.auxIndexes, b.auxIndexes]) {
    for (const aux of src ?? []) {
      let bucket = auxByIndex.get(aux.indexName)
      if (!bucket) {
        bucket = { bundleName: aux.bundleName, rep: new Map(), add: new Map() }
        auxByIndex.set(aux.indexName, bucket)
      }
      for (const r of aux.replacements) bucket.rep.set(r.path, r)
      for (const r of aux.additions ?? []) bucket.add.set(r.path, r)
    }
  }
  const auxIndexes =
    auxByIndex.size > 0
      ? [...auxByIndex.entries()].map(([indexName, bucket]) => {
          for (const p of bucket.add.keys()) bucket.rep.delete(p)
          return {
            indexName,
            bundleName: bucket.bundleName,
            replacements: [...bucket.rep.values()],
            additions: bucket.add.size > 0 ? [...bucket.add.values()] : undefined
          }
        })
      : undefined

  return {
    replacements: [...byPath.values()],
    additions: [...additions.values()],
    bundleName,
    ...(auxIndexes ? { auxIndexes } : {})
  }
}

function planEntries(plan: PatchPlan): Replacement[] {
  const auxEntries = (plan.auxIndexes ?? []).flatMap((a) => [...a.replacements, ...(a.additions ?? [])])
  return [...plan.replacements, ...(plan.additions ?? []), ...auxEntries]
}

/** 物价注入是否启用（不含 qol 补丁）。 */
function anyL10n(l10n: L10nToggles): boolean {
  return l10n.priceInject
}

/** qol 补丁（补丁工具页：小地图 / 异界去雾、视距、世界地图永久奖励、客户端字体替换）是否有任一启用。 */
function anyQol(l10n: L10nToggles): boolean {
  const fontOn =
    l10n.fontReplace?.preset === 'semibold' ||
    (l10n.fontReplace?.preset === 'custom' && !!l10n.fontReplace.customPath?.trim())
  return (
    !!l10n.minimapReveal ||
    !!l10n.atlasReveal ||
    (l10n.viewDistance != null && l10n.viewDistance !== 1) ||
    !!l10n.cxTabIcons ||
    !!l10n.campaignRewards ||
    !!l10n.minimapIconsBoost ||
    fontOn
  )
}

/** l10n 域（汉化文本 + qol 补丁，同随 domain='l10n' 提交）是否有任一启用。 */
function anyL10nDomain(l10n: L10nToggles): boolean {
  return anyL10n(l10n) || anyQol(l10n)
}

/** 各域是否有任一需要写入的改动。 */
async function anyDomain(eff: EffectiveOptions, deps: ApplyDeps): Promise<boolean> {
  return anyL10nDomain(eff.l10n) || anyFx(eff.fx, eff.skillDirs) || (await deps.anyAtlas(eff.atlas))
}

/** 特效开关是否有任一启用（含定向技能）。 */
function anyFx(fx: FxCategory[], skillDirs: string[]): boolean {
  return fx.length > 0 || skillDirs.length > 0
}

/** 补丁工具页全关默认值（domain==='l10n' 但未带 l10n 时的兜底）。 */
const L10N_ALL_OFF: L10nToggles = {
  priceInject: false,
  minimapReveal: false,
  atlasReveal: false,
  viewDistance: 1,
  cxTabIcons: false,
  campaignRewards: false,
  minimapIconsBoost: false,
  fontReplace: { preset: 'default' }
}

/**
 * 组合各域有效开关：
 * - 'all' → 全局一键应用：补丁工具、异界标记与定向技能均取请求值，历史特效大类缺省沿用 applied；
 * - 'l10n' → 补丁工具页取请求值；
 * - 'fx' → 特效大类取请求值（不动技能屏蔽）；
 * - 'fxSkills' → 定向技能取请求值（不动大类）；
 * - 'atlas' → 异界标记取请求值。
 */
function resolveEffective(req: ApplyRequest, applied: EffectiveOptions): EffectiveOptions {
  switch (req.domain) {
    case 'all':
      return {
        l10n: req.l10n ?? L10N_ALL_OFF,
        atlas: req.atlas ?? null,
        fx: req.fx ? (req.fx.categories as FxCategory[]) : applied.fx,
        skillDirs: req.skillDirs ?? [],
        skillDims: req.skillDims ?? {}
      }
    case 'l10n':
      return { ...applied, l10n: req.l10n ?? L10N_ALL_OFF }
    case 'fx':
      return { ...applied, fx: (req.fx?.categories ?? []) as FxCategory[] }
    case 'fxSkills':
      return { ...applied, skillDirs: req.skillDirs ?? [], skillDims: req.skillDims ?? {} }
    case 'atlas':
      return { ...applied, atlas: req.atlas ?? null }
  }
}

/** 构建期（不触碰任何游戏文件）：按有效开关生成各域 plan 并合并。warnings 收集非致命提示。 */
async function buildMergedPlan(eff: EffectiveOptions, deps: ApplyDeps, warnings: string[] = []): Promise<PatchPlan> {
  // 取基线 index：须在 restoreToBaseline 前判定——已 patched 态现行 index 指向补丁内容，
  // 从活跃备份基线 index 提原始字节，避免把已补丁内容二次变换（非 patched 态返回 null）。
  const indexFile = await deps.getBaselineIndexFile()

  // 提取 + 转换（两侧 plan 内部各自完成 extract→变换→写临时，全程只读游戏文件、不写）。
  // 两侧相互独立（sidecar 各自成进程、临时目录不重叠），并行构建缩短总时长；
  // 进度：先推 extract 起点，fx 变换的增量事件照常穿插推送。
  deps.onProgress({ stage: 'extract', done: 0, total: 1 })
  const [l10nPlan, fxPlan] = await Promise.all([
    anyL10n(eff.l10n)
      ? deps.buildL10nPlan(eff.l10n, indexFile)
      : Promise.resolve({ replacements: [] as Replacement[] }),
    anyFx(eff.fx, eff.skillDirs)
      ? (async () => {
          deps.onProgress({ stage: 'transform', done: 0, total: 1 })
          return deps.buildFxPlan(eff.fx, eff.skillDirs, eff.skillDims, indexFile)
        })()
      : Promise.resolve({ replacements: [] as Replacement[] })
  ])
  let merged = mergePlans(l10nPlan, fxPlan)

  // 异界标记（含探险原生增强）：传入 merged 作为 overlay，令探险特殊遗物 .ao 光柱可与 fx 声音剥离复合。
  if (eff.atlas && (await deps.anyAtlas(eff.atlas))) {
    const atlas = await deps.buildAtlasPlan(eff.atlas, indexFile, merged)
    warnings.push(...atlas.warnings)
    merged = mergePlans(merged, atlas.plan)
  }

  // qol（补丁工具页）属 l10n 域：在 l10n+fx 合并「之后」构建，以 merged 为 overlay 复合同路径 .ot/.otc，
  // 再作为最后一位并入（qol 覆盖），保证同路径同时保留 fx 声音清空与 qol 相机改动（详见 qol/plan.ts）。
  if (!anyQol(eff.l10n)) return merged
  deps.onProgress({ stage: 'transform', done: 0, total: 1 })
  const qolPlan = await deps.buildQolPlan(eff.l10n, indexFile, merged)
  return mergePlans(merged, qolPlan)
}

/** 写回短窗口（秒级）：还原基线 → 备份 → 写回 → 戳基线。返回实际替换数。 */
async function writeWindow(merged: PatchPlan, entries: Replacement[], deps: ApplyDeps): Promise<number> {
  // 先还原到基线，令现行 index 回到干净基线，再在其上一次性写回全量 plan（避免叠加漂移）。
  await deps.restoreToBaseline()
  deps.onProgress({ stage: 'pack', done: 0, total: entries.length })
  // 备份必须在写回前完成（此刻 index 已是基线）。
  await deps.createBackup(entries.map((r) => r.path), merged.bundleName ?? 'Pot')
  deps.onProgress({ stage: 'write', done: 0, total: entries.length })
  const replaced = await deps.writePlan(merged)
  // 写回后回填「应用后」hash，供后续自补丁识别。
  await deps.stampPatched()
  deps.onProgress({ stage: 'write', done: entries.length, total: entries.length })
  return replaced
}

/**
 * 应用补丁（按域提交，物理上一次全量写回）。
 * 顺序：校验 → 组合两侧有效开关 → 【构建期·零接触游戏文件】取基线 index → 生成两侧 plan → 合并
 *      → 【写回短窗口·秒级】还原基线 → 备份 → 写回 → 戳基线 → 记录 applied*。
 *
 * 失败语义：构建期任何失败/中断，游戏文件从未被动过（restoreToBaseline/createBackup/writePlan 均未调用）；
 * 只有写回短窗口（秒级）失败才可能把游戏文件留在基线态。
 */
export async function applyPatches(req: ApplyRequest, deps: ApplyDeps): Promise<GamePatchResult> {
  // --- 应用前校验 ---
  if (!deps.gamePath) {
    return { ok: false, errorCode: 'no-game-path' }
  }
  if (await deps.isGameRunning()) {
    return { ok: false, errorCode: 'game-running' }
  }

  try {
    // === 应用前自愈（须最先执行） ===
    // 修复「自补丁在容器内、但备份记录失联」的假基线事故，令后续读取 applied 开关 / 判定基线 index /
    // 构建 plan / 还原时面对的都是干净基线。抛错不吞：走本 try 的 catch 返回 failed+errorMessage。
    await deps.healSelfPatch()

    // --- 组合有效开关：本域取请求值，其余域沿用上次已应用状态 ---
    const eff = resolveEffective(req, deps.getAppliedOptions())
    if (!(await anyDomain(eff, deps))) {
      // 各域全空（含 qol）：若当前有活跃补丁（getBaselineIndexFile 非 null=patched 态），
      // 视为「某域开关全关再点应用=撤销该域」，其它域也空即等价整体还原 → 还原到官方原始 + 清记录。
      // clearApplied 已清空「上次实际应用」记录，无需再 persistApplied。
      if ((await deps.getBaselineIndexFile()) !== null) {
        await deps.restoreToBaseline()
        deps.clearApplied()
        return { ok: true, restored: true }
      }
      // 真正无任何补丁在身且全空 → 无事可做。
      return { ok: false, errorCode: 'nothing-to-apply' }
    }

    const warnings: string[] = []
    const merged = await buildMergedPlan(eff, deps, warnings)
    const entries = planEntries(merged)
    const warn = warnings.length ? { warnings } : {}
    if (entries.length === 0) {
      // 开关虽开但无实际改动（如无价可注 / 无命中文件）——按空处理，仍视为成功但不写回、不触碰游戏文件。
      deps.persistApplied(eff)
      return { ok: true, replaced: 0, ...warn }
    }

    const replaced = await writeWindow(merged, entries, deps)
    deps.persistApplied(eff)
    return { ok: true, replaced, ...warn }
  } catch (e) {
    return { ok: false, errorCode: 'failed', errorMessage: e instanceof Error ? e.message : String(e) }
  }
}

export type { RestoreDomain }

/**
 * 还原补丁。按域还原时只撤销本域：另一页仍有已应用补丁则按「本域全关」重建剩余计划并
 * 一次写回（另一页不受影响）；另一页本就为空则等价整体还原。整体还原（缺省）撤销全部补丁。
 */
export async function restorePatches(deps: ApplyDeps, domain?: RestoreDomain): Promise<GamePatchResult> {
  if (!deps.gamePath) {
    return { ok: false, errorCode: 'no-game-path' }
  }
  if (await deps.isGameRunning()) {
    return { ok: false, errorCode: 'game-running' }
  }
  try {
    // 还原前自愈：若容器处于「自补丁在身、备份记录失联」态，先归位再走常规还原（详见 healSelfPatch 注释）。
    await deps.healSelfPatch()

    if (domain) {
      const applied = deps.getAppliedOptions()
      // 'l10n'=只撤补丁工具页；'fx'=只撤特效（大类 + 定向技能）；'atlas'=只撤异界标记。
      const eff: EffectiveOptions =
        domain === 'l10n'
          ? { ...applied, l10n: L10N_ALL_OFF }
          : domain === 'fx'
            ? { ...applied, fx: [], skillDirs: [], skillDims: {} }
            : { ...applied, atlas: null }
      // 其余域仍有补丁在身时，重建剩余域并写回，保留其补丁。
      if (await anyDomain(eff, deps)) {
        const merged = await buildMergedPlan(eff, deps)
        const entries = planEntries(merged)
        if (entries.length > 0) {
          // 剩余域重建写回：本域补丁消失，另一页保持原样。replaced>0 标记「按域还原」，
          // UI 据此提示「本页补丁已撤销、其余保留」而非「还原到官方原始」。
          const replaced = await writeWindow(merged, entries, deps)
          deps.persistApplied(eff)
          return { ok: true, restored: true, replaced }
        }
        // 剩余域开关虽开但无实际改动 → 最终状态就是基线，走整体还原。
      }
      // 另一页本就为空（或无实际改动）：按域还原等价整体还原。
    }

    await deps.restoreToBaseline()
    // 还原到官方原始，applied* 记录随之作废。
    deps.clearApplied()
    return { ok: true, restored: true }
  } catch (e) {
    return { ok: false, errorCode: 'failed', errorMessage: e instanceof Error ? e.message : String(e) }
  }
}
