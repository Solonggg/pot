import { describe, expect, it } from 'vitest'
import { applyMacro } from '@shared/craft-solver/mdp/macro'
import { transition } from '@shared/craft-solver/mdp/step'
import { toAbstract } from '@shared/craft-solver/mdp/state'
import type { MdpContext } from '@shared/craft-solver/mdp/transition'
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
  tier: { mode: 'minimum', tier: 2 }, source: 'any', required: true, ...o,
})
const mod = (o: Partial<SolMod>): SolMod => ({ statId: 'a', family: 'A', gen: 'suffix', tier: 1, ilvl: 80, weight: 100, ...o })
const pools = (o: Partial<CraftRoutePools> = {}): CraftRoutePools => ({ normal: [], desecrated: [], essence: [], socket: [], ...o })
const tg = [T({ targetId: 't1', statId: 'a', family: 'A', gen: 'suffix' })]
const ctx = (o: Partial<CraftRoutePools> = {}): MdpContext => ({ targets: tg, itemLevel: 82, pools: pools(o) })

describe('MDP 宏边(阶段③)', () => {
  it('精髓:magic→rare + 命中目标 + 占制造槽(prob=1)', () => {
    const s = toAbstract(state({ rarity: 'magic', suffix: [affix({ statId: 'z', family: 'Z' })] }), tg)
    const ts = applyMacro(s, { kind: 'essence', label: '精髓', gen: 'suffix', targetId: 't1' }, ctx())
    expect(ts.length).toBe(1)
    expect(ts[0].prob).toBe(1)
    expect(ts[0].next.rarity).toBe('rare')
    expect(ts[0].next.targetHits[0]).toBe('hit')
    expect(ts[0].next.craftedUsed).toBe(true)
  })

  it('完美精髓:命中目标 + 占制造槽 + 移一填充', () => {
    const s = toAbstract(state({ suffix: [affix({ statId: 'z', family: 'Z' })] }), tg) // 1 填充
    const ts = applyMacro(s, { kind: 'perfect-essence', label: '完美精髓', gen: 'suffix', targetId: 't1' }, ctx())
    expect(ts[0].next.targetHits[0]).toBe('hit')
    expect(ts[0].next.craftedUsed).toBe(true)
    expect(ts[0].next.suffixFill).toBe(0)
  })

  it('亵渎:命中目标 + 占亵渎槽', () => {
    const ts = applyMacro(toAbstract(state({}), tg), { kind: 'desecrate', label: '遗骨亵渎', gen: 'suffix', targetId: 't1' }, ctx())
    expect(ts[0].next.targetHits[0]).toBe('hit')
    expect(ts[0].next.desecratedUsed).toBe(true)
  })

  it('非宏边动作 → applyMacro 空', () => {
    expect(applyMacro(toAbstract(state({}), tg), { kind: 'exalt', label: '崇高石', gen: 'suffix' }, ctx())).toEqual([])
  })

  it('step 统一分发:宏边走 macro、随机走 transition', () => {
    const s = toAbstract(state({}), tg)
    const macroT = transition(s, { kind: 'desecrate', label: '遗骨亵渎', gen: 'suffix', targetId: 't1' }, ctx({ desecrated: [mod({ family: 'A' })] }))
    expect(macroT[0].next.desecratedUsed).toBe(true)
    const exaltT = transition(s, { kind: 'exalt', label: '崇高石', gen: 'suffix' }, ctx({ normal: [mod({ family: 'A', weight: 100 })] }))
    expect(exaltT.length).toBeGreaterThan(0)
  })
})
