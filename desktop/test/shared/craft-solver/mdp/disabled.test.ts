/**
 * solveMdp opts.disabled 禁用通货/预兆单测：命中任一禁用英文名的动作整体从状态图剔除。
 * 判定复用 mdpCostItems（唯一事实来源）；断言禁用后全图无该通货、且不影响未涉及动作的 V 值。
 * author: wangjie
 */
import { describe, expect, it } from 'vitest'
import { solveMdp } from '@shared/craft-solver/mdp/solve'
import { mdpCostItems } from '@shared/craft-solver/mdp/cost'
import type { MdpSolution } from '@shared/craft-solver/mdp/solve'
import type { CraftAffixInstance, CraftItemState, CraftRoutePools, TargetAffixSpec, SolMod } from '@shared/craft-solver'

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

// 全图所有动作用到的通货英文名集合（mdpCostItems 汇总）
const graphCurrencies = (sol: MdpSolution, targets: TargetAffixSpec[], pool: CraftRoutePools, base: string): Set<string> => {
  const set = new Set<string>()
  for (const n of sol.nodes) if (n) for (const a of n.actions) for (const it of mdpCostItems(a.action, targets, pool, base)) set.add(it.currency)
  return set
}

describe('MDP 禁用通货/预兆(opts.disabled)', () => {
  it('禁用悉妮蔻拉的发丝(Hinekora\'s Lock):全图无任何预知动作', () => {
    // 单后缀目标、命中率极低(1/400) → 预知(发丝)本是有力候选，禁用后不应再出现
    const tg = [T({ targetId: 't1', statId: 'a', family: 'A', gen: 'suffix' })]
    const p = pools({ normal: [mod({ statId: 'a', family: 'A', weight: 1 }), mod({ statId: 'f', family: 'F', weight: 399 })] })
    const base = solveMdp({ state: state({}), targets: tg, pools: p })
    const off = solveMdp({ state: state({}), targets: tg, pools: p }, { disabled: ["Hinekora's Lock"] })
    // 对照:未禁用时发丝确实进图（证明该测试有意义）
    expect(graphCurrencies(base, tg, p, 'Ring').has("Hinekora's Lock")).toBe(true)
    // 禁用后全图无发丝，且无任何 action.lock
    expect(graphCurrencies(off, tg, p, 'Ring').has("Hinekora's Lock")).toBe(false)
    for (const n of off.nodes) if (n) for (const a of n.actions) expect(a.action.lock ?? false).toBe(false)
    expect(off.solvable).toBe(true) // 剔除发丝后仍可解（普通崇高/混沌重摇）
  })

  it('禁用破裂石(Fracturing Orb):全图无分裂动作', () => {
    // 2 目标(A后缀已命中 / B前缀待补)，底材 4 词满足分裂前置(total≥4 且有 hit) → fracture 会被枚举
    const tg = [
      T({ targetId: 'tA', statId: 'a', family: 'A', gen: 'suffix', tier: { mode: 'minimum', tier: 1 } }),
      T({ targetId: 'tB', statId: 'b', family: 'B', gen: 'prefix', tier: { mode: 'minimum', tier: 1 } }),
    ]
    const st = state({
      prefix: [affix({ statId: 'x', family: 'X', gen: 'prefix' }), affix({ statId: 'y', family: 'Y', gen: 'prefix' })],
      suffix: [affix({ statId: 'a', family: 'A', gen: 'suffix', tier: 1 }), affix({ statId: 'z', family: 'Z', gen: 'suffix' })],
    })
    const p = pools({ normal: [mod({ statId: 'b', family: 'B', gen: 'prefix', weight: 100 }), mod({ statId: 'fill', family: 'FILL', gen: 'prefix', weight: 100 })] })
    const base = solveMdp({ state: st, targets: tg, pools: p })
    const off = solveMdp({ state: st, targets: tg, pools: p }, { disabled: ['Fracturing Orb'] })
    expect(base.nodes.some((n) => n && n.actions.some((a) => a.action.kind === 'fracture'))).toBe(true)
    expect(off.nodes.some((n) => n && n.actions.some((a) => a.action.kind === 'fracture'))).toBe(false)
    expect(graphCurrencies(off, tg, p, 'Ring').has('Fracturing Orb')).toBe(false)
  })

  it('禁用一个图中从未用到的通货(破裂石)不改变 V 值', () => {
    // 单目标小图不触发分裂 → 禁用破裂石对起点期望成本无影响
    const tg = [T({ targetId: 't1', statId: 'a', family: 'A', gen: 'suffix' })]
    const p = pools({ normal: [mod({ family: 'A', weight: 100 }), mod({ statId: 'fill', family: 'FILL', weight: 300 })] })
    const base = solveMdp({ state: state({}), targets: tg, pools: p })
    const off = solveMdp({ state: state({}), targets: tg, pools: p }, { disabled: ['Fracturing Orb'] })
    expect(off.value[off.startId]).toBeCloseTo(base.value[base.startId], 9)
    expect(off.states).toBe(base.states)
  })

  it('costOf 返回非有限值(缺价)的动作不入图', () => {
    const tg = [T({ targetId: 't1', statId: 'a', family: 'A', gen: 'suffix' })]
    const p = pools({ normal: [mod({ statId: 'a', family: 'A', weight: 1 }), mod({ statId: 'f', family: 'F', weight: 399 })] })
    const noLock = (a: Parameters<typeof mdpCostItems>[0]): number =>
      mdpCostItems(a, tg, p, 'Ring').some((it) => it.currency === "Hinekora's Lock") ? Infinity : 1
    const off = solveMdp({ state: state({}), targets: tg, pools: p }, { costOf: noLock })
    expect(graphCurrencies(off, tg, p, 'Ring').has("Hinekora's Lock")).toBe(false)
    expect(off.solvable).toBe(true)
  })
})
