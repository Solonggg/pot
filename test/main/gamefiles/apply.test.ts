/**
 * 补丁编排单测：开关组合 → plan 合并、先还原后应用顺序、进度事件序列、
 * 游戏运行中拒绝、无路径拒绝。全部依赖经 ApplyDeps 注入 mock，不触真实 sidecar/文件。
 * author: wangjie
 */
import { describe, it, expect, vi } from 'vitest'
import { applyPatches, restorePatches, mergePlans, type ApplyDeps } from '@main/gamefiles/apply'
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

/** 记录调用顺序的桩依赖工厂。 */
function makeDeps(over: Partial<ApplyDeps> = {}): { deps: ApplyDeps; calls: string[]; progress: ProgressEvent[] } {
  const calls: string[] = []
  const progress: ProgressEvent[] = []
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
    persistOptions: vi.fn(() => {
      calls.push('persist')
    }),
    onProgress: (ev) => progress.push(ev),
    ...over
  }
  return { deps, calls, progress }
}

const REQ_BOTH: ApplyRequest = {
  l10n: { simplified: true, tierGold: false, priceInject: false },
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
  it('先还原基线，再生成两侧 plan，最后备份→写回→戳基线→持久化（顺序正确）', async () => {
    const { deps, calls } = makeDeps()
    const res = await applyPatches(REQ_BOTH, deps)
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
    const { deps, progress } = makeDeps()
    await applyPatches(REQ_BOTH, deps)
    const stages = progress.map((p) => p.stage)
    expect(stages).toContain('extract')
    expect(stages).toContain('transform')
    expect(stages).toContain('pack')
    expect(stages).toContain('write')
    // extract 在 transform 前，pack 在 write 前
    expect(stages.indexOf('extract')).toBeLessThan(stages.indexOf('transform'))
    expect(stages.indexOf('pack')).toBeLessThan(stages.lastIndexOf('write'))
  })

  it('仅汉化开关：不调用 fx plan', async () => {
    const { deps } = makeDeps()
    await applyPatches(
      { l10n: { simplified: true, tierGold: false, priceInject: false }, fx: { categories: [] }, skillDirs: [] },
      deps
    )
    expect(deps.buildL10nPlan).toHaveBeenCalledOnce()
    expect(deps.buildFxPlan).not.toHaveBeenCalled()
  })

  it('仅特效开关（含技能）：不调用 l10n plan', async () => {
    const { deps } = makeDeps()
    await applyPatches(
      {
        l10n: { simplified: false, tierGold: false, priceInject: false },
        fx: { categories: [] },
        skillDirs: ['metadata/effects/spells/arc']
      },
      deps
    )
    expect(deps.buildFxPlan).toHaveBeenCalledOnce()
    expect(deps.buildL10nPlan).not.toHaveBeenCalled()
  })

  it('游戏运行中 → 结构化拒绝，不还原/不写回', async () => {
    const { deps, calls } = makeDeps({ isGameRunning: vi.fn(async () => true) })
    const res = await applyPatches(REQ_BOTH, deps)
    expect(res.ok).toBe(false)
    expect(res.errorCode).toBe('game-running')
    expect(calls).toEqual([]) // 未触任何写操作
  })

  it('无 gamePath → 引导设置，不做任何操作', async () => {
    const { deps, calls } = makeDeps({ gamePath: '' })
    const res = await applyPatches(REQ_BOTH, deps)
    expect(res.ok).toBe(false)
    expect(res.errorCode).toBe('no-game-path')
    expect(calls).toEqual([])
  })

  it('全部开关关 → nothing-to-apply', async () => {
    const { deps } = makeDeps()
    const res = await applyPatches(
      { l10n: { simplified: false, tierGold: false, priceInject: false }, fx: { categories: [] }, skillDirs: [] },
      deps
    )
    expect(res.ok).toBe(false)
    expect(res.errorCode).toBe('nothing-to-apply')
  })

  it('开关开但两侧 plan 均空 → 成功但不写回、不戳基线', async () => {
    const { deps, calls } = makeDeps({
      buildL10nPlan: vi.fn(async () => ({ replacements: [] }) as PatchPlan),
      buildFxPlan: vi.fn(async () => ({ replacements: [] }) as PatchPlan)
    })
    const res = await applyPatches(REQ_BOTH, deps)
    expect(res.ok).toBe(true)
    expect(res.replaced).toBe(0)
    expect(calls).not.toContain('write')
    expect(calls).not.toContain('backup')
    expect(calls).toContain('persist') // 开关状态仍持久化
  })

  it('写回抛错 → failed 结构化错误', async () => {
    const { deps } = makeDeps({
      writePlan: vi.fn(async () => {
        throw new Error('sidecar 崩了')
      })
    })
    const res = await applyPatches(REQ_BOTH, deps)
    expect(res.ok).toBe(false)
    expect(res.errorCode).toBe('failed')
    expect(res.errorMessage).toContain('sidecar')
  })
})

describe('restorePatches', () => {
  it('正常还原 → ok，调用 restoreToBaseline', async () => {
    const { deps, calls } = makeDeps()
    const res = await restorePatches(deps)
    expect(res.ok).toBe(true)
    expect(calls).toEqual(['restore'])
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
