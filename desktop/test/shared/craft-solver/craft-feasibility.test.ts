import { describe, expect, it } from 'vitest'
import { craftFeasibility, solveCraftRoutes, type CraftRoutePools, type CraftItemState, type TargetAffixSpec, type SolMod } from '@shared/craft-solver'

const mods: SolMod[] = [
  { statId: 'life', family: 'Life', gen: 'prefix', tier: 1, ilvl: 80, weight: 100 },
  { statId: 'life', family: 'Life', gen: 'prefix', tier: 2, ilvl: 60, weight: 300 },
  { statId: 'res', family: 'Res', gen: 'suffix', tier: 1, ilvl: 80, weight: 100 },
  { statId: 'res', family: 'Res', gen: 'suffix', tier: 2, ilvl: 60, weight: 300 }
]
const pools: CraftRoutePools = {
  normal: mods, desecrated: [],
  essence: [{ statId: 'life', gen: 'prefix', essenceName: 'Perfect Essence of Body', isPerfect: true, removes: true, family: 'Life' }],
  socket: []
}
const normal = (): CraftItemState => ({ baseCode: 'Ring', itemLevel: 82, rarity: 'normal', corrupted: false, prefix: [], suffix: [], sockets: [], craftedUsed: false, desecratedUsed: false })
const T = (o: Partial<TargetAffixSpec>): TargetAffixSpec => ({ targetId: 't', statId: 'life', family: 'Life', gen: 'prefix', label: 'x', tier: { mode: 'minimum', tier: 1 }, source: 'any', required: true, ...o })

describe('craft feasibility + reachability', () => {
  it('合法单目标：从普通基底可达（点金→完美精髓 100%）', () => {
    const r = solveCraftRoutes({ state: normal(), targets: [T({ targetId: 'p|life' })], pools }, { topN: 5, maxDepth: 8, beamWidth: 120 })
    expect(r.routes.length).toBeGreaterThan(0)
    const guaranteed = r.routes.find((rt) => rt.successRate >= 0.999 && rt.steps.some((s) => s.action.includes('Perfect Essence')))
    expect(guaranteed).toBeTruthy()
  })

  it('合法双目标：从普通基底仍可达', () => {
    const r = solveCraftRoutes({ state: normal(), targets: [T({ targetId: 'p|life' }), T({ targetId: 's|res', statId: 'res', family: 'Res', gen: 'suffix' })], pools }, { topN: 5, maxDepth: 9, beamWidth: 200 })
    expect(r.routes.length).toBeGreaterThan(0)
  })

  it('超过 3 前缀 → 不合法', () => {
    const targets = ['a', 'b', 'c', 'd'].map((id, i) => T({ targetId: id, statId: `s${i}`, family: `F${i}`, gen: 'prefix' }))
    expect(craftFeasibility(targets, pools, 82).legal).toBe(false)
  })

  it('同侧重复 family → 不合法', () => {
    const targets = [T({ targetId: 'a', family: 'Life', gen: 'prefix' }), T({ targetId: 'b', family: 'Life', gen: 'prefix' })]
    expect(craftFeasibility(targets, pools, 82).reasons.some((x) => x.includes('family'))).toBe(true)
  })

  it('目标 T 阶超出物等可得 → 不合法并说明', () => {
    const r = craftFeasibility([T({ targetId: 'p|life', tier: { mode: 'exact', tier: 1 } })], pools, 70)
    expect(r.legal).toBe(false)
    expect(r.reasons.some((x) => x.includes('物品等级'))).toBe(true)
  })

  it('合法组合 feasibility.legal = true', () => {
    expect(craftFeasibility([T({ targetId: 'p|life' })], pools, 82).legal).toBe(true)
  })

  it('exact 模式：池中无该 T 阶 → 不合法（旧实现把 exact 当 minimum 会误判可行）', () => {
    const onlyT1: SolMod[] = [{ statId: 'life', family: 'Life', gen: 'prefix', tier: 1, ilvl: 80, weight: 100 }]
    const r = craftFeasibility([T({ targetId: 'p|life', tier: { mode: 'exact', tier: 2 } })], { ...pools, normal: onlyT1 }, 82)
    expect(r.legal).toBe(false)
  })
})
