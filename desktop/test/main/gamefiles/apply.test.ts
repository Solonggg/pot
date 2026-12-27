/**
 * 补丁编排单测：开关组合 → plan 合并、「先构建两侧 plan（零接触游戏文件）→ 写回短窗口
 * （还原→备份→写回→戳基线）」顺序、进度事件序列、构建失败不触碰游戏文件、基线 index 透传、
 * 游戏运行中拒绝、无路径拒绝。全部依赖经 ApplyDeps 注入 mock，不触真实 sidecar/文件。
 * author: wangjie
 */
import { describe, it, expect, vi } from 'vitest'
import {
  applyPatches,
  restorePatches,
  mergePlans,
  type ApplyDeps,
  type EffectiveOptions
} from '@main/gamefiles/apply'
import type { PatchPlan, Replacement } from '@main/gamefiles/types'
import {
  buildEffectiveSkillDims,
  countFxPendingChanges,
  countL10nPendingChanges,
  type ApplyRequest,
  type FxDim,
  type GamePatchStatus,
  type ProgressEvent
} from '@shared/gamefiles'

function rep(path: string): Replacement {
  return { path, srcFile: `/tmp/${path.replace(/\//g, '_')}` }
}

function status(over: Partial<GamePatchStatus> = {}): GamePatchStatus {
  return {
    state: 'unpatched',
    gameRunning: false,
    hasGamePath: true,
    gamePath: 'F:/game',
    appliedAt: null,
    opLog: [],
    ...over
  }
}

/** 全关的「上次已应用」记录（getAppliedOptions 默认返回，等同「首次应用」）。 */
const APPLIED_NONE: EffectiveOptions = {
  l10n: { priceInject: false },
  atlas: null,
  fx: [],
  skillDirs: [],
  skillDims: {}
}

/** 记录调用顺序的桩依赖工厂。captured.applied 保存 persistApplied 最后收到的组合开关。 */
function makeDeps(over: Partial<ApplyDeps> = {}): {
  deps: ApplyDeps
  calls: string[]
  progress: ProgressEvent[]
  captured: { applied: EffectiveOptions | null }
} {
  const calls: string[] = []
  const progress: ProgressEvent[] = []
  const captured: { applied: EffectiveOptions | null } = { applied: null }
  const deps: ApplyDeps = {
    userDataDir: '/ud',
    gamePath: 'F:/game',
    isGameRunning: vi.fn(async () => false),
    getStatus: vi.fn(async () => status()),
    healSelfPatch: vi.fn(async () => {
      calls.push('heal')
    }),
    restoreToBaseline: vi.fn(async () => {
      calls.push('restore')
    }),
    getBaselineIndexFile: vi.fn(async () => {
      calls.push('baselineIndex')
      return null
    }),
    buildL10nPlan: vi.fn(async () => {
      calls.push('l10n')
      return { replacements: [rep('data/balance/traditional chinese/mods.datc64')] } as PatchPlan
    }),
    buildFxPlan: vi.fn(async () => {
      calls.push('fx')
      return { replacements: [rep('metadata/particles/x.pet')] } as PatchPlan
    }),
    // qol（补丁工具页）默认全关：本套用例不触发 qol，故不进 calls 序列断言。
    buildQolPlan: vi.fn(async () => {
      calls.push('qol')
      return { replacements: [] } as PatchPlan
    }),
    // 异界标记：config 非空即视为有改动；plan 改 tablet 描述文件。
    anyAtlas: vi.fn(async (config) => config !== null),
    buildAtlasPlan: vi.fn(async () => {
      calls.push('atlas')
      return { plan: { replacements: [rep('data/statdescriptions/tablet_stat_descriptions.csd')] }, warnings: [] }
    }),
    writePlan: vi.fn(async (plan: PatchPlan) => {
      calls.push('write')
      return plan.replacements.length
    }),
    createBackup: vi.fn(async () => {
      calls.push('backup')
    }),
    stampPatched: vi.fn(async () => {
      calls.push('stamp')
    }),
    getAppliedOptions: vi.fn(() => APPLIED_NONE),
    persistApplied: vi.fn((eff: EffectiveOptions) => {
      calls.push('persist')
      captured.applied = eff
    }),
    clearApplied: vi.fn(() => {
      calls.push('clearApplied')
    }),
    onProgress: (ev) => progress.push(ev),
    ...over
  }
  return { deps, calls, progress, captured }
}

/** 仅补丁工具域请求（物价注入开）。 */
const REQ_L10N: ApplyRequest = {
  domain: 'l10n',
  l10n: { priceInject: true }
}

/** 仅特效大类域请求（粒子大类；不带 skillDirs）。 */
const REQ_FX: ApplyRequest = {
  domain: 'fx',
  fx: { categories: ['particles'] }
}

/** 仅特效技能域请求（定向屏蔽一个技能目录；不带大类）。 */
const REQ_FXSKILLS: ApplyRequest = {
  domain: 'fxSkills',
  skillDirs: ['metadata/effects/spells/arc']
}

describe('mergePlans', () => {
  it('合并两侧 replacements 并按路径去重', () => {
    const a: PatchPlan = { replacements: [rep('a'), rep('b')] }
    const b: PatchPlan = { replacements: [rep('b'), rep('c')] }
    const merged = mergePlans(a, b)
    expect(merged.replacements.map((r) => r.path).sort()).toEqual(['a', 'b', 'c'])
    expect(merged.bundleName).toBe('Pot')
  })
})

describe('applyPatches 编排', () => {
  it('先构建两侧 plan（取基线 index），后短窗口还原→备份→写回→戳基线→记录 applied（顺序正确）', async () => {
    // fx 域应用，applied 汉化开启 → 组合后两侧都有 plan。
    const { deps, calls } = makeDeps({
      getAppliedOptions: vi.fn((): EffectiveOptions => ({
        atlas: null,
        l10n: { priceInject: true },
        fx: [],
        skillDirs: [],
        skillDims: {}
      }))
    })
    const res = await applyPatches(REQ_FX, deps)
    expect(res.ok).toBe(true)
    expect(res.replaced).toBe(2) // 合并后 mods + particle
    // 基线 index 判定必须在两侧 plan 构建前（此时现行 index 尚未被动过）；
    // restore 必须在两侧 plan 就绪之后（构建期零接触游戏文件）；
    // restore → backup → write → stamp 构成秒级写回短窗口。
    expect(calls.indexOf('baselineIndex')).toBeLessThan(calls.indexOf('l10n'))
    expect(calls.indexOf('l10n')).toBeLessThan(calls.indexOf('restore'))
    expect(calls.indexOf('fx')).toBeLessThan(calls.indexOf('restore'))
    expect(calls.indexOf('restore')).toBeLessThan(calls.indexOf('backup'))
    expect(calls.indexOf('backup')).toBeLessThan(calls.indexOf('write'))
    expect(calls.indexOf('write')).toBeLessThan(calls.indexOf('stamp'))
    expect(calls).toContain('persist')
  })

  it('healSelfPatch 在基线判定 / plan 构建 / 还原之前调用（应用前自愈优先）', async () => {
    const { deps, calls } = makeDeps({
      getAppliedOptions: vi.fn((): EffectiveOptions => ({
        atlas: null,
        l10n: { priceInject: true },
        fx: [],
        skillDirs: [],
        skillDims: {}
      }))
    })
    await applyPatches(REQ_FX, deps)
    expect(deps.healSelfPatch).toHaveBeenCalledOnce()
    // heal 必须最先执行：早于基线判定、两侧 plan 构建、还原。
    expect(calls.indexOf('heal')).toBe(0)
    expect(calls.indexOf('heal')).toBeLessThan(calls.indexOf('baselineIndex'))
    expect(calls.indexOf('heal')).toBeLessThan(calls.indexOf('l10n'))
    expect(calls.indexOf('heal')).toBeLessThan(calls.indexOf('fx'))
    expect(calls.indexOf('heal')).toBeLessThan(calls.indexOf('restore'))
  })

  it('healSelfPatch 抛错 → failed 结构化错误（错误不被吞）', async () => {
    const { deps } = makeDeps({
      healSelfPatch: vi.fn(async () => {
        throw new Error('自愈截断失败')
      })
    })
    const res = await applyPatches(REQ_FX, deps)
    expect(res.ok).toBe(false)
    expect(res.errorCode).toBe('failed')
    expect(res.errorMessage).toContain('自愈')
    // 自愈失败即中止，后续步骤均未触碰。
    expect(deps.restoreToBaseline).not.toHaveBeenCalled()
    expect(deps.writePlan).not.toHaveBeenCalled()
  })

  it('构建期失败（buildFxPlan 抛错）→ failed，且从未触碰游戏文件（restore/backup/write 均未调用）', async () => {
    const { deps, calls } = makeDeps({
      buildFxPlan: vi.fn(async () => {
        throw new Error('fx plan 构建失败')
      })
    })
    const res = await applyPatches(REQ_FX, deps)
    expect(res.ok).toBe(false)
    expect(res.errorCode).toBe('failed')
    expect(res.errorMessage).toContain('fx plan')
    // 核心失败语义：构建期任何失败，游戏文件从未被动过。
    expect(deps.restoreToBaseline).not.toHaveBeenCalled()
    expect(deps.createBackup).not.toHaveBeenCalled()
    expect(deps.writePlan).not.toHaveBeenCalled()
    expect(deps.stampPatched).not.toHaveBeenCalled()
    expect(calls).not.toContain('restore')
    expect(calls).not.toContain('write')
  })

  it('基线 index 透传两侧 plan 构建（patched 态从备份基线提原始内容）', async () => {
    const bak = 'C:/ud/gamefiles-backup/abcd/_.index.bin'
    const { deps } = makeDeps({
      getBaselineIndexFile: vi.fn(async () => bak),
      getAppliedOptions: vi.fn((): EffectiveOptions => ({
        atlas: null,
        l10n: { priceInject: true },
        fx: [],
        skillDirs: [],
        skillDims: {}
      }))
    })
    await applyPatches(REQ_FX, deps)
    expect(deps.buildL10nPlan).toHaveBeenCalledWith(
      { priceInject: true },
      bak
    )
    expect(deps.buildFxPlan).toHaveBeenCalledWith(['particles'], [], {}, bak)
  })

  it('进度事件序列覆盖四阶段', async () => {
    const { deps, progress } = makeDeps({
      getAppliedOptions: vi.fn((): EffectiveOptions => ({
        atlas: null,
        l10n: { priceInject: true },
        fx: [],
        skillDirs: [],
        skillDims: {}
      }))
    })
    await applyPatches(REQ_FX, deps)
    const stages = progress.map((p) => p.stage)
    expect(stages).toContain('extract')
    expect(stages).toContain('transform')
    expect(stages).toContain('pack')
    expect(stages).toContain('write')
    // extract 在 transform 前，pack 在 write 前
    expect(stages.indexOf('extract')).toBeLessThan(stages.indexOf('transform'))
    expect(stages.indexOf('pack')).toBeLessThan(stages.lastIndexOf('write'))
  })

  it('fx 域应用：沿用 applied 汉化开关生成 l10n plan', async () => {
    // fx 域请求只带特效，但 applied 记录里汉化简中化开启 → 应仍生成 l10n plan。
    const { deps } = makeDeps({
      getAppliedOptions: vi.fn((): EffectiveOptions => ({
        atlas: null,
        l10n: { priceInject: true },
        fx: [],
        skillDirs: [],
        skillDims: {}
      }))
    })
    await applyPatches(REQ_FX, deps)
    expect(deps.buildL10nPlan).toHaveBeenCalledOnce()
    expect(deps.buildL10nPlan).toHaveBeenCalledWith(
      { priceInject: true },
      null // 默认 mock 无备份基线 → 不传 --index
    )
    expect(deps.buildFxPlan).toHaveBeenCalledOnce()
  })

  it('l10n 域应用：沿用 applied 特效开关生成 fx plan', async () => {
    // l10n 域请求只带汉化，但 applied 记录里特效 particles + 一个技能目录 → 应仍生成 fx plan。
    const { deps } = makeDeps({
      getAppliedOptions: vi.fn((): EffectiveOptions => ({
        atlas: null,
        l10n: { priceInject: false },
        fx: ['particles'],
        skillDirs: ['metadata/effects/spells/arc'],
        skillDims: {}
      }))
    })
    await applyPatches(REQ_L10N, deps)
    expect(deps.buildFxPlan).toHaveBeenCalledOnce()
    expect(deps.buildFxPlan).toHaveBeenCalledWith(
      ['particles'],
      ['metadata/effects/spells/arc'],
      {},
      null // 默认 mock 无备份基线 → 不传 --index
    )
    expect(deps.buildL10nPlan).toHaveBeenCalledOnce()
  })

  it('fx 大类域应用：沿用 applied 定向技能（不清技能屏蔽）', async () => {
    // fx 域请求只带大类，applied 记录里有一个技能屏蔽目录 → fx plan 应仍带该技能目录。
    const { deps, captured } = makeDeps({
      getAppliedOptions: vi.fn((): EffectiveOptions => ({
        atlas: null,
        l10n: { priceInject: false },
        fx: [],
        skillDirs: ['metadata/effects/spells/arc'],
        skillDims: {}
      }))
    })
    await applyPatches(REQ_FX, deps)
    expect(deps.buildFxPlan).toHaveBeenCalledOnce()
    expect(deps.buildFxPlan).toHaveBeenCalledWith(
      ['particles'],
      ['metadata/effects/spells/arc'], // 沿用 applied 技能屏蔽，未被清空
      {},
      null
    )
    // persist 记录里技能屏蔽保留。
    expect(captured.applied?.skillDirs).toEqual(['metadata/effects/spells/arc'])
  })

  it('fxSkills 域应用：沿用 applied 大类（不动大类）', async () => {
    // fxSkills 域请求只带技能，applied 记录里有 particles 大类 → fx plan 应仍带该大类。
    const { deps, captured } = makeDeps({
      getAppliedOptions: vi.fn((): EffectiveOptions => ({
        atlas: null,
        l10n: { priceInject: false },
        fx: ['particles'],
        skillDirs: [],
        skillDims: {}
      }))
    })
    await applyPatches(REQ_FXSKILLS, deps)
    expect(deps.buildFxPlan).toHaveBeenCalledOnce()
    expect(deps.buildFxPlan).toHaveBeenCalledWith(
      ['particles'], // 沿用 applied 大类，未被清空
      ['metadata/effects/spells/arc'],
      {},
      null
    )
    expect(captured.applied?.fx).toEqual(['particles'])
    expect(captured.applied?.skillDirs).toEqual(['metadata/effects/spells/arc'])
  })

  it('fxSkills 域应用：req.skillDims 透传 buildFxPlan 并写入 applied', async () => {
    // 定向技能域带自定义维度 → 应原样传给 buildFxPlan（第 3 参）并进 persist 记录。
    const dims: Record<string, FxDim[]> = {
      'metadata/effects/spells/arc': ['particles', 'sounds']
    }
    const { deps, captured } = makeDeps()
    await applyPatches(
      { domain: 'fxSkills', skillDirs: ['metadata/effects/spells/arc'], skillDims: dims },
      deps
    )
    expect(deps.buildFxPlan).toHaveBeenCalledWith(
      [], // applied 大类全空
      ['metadata/effects/spells/arc'],
      dims,
      null
    )
    expect(captured.applied?.skillDims).toEqual(dims)
  })

  it('l10n 域应用：沿用 applied 的 skillDims（不动自定义维度）', async () => {
    const dims: Record<string, FxDim[]> = { 'metadata/effects/spells/arc': ['trails'] }
    const { deps } = makeDeps({
      getAppliedOptions: vi.fn((): EffectiveOptions => ({
        atlas: null,
        l10n: { priceInject: false },
        fx: [],
        skillDirs: ['metadata/effects/spells/arc'],
        skillDims: dims
      }))
    })
    await applyPatches(REQ_L10N, deps)
    expect(deps.buildFxPlan).toHaveBeenCalledWith(
      [],
      ['metadata/effects/spells/arc'],
      dims, // 沿用 applied 自定义维度
      null
    )
  })

  it('仅汉化域、applied 特效全空：不调用 fx plan', async () => {
    const { deps } = makeDeps()
    await applyPatches(REQ_L10N, deps)
    expect(deps.buildL10nPlan).toHaveBeenCalledOnce()
    expect(deps.buildFxPlan).not.toHaveBeenCalled()
  })

  it('仅特效技能域、applied 汉化全空：不调用 l10n plan', async () => {
    const { deps } = makeDeps()
    await applyPatches(REQ_FXSKILLS, deps)
    expect(deps.buildFxPlan).toHaveBeenCalledOnce()
    expect(deps.buildL10nPlan).not.toHaveBeenCalled()
  })

  it('成功应用后 persistApplied 收到组合后的两侧有效开关', async () => {
    // fx 域应用 particles，applied 汉化简中化开 → 记录应为 { l10n: 简中化, fx: [particles], skillDirs: [] }。
    const { deps, captured } = makeDeps({
      getAppliedOptions: vi.fn((): EffectiveOptions => ({
        atlas: null,
        l10n: { priceInject: true },
        fx: [],
        skillDirs: [],
        skillDims: {}
      }))
    })
    await applyPatches(REQ_FX, deps)
    expect(captured.applied).toEqual({
      atlas: null,
      l10n: { priceInject: true },
      fx: ['particles'],
      skillDirs: [],
      skillDims: {}
    })
  })

  it('游戏运行中 → 结构化拒绝，不还原/不写回', async () => {
    const { deps, calls } = makeDeps({ isGameRunning: vi.fn(async () => true) })
    const res = await applyPatches(REQ_FX, deps)
    expect(res.ok).toBe(false)
    expect(res.errorCode).toBe('game-running')
    expect(calls).toEqual([]) // 未触任何写操作
  })

  it('无 gamePath → 引导设置，不做任何操作', async () => {
    const { deps, calls } = makeDeps({ gamePath: '' })
    const res = await applyPatches(REQ_FX, deps)
    expect(res.ok).toBe(false)
    expect(res.errorCode).toBe('no-game-path')
    expect(calls).toEqual([])
  })

  it('三域全空 + 未打补丁（getBaselineIndexFile 为 null）→ nothing-to-apply', async () => {
    // fx 域请求空大类，applied 三域全空，且无活跃备份 → 真正无事可做。
    const { deps } = makeDeps()
    const res = await applyPatches({ domain: 'fx', fx: { categories: [] } }, deps)
    expect(res.ok).toBe(false)
    expect(res.errorCode).toBe('nothing-to-apply')
    // 未触碰游戏文件、未清记录。
    expect(deps.restoreToBaseline).not.toHaveBeenCalled()
    expect(deps.clearApplied).not.toHaveBeenCalled()
  })

  it('三域全空 + 已打补丁（getBaselineIndexFile 非 null）→ restored:true，还原并清记录，不写回/不 persist', async () => {
    // 某域开关全关再点应用=撤销该域；其它域也空 → 等价整体还原到官方原始。
    const { deps, calls } = makeDeps({
      getBaselineIndexFile: vi.fn(async () => {
        calls.push('baselineIndex')
        return 'C:/ud/gamefiles-backup/abcd/_.index.bin' // 非 null=有活跃补丁
      })
    })
    const res = await applyPatches({ domain: 'fxSkills', skillDirs: [] }, deps)
    expect(res.ok).toBe(true)
    expect(res.restored).toBe(true)
    // 执行还原到官方原始 + 清空「上次实际应用」记录。
    expect(deps.restoreToBaseline).toHaveBeenCalledOnce()
    expect(deps.clearApplied).toHaveBeenCalledOnce()
    // 不写回、不备份、不 persist（clearApplied 已清记录）。
    expect(deps.writePlan).not.toHaveBeenCalled()
    expect(deps.createBackup).not.toHaveBeenCalled()
    expect(deps.persistApplied).not.toHaveBeenCalled()
    expect(calls).not.toContain('persist')
  })

  it('开关开但两侧 plan 均空 → 成功但不写回、不戳基线，仍记录 applied', async () => {
    const { deps, calls } = makeDeps({
      buildL10nPlan: vi.fn(async () => ({ replacements: [] }) as PatchPlan),
      buildFxPlan: vi.fn(async () => ({ replacements: [] }) as PatchPlan)
    })
    const res = await applyPatches(REQ_L10N, deps)
    expect(res.ok).toBe(true)
    expect(res.replaced).toBe(0)
    expect(calls).not.toContain('write')
    expect(calls).not.toContain('backup')
    expect(calls).not.toContain('restore') // 空 plan：全程不触碰游戏文件
    expect(calls).toContain('persist') // applied 记录仍写入
  })

  it('写回抛错 → failed 结构化错误', async () => {
    const { deps } = makeDeps({
      writePlan: vi.fn(async () => {
        throw new Error('sidecar 崩了')
      })
    })
    const res = await applyPatches(REQ_L10N, deps)
    expect(res.ok).toBe(false)
    expect(res.errorCode).toBe('failed')
    expect(res.errorMessage).toContain('sidecar')
  })
})

/** 两侧都已应用的记录（按域还原用）。 */
const APPLIED_BOTH: EffectiveOptions = {
  l10n: { priceInject: true },
  atlas: null,
  fx: ['particles'] as EffectiveOptions['fx'],
  skillDirs: ['metadata/effects/spells/arc'],
  skillDims: { 'metadata/effects/spells/arc': ['particles'] as FxDim[] }
}

describe('restorePatches 按域还原', () => {
  it('还原汉化域：只重建特效 plan 写回，汉化不入计划，restored+replaced 标记按域', async () => {
    const { deps, calls, captured } = makeDeps({ getAppliedOptions: vi.fn(() => APPLIED_BOTH) })
    const res = await restorePatches(deps, 'l10n')
    expect(res.ok).toBe(true)
    expect(res.restored).toBe(true)
    expect(res.replaced).toBe(1)
    // 只构建特效 plan；写回短窗口完整执行；persist 记录「汉化全关 + 特效保留」。
    expect(deps.buildL10nPlan).not.toHaveBeenCalled()
    expect(deps.buildFxPlan).toHaveBeenCalledOnce()
    expect(calls).toEqual(['heal', 'baselineIndex', 'fx', 'restore', 'backup', 'write', 'stamp', 'persist'])
    expect(captured.applied?.l10n.priceInject).toBe(false)
    expect(captured.applied?.fx).toEqual(['particles'])
    expect(captured.applied?.skillDirs).toEqual(['metadata/effects/spells/arc'])
    expect(deps.clearApplied).not.toHaveBeenCalled()
  })

  it('还原特效域：大类与定向技能一并撤销，只重建汉化 plan', async () => {
    const { deps, captured } = makeDeps({ getAppliedOptions: vi.fn(() => APPLIED_BOTH) })
    const res = await restorePatches(deps, 'fx')
    expect(res.ok).toBe(true)
    expect(res.restored).toBe(true)
    expect(deps.buildFxPlan).not.toHaveBeenCalled()
    expect(deps.buildL10nPlan).toHaveBeenCalledOnce()
    expect(captured.applied?.fx).toEqual([])
    expect(captured.applied?.skillDirs).toEqual([])
    expect(captured.applied?.l10n.priceInject).toBe(true)
  })

  it('按域还原但另一页本就为空 → 等价整体还原（回基线 + 清记录，不构建不写回）', async () => {
    const appliedL10nOnly: EffectiveOptions = { ...APPLIED_NONE, l10n: { priceInject: true } }
    const { deps, calls } = makeDeps({ getAppliedOptions: vi.fn(() => appliedL10nOnly) })
    const res = await restorePatches(deps, 'l10n')
    expect(res.ok).toBe(true)
    expect(res.restored).toBe(true)
    expect(res.replaced).toBeUndefined()
    expect(deps.buildL10nPlan).not.toHaveBeenCalled()
    expect(deps.buildFxPlan).not.toHaveBeenCalled()
    expect(calls).toEqual(['heal', 'restore', 'clearApplied'])
  })

  it('按域还原、剩余域 plan 为空 → 回基线 + 清记录（不留污染态）', async () => {
    const { deps, calls } = makeDeps({
      getAppliedOptions: vi.fn(() => APPLIED_BOTH),
      buildFxPlan: vi.fn(async () => ({ replacements: [] as Replacement[] }))
    })
    const res = await restorePatches(deps, 'l10n')
    expect(res.ok).toBe(true)
    expect(res.restored).toBe(true)
    expect(calls).toEqual(['heal', 'baselineIndex', 'restore', 'clearApplied'])
  })

  it('按域还原构建期抛错 → failed，游戏文件未被触碰', async () => {
    const { deps } = makeDeps({
      getAppliedOptions: vi.fn(() => APPLIED_BOTH),
      buildFxPlan: vi.fn(async () => {
        throw new Error('构建失败')
      })
    })
    const res = await restorePatches(deps, 'l10n')
    expect(res.ok).toBe(false)
    expect(res.errorCode).toBe('failed')
    expect(deps.restoreToBaseline).not.toHaveBeenCalled()
    expect(deps.writePlan).not.toHaveBeenCalled()
    expect(deps.clearApplied).not.toHaveBeenCalled()
  })
})

describe('restorePatches', () => {
  it('正常还原 → ok + restored:true，先自愈 → 再 restoreToBaseline → 清空 applied', async () => {
    const { deps, calls } = makeDeps()
    const res = await restorePatches(deps)
    expect(res.ok).toBe(true)
    expect(res.restored).toBe(true)
    expect(calls).toEqual(['heal', 'restore', 'clearApplied'])
    expect(deps.healSelfPatch).toHaveBeenCalledOnce()
    expect(deps.clearApplied).toHaveBeenCalledOnce()
  })

  it('还原前自愈抛错 → failed，不还原/不清记录', async () => {
    const { deps } = makeDeps({
      healSelfPatch: vi.fn(async () => {
        throw new Error('自愈失败')
      })
    })
    const res = await restorePatches(deps)
    expect(res.ok).toBe(false)
    expect(res.errorCode).toBe('failed')
    expect(res.errorMessage).toContain('自愈')
    expect(deps.restoreToBaseline).not.toHaveBeenCalled()
    expect(deps.clearApplied).not.toHaveBeenCalled()
  })

  it('游戏运行中拒绝还原', async () => {
    const { deps, calls } = makeDeps({ isGameRunning: vi.fn(async () => true) })
    const res = await restorePatches(deps)
    expect(res.ok).toBe(false)
    expect(res.errorCode).toBe('game-running')
    expect(calls).toEqual([])
  })

  it('无 gamePath 拒绝还原', async () => {
    const { deps } = makeDeps({ gamePath: '' })
    const res = await restorePatches(deps)
    expect(res.errorCode).toBe('no-game-path')
  })
})

describe('异界标记域（atlas）', () => {
  const ATLAS_CONFIG = {
    presetOff: [],
    presetMin: {},
    custom: {},
    rumour: { grades: {}, showMap: true, showGrade: true, colorFrom: 'S' as const, notes: {} },
    style: { withLabel: true },
    mapKeywords: []
  }

  it('atlas 域应用：取请求配置，其余域沿用 applied，异界 plan 并入同一次写回', async () => {
    const { deps, calls, captured } = makeDeps({
      getAppliedOptions: vi.fn((): EffectiveOptions => ({ ...APPLIED_NONE, l10n: { priceInject: true } }))
    })
    const res = await applyPatches({ domain: 'atlas', atlas: ATLAS_CONFIG }, deps)
    expect(res.ok).toBe(true)
    expect(res.replaced).toBe(2)
    expect(calls).toEqual(['heal', 'baselineIndex', 'l10n', 'atlas', 'restore', 'backup', 'write', 'stamp', 'persist'])
    expect(captured.applied?.atlas).toEqual(ATLAS_CONFIG)
    expect(captured.applied?.l10n.priceInject).toBe(true)
  })

  it('其他域应用时沿用上次已应用的异界标记', async () => {
    const { deps, captured } = makeDeps({
      getAppliedOptions: vi.fn((): EffectiveOptions => ({ ...APPLIED_NONE, atlas: ATLAS_CONFIG }))
    })
    await applyPatches(REQ_FX, deps)
    expect(deps.buildAtlasPlan).toHaveBeenCalledOnce()
    expect(captured.applied?.atlas).toEqual(ATLAS_CONFIG)
  })

  it('异界 plan 的非致命提示随结果返回', async () => {
    const { deps } = makeDeps({
      buildAtlasPlan: vi.fn(async () => ({ plan: { replacements: [] }, warnings: ['已跳过岛屿传言注释'] }))
    })
    const res = await applyPatches({ domain: 'atlas', atlas: ATLAS_CONFIG }, deps)
    expect(res.ok).toBe(true)
    expect(res.warnings).toEqual(['已跳过岛屿传言注释'])
  })

  it('还原 atlas 域：只撤异界标记，保留其他域', async () => {
    const { deps, captured } = makeDeps({
      getAppliedOptions: vi.fn((): EffectiveOptions => ({ ...APPLIED_BOTH, atlas: ATLAS_CONFIG }))
    })
    const res = await restorePatches(deps, 'atlas')
    expect(res.ok).toBe(true)
    expect(deps.buildAtlasPlan).not.toHaveBeenCalled()
    expect(captured.applied?.atlas).toBeNull()
    expect(captured.applied?.fx).toEqual(['particles'])
  })
})

describe('全局一键应用域（all）与跨页未应用计数', () => {
  const ATLAS_CONFIG = {
    presetOff: [],
    presetMin: {},
    custom: {},
    rumour: { grades: {}, showMap: true, showGrade: true, colorFrom: 'S' as const, notes: {} },
    style: { withLabel: true },
    mapKeywords: []
  }

  it('all 域一次提交同时写入 l10n + atlas + fxSkills，并保留历史 fx 大类', async () => {
    const { deps, calls, captured } = makeDeps({
      getAppliedOptions: vi.fn((): EffectiveOptions => ({ ...APPLIED_NONE, fx: ['ground'] }))
    })
    const skillDims = buildEffectiveSkillDims(['metadata/effects/spells/arc'], ['particles', 'lights'], {})
    const res = await applyPatches(
      {
        domain: 'all',
        l10n: { priceInject: true },
        atlas: ATLAS_CONFIG,
        skillDirs: ['metadata/effects/spells/arc'],
        skillDims
      },
      deps
    )
    expect(res.ok).toBe(true)
    expect(res.replaced).toBe(3)
    expect(calls).toEqual(['heal', 'baselineIndex', 'l10n', 'fx', 'atlas', 'restore', 'backup', 'write', 'stamp', 'persist'])
    expect(captured.applied?.l10n.priceInject).toBe(true)
    expect(captured.applied?.atlas).toEqual(ATLAS_CONFIG)
    expect(captured.applied?.skillDirs).toEqual(['metadata/effects/spells/arc'])
    expect(captured.applied?.fx).toEqual(['ground'])
  })

  it('all 域全空且已打补丁时自动还原到官方原始', async () => {
    const { deps, calls } = makeDeps({
      getBaselineIndexFile: vi.fn(async () => {
        calls.push('baselineIndex')
        return '/ud/backups/b1/_.index.bin'
      }),
      getAppliedOptions: vi.fn((): EffectiveOptions => ({ ...APPLIED_NONE, l10n: { priceInject: true } }))
    })
    const res = await applyPatches({ domain: 'all', l10n: { priceInject: false }, atlas: undefined, skillDirs: [], skillDims: {} }, deps)
    expect(res.ok).toBe(true)
    expect(res.restored).toBe(true)
    expect(calls).toContain('clearApplied')
  })

  it('countL10nPendingChanges 准确统计开关、视距与字体变更', () => {
    expect(countL10nPendingChanges(undefined, undefined)).toBe(0)
    expect(countL10nPendingChanges({ priceInject: true, viewDistance: 1.25 }, undefined)).toBe(2)
    expect(
      countL10nPendingChanges(
        { priceInject: true, viewDistance: 1.25, fontReplace: { preset: 'semibold' } },
        { priceInject: true, viewDistance: 1.25, fontReplace: { preset: 'default' } }
      )
    ).toBe(1)
  })

  it('countFxPendingChanges 准确统计技能增删与维度变更', () => {
    expect(countFxPendingChanges([], ['particles'], {}, [], {})).toBe(0)
    expect(countFxPendingChanges(['a', 'b'], ['particles'], {}, ['a'], { a: ['particles'] })).toBe(1)
    expect(countFxPendingChanges(['a'], ['particles', 'sounds'], {}, ['a'], { a: ['particles'] })).toBe(1)
    expect(countFxPendingChanges(['a'], ['particles'], { a: ['lights'] }, ['a'], { a: ['lights'] })).toBe(0)
  })
})
