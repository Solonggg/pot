import { describe, expect, it } from 'vitest'
import {
  analyzeTargets,
  evaluatePoolHit,
  makeUnknownAffix,
  stateSignature,
  type CraftAffixInstance,
  type CraftItemState,
  type SolMod,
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

const mods: SolMod[] = [
  { statId: 'life', family: 'Life', gen: 'prefix', tier: 1, ilvl: 80, weight: 100 },
  { statId: 'life', family: 'Life', gen: 'prefix', tier: 2, ilvl: 70, weight: 200 },
  { statId: 'life', family: 'Life', gen: 'prefix', tier: 3, ilvl: 60, weight: 300 },
  { statId: 'mana', family: 'Mana', gen: 'prefix', tier: 1, ilvl: 1, weight: 400 }
]

describe('craft route affix pool', () => {
  it('按 tier 模式计算目标权重和命中概率', () => {
    const state = baseState()
    const minimum = evaluatePoolHit(mods, state, target({ tier: { mode: 'minimum', tier: 2 } }))
    const exact = evaluatePoolHit(mods, state, target({ tier: { mode: 'exact', tier: 2 } }))

    expect(minimum.totalWeight).toBe(1000)
    expect(minimum.targetWeight).toBe(300)
    expect(minimum.chance).toBeCloseTo(0.3)
    expect(exact.targetWeight).toBe(200)
    expect(exact.chance).toBeCloseTo(0.2)
  })

  it('已占用 family 会从新增池排除', () => {
    const state = baseState({
      suffix: [affix({
        instanceId: 's1',
        statId: 'mana',
        family: 'Mana',
        gen: 'suffix',
        tier: 1,
        ilvl: 1,
        weight: 1,
        label: 'mana'
      })]
    })

    const hit = evaluatePoolHit(mods, state, target({ statId: 'mana', family: 'Mana', gen: 'prefix' }))
    expect(hit.targetWeight).toBe(0)
    expect(hit.blockedReasons.some((r) => r.includes('family 已占用'))).toBe(true)
  })
})
