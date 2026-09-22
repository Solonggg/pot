import { describe, expect, it } from 'vitest'
import { solveMdp, type MdpSolution } from '@shared/craft-solver/mdp/solve'
import { extractPlan } from '@shared/craft-solver/mdp/plan'
import type { CraftAffixInstance, CraftItemState, CraftRouteInput, CraftRoutePools, TargetAffixSpec, SolMod, SolEssence } from '@shared/craft-solver'

// 起点最优动作 kind(policy 为 id→动作下标)
const startKind = (sol: MdpSolution): string | undefined => {
  const j = sol.policy[sol.startId]
  return j >= 0 ? sol.nodes[sol.startId].actions[j].action.kind : undefined
}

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
  // source:'normal' = 只由普通加词命中(排除亵渎必成锚等替代路线,单测聚焦崇高/混沌基础行为;
  // 亵渎揭示池并入 normal 后,'any' 目标在单位成本下会被亵渎锚支配)
  const tg = [T({ targetId: 't1', statId: 'a', family: 'A', gen: 'suffix', source: 'normal' })]

  it('单后缀目标:求出有限期望步数,首步崇高该侧', () => {
    const input: CraftRouteInput = { state: state({}), targets: tg, pools: pools({ normal: [mod({ family: 'A', weight: 100 }), mod({ statId: 'fill', family: 'FILL', weight: 300 })] }) }
    const sol = solveMdp(input)
    expect(sol.solvable).toBe(true)
    const v = sol.value[sol.startId]
    expect(v).toBeGreaterThan(0)
    expect(v).toBeLessThan(30)
    expect(startKind(sol)).toBe('exalt')
  })

  it('命中率越高,期望步数越少(0.5 命中 < 0.25 命中)', () => {
    const easy: CraftRouteInput = { state: state({}), targets: tg, pools: pools({ normal: [mod({ family: 'A', weight: 100 }), mod({ statId: 'fill', family: 'FILL', weight: 100 })] }) }
    const hard: CraftRouteInput = { state: state({}), targets: tg, pools: pools({ normal: [mod({ family: 'A', weight: 100 }), mod({ statId: 'fill', family: 'FILL', weight: 900 })] }) }
    const e = solveMdp(easy), h = solveMdp(hard)
    expect(e.value[e.startId]).toBeLessThan(h.value[h.startId])
  })

  it('有精髓覆盖:1 步必成,策略选精髓(magic 起点)', () => {
    const ess: SolEssence[] = [{ statId: 'a', family: 'A', gen: 'suffix', essenceName: 'Essence of A', isPerfect: false, removes: false }]
    const input: CraftRouteInput = { state: state({ rarity: 'magic', suffix: [affix({ statId: 'z', family: 'Z' })] }), targets: [T({ targetId: 't1', statId: 'a', family: 'A', gen: 'suffix', tier: { mode: 'any' } })], pools: pools({ essence: ess, normal: [mod({ family: 'A', weight: 100 }), mod({ statId: 'fill', family: 'FILL', weight: 900 })] }) }
    const sol = solveMdp(input)
    expect(sol.value[sol.startId]).toBeCloseTo(1)
    expect(startKind(sol)).toBe('essence')
  })

  it('已达成:起点即 goal,期望步数 0', () => {
    const input: CraftRouteInput = { state: state({ suffix: [affix({ statId: 'a', family: 'A', tier: 1 })] }), targets: tg, pools: pools({ normal: [mod({ family: 'A' })] }) }
    const sol = solveMdp(input)
    expect(sol.value[sol.startId]).toBe(0)
  })

  it('状态图有限且规模可控(单目标 < 100 状态)', () => {
    const input: CraftRouteInput = { state: state({}), targets: tg, pools: pools({ normal: [mod({ family: 'A', weight: 100 }), mod({ statId: 'fill', family: 'FILL', weight: 300 })] }) }
    const sol = solveMdp(input)
    expect(sol.states).toBeGreaterThan(1)
    expect(sol.states).toBeLessThan(100)
  })

  it('闭式对拍:单目标 p=1/400 纯基础崇高/混沌重试 → V=400(几何期望,策略迭代精确解)', () => {
    // 空 rare,成本把非基础变体(盛大/预知/定向/削切/瑟雷…)定为天价 → 只剩基础崇高+满槽基础混沌。
    // 手算闭式:满槽 V3 = 1/p = 400(混沌重试自环折叠);V2 = 1+(1-p)·V3 = 400;同理 V1=V0=400。
    const p400 = pools({ normal: [mod({ statId: 'a', family: 'A', weight: 1 }), mod({ statId: 'f', family: 'F', weight: 399 })] })
    const basic = (a: { kind: string; greater?: boolean; lock?: boolean; minFloor?: number; homogenising?: boolean; removal?: string; gen?: string; annulCount?: number }): boolean =>
      (a.kind === 'exalt' && !a.greater && !a.lock && !a.minFloor && !a.homogenising) ||
      (a.kind === 'chaos' && !a.removal && !a.lock && !a.minFloor)
    const sol = solveMdp({ state: state({}), targets: tg, pools: p400 }, { costOf: (a) => (basic(a) ? 1 : 1e9) })
    expect(sol.converged).toBe(true)
    expect(sol.value[sol.startId]).toBeCloseTo(400.0, 1)
  })

  it('未收敛保护:converged=false 时 solvable 必为 false(不产出假值假策略)', () => {
    const input: CraftRouteInput = { state: state({}), targets: tg, pools: pools({ normal: [mod({ family: 'A', weight: 100 }), mod({ statId: 'fill', family: 'FILL', weight: 300 })] }) }
    const sol = solveMdp(input, { maxIter: 0 }) // 0 轮策略迭代 → 必未收敛
    expect(sol.converged).toBe(false)
    expect(sol.solvable).toBe(false)
  })

  it('成本模式:costOf 差异化定价改变策略(崇高贵 → 改走混沌)', () => {
    // 两动作都能命中:exalt(直接加)与 chaos(删+加)。exalt 定价 1000、chaos 定价 1 → 策略应选便宜的混沌
    const pl = pools({ normal: [mod({ statId: 'a', family: 'A', weight: 100 }), mod({ statId: 'f', family: 'F', weight: 100 })] })
    const st = state({ prefix: [affix({ statId: 'z', family: 'Z', gen: 'prefix' })] })
    const cheapChaos = solveMdp({ state: st, targets: tg, pools: pl }, { costOf: (a) => (a.kind === 'chaos' ? 1 : 1000) })
    expect(startKind(cheapChaos)).toBe('chaos')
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
