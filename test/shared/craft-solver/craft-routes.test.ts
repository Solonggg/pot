import { describe, expect, it } from 'vitest'
import {
  analyzeTargets,
  makeUnknownAffix,
  stateSignature,
  type CraftAffixInstance,
  type CraftItemState,
  type TargetAffixSpec
} from '@shared/craft-solver'

const baseState = (extra?: Partial<CraftItemState>): CraftItemState => ({
  baseCode: 'Body Armour',
  itemLevel: 82,
  rarity: 'rare',
  corrupted: false,
  prefix: [],
  suffix: [],
  sockets: [],
  craftedUsed: false,
  desecratedUsed: false,
  ...extra
})

const target = (extra?: Partial<TargetAffixSpec>): TargetAffixSpec => ({
  targetId: 'life-t2',
  statId: 'life',
  family: 'Life',
  gen: 'prefix',
  label: '+生命',
  tier: { mode: 'minimum', tier: 2 },
  source: 'normal',
  required: true,
  ...extra
})

const affix = (extra?: Partial<CraftAffixInstance>): CraftAffixInstance => ({
  instanceId: 'p1',
  statId: 'life',
  family: 'Life',
  gen: 'prefix',
  tier: 4,
  ilvl: 20,
  weight: 1000,
  source: 'normal',
  fractured: false,
  crafted: false,
  corrupted: false,
  label: 'T4 Life',
  ...extra
})

describe('craft route state analysis', () => {
  it('已有同 family 但 tier 不满足目标时判定为 unwanted 且目标缺失', () => {
    const state = baseState({ prefix: [affix()] })

    const result = analyzeTargets(state, [target()])

    expect(result.satisfied).toHaveLength(0)
    expect(result.missing.map((t) => t.targetId)).toEqual(['life-t2'])
    expect(result.unwanted.map((a) => a.instanceId)).toEqual(['p1'])
    expect(result.blocked.some((b) => b.reason.includes('低于目标 T 级'))).toBe(true)
  })

  it('unknown 词缀只占槽不占 family，签名稳定', () => {
    const state = baseState({ prefix: [makeUnknownAffix('u1', 'prefix')] })

    expect(analyzeTargets(state, [target()]).blocked).toEqual([])
    expect(stateSignature(state)).toBe(stateSignature({ ...state, prefix: [...state.prefix] }))
  })

  it('exact T2 不接受 T1，minimum T2 接受 T1', () => {
    const state = baseState({ prefix: [affix({ tier: 1, ilvl: 82, weight: 100, label: 'T1 Life' })] })

    expect(analyzeTargets(state, [target({ tier: { mode: 'minimum', tier: 2 } })]).satisfied).toHaveLength(1)
    expect(analyzeTargets(state, [target({ tier: { mode: 'exact', tier: 2 } })]).satisfied).toHaveLength(0)
  })
})
