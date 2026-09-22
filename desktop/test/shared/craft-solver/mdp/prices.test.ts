/**
 * 价格接线单测：mirror worker 的 costOf 公式（mdpCostItems × 单价，缺价兜底 1），
 * 断言 a) 价格改变最优策略 kind；b) 缺价通货被收集。
 * author: wangjie
 */
import { describe, expect, it } from 'vitest'
import { solveMdp, type MdpSolution } from '@shared/craft-solver/mdp/solve'
import { mdpCostItems } from '@shared/craft-solver/mdp/cost'
import type { MdpAction } from '@shared/craft-solver/mdp/actions'

// 起点最优动作 kind(policy 为 id→动作下标)
const startKind = (sol: MdpSolution): string | undefined => {
  const j = sol.policy[sol.startId]
  return j >= 0 ? sol.nodes[sol.startId].actions[j].action.kind : undefined
}
import type { CraftAffixInstance, CraftItemState, CraftRoutePools, TargetAffixSpec, SolMod, SolEssence } from '@shared/craft-solver'

let seq = 0
const affix = (o: Partial<CraftAffixInstance>): CraftAffixInstance => ({
  instanceId: `a${seq++}`, statId: 's', family: 'F', gen: 'suffix', tier: 1, ilvl: 80, weight: 100,
  source: 'normal', fractured: false, crafted: false, corrupted: false, label: 'x', ...o,
})
const state = (o: Partial<CraftItemState>): CraftItemState => ({
  baseCode: 'Ring', itemLevel: 82, rarity: 'rare', corrupted: false,
  prefix: [], suffix: [], sockets: [], craftedUsed: false, desecratedUsed: false, ...o,
})
const T = (o: Partial<TargetAffixSpec>): TargetAffixSpec => ({
  targetId: 't', statId: 's', family: 'F', gen: 'suffix', label: 'x',
  tier: { mode: 'minimum', tier: 1 }, source: 'any', required: true, ...o,
})
const mod = (o: Partial<SolMod>): SolMod => ({ statId: 'a', family: 'A', gen: 'suffix', tier: 1, ilvl: 80, weight: 100, ...o })
const pools = (o: Partial<CraftRoutePools> = {}): CraftRoutePools => ({ normal: [], desecrated: [], essence: [], socket: [], ...o })

// worker 同款 costOf：通货英文名→单价，缺价兜底 1，同时收集缺价名
const costFrom = (prices: Record<string, number>, targets: TargetAffixSpec[], pool: CraftRoutePools, base: string, missing?: Set<string>) =>
  (a: MdpAction): number => mdpCostItems(a, targets, pool, base).reduce((s, it) => {
    const p = prices[it.currency]
    if (p == null) missing?.add(it.currency)
    return s + it.count * (p ?? 1)
  }, 0)

describe('MDP 价格接线(worker costOf 公式)', () => {
  const ess: SolEssence[] = [{ statId: 'a', family: 'A', gen: 'suffix', essenceName: 'Essence of A', isPerfect: false, removes: false }]
  const st = state({ rarity: 'magic', suffix: [affix({ statId: 'z', family: 'Z' })] })
  const tg = [T({ targetId: 't1', statId: 'a', family: 'A', gen: 'suffix', tier: { mode: 'any' } })]
  const pool = pools({ essence: ess, normal: [mod({ family: 'A', weight: 100 }), mod({ statId: 'f', family: 'FILL', weight: 900 }), mod({ statId: 'b', family: 'B', gen: 'prefix', weight: 100 })] })

  it('精髓便宜 → 走 1 步精髓；精髓天价 → 弃精髓改走其它通货', () => {
    const cheapEss = solveMdp({ state: st, targets: tg, pools: pool },
      { costOf: costFrom({ 'Essence of A': 0.5, 'Regal Orb': 5, 'Exalted Orb': 5 }, tg, pool, 'Ring') })
    expect(startKind(cheapEss)).toBe('essence')

    const dearEss = solveMdp({ state: st, targets: tg, pools: pool },
      { costOf: costFrom({ 'Essence of A': 5000, 'Regal Orb': 0.1, 'Exalted Orb': 0.1 }, tg, pool, 'Ring') })
    expect(startKind(dearEss)).not.toBe('essence')
    expect(dearEss.solvable).toBe(true)
  })

  it('缺价通货被 costOf 收集(泛价表只给精髓,崇高/富豪等缺价按 1 兜底)', () => {
    const missing = new Set<string>()
    const sol = solveMdp({ state: st, targets: tg, pools: pool },
      { costOf: costFrom({ 'Essence of A': 1 }, tg, pool, 'Ring', missing) })
    expect(sol.solvable).toBe(true)
    // 精髓有价 → 不在缺价集；崇高/富豪/湮灭等未给价 → 被收集
    expect(missing.has('Essence of A')).toBe(false)
    expect(missing.size).toBeGreaterThan(0)
    expect([...missing].some((c) => c.includes('Orb'))).toBe(true)
  })
})
