/**
 * fractureBranches 单测：socket 来源的命中(符文/魂核)不是显式词缀、物理上不可被分裂，
 * 必须从锁定候选与分母中排除（对齐 deleteDistribution 的既有约定）。
 * author: wangjie
 */
import { describe, expect, it } from 'vitest'
import { fractureBranches } from '@shared/craft-solver/mdp/behaviors/shared'
import type { AbstractState } from '@shared/craft-solver/mdp/state'
import type { TargetAffixSpec } from '@shared/craft-solver'

const T = (o: Partial<TargetAffixSpec>): TargetAffixSpec => ({
  targetId: 't', statId: 's', family: 'F', gen: 'suffix', label: 'x',
  tier: { mode: 'any' }, source: 'any', required: true, ...o,
})
const S = (o: Partial<AbstractState>): AbstractState => ({
  rarity: 'rare', corrupted: false, craftedCount: 0, astridUsed: false, serleUsed: false,
  desecratedUsed: false, fractureUsed: false, targetHits: [],
  prefixFillLow: 0, prefixFillHigh: 0, suffixFillLow: 0, suffixFillHigh: 0, ...o,
})

describe('fractureBranches 排除 socket 命中', () => {
  it('socket 命中不进锁定候选与分母：分支只含普通目标 + 填充', () => {
    // 目标0=socket 已命中(符文)，目标1=普通已命中；后缀高档填充 2 条 → 可分裂对象 = 1 命中 + 2 填充 = 3
    const targets = [T({ targetId: 'sk', source: 'socket' }), T({ targetId: 'n1' })]
    const s = S({ targetHits: ['hit', 'hit'], suffixFillHigh: 2 })
    const out = fractureBranches(s, targets)
    // 分支：锁中普通目标(1/3) + 锁中填充(2/3)；不存在把 socket 目标标为 hit-fractured 的分支
    expect(out).toHaveLength(2)
    const probs = out.map((b) => b.prob)
    expect(probs.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12)
    const lockHit = out.find((b) => b.next.targetHits[1] === 'hit-fractured')
    expect(lockHit?.prob).toBeCloseTo(1 / 3, 12)
    expect(out.some((b) => b.next.targetHits[0] === 'hit-fractured')).toBe(false)
  })

  it('仅 socket 命中且无填充：无可分裂对象，返回空分支', () => {
    const targets = [T({ targetId: 'sk', source: 'socket' })]
    const s = S({ targetHits: ['hit'] })
    expect(fractureBranches(s, targets)).toEqual([])
  })
})
