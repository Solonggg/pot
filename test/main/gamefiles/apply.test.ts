/**
 * 补丁编排单测：开关组合 → plan 合并、先还原后应用顺序、进度事件序列、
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
import type { ApplyRequest, GamePatchStatus, ProgressEvent } from '@shared/gamefiles'

function rep(path: string): Replacement {
  return { path, srcFile: `/tmp/${path.replace(/\//g, '_')}` }
}

function status(over: Partial<GamePatchStatus> = {}): GamePatchStatus {
  return {
    state: 'unpatched',
    foreignPatch: false,
    foreignPatchFiles: [],
    gameRunning: false,
    indexHashShort: 'abc',
    hasGamePath: true,
    gamePath: 'F:/game',
    appliedAt: null,
    ...over
  }
}

/** 全关的「上次已应用」记录（getAppliedOptions 默认返回，等同「首次应用」）。 */
const APPLIED_NONE: EffectiveOptions = {
  l10n: { simplified: false, tierGold: false, priceInject: false },
  fx: [],
  skillDirs: []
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
    restoreToBaseline: vi.fn(() => {
      calls.push('restore')
    }),
    buildL10nPlan: vi.fn(async () => {
      calls.push('l10n')
      return { replacements: [rep('data/balance/traditional chinese/mods.datc64')] } as PatchPlan
    }),
    buildFxPlan: vi.fn(async () => {
      calls.push('fx')
      return { replacements: [rep('metadata/particles/x.pet')] } as PatchPlan
    }),
    writePlan: vi.fn(async (plan: PatchPlan) => {
      calls.push('write')
      return plan.replacements.length
    }),
    createBackup: vi.fn(() => {
      calls.push('backup')
    }),
    stampPatched: vi.fn(() => {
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

/** 仅汉化域请求（简中化开）。 */
const REQ_L10N: ApplyRequest = {
  domain: 'l10n',
  l10n: { simplified: true, tierGold: false, priceInject: false }
}

/** 仅特效域请求（粒子大类）。 */
const REQ_FX: ApplyRequest = {
  domain: 'fx',
  fx: { categories: ['particles'] },
  skillDirs: []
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
  it('先还原基线，再生成两侧 plan，最后备份→写回→戳基线→记录 applied（顺序正确）', async () => {
    // fx 域应用，applied 汉化开启 → 组合后两侧都有 plan。
    const { deps, calls } = makeDeps({
      getAppliedOptions: vi.fn((): EffectiveOptions => ({
        l10n: { simplified: true, tierGold: false, priceInject: false },
        fx: [],
        skillDirs: []
      }))
    })
    const res = await applyPatches(REQ_FX, deps)
    expect(res.ok).toBe(true)
    expect(res.replaced).toBe(2) // 合并后 mods + particle
    // restore 必须在两侧 plan 之前；backup 在 write 之前；stamp/persist 在 write 之后
    expect(calls.indexOf('restore')).toBeLessThan(calls.indexOf('l10n'))
    expect(calls.indexOf('restore')).toBeLessThan(calls.indexOf('fx'))
    expect(calls.indexOf('backup')).toBeLessThan(calls.indexOf('write'))
    expect(calls.indexOf('write')).toBeLessThan(calls.indexOf('stamp'))
    expect(calls).toContain('persist')
  })

  it('进度事件序列覆盖四阶段', async () => {
    const { deps, progress } = makeDeps({
      getAppliedOptions: vi.fn((): EffectiveOptions => ({
        l10n: { simplified: true, tierGold: false, priceInject: false },
        fx: [],
        skillDirs: []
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
        l10n: { simplified: true, tierGold: false, priceInject: false },
        fx: [],
        skillDirs: []
      }))
    })
    await applyPatches(REQ_FX, deps)
    expect(deps.buildL10nPlan).toHaveBeenCalledOnce()
    expect(deps.buildL10nPlan).toHaveBeenCalledWith({
      simplified: true,
      tierGold: false,
      priceInject: false
    })
    expect(deps.buildFxPlan).toHaveBeenCalledOnce()
  })

  it('l10n 域应用：沿用 applied 特效开关生成 fx plan', async () => {
    // l10n 域请求只带汉化，但 applied 记录里特效 particles + 一个技能目录 → 应仍生成 fx plan。
    const { deps } = makeDeps({
      getAppliedOptions: vi.fn((): EffectiveOptions => ({
        l10n: { simplified: false, tierGold: false, priceInject: false },
        fx: ['particles'],
        skillDirs: ['metadata/effects/spells/arc']
      }))
    })
    await applyPatches(REQ_L10N, deps)
    expect(deps.buildFxPlan).toHaveBeenCalledOnce()
    expect(deps.buildFxPlan).toHaveBeenCalledWith(['particles'], ['metadata/effects/spells/arc'])
    expect(deps.buildL10nPlan).toHaveBeenCalledOnce()
  })

  it('仅汉化域、applied 特效全空：不调用 fx plan', async () => {
    const { deps } = makeDeps()
    await applyPatches(REQ_L10N, deps)
    expect(deps.buildL10nPlan).toHaveBeenCalledOnce()
    expect(deps.buildFxPlan).not.toHaveBeenCalled()
  })

  it('仅特效域（含技能）、applied 汉化全空：不调用 l10n plan', async () => {
    const { deps } = makeDeps()
    await applyPatches(
      { domain: 'fx', fx: { categories: [] }, skillDirs: ['metadata/effects/spells/arc'] },
      deps
    )
    expect(deps.buildFxPlan).toHaveBeenCalledOnce()
    expect(deps.buildL10nPlan).not.toHaveBeenCalled()
  })

  it('成功应用后 persistApplied 收到组合后的两侧有效开关', async () => {
    // fx 域应用 particles，applied 汉化简中化开 → 记录应为 { l10n: 简中化, fx: [particles], skillDirs: [] }。
    const { deps, captured } = makeDeps({
      getAppliedOptions: vi.fn((): EffectiveOptions => ({
        l10n: { simplified: true, tierGold: false, priceInject: false },
        fx: [],
        skillDirs: []
      }))
    })
    await applyPatches(REQ_FX, deps)
    expect(captured.applied).toEqual({
      l10n: { simplified: true, tierGold: false, priceInject: false },
      fx: ['particles'],
      skillDirs: []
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

  it('组合后两侧全空 → nothing-to-apply', async () => {
    // fx 域请求空特效，applied 汉化也全关 → 组合后全空。
    const { deps } = makeDeps()
    const res = await applyPatches({ domain: 'fx', fx: { categories: [] }, skillDirs: [] }, deps)
    expect(res.ok).toBe(false)
    expect(res.errorCode).toBe('nothing-to-apply')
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

describe('restorePatches', () => {
  it('正常还原 → ok，先 restoreToBaseline 再清空 applied', async () => {
    const { deps, calls } = makeDeps()
    const res = await restorePatches(deps)
    expect(res.ok).toBe(true)
    expect(calls).toEqual(['restore', 'clearApplied'])
    expect(deps.clearApplied).toHaveBeenCalledOnce()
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
