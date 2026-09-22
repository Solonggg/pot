import { describe, expect, it } from 'vitest'
import { solveGuaranteedPlan, type CraftItemState, type CraftRoutePools, type TargetAffixSpec, type SolMod } from '@shared/craft-solver'

const normal = (): CraftItemState => ({ baseCode: 'Amulet', itemLevel: 82, rarity: 'normal', corrupted: false, prefix: [], suffix: [], sockets: [], craftedUsed: false, desecratedUsed: false })
const T = (o: Partial<TargetAffixSpec>): TargetAffixSpec => ({ targetId: 't', statId: 's', family: 'F', gen: 'suffix', label: 'x', tier: { mode: 'minimum', tier: 2 }, source: 'any', required: true, ...o })

const mods: SolMod[] = [
  { statId: 'res1', family: 'R1', gen: 'suffix', tier: 1, ilvl: 80, weight: 100 },
  { statId: 'res1', family: 'R1', gen: 'suffix', tier: 2, ilvl: 60, weight: 300 },
  { statId: 'res2', family: 'R2', gen: 'suffix', tier: 1, ilvl: 80, weight: 100 },
  { statId: 'res2', family: 'R2', gen: 'suffix', tier: 2, ilvl: 60, weight: 300 },
  { statId: 'life', family: 'Life', gen: 'prefix', tier: 1, ilvl: 80, weight: 500 }
]
const pools = (over: Partial<CraftRoutePools> = {}): CraftRoutePools => ({ normal: mods, desecrated: [], essence: [], socket: [], ...over })

describe('craft guaranteed plan', () => {
  it('为每个目标分配获取方式，给足通货必成（保底）', () => {
    const targets = [T({ targetId: 's|res1', statId: 'res1', family: 'R1' }), T({ targetId: 's|res2', statId: 'res2', family: 'R2' })]
    const p = solveGuaranteedPlan({ state: normal(), targets, pools: pools() })
    expect(p.reachable).toBe(2)
    expect(p.guaranteed).toBe(true)
    expect(p.steps.length).toBe(2)
    expect(p.steps.every((s) => s.expectedTries >= 1)).toBe(true)
  })

  it('有完美精髓时优先用精髓保证最难的目标（1 次必成）', () => {
    const targets = [T({ targetId: 's|res1', statId: 'res1', family: 'R1', tier: { mode: 'minimum', tier: 1 } })]
    const withEss = pools({ essence: [{ statId: 'res1', family: 'R1', gen: 'suffix', essenceName: 'Perfect Essence of X', isPerfect: true, removes: true }] })
    const p = solveGuaranteedPlan({ state: normal(), targets, pools: withEss })
    const ess = p.steps.find((s) => s.method === 'essence')
    expect(ess).toBeTruthy()
    expect(ess!.expectedTries).toBe(1)
  })

  it('风险排序：命中率低的目标排在前面', () => {
    const targets = [
      T({ targetId: 's|res1', statId: 'res1', family: 'R1', tier: { mode: 'minimum', tier: 1 } }), // 低概率(T1)
      T({ targetId: 's|res2', statId: 'res2', family: 'R2', tier: { mode: 'minimum', tier: 2 } })  // 高概率(T<=2)
    ]
    const p = solveGuaranteedPlan({ state: normal(), targets, pools: pools() })
    expect(p.steps[0].expectedTries).toBeGreaterThanOrEqual(p.steps[1].expectedTries)
  })
})
