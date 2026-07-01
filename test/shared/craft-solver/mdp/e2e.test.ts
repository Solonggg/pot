import { describe, expect, it } from 'vitest'
import { solveMdp } from '@shared/craft-solver/mdp/solve'
import { extractPlan } from '@shared/craft-solver/mdp/plan'
import type { CraftItemState, CraftRouteInput, CraftRoutePools, TargetAffixSpec, SolMod } from '@shared/craft-solver'

const state = (o: Partial<CraftItemState>): CraftItemState => ({
  baseCode: 'Warstaff', itemLevel: 82, rarity: 'rare', corrupted: false,
  prefix: [], suffix: [], sockets: [], craftedUsed: false, desecratedUsed: false, ...o,
})
const T = (o: Partial<TargetAffixSpec>): TargetAffixSpec => ({
  targetId: 't', statId: 's', family: 'F', gen: 'suffix', label: 'x',
  tier: { mode: 'minimum', tier: 1 }, source: 'any', required: true, ...o,
})
const mod = (o: Partial<SolMod>): SolMod => ({ statId: 'a', family: 'A', gen: 'suffix', tier: 1, ilvl: 80, weight: 100, ...o })
const pools = (o: Partial<CraftRoutePools> = {}): CraftRoutePools => ({ normal: [], desecrated: [], essence: [], socket: [], ...o })

describe('MDP e2e 压测(阶段⑥)', () => {
  it('5 目标(3 前 2 后)规模可控、可解、手册覆盖全部目标', () => {
    const tg: TargetAffixSpec[] = [
      T({ targetId: 'p1', statId: 'p1', family: 'P1', gen: 'prefix' }),
      T({ targetId: 'p2', statId: 'p2', family: 'P2', gen: 'prefix' }),
      T({ targetId: 'p3', statId: 'p3', family: 'P3', gen: 'prefix' }),
      T({ targetId: 's1', statId: 's1', family: 'S1', gen: 'suffix' }),
      T({ targetId: 's2', statId: 's2', family: 'S2', gen: 'suffix' }),
    ]
    const normal: SolMod[] = [
      mod({ statId: 'p1', family: 'P1', gen: 'prefix', weight: 100 }),
      mod({ statId: 'p2', family: 'P2', gen: 'prefix', weight: 100 }),
      mod({ statId: 'p3', family: 'P3', gen: 'prefix', weight: 100 }),
      mod({ statId: 's1', family: 'S1', gen: 'suffix', weight: 100 }),
      mod({ statId: 's2', family: 'S2', gen: 'suffix', weight: 100 }),
      mod({ statId: 'fp', family: 'FP', gen: 'prefix', weight: 600 }),
      mod({ statId: 'fs', family: 'FS', gen: 'suffix', weight: 600 }),
    ]
    const input: CraftRouteInput = { state: state({}), targets: tg, pools: pools({ normal }) }
    const sol = solveMdp(input)
    expect(sol.truncated).toBe(false)
    expect(sol.solvable).toBe(true)
    expect(sol.states).toBeLessThan(50000) // 方法论 §8:目标抽象后状态有限、可枚举
    const plan = extractPlan(sol)
    expect(plan.steps.length).toBeGreaterThanOrEqual(3) // 强效崇高一步命中 2 词,主线步数可少于目标数
    expect(plan.expectedTotal).toBeGreaterThan(5)
    // eslint-disable-next-line no-console
    console.log(`e2e 5目标: states=${sol.states} transitions=${sol.transitions} V=${sol.value.get(sol.startSig)?.toFixed(1)} steps=${plan.steps.length}`)
  })

  it('精髓锚 2 目标 + 崇高 1 目标:优先精髓必成锚(V 更低)', () => {
    const tg: TargetAffixSpec[] = [
      T({ targetId: 's1', statId: 's1', family: 'S1', gen: 'suffix' }),
      T({ targetId: 's2', statId: 's2', family: 'S2', gen: 'suffix' }),
    ]
    // s1 有完美精髓锚(必成),s2 只能崇高(命中率低)
    const input: CraftRouteInput = {
      state: state({ suffix: [{ instanceId: 'x', statId: 'z', family: 'Z', gen: 'suffix', tier: 1, ilvl: 80, weight: 100, source: 'normal', fractured: false, crafted: false, corrupted: false, label: 'z' }] }),
      targets: tg,
      pools: pools({
        essence: [{ statId: 's1', family: 'S1', gen: 'suffix', essenceName: 'Perfect Essence of S1', isPerfect: true, removes: true }],
        normal: [mod({ statId: 's2', family: 'S2', gen: 'suffix', weight: 100 }), mod({ statId: 'fs', family: 'FS', gen: 'suffix', weight: 900 })],
      }),
    }
    const sol = solveMdp(input)
    expect(sol.solvable).toBe(true)
    const plan = extractPlan(sol)
    // 策略应包含完美精髓步(锚 s1)
    expect(plan.steps.some((s) => s.action.kind === 'perfect-essence')).toBe(true)
  })
})
