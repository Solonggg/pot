import { describe, expect, it } from 'vitest'
import { solveMdp } from '@shared/craft-solver/mdp/solve'
import { extractPlan, extractTopPlans } from '@shared/craft-solver/mdp/plan'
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

describe('MDP 操作手册(阶段⑤)', () => {
  it('单后缀目标:1 步(崇高),期望总次数 = V(start)', () => {
    // source:'normal'——聚焦崇高基础行为(亵渎揭示池并入 normal 后,'any' 目标单位成本下被亵渎锚支配)
    const input: CraftRouteInput = { state: state({}), targets: [T({ targetId: 't1', statId: 'a', family: 'A', gen: 'suffix', source: 'normal' })], pools: pools({ normal: [mod({ family: 'A', weight: 100 }), mod({ statId: 'fill', family: 'FILL', weight: 300 })] }) }
    const plan = extractPlan(solveMdp(input))
    expect(plan.solvable).toBe(true)
    expect(plan.steps.length).toBe(1)
    expect(plan.steps[0].action.kind).toBe('exalt')
    expect(plan.steps[0].forwardProb).toBeGreaterThan(100 / 400) // 强效崇高(加2词)命中率 > 基础单词 0.25
    expect(plan.expectedTotal).toBeGreaterThan(1)
  })

  it('精髓覆盖:1 步(精髓),前进概率 1(必成)', () => {
    const ess: SolEssence[] = [{ statId: 'a', family: 'A', gen: 'suffix', essenceName: 'Essence of A', isPerfect: false, removes: false }]
    const input: CraftRouteInput = { state: state({ rarity: 'magic', suffix: [affix({ statId: 'z', family: 'Z' })] }), targets: [T({ targetId: 't1', statId: 'a', family: 'A', gen: 'suffix', tier: { mode: 'any' } })], pools: pools({ essence: ess, normal: [mod({ family: 'A', weight: 100 }), mod({ statId: 'fill', family: 'FILL', weight: 900 })] }) }
    const plan = extractPlan(solveMdp(input))
    expect(plan.steps.length).toBe(1)
    expect(plan.steps[0].action.kind).toBe('essence')
    expect(plan.steps[0].forwardProb).toBeCloseTo(1)
    expect(plan.expectedTotal).toBeCloseTo(1)
  })

  it('双目标(前缀+后缀):2 步,顺序为 MDP 输出', () => {
    const tg = [T({ targetId: 'tp', statId: 'p', family: 'P', gen: 'prefix' }), T({ targetId: 'ts', statId: 's', family: 'S', gen: 'suffix' })]
    const input: CraftRouteInput = {
      state: state({}), targets: tg,
      pools: pools({ normal: [mod({ statId: 'p', family: 'P', gen: 'prefix', weight: 100 }), mod({ statId: 'fp', family: 'FP', gen: 'prefix', weight: 100 }), mod({ statId: 's', family: 'S', gen: 'suffix', weight: 100 }), mod({ statId: 'fs', family: 'FS', gen: 'suffix', weight: 100 })] }),
    }
    const plan = extractPlan(solveMdp(input))
    expect(plan.solvable).toBe(true)
    expect(plan.steps.length).toBe(2)
    expect(plan.expectedTotal).toBeGreaterThan(2)
  })

  it('腐化未达成:unsolvable,无步骤', () => {
    const input: CraftRouteInput = { state: state({ corrupted: true }), targets: [T({ targetId: 't1', statId: 'a', family: 'A', gen: 'suffix' })], pools: pools({ normal: [mod({ family: 'A' })] }) }
    const plan = extractPlan(solveMdp(input))
    expect(plan.solvable).toBe(false)
    expect(plan.steps).toEqual([])
  })

  it('成本模式:costOf=通货价 → 期望值是成本(单通货 = 次数×单价)', () => {
    const input: CraftRouteInput = { state: state({}), targets: [T({ targetId: 't1', statId: 'a', family: 'A', gen: 'suffix' })], pools: pools({ normal: [mod({ family: 'A', weight: 100 }), mod({ statId: 'fill', family: 'FILL', weight: 300 })] }) }
    const tries = extractPlan(solveMdp(input, { costOf: () => 1 })).expectedTotal
    const cost = extractPlan(solveMdp(input, { costOf: () => 10 })).expectedTotal
    expect(cost).toBeCloseTo(tries * 10)
  })

  it('非前进最优步不截断手册:后缀满槽先湮灭腾位(不增命中)再崇高,手册展开两步', () => {
    // 旧版 walkPolicy 遇"最优步无前进分支"(湮灭删词 hitCount 不变)即 break → 手册只剩 1 步;
    // 修复后沿 V 最小后继继续,必须展开到真正命中目标的步骤
    const tg = [T({ targetId: 't1', statId: 'a', family: 'A', gen: 'suffix' })]
    const full = state({ suffix: [affix({ statId: 'z1', family: 'Z1' }), affix({ statId: 'z2', family: 'Z2' }), affix({ statId: 'z3', family: 'Z3' })] })
    const input: CraftRouteInput = { state: full, targets: tg, pools: pools({ normal: [mod({ statId: 'a', family: 'A', weight: 100 }), mod({ statId: 'fill', family: 'FILL', weight: 100 })] }) }
    // 混沌天价、湮灭/崇高便宜 → 最优 = 湮灭腾位(非前进) + 崇高命中
    const plan = extractPlan(solveMdp(input, { costOf: (a) => (a.kind === 'chaos' ? 1e6 : 1) }))
    expect(plan.solvable).toBe(true)
    expect(plan.steps[0].action.kind).toBe('annul')
    expect(plan.steps[0].forwardProb).toBe(0) // 非前进步
    expect(plan.steps.length).toBeGreaterThanOrEqual(2) // 不再 1 步截断
    expect(plan.steps.some((s) => s.forwardProb > 0)).toBe(true) // 主线含真正逼近目标的步骤
  })

  it('Top-N:不同首动作方案按期望成本升序,最优首动作=精髓必成', () => {
    const ess: SolEssence[] = [{ statId: 'a', family: 'A', gen: 'suffix', essenceName: 'Essence of A', isPerfect: false, removes: false }]
    const input: CraftRouteInput = { state: state({ rarity: 'magic', suffix: [affix({ statId: 'z', family: 'Z' })] }), targets: [T({ targetId: 't1', statId: 'a', family: 'A', gen: 'suffix', tier: { mode: 'any' } })], pools: pools({ essence: ess, normal: [mod({ family: 'A', weight: 100 }), mod({ statId: 'fill', family: 'FILL', weight: 900 })] }) }
    const tops = extractTopPlans(solveMdp(input, { costOf: () => 1 }), 3)
    expect(tops.length).toBeGreaterThanOrEqual(1)
    for (let i = 1; i < tops.length; i++) expect(tops[i].expectedTotal).toBeGreaterThanOrEqual(tops[i - 1].expectedTotal)
    expect(tops[0].steps[0].action.kind).toBe('essence')
  })
})
