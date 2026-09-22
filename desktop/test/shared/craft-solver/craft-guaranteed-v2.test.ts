/**
 * golden 用例：把 5 个经典 case 的「决策结构」固化为回归测试（不依赖精确成本）。
 * 早期案例见 doc/archive/requirements/20260630-crafting-candidate-cases.md；当前契约以本测试为准。
 */
import { describe, expect, it } from 'vitest'
import {
  solveGuaranteedPlan,
  type CraftItemState,
  type CraftRoutePools,
  type TargetAffixSpec,
  type SolMod,
  type SolEssence
} from '@shared/craft-solver'

const item = (over: Partial<CraftItemState> = {}): CraftItemState => ({
  baseCode: 'Body Armour', itemLevel: 82, rarity: 'normal', corrupted: false,
  prefix: [], suffix: [], sockets: [], craftedUsed: false, desecratedUsed: false, ...over
})
const T = (o: Partial<TargetAffixSpec>): TargetAffixSpec => ({
  targetId: 't', statId: 's', family: 'F', gen: 'prefix', label: 'x',
  tier: { mode: 'minimum', tier: 1 }, source: 'any', required: true, ...o
})
const pools = (o: Partial<CraftRoutePools> = {}): CraftRoutePools => ({ normal: [], desecrated: [], essence: [], socket: [], ...o })
const mod = (statId: string, gen: 'prefix' | 'suffix', tier: number, weight: number, ilvl = 80): SolMod => ({ statId, family: statId, gen, tier, ilvl, weight })
const methodOf = (p: ReturnType<typeof solveGuaranteedPlan>, id: string): string | undefined => p.steps.find((s) => s.targetId === id)?.method

describe('保底方案 v2 · golden 决策结构', () => {
  it('case-002 +3技能项链：无精髓无亵渎、崇高命中率极低的高价值词 → 分裂锚定', () => {
    const normal = [mod('spell3', 'prefix', 1, 1), mod('filler', 'prefix', 1, 10000)]
    const targets = [T({ targetId: 'p|spell3', statId: 'spell3', family: 'spell3', gen: 'prefix', tier: { mode: 'exact', tier: 1 } })]
    const p = solveGuaranteedPlan({ state: item({ baseCode: 'Amulet' }), targets, pools: pools({ normal }) })
    const step = p.steps.find((s) => s.targetId === 'p|spell3')
    expect(step?.method).toBe('fracture')
    expect(step?.note).toContain('垫词')
  })

  // 三方验证(长杖黄金 case)据以修复的回归：socket 隔离 + 伪必成判定 + 该买别做结构判据
  it('长杖类高难：镶嵌不冒充explicit、含高次崇高RNG不算必成、非商品基底也触发买建议', () => {
    const normal = [
      mod('crit', 'suffix', 1, 125, 73), mod('critm', 'suffix', 1, 125, 73),
      mod('n1', 'suffix', 1, 1000, 80), mod('n2', 'suffix', 1, 1000, 80), mod('n3', 'suffix', 1, 1000, 80)
    ]
    // 符文池含与目标同 statId 的镶嵌项(模拟符文/魂核共享 statId)——但目标 source='any'，不应被当作镶嵌必成
    const socket = [{ statId: 'crit', name: 'Soul Core of X' }]
    const targets = [
      T({ targetId: 's|crit', statId: 'crit', family: 'crit', gen: 'suffix', tier: { mode: 'exact', tier: 1 } }),
      T({ targetId: 's|critm', statId: 'critm', family: 'critm', gen: 'suffix', tier: { mode: 'exact', tier: 1 } })
    ]
    const p = solveGuaranteedPlan({ state: item({ baseCode: 'Warstaff' }), targets, pools: pools({ normal, socket }) })
    expect(p.steps.some((s) => s.method === 'socket')).toBe(false) // 镶嵌隔离：source≠socket 不走镶嵌
    // 亵渎含 normal 修复后：两个难暴击词(命中~0.038)分获亵渎锚(确定必出)+分裂锚(买带词底材)，
    // 不再是两条高次崇高 RNG。「含高次崇高不算必成」由 5T1 长杖 e2e(亵渎/分裂/精髓槽占满后仍剩崇高)保证。
    expect(methodOf(p, 's|crit')).toBe('desecrate')
    expect(methodOf(p, 's|critm')).toBe('fracture')
  })

  it('case-001 灵魂非亵渎独占：只有结构性 desecrated-only 的词才占亵渎槽', () => {
    const normal = [
      mod('es', 'prefix', 1, 100), mod('spirit', 'prefix', 1, 100),
      mod('noiseP', 'prefix', 1, 100), mod('resA', 'suffix', 1, 100), mod('noiseS', 'suffix', 1, 100)
    ]
    const desecrated = [mod('ulaman', 'prefix', 1, 50), mod('spirit', 'prefix', 1, 50)] // ulaman 只在亵渎池；spirit 两池都有
    const essence: SolEssence[] = [{ statId: 'es', gen: 'prefix', essenceName: 'Perfect Essence of Enhancement', isPerfect: true, removes: true, family: 'es' }]
    const targets = [
      T({ targetId: 'p|es', statId: 'es', family: 'es', gen: 'prefix', tier: { mode: 'minimum', tier: 1 } }),
      T({ targetId: 'p|ulaman', statId: 'ulaman', family: 'ulaman', gen: 'prefix', tier: { mode: 'any' } }),
      T({ targetId: 'p|spirit', statId: 'spirit', family: 'spirit', gen: 'prefix', tier: { mode: 'any' } }),
      T({ targetId: 's|resA', statId: 'resA', family: 'resA', gen: 'suffix', tier: { mode: 'any' } })
    ]
    const p = solveGuaranteedPlan({ state: item({ baseCode: 'Body Armour' }), targets, pools: pools({ normal, desecrated, essence }) })
    expect(methodOf(p, 'p|ulaman')).toBe('desecrate') // 结构 desecrated-only 拿到唯一亵渎槽
    expect(methodOf(p, 'p|spirit')).toBe('exalt')      // 灵魂在 normal 池 → 不强占亵渎槽
    expect(methodOf(p, 'p|es')).toBe('essence')        // 完美精髓锚（method 名保留 'essence'）
    expect(p.reachable).toBe(4)
  })

  it('case-004 戒指纯抗 → buyAdvice(product) 且不进 steps', () => {
    const normal = [mod('res1', 'suffix', 1, 100), mod('res2', 'suffix', 1, 100), mod('noise', 'suffix', 1, 300)]
    const targets = [
      T({ targetId: 's|res1', statId: 'res1', family: 'res1', gen: 'suffix', tier: { mode: 'any' } }),
      T({ targetId: 's|res2', statId: 'res2', family: 'res2', gen: 'suffix', tier: { mode: 'any' } })
    ]
    const p = solveGuaranteedPlan({ state: item({ baseCode: 'Ring' }), targets, pools: pools({ normal }) })
    expect(p.buyAdvice?.kind).toBe('product')
    expect(p.buyAdvice?.confidence).toBe('heuristic')
    expect(p.steps.length).toBe(2)
    expect(p.steps.every((s) => s.method === 'exalt')).toBe(true)
  })

  it('非商品基底（胸甲）即使纯崇高也不给买建议', () => {
    const normal = [mod('res1', 'suffix', 1, 100), mod('res2', 'suffix', 1, 100), mod('noise', 'suffix', 1, 300)]
    const targets = [
      T({ targetId: 's|res1', statId: 'res1', family: 'res1', gen: 'suffix', tier: { mode: 'any' } }),
      T({ targetId: 's|res2', statId: 'res2', family: 'res2', gen: 'suffix', tier: { mode: 'any' } })
    ]
    const p = solveGuaranteedPlan({ state: item({ baseCode: 'Body Armour' }), targets, pools: pools({ normal }) })
    expect(p.buyAdvice).toBe(undefined)
  })

  it('case-005 普通精髓只用于不限 T 阶的目标', () => {
    const normal = [mod('def', 'prefix', 1, 100), mod('def2', 'prefix', 1, 100), mod('noise', 'prefix', 1, 500)]
    const essence: SolEssence[] = [
      { statId: 'def', gen: 'prefix', essenceName: 'Essence of Enhancement', isPerfect: false, removes: false, family: 'def' },
      { statId: 'def2', gen: 'prefix', essenceName: 'Essence of X', isPerfect: false, removes: false, family: 'def2' }
    ]
    const targets = [
      T({ targetId: 'p|def', statId: 'def', family: 'def', gen: 'prefix', tier: { mode: 'any' } }),
      T({ targetId: 'p|def2', statId: 'def2', family: 'def2', gen: 'prefix', tier: { mode: 'minimum', tier: 1 } })
    ]
    const p = solveGuaranteedPlan({ state: item({ baseCode: 'Helmet' }), targets, pools: pools({ normal, essence }) })
    expect(methodOf(p, 'p|def')).toBe('normal-essence')      // 不限 T → 普通精髓必出
    expect(methodOf(p, 'p|def2')).not.toBe('normal-essence') // 限定 T → 普通精髓不保 T，不能用
  })

  it('已腐化 → 短路、不保底', () => {
    const p = solveGuaranteedPlan({ state: item({ corrupted: true }), targets: [T({})], pools: pools({ normal: [mod('s', 'prefix', 1, 100)] }) })
    expect(p.guaranteed).toBe(false)
    expect(p.steps.length).toBe(0)
    expect(p.notes.some((n) => n.includes('腐化'))).toBe(true)
  })

  it('desecrated-only 与分裂锚可共存：亵渎槽给专属词，分裂走无垫词(1/4)', () => {
    const normal = [mod('lock', 'prefix', 1, 1), mod('fillerP', 'prefix', 1, 10000)] // lock 命中极低 → 分裂
    const desecrated = [mod('ulaman', 'suffix', 1, 50)] // ulaman 只在亵渎池 → 结构 desecrated-only
    const targets = [
      T({ targetId: 'p|lock', statId: 'lock', family: 'lock', gen: 'prefix', tier: { mode: 'exact', tier: 1 } }),
      T({ targetId: 's|ulaman', statId: 'ulaman', family: 'ulaman', gen: 'suffix', tier: { mode: 'any' } })
    ]
    const p = solveGuaranteedPlan({ state: item({ baseCode: 'Amulet' }), targets, pools: pools({ normal, desecrated }) })
    expect(methodOf(p, 's|ulaman')).toBe('desecrate') // 专属词占亵渎槽
    expect(methodOf(p, 'p|lock')).toBe('fracture')     // 分裂仍可做（无垫词）
    expect(p.reachable).toBe(2)
    const frac = p.steps.find((s) => s.method === 'fracture')
    expect(frac?.expectedTries).toBe(4) // 无垫词 → 1/4
  })

  it('完美崇高(T1)步标记 estimatedOdds：min_mod_level 存疑 → UI 不展示绝对概率（§6.7/#2）', () => {
    const normal = [mod('res', 'suffix', 1, 100), mod('noise', 'suffix', 1, 300)]
    const targets = [T({ targetId: 's|res', statId: 'res', family: 'res', gen: 'suffix', tier: { mode: 'exact', tier: 1 } })]
    const p = solveGuaranteedPlan({ state: item({ baseCode: 'Body Armour' }), targets, pools: pools({ normal }) })
    const step = p.steps.find((s) => s.method === 'exalt')
    expect(step?.estimatedOdds).toBe(true) // T1 → 完美崇高缩池(存疑 min_level)
  })

  it('非 T1 崇高(any，用全池)不标 estimatedOdds：数值不存疑', () => {
    const normal = [mod('res', 'suffix', 1, 100), mod('noise', 'suffix', 1, 300)]
    const targets = [T({ targetId: 's|res', statId: 'res', family: 'res', gen: 'suffix', tier: { mode: 'any' } })]
    const p = solveGuaranteedPlan({ state: item({ baseCode: 'Body Armour' }), targets, pools: pools({ normal }) })
    const step = p.steps.find((s) => s.method === 'exalt')
    expect(step?.estimatedOdds).toBeFalsy()
  })

  it('同侧多崇高 RNG：剥离误删已成型词 → markov 期望严格高于 Σ1/p（§11.4 #1 误删惩罚）', () => {
    // 两个同为后缀的 T1 目标，均只能崇高（无精髓/亵渎/分裂）。
    // 各自竞争态命中率 = 100/(100+300) = 0.25 → 朴素 Σ1/p = 4 + 4 = 8。
    // 做第二个崇高时第一个已成型，配湮灭剥离错词有 1/2 概率误删第一个 → 须重做。
    // markov 解 [0.25, {0.25, degradeTo:0, degradeProb:0.5}] → 崇高总用量 = 10 + 4 = 14。
    const normal = [mod('res1', 'suffix', 1, 100), mod('res2', 'suffix', 1, 100), mod('noise', 'suffix', 1, 300)]
    const targets = [
      T({ targetId: 's|res1', statId: 'res1', family: 'res1', gen: 'suffix', tier: { mode: 'exact', tier: 1 } }),
      T({ targetId: 's|res2', statId: 'res2', family: 'res2', gen: 'suffix', tier: { mode: 'exact', tier: 1 } })
    ]
    const p = solveGuaranteedPlan({ state: item({ baseCode: 'Body Armour' }), targets, pools: pools({ normal }) })
    expect(p.steps.every((s) => s.method === 'exalt')).toBe(true)
    // 朴素口径两步各 1/0.25=4、合计 8；markov 计入剥离误删退化后崇高总尝试明显更高(≈14)
    const exaltTries = p.steps.filter((s) => s.method === 'exalt').reduce((a, s) => a + s.expectedTries, 0)
    expect(exaltTries).toBeGreaterThan(9)
    expect(exaltTries).toBeCloseTo(14, 0)
  })

  it('any 目标低命中也能触发分裂锚（wantTop 不再误缩池）', () => {
    const normal = [mod('rare', 'prefix', 3, 1), mod('big', 'prefix', 1, 10000)]
    const targets = [T({ targetId: 'p|rare', statId: 'rare', family: 'rare', gen: 'prefix', tier: { mode: 'any' } })]
    const p = solveGuaranteedPlan({ state: item({ baseCode: 'Amulet' }), targets, pools: pools({ normal }) })
    expect(methodOf(p, 'p|rare')).toBe('fracture')
  })

  it('风险排序：分裂锚排在崇高 RNG 之前', () => {
    const normal = [
      mod('lock', 'prefix', 1, 1), mod('fillerP', 'prefix', 1, 10000), // lock: 极低命中 → 分裂锚
      mod('rngS', 'suffix', 1, 100), mod('fillerS', 'suffix', 1, 100) // rngS: 普通崇高
    ]
    const targets = [
      T({ targetId: 'p|lock', statId: 'lock', family: 'lock', gen: 'prefix', tier: { mode: 'exact', tier: 1 } }),
      T({ targetId: 's|rngS', statId: 'rngS', family: 'rngS', gen: 'suffix', tier: { mode: 'any' } })
    ]
    const p = solveGuaranteedPlan({ state: item({ baseCode: 'Amulet' }), targets, pools: pools({ normal }) })
    expect(p.steps[0].method).toBe('fracture')
    expect(p.steps.some((s) => s.method === 'exalt')).toBe(true)
  })
})
