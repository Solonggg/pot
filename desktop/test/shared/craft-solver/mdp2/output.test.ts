/**
 * mdp2 输出阶段单测：plan（主线与 Top-N，对拍旧 extractPlan）、explain（恒等式与结构不变式、
 * 每个目标全程净命中 1 次）、moments（闭式方差与 rollout 对拍）、candidates（禁用逐级换主力通货）。
 * 全部用小规模用例（合成池 + Warstaff 2 目标），不进重型基准。
 * author: wangjie
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { solveMdp } from '@shared/craft-solver/mdp/solve'
import { extractPlan as extractPlanOld } from '@shared/craft-solver/mdp/plan'
import { mdpCostItems } from '@shared/craft-solver/mdp/cost'
import { solve } from '@shared/craft-solver/mdp2/solve'
import { extractPlan, extractTopPlans, isSolvable } from '@shared/craft-solver/mdp2/plan'
import { extractExplain, policyContext } from '@shared/craft-solver/mdp2/explain'
import { costMoments, rollout } from '@shared/craft-solver/mdp2/moments'
import { solveCandidates } from '@shared/craft-solver/mdp2/candidates'
import { decodeState, F_HIT0 } from '@shared/craft-solver/mdp2/states'
import type { MdpAction } from '@shared/craft-solver/mdp/actions'
import type {
  CraftAffixInstance, CraftItemState, CraftRouteInput, CraftRoutePools, SolEssence, SolMod, TargetAffixSpec,
} from '@shared/craft-solver'
import { getCraftJson } from '../../../helpers/game-data'

// ═══════════ 合成用例的构造器（与旧 explain.test.ts 同法） ═══════════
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

const itemsFor = (input: CraftRouteInput) => (a: MdpAction) => mdpCostItems(a, input.targets, input.pools, input.state.baseCode)

/** 每个目标全程净命中 1 次：Σ_s μ(s)·Σ p(s→s')·(hit_k(s') − hit_k(s)) = 1 − hit_k(start) */
function netHitPerTarget(res: ReturnType<typeof solve>, ctx: ReturnType<typeof policyContext>): number[] {
  const g = res.graph
  const Tn = g.layout.targetCount
  const mu = ctx.ev.solveTransposed(ctx.csr, res.startId).value
  const fields = new Int32Array(g.layout.fieldCount)
  const hit = new Int32Array(g.stateCount * Tn)
  for (let i = 0; i < g.stateCount; i++) {
    decodeState(g.layout, g.packed[i], fields)
    for (let k = 0; k < Tn; k++) hit[i * Tn + k] = fields[F_HIT0 + k] !== 0 ? 1 : 0
  }
  const net = new Array<number>(Tn).fill(0)
  const { rowStart, col, prob } = ctx.csr
  for (let i = 0; i < g.stateCount; i++) {
    const w = mu[i]
    if (!(w > 0)) continue
    for (let e = rowStart[i]; e < rowStart[i + 1]; e++) {
      const wp = w * prob[e]
      for (let k = 0; k < Tn; k++) net[k] += wp * (hit[col[e] * Tn + k] - hit[i * Tn + k])
    }
  }
  return net
}

/** 同一恒等式的阶段输出口径：Σ阶段 uses×(gain − loss) = 1 */
function netHitFromStages(ex: { stages: { uses: number; targetGainRates: number[]; targetLossRates: number[] }[] }, tn: number): number[] {
  const net = new Array<number>(tn).fill(0)
  for (const st of ex.stages) for (let k = 0; k < tn; k++) net[k] += st.uses * (st.targetGainRates[k] - st.targetLossRates[k])
  return net
}

// ═══════════ plan / explain / moments：合成用例 ═══════════
describe('mdp2 输出阶段 合成用例', () => {
  const tg = [T({ targetId: 't1', statId: 'a', family: 'A', gen: 'suffix', source: 'normal' })]
  const p400 = pools({ normal: [mod({ statId: 'a', family: 'A', weight: 1 }), mod({ statId: 'f', family: 'F', weight: 399 })] })
  const basic = (a: MdpAction): boolean =>
    (a.kind === 'exalt' && !a.greater && !a.lock && !a.minFloor && !a.homogenising) ||
    (a.kind === 'chaos' && !a.removal && !a.lock && !a.minFloor)
  const input400: CraftRouteInput = { state: state({}), targets: tg, pools: p400 }
  const cost400 = (a: MdpAction): number => (basic(a) ? 1 : 1e9)

  it('p=1/400 几何链：Σ阶段花费=V0=400，方差 ≈ 几何分布，rollout 对得上', () => {
    const res = solve(input400, { costOf: cost400 })
    expect(res.converged).toBe(true)
    const ctx = policyContext(res)
    const ex = extractExplain(res, itemsFor(input400), ctx)!
    expect(ex).toBeTruthy()
    expect(ex.expectedTotal).toBeCloseTo(400, 0)
    expect(ex.costSum).toBeCloseTo(ex.expectedTotal, 3)
    // 期望总轮数 = Σ uses（每轮成本 1）
    expect(ex.stages.reduce((s, st) => s + st.uses, 0)).toBeCloseTo(400, 0)
    for (const st of ex.stages) {
      const { forward, stay, lateral, backward } = st.outcome
      expect(forward + stay + lateral + backward).toBeCloseTo(1, 6)
    }
    // 每个目标全程净命中 1 次（原始 CSR 口径与阶段 gain−loss 口径都要成立）
    for (const v of netHitPerTarget(res, ctx)) expect(v).toBeCloseTo(1, 6)
    for (const v of netHitFromStages(ex, tg.length)) expect(v).toBeCloseTo(1, 6)

    const sim = rollout(res, ctx, { runs: 2000, seed: 1 })!
    expect(sim.runs).toBe(2000)
    const m = costMoments(res, ctx, sim)!
    expect(m.cost.exact.mean).toBeCloseTo(400, 0)
    // 几何分布变异系数 ≈ sqrt(1-p)/1 ≈ 1
    expect(m.cost.exact.sd / m.cost.exact.mean).toBeGreaterThan(0.85)
    expect(m.cost.exact.sd / m.cost.exact.mean).toBeLessThan(1.15)
    expect(m.cost.exact.variance).toBeGreaterThan(0)
    // 2000 次、CV≈1 → 标准误约 2.2%，10% 容差
    expect(Math.abs(m.cost.sampled.mean - m.cost.exact.mean) / m.cost.exact.mean).toBeLessThan(0.1)
    // 指数型分布中位数 ≈ 0.693×均值，抽样分位必须低于均值（正态近似会给成均值）
    expect(m.cost.sampled.p50 / m.cost.exact.mean).toBeGreaterThan(0.5)
    expect(m.cost.sampled.p50 / m.cost.exact.mean).toBeLessThan(0.9)
    expect(m.runs).toBe(2000)
  })

  it('精髓 1 步必成：单阶段、方差 0、rollout 三分位相等', () => {
    const ess: SolEssence[] = [{ statId: 'a', family: 'A', gen: 'suffix', essenceName: 'Essence of A', isPerfect: false, removes: false }]
    const pl = pools({ essence: ess, normal: [mod({ family: 'A', weight: 100 }), mod({ statId: 'fill', family: 'FILL', weight: 900 })] })
    const tgAny = [T({ targetId: 't1', statId: 'a', family: 'A', gen: 'suffix', tier: { mode: 'any' } })]
    const input: CraftRouteInput = { state: state({ rarity: 'magic', suffix: [affix({ statId: 'z', family: 'Z' })] }), targets: tgAny, pools: pl }
    const res = solve(input)
    const ctx = policyContext(res)
    const ex = extractExplain(res, itemsFor(input), ctx)!
    expect(ex.stages).toHaveLength(1)
    expect(ex.stages[0].kind).toBe('essence')
    expect(ex.stages[0].uses).toBeCloseTo(1, 6)
    expect(ex.stages[0].forwardTo).toEqual([{ to: -1, prob: 1 }])
    // 一步必成：命中率 1、丢失率 0
    expect(ex.stages[0].targetGainRates).toEqual([1])
    expect(ex.stages[0].targetLossRates).toEqual([0])
    for (const v of netHitPerTarget(res, ctx)) expect(v).toBeCloseTo(1, 6)
    for (const v of netHitFromStages(ex, tgAny.length)) expect(v).toBeCloseTo(1, 6)
    const sim = rollout(res, ctx, { runs: 500, seed: 7 })!
    const m = costMoments(res, ctx, sim)!
    expect(m.ops.exact.mean).toBeCloseTo(1, 9)
    expect(m.ops.exact.variance).toBeCloseTo(0, 9)
    expect(m.ops.sampled.p10).toBe(1)
    expect(m.ops.sampled.p50).toBe(1)
    expect(m.ops.sampled.p90).toBe(1)
  })

  it('起点已达成：阶段为空、期望 0；不可解返回 null', () => {
    const done: CraftRouteInput = {
      state: state({ suffix: [affix({ statId: 'a', family: 'A', tier: 1 })] }),
      targets: tg, pools: pools({ normal: [mod({ family: 'A' })] }),
    }
    const res = solve(done)
    const ex = extractExplain(res, itemsFor(done))!
    expect(ex.stages).toHaveLength(0)
    expect(ex.expectedTotal).toBe(0)
    expect(ex.costSum).toBe(0)
    expect(extractPlan(res)).toEqual({ solvable: true, expectedTotal: 0, steps: [] })

    const sk: CraftRouteInput = {
      state: state({}),
      targets: [T({ targetId: 'sk', statId: 'rune1', family: 'R', gen: 'suffix', source: 'socket' })],
      pools: pools({ normal: [mod({ statId: 'rune1', family: 'R', weight: 100 })] }),
    }
    const bad = solve(sk)
    expect(isSolvable(bad)).toBe(false)
    expect(extractExplain(bad, itemsFor(sk))).toBeNull()
    expect(extractPlan(bad).solvable).toBe(false)
    expect(extractTopPlans(bad)).toEqual([])
  })
})

// ═══════════ Warstaff 真实池 2 目标：对拍旧 plan、候选打法 ═══════════
type Row = [string, string, number, number, number, string, string | null]
type EssRow = [string, string, string, string | null, number, number]
interface CraftClassData {
  prefix: Row[]
  suffix: Row[]
  desecrated: { prefix: Row[]; suffix: Row[] }
  essence: EssRow[]
}

const PRICES: Record<string, number> = {
  'Orb of Transmutation': 0.01, 'Orb of Augmentation': 0.05, 'Regal Orb': 0.3, 'Orb of Alchemy': 0.2,
  'Exalted Orb': 1, 'Greater Exalted Orb': 15, 'Perfect Exalted Orb': 300,
  'Chaos Orb': 0.5, 'Greater Chaos Orb': 8, 'Perfect Chaos Orb': 120,
  'Orb of Annulment': 3, 'Fracturing Orb': 25, "Hinekora's Lock": 1500,
  "Serle's Triumph": 40, "Astrid's Creativity": 40,
}
const priceFor = (name: string): number => {
  if (name in PRICES) return PRICES[name]
  if (name.startsWith('Omen')) return 20
  if (name.includes('Essence')) return 2
  return 1
}

describe('mdp2 输出阶段 Warstaff 2 目标', () => {
  let input: CraftRouteInput
  let priceTable: Record<string, number>
  beforeAll(async () => {
    const cls = ((await getCraftJson()) as unknown as { classes: Record<string, CraftClassData> }).classes.Warstaff
    const toMods = (rows: Row[], gen: 'prefix' | 'suffix'): SolMod[] =>
      rows.map((r) => ({ statId: r[6] ?? r[0], family: r[0], gen, tier: r[2], ilvl: r[3], weight: r[4] }))
    const pl: CraftRoutePools = {
      normal: [...toMods(cls.prefix, 'prefix'), ...toMods(cls.suffix, 'suffix')],
      desecrated: [...toMods(cls.desecrated.prefix, 'prefix'), ...toMods(cls.desecrated.suffix, 'suffix')],
      essence: cls.essence.map((e): SolEssence => ({
        statId: e[3], family: null, gen: e[0] === 'p' ? 'prefix' : 'suffix',
        essenceName: e[1], isPerfect: e[4] === 1, removes: e[5] === 1,
      })),
      socket: [],
    }
    const pick = (gen: 'prefix' | 'suffix', family: string, name: string): TargetAffixSpec => {
      const row = cls[gen].find((r) => r[0] === family && r[1] === name && r[2] === 1)
      if (!row) throw new Error(`missing T1 row: ${gen} ${name}`)
      return {
        targetId: `${gen}|${row[1]}|${row[0]}`, statId: row[6] ?? row[0], family: row[0], gen,
        label: `${row[1]}: ${row[5]}`, tier: { mode: 'exact', tier: 1 }, source: 'any', required: true,
      }
    }
    input = {
      state: {
        baseCode: 'Warstaff', itemLevel: 82, rarity: 'normal', corrupted: false,
        prefix: [], suffix: [], sockets: [], craftedUsed: false, desecratedUsed: false,
      },
      targets: [pick('prefix', 'PhysicalDamage', 'Flaring'), pick('suffix', 'CriticalStrikeMultiplier', 'of Destruction')],
      pools: pl,
    }
    // 候选打法用的价格表：mdpCostItems 会用到的通货全部铺平
    priceTable = { ...PRICES }
    for (const name of ['Gnawed Jawbone', 'Preserved Jawbone', 'Ancient Jawbone', 'Gnawed Rib', 'Preserved Rib', 'Ancient Rib',
      'Gnawed Collarbone', 'Preserved Collarbone', 'Ancient Collarbone', 'Preserved Cranium', 'Preserved Vertebrae']) priceTable[name] = 0.5
    for (const e of pl.essence) priceTable[e.essenceName] = 2
    for (const omen of ['Omen of Sinistral Exaltation', 'Omen of Dextral Exaltation', 'Omen of Greater Exaltation',
      'Omen of Homogenising Exaltation', 'Omen of Sinistral Erasure', 'Omen of Dextral Erasure', 'Omen of Whittling',
      'Omen of Sinistral Annulment', 'Omen of Dextral Annulment', 'Omen of Greater Annulment',
      'Omen of Sinistral Coronation', 'Omen of Dextral Coronation', 'Omen of Homogenising Coronation',
      'Omen of Sinistral Alchemy', 'Omen of Dextral Alchemy', 'Omen of Sinistral Necromancy',
      'Omen of Dextral Necromancy', 'Omen of Abyssal Echoes', 'Omen of Sinistral Crystallisation',
      'Omen of Dextral Crystallisation']) priceTable[omen] = 20
    for (const name of ["Artificer's Orb", 'Essence', 'Perfect Essence', 'Abyssal Bone']) priceTable[name] = 1
  }, 60000)

  it('主线与 Top-N：首步对拍旧 extractPlan，Top-N 首动作互不同、成本升序', () => {
    const costOf = (a: MdpAction): number =>
      mdpCostItems(a, input.targets, input.pools, input.state.baseCode).reduce((s, it) => s + it.count * priceFor(it.currency), 0)
    const oldSol = solveMdp(input, { costOf, homogenisingOk: true })
    const res = solve(input, { costOf, homogenisingOk: true })
    const plan = extractPlan(res)
    const oldPlan = extractPlanOld(oldSol)
    expect(plan.solvable).toBe(true)
    expect(plan.steps.length).toBeGreaterThan(0)
    expect(plan.steps[0].action.label).toBe(oldPlan.steps[0].action.label)
    expect(Math.abs(plan.expectedTotal - oldPlan.expectedTotal) / oldPlan.expectedTotal).toBeLessThanOrEqual(1e-5)
    // 主线每步：order 连续、forwardProb 在 [0,1]、effect 存在
    plan.steps.forEach((st, i) => {
      expect(st.order).toBe(i + 1)
      expect(st.forwardProb).toBeGreaterThanOrEqual(0)
      expect(st.forwardProb).toBeLessThanOrEqual(1 + 1e-9)
      expect(st.effect).toBeTruthy()
    })
    const tops = extractTopPlans(res, 3)
    expect(tops.length).toBeGreaterThan(1)
    expect(tops.length).toBeLessThanOrEqual(3)
    expect(new Set(tops.map((p) => p.steps[0].action.kind)).size).toBe(tops.length)
    for (let i = 1; i < tops.length; i++) expect(tops[i].expectedTotal).toBeGreaterThanOrEqual(tops[i - 1].expectedTotal)
    // 最优那条与主线同源
    expect(tops[0].expectedTotal).toBeCloseTo(plan.expectedTotal, 6)
    expect(tops[0].steps[0].action.label).toBe(plan.steps[0].action.label)
  }, 120000)

  it('过程详解：恒等式、结构不变式、每目标净命中 1 次', () => {
    const costOf = (a: MdpAction): number =>
      mdpCostItems(a, input.targets, input.pools, input.state.baseCode).reduce((s, it) => s + it.count * priceFor(it.currency), 0)
    const res = solve(input, { costOf, homogenisingOk: true })
    const ctx = policyContext(res)
    const ex = extractExplain(res, itemsFor(input), ctx)!
    expect(ex.stages.length).toBeGreaterThan(1)
    expect(Math.abs(ex.costSum - ex.expectedTotal) / ex.expectedTotal).toBeLessThan(1e-6)
    expect(ex.bill.length).toBeGreaterThan(0)
    let prevHits = -1
    const billOfStages = new Map<string, number>()
    for (const st of ex.stages) {
      expect(st.uses).toBeGreaterThan(0)
      const { forward, stay, lateral, backward } = st.outcome
      expect(forward + stay + lateral + backward).toBeCloseTo(1, 6)
      expect(st.meanHits + 1e-6).toBeGreaterThanOrEqual(prevHits)
      prevHits = st.meanHits
      expect(st.targetHitRates).toHaveLength(input.targets.length)
      expect(st.targetGainRates).toHaveLength(input.targets.length)
      expect(st.targetLossRates).toHaveLength(input.targets.length)
      // 得失率都是每次使用的概率，落在 [0,1] 且不会同时对同一目标又得又失
      for (let k = 0; k < input.targets.length; k++) {
        expect(st.targetGainRates[k]).toBeGreaterThanOrEqual(0)
        expect(st.targetLossRates[k]).toBeGreaterThanOrEqual(0)
        expect(st.targetGainRates[k] + st.targetLossRates[k]).toBeLessThanOrEqual(1 + 1e-9)
      }
      for (const link of [...st.forwardTo, ...st.lateralTo, ...st.backwardTo]) {
        expect(link.to).toBeGreaterThanOrEqual(-1)
        expect(link.to).toBeLessThan(ex.stages.length)
      }
      for (const it of st.costItems) billOfStages.set(it.currency, (billOfStages.get(it.currency) ?? 0) + it.count * st.uses)
    }
    expect(ex.bill.length).toBe(billOfStages.size)
    for (const it of ex.bill) expect(it.count).toBeCloseTo(billOfStages.get(it.currency) ?? NaN, 6)
    expect(ex.stages.some((st) => st.forwardTo.some((l) => l.to === -1))).toBe(true)
    for (const v of netHitPerTarget(res, ctx)) expect(v).toBeCloseTo(1, 6)
    // 阶段输出口径与 CSR 口径给出同一个净命中
    const netStage = netHitFromStages(ex, input.targets.length)
    netHitPerTarget(res, ctx).forEach((v, k) => expect(netStage[k]).toBeCloseTo(v, 6))
    for (const v of netStage) expect(v).toBeCloseTo(1, 6)
    // 真实池里至少有一个阶段会把已命中的目标打掉（削切/混沌），丢失率不恒为 0
    expect(ex.stages.some((st) => st.targetLossRates.some((x) => x > 1e-6))).toBe(true)
  }, 120000)

  it('候选打法：逐级禁用主力通货，成本不降、账单不含被禁通货，后续候选有热启动统计', () => {
    const { candidates } = solveCandidates(input, { prices: priceTable, homogenisingOk: true, max: 3, runs: 500, seed: 1 })
    expect(candidates.length).toBeGreaterThan(1)
    expect(candidates[0].without).toEqual([])
    for (let i = 1; i < candidates.length; i++) {
      const c = candidates[i]
      expect(c.without.length).toBeGreaterThan(0)
      // 禁用的通货不应出现在自己的账单里
      for (const w of c.without) expect(c.explain.bill.some((b) => b.currency === w)).toBe(false)
      expect(c.expectedCost).toBeGreaterThanOrEqual(candidates[i - 1].expectedCost * (1 - 1e-9))
      // 热启动：多数状态直接沿用上一候选的动作
      expect(c.stats.warmKept + c.stats.warmPicked).toBeGreaterThan(0)
      expect(c.rounds).toBeGreaterThan(0)
    }
    for (const c of candidates) {
      expect(c.converged).toBe(true)
      expect(Math.abs(c.explain.costSum - c.expectedCost) / c.expectedCost).toBeLessThan(1e-6)
      expect(c.moments.cost.exact.mean).toBeCloseTo(c.expectedCost, 6)
      expect(c.moments.cost.exact.variance).toBeGreaterThanOrEqual(0)
      expect(Math.abs(c.moments.cost.sampled.mean - c.expectedCost) / c.expectedCost).toBeLessThan(0.25)
      expect(c.plan.steps[0].action.label.length).toBeGreaterThan(0)
    }
  }, 180000)
})
