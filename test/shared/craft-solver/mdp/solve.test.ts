import { describe, expect, it } from 'vitest'
import { solveMdp } from '@shared/craft-solver/mdp/solve'
import { extractPlan } from '@shared/craft-solver/mdp/plan'
import type { CraftAffixInstance, CraftItemState, CraftRouteInput, CraftRoutePools, TargetAffixSpec, SolMod, SolEssence } from '@shared/craft-solver'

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

describe('MDP 价值迭代(阶段④)', () => {
  const tg = [T({ targetId: 't1', statId: 'a', family: 'A', gen: 'suffix' })]

  it('单后缀目标:求出有限期望步数,首步崇高该侧', () => {
    const input: CraftRouteInput = { state: state({}), targets: tg, pools: pools({ normal: [mod({ family: 'A', weight: 100 }), mod({ statId: 'fill', family: 'FILL', weight: 300 })] }) }
    const sol = solveMdp(input)
    expect(sol.solvable).toBe(true)
    const v = sol.value.get(sol.startSig)!
    expect(v).toBeGreaterThan(0)
    expect(v).toBeLessThan(30)
    expect(sol.policy.get(sol.startSig)?.kind).toBe('exalt')
  })

  it('命中率越高,期望步数越少(0.5 命中 < 0.25 命中)', () => {
    const easy: CraftRouteInput = { state: state({}), targets: tg, pools: pools({ normal: [mod({ family: 'A', weight: 100 }), mod({ statId: 'fill', family: 'FILL', weight: 100 })] }) }
    const hard: CraftRouteInput = { state: state({}), targets: tg, pools: pools({ normal: [mod({ family: 'A', weight: 100 }), mod({ statId: 'fill', family: 'FILL', weight: 900 })] }) }
    expect(solveMdp(easy).value.get(solveMdp(easy).startSig)!).toBeLessThan(solveMdp(hard).value.get(solveMdp(hard).startSig)!)
  })

  it('有精髓覆盖:1 步必成,策略选精髓(magic 起点)', () => {
    const ess: SolEssence[] = [{ statId: 'a', family: 'A', gen: 'suffix', essenceName: 'Essence of A', isPerfect: false, removes: false }]
    const input: CraftRouteInput = { state: state({ rarity: 'magic', suffix: [affix({ statId: 'z', family: 'Z' })] }), targets: [T({ targetId: 't1', statId: 'a', family: 'A', gen: 'suffix', tier: { mode: 'any' } })], pools: pools({ essence: ess, normal: [mod({ family: 'A', weight: 100 }), mod({ statId: 'fill', family: 'FILL', weight: 900 })] }) }
    const sol = solveMdp(input)
    expect(sol.value.get(sol.startSig)).toBeCloseTo(1)
    expect(sol.policy.get(sol.startSig)?.kind).toBe('essence')
  })

  it('已达成:起点即 goal,期望步数 0', () => {
    const input: CraftRouteInput = { state: state({ suffix: [affix({ statId: 'a', family: 'A', tier: 1 })] }), targets: tg, pools: pools({ normal: [mod({ family: 'A' })] }) }
    const sol = solveMdp(input)
    expect(sol.value.get(sol.startSig)).toBe(0)
  })

  it('状态图有限且规模可控(单目标 < 100 状态)', () => {
    const input: CraftRouteInput = { state: state({}), targets: tg, pools: pools({ normal: [mod({ family: 'A', weight: 100 }), mod({ statId: 'fill', family: 'FILL', weight: 300 })] }) }
    const sol = solveMdp(input)
    expect(sol.states).toBeGreaterThan(1)
    expect(sol.states).toBeLessThan(100)
  })

  it('socket 目标(source=socket):符文镶嵌宏边可解、1 步必成', () => {
    const sk = [T({ targetId: 'sk', statId: 'rune1', family: 'R', gen: 'suffix', source: 'socket' })]
    const input: CraftRouteInput = { state: state({}), targets: sk, pools: pools({ socket: [{ statId: 'rune1', name: 'Rune' }] }) }
    const sol = solveMdp(input)
    expect(sol.solvable).toBe(true)
    expect(extractPlan(sol).steps[0].action.kind).toBe('socket')
  })

  it('source=socket 目标不被普通加词虚假命中(无 socket 池 → 不可解)', () => {
    const sk = [T({ targetId: 'sk', statId: 'rune1', family: 'R', gen: 'suffix', source: 'socket' })]
    const input: CraftRouteInput = { state: state({}), targets: sk, pools: pools({ normal: [mod({ statId: 'rune1', family: 'R', weight: 100 })] }) }
    expect(solveMdp(input).solvable).toBe(false)
  })
})
