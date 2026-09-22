import { beforeAll, describe, expect, it } from 'vitest'
import { solveMdp } from '@shared/craft-solver/mdp/solve'
import { extractPlan, extractPlanFrom, extractTopPlans } from '@shared/craft-solver/mdp/plan'
import { extractExplain } from '@shared/craft-solver/mdp/explain'
import { mdpCostItems } from '@shared/craft-solver/mdp/cost'
import { solveCandidates } from '@shared/craft-solver/mdp/candidates'
import { abstractSignature, toAbstract } from '@shared/craft-solver/mdp/state'
import { lowThreshold } from '@shared/craft-solver/mdp/transition'
import type { CraftAffixInstance, CraftItemState, CraftRoutePools, SolEssence, SolMod, TargetAffixSpec } from '@shared/craft-solver'
import { getCraftJson } from '../../../helpers/game-data'

type Row = [string, string, number, number, number, string, string | null]
interface CraftClassData {
  prefix: Row[]
  suffix: Row[]
  desecrated: { prefix: Row[]; suffix: Row[] }
  essence: [string, string, string, string | null, number, number][]
}

// ws/pools/targets 依赖 game.db，延迟到 beforeAll 填充（下方 let/稳定数组引用，it.each 捕获引用后于运行时读取内容）
let ws: CraftClassData
const pools: CraftRoutePools = { normal: [], desecrated: [], essence: [], socket: [] }

const toMods = (rows: Row[], gen: 'prefix' | 'suffix'): SolMod[] =>
  rows.map((r) => ({ statId: r[6] ?? r[0], family: r[0], gen, tier: r[2], ilvl: r[3], weight: r[4] }))

const targetFromRow = (row: Row, gen: 'prefix' | 'suffix'): TargetAffixSpec => ({
  targetId: `${gen}|${row[1]}|${row[0]}`,
  statId: row[6] ?? row[0],
  family: row[0],
  gen,
  label: `${row[1]}: ${row[5]}`,
  tier: { mode: 'exact', tier: 1 },
  source: 'any',
  required: true,
})

// 稳定引用（it.each 捕获），内容在 beforeAll 填充
const prefixT1Targets: TargetAffixSpec[] = []
const suffixT1Targets: TargetAffixSpec[] = []
const targets: TargetAffixSpec[] = []

beforeAll(async () => {
  ws = ((await getCraftJson()) as unknown as { classes: Record<string, CraftClassData> }).classes.Warstaff
  pools.normal = [...toMods(ws.prefix, 'prefix'), ...toMods(ws.suffix, 'suffix')]
  pools.desecrated = [...toMods(ws.desecrated.prefix, 'prefix'), ...toMods(ws.desecrated.suffix, 'suffix')]
  pools.essence = ws.essence.map((e): SolEssence => ({
    statId: e[3],
    family: null,
    gen: e[0] === 'p' ? 'prefix' : 'suffix',
    essenceName: e[1],
    isPerfect: e[4] === 1,
    removes: e[5] === 1,
  }))

  const t1Row = (family: string, gen: 'prefix' | 'suffix', name: string): Row => {
    const row = (gen === 'prefix' ? ws.prefix : ws.suffix).find((r) => r[0] === family && r[1] === name && r[2] === 1)
    if (!row) throw new Error(`missing Warstaff T1 row: ${gen} ${name} ${family}`)
    return row
  }

  // 前缀单侧真实组合：Flaring / Merciless / Dictator's
  prefixT1Targets.push(
    targetFromRow(t1Row('PhysicalDamage', 'prefix', 'Flaring'), 'prefix'),
    targetFromRow(t1Row('LocalPhysicalDamagePercent', 'prefix', 'Merciless'), 'prefix'),
    targetFromRow(t1Row('LocalIncreasedPhysicalDamagePercentAndAccuracyRating', 'prefix', "Dictator's"), 'prefix')
  )
  // 后缀单侧真实组合：of Destruction / of Unmaking / of War
  suffixT1Targets.push(
    targetFromRow(t1Row('CriticalStrikeMultiplier', 'suffix', 'of Destruction'), 'suffix'),
    targetFromRow(t1Row('CriticalStrikeChanceIncrease', 'suffix', 'of Unmaking'), 'suffix'),
    targetFromRow(t1Row('IncreaseSocketedGemLevel', 'suffix', 'of War'), 'suffix')
  )
  // 全 6T1 真实组合 = 3 前缀 + 3 后缀
  targets.push(...prefixT1Targets, ...suffixT1Targets)
}, 60000)

const blankState: CraftItemState = {
  baseCode: 'Warstaff',
  itemLevel: 82,
  rarity: 'normal',
  corrupted: false,
  prefix: [],
  suffix: [],
  sockets: [],
  craftedUsed: false,
  desecratedUsed: false,
}

const existingAffix = (t: TargetAffixSpec, i: number): CraftAffixInstance => {
  const row = (t.gen === 'prefix' ? ws.prefix : ws.suffix).find((r) => r[0] === t.family && r[2] === 1)
  if (!row) throw new Error(`missing Warstaff T1 row: ${t.family}`)
  return {
    instanceId: `base-${i}-${t.family}`,
    statId: t.statId,
    family: t.family,
    gen: t.gen,
    tier: 1,
    ilvl: row[3],
    weight: row[4],
    source: 'normal',
    fractured: false,
    crafted: false,
    corrupted: false,
    label: row[5],
  }
}

const stateWithExisting = (count: number): CraftItemState => {
  const existing = targets.slice(0, count).map(existingAffix)
  return {
    ...blankState,
    rarity: count === 0 ? 'normal' : count <= 2 ? 'magic' : 'rare',
    prefix: existing.filter((a) => a.gen === 'prefix'),
    suffix: existing.filter((a) => a.gen === 'suffix'),
  }
}

const solve = (state: CraftItemState) => solveMdp(
  { state, targets, pools },
  { costOf: (a) => mdpCostItems(a, targets, pools, 'Warstaff').reduce((s, it) => s + it.count, 0), homogenisingOk: true },
)

const solveTargets = (caseTargets: TargetAffixSpec[]) => solveMdp(
  { state: blankState, targets: caseTargets, pools },
  { costOf: (a) => mdpCostItems(a, caseTargets, pools, 'Warstaff').reduce((s, it) => s + it.count, 0), homogenisingOk: true },
)

const variantSig = (state: CraftItemState): string =>
  abstractSignature(toAbstract(state, targets, lowThreshold(targets, pools)))

const expectSolvedGraph = (sol: ReturnType<typeof solve>): void => {
  expect(sol.truncated).toBe(false)
  expect(sol.converged).toBe(true)
  expect(sol.solvable).toBe(true)
  expect(sol.states).toBeGreaterThan(100)
  expect(sol.transitions).toBeGreaterThan(sol.states)
}

const expectSolvedPlan = (sol: ReturnType<typeof solve>): void => {
  const plan = extractPlan(sol)
  const topPlans = extractTopPlans(sol, 3)

  expectSolvedGraph(sol)
  expect(plan.solvable).toBe(true)
  expect(plan.steps.length).toBeGreaterThan(0)
  expect(Number.isFinite(plan.expectedTotal)).toBe(true)
  expect(topPlans.length).toBeGreaterThan(0)
  expect(topPlans.every((p) => p.steps.every((s) => mdpCostItems(s.action, targets, pools, 'Warstaff').length > 0))).toBe(true)
}

describe('MDP Warstaff 82 级 6T1 极限用例', () => {
  let solution: ReturnType<typeof solve>

  beforeAll(() => {
    solution = solve(blankState)
    // 建图内存基准（求解后、extract 前）：无损表示层改造前后对比 heapUsed，验证数字化建图后内存显著下降
    const mb = (process.memoryUsage().heapUsed / 1024 / 1024).toFixed(1)
    console.log(`[warstaff-6T1] states=${solution.states} transitions=${solution.transitions} heapUsedMB=${mb}`)
  }, 60000)

  it('空白长棍:6 个全 T1 目标能跑出完整方案', () => {
    expectSolvedPlan(solution)
  })

  it.each([
    ['前缀单侧', prefixT1Targets],
    ['后缀单侧', suffixT1Targets],
  ])('%s 真实 T1 组合能跑出完整方案', (_name, caseTargets) => {
    const sol = solveTargets(caseTargets)
    const plan = extractPlan(sol)

    expect(sol.truncated).toBe(false)
    expect(sol.converged).toBe(true)
    expect(sol.solvable).toBe(true)
    expect(plan.solvable).toBe(true)
    expect(plan.steps.length).toBeGreaterThan(0)
    expect(Number.isFinite(plan.expectedTotal)).toBe(true)
  })

  it('过程详解:6T1 阶段聚合恒等式 Σ阶段花费 ≈ V0(<1%),结果分布概率和=1', () => {
    const ex = extractExplain(solution, (a) => mdpCostItems(a, targets, pools, 'Warstaff'))!
    expect(ex).toBeTruthy()
    expect(ex.stages.length).toBeGreaterThan(1)
    expect(Math.abs(ex.costSum - ex.expectedTotal) / ex.expectedTotal).toBeLessThan(0.01)
    for (const st of ex.stages) {
      const { forward, stay, lateral, backward } = st.outcome
      expect(forward + stay + lateral + backward).toBeCloseTo(1, 6)
      expect(st.targetHitRates).toHaveLength(6)
    }
    expect(ex.stages.some((st) => st.forwardTo.some((l) => l.to === -1))).toBe(true)
  }, 60000)

  it.each([1, 2, 3, 4])('底材已有 %i 条目标词缀:变体能跑出完整方案', (existingCount) => {
    const plan = extractPlanFrom(solution, variantSig(stateWithExisting(existingCount)))

    expectSolvedGraph(solution)
    expect(plan.solvable).toBe(true)
    expect(plan.steps.length).toBeGreaterThan(0)
    expect(Number.isFinite(plan.expectedTotal)).toBe(true)
  })
})

// 真实量级价格表：主要通货给近似真实价，跨 4 个数量级（蜕变 0.01 ~ Perfect 300 ~ 发丝 1500 崇高石）。
// 乐观策略迭代 + 精确认证（solve.ts）必须让此规模在时限内收敛（历史：纯 PI 无预热曾达 24min，
// 两阶段 warm-start 后 112s，OPI+分级块求解+建图扁平化后 ~9.5s）。
const REAL_PRICES: Record<string, number> = {
  'Orb of Transmutation': 0.01, 'Orb of Augmentation': 0.05, 'Regal Orb': 0.3, 'Orb of Alchemy': 0.2,
  'Exalted Orb': 1, 'Greater Exalted Orb': 15, 'Perfect Exalted Orb': 300,
  'Chaos Orb': 0.5, 'Greater Chaos Orb': 8, 'Perfect Chaos Orb': 120,
  'Orb of Annulment': 3, 'Fracturing Orb': 25, "Hinekora's Lock": 1500,
  "Serle's Triumph": 40, "Astrid's Creativity": 40,
  'Omen of Sinistral Exaltation': 20, 'Omen of Dextral Exaltation': 20, 'Omen of Greater Exaltation': 120,
  'Omen of Homogenising Exaltation': 200, 'Omen of Sinistral Erasure': 10, 'Omen of Dextral Erasure': 10,
  'Omen of Whittling': 60, 'Omen of Sinistral Annulment': 15, 'Omen of Dextral Annulment': 15,
  'Omen of Greater Annulment': 80, 'Omen of Sinistral Coronation': 12, 'Omen of Dextral Coronation': 12,
  'Omen of Homogenising Coronation': 150, 'Omen of Sinistral Alchemy': 8, 'Omen of Dextral Alchemy': 8,
  'Omen of Sinistral Necromancy': 30, 'Omen of Dextral Necromancy': 30, 'Omen of Abyssal Echoes': 90,
  'Omen of Sinistral Crystallisation': 25, 'Omen of Dextral Crystallisation': 25,
  'Omen of the Sovereign': 200, 'Omen of the Liege': 500, 'Omen of the Blackblooded': 300,
}
// 类目化兜底：精髓 ~2、遗骨 ~0.5、其余按 1 崇高石（缺价兜底），确保跨数量级真实价
const realPriceFor = (name: string): number => {
  if (name in REAL_PRICES) return REAL_PRICES[name]
  if (name.includes('Essence')) return 2
  if (/(Jawbone|Rib|Collarbone|Cranium|Vertebrae|Finger)/.test(name)) return 0.5
  return 1
}
const solveReal = (state: CraftItemState, caseTargets: TargetAffixSpec[]) => solveMdp(
  { state, targets: caseTargets, pools },
  { costOf: (a) => mdpCostItems(a, caseTargets, pools, 'Warstaff').reduce((s, it) => s + it.count * realPriceFor(it.currency), 0), homogenisingOk: true },
)

describe('MDP Warstaff 82 级 6T1 真实量级价格性能用例', () => {
  it('真实价格表(跨 4 数量级)下 6T1 可解、收敛，时限内完成且 V0 锚定', () => {
    const t0 = Date.now()
    const sol = solveReal(blankState, targets)
    const ms = Date.now() - t0
    // 实测(本机 2026-07): evalMs≈9.5s、states≈32.7k、V0=40680.80 崇高石;断言给 ~1.6× 余量 15s
    // (性能目标 5s 未达,剩余路径见任务记录:behaviors 打包数字化 + 认证/贪心经济性)
    const heapMB = (process.memoryUsage().heapUsed / 1024 / 1024).toFixed(1)
    console.log(`[warstaff-real-price] evalMs=${ms} states=${sol.states} heapUsedMB=${heapMB} V0=${sol.value[sol.startId].toFixed(2)}`)
    expect(sol.truncated).toBe(false)
    expect(sol.converged).toBe(true)
    expect(sol.solvable).toBe(true)
    // V0 回归锚:重构不得改变期望成本(判据 b 容差内 ±1e-6 相对波动)
    expect(sol.value[sol.startId]).toBeGreaterThan(40680.8 * (1 - 1e-5))
    expect(sol.value[sol.startId]).toBeLessThan(40680.8 * (1 + 1e-5))
    const plan = extractPlan(sol)
    expect(plan.solvable).toBe(true)
    expect(plan.steps.length).toBeGreaterThan(0)
    expect(Number.isFinite(plan.expectedTotal)).toBe(true)
    expect(plan.expectedTotal).toBeGreaterThan(0)
    expect(ms).toBeLessThan(15000)
  }, 60000)
})

describe('MDP Warstaff 82 级候选打法(真实量级价格)', () => {
  it('3T1:逐级换主力通货得到多个打法,期望成本不降,抽样均值与精确期望相符', () => {
    const caseTargets = [prefixT1Targets[0], prefixT1Targets[1], suffixT1Targets[0]]
    const prices = new Proxy({} as Record<string, number>, { get: (_t, name) => realPriceFor(String(name)) })
    const t0 = Date.now()
    const { candidates, missingPrices } = solveCandidates({ state: blankState, targets: caseTargets, pools }, { prices, homogenisingOk: true })
    const ms = Date.now() - t0
    console.log(`[warstaff-candidates] ms=${ms} ` + candidates.map((c) => `-${c.without.join('/') || '无'} E=${c.expectedCost.toFixed(0)} P50/P90=${c.stats.cost.p50.toFixed(0)}/${c.stats.cost.p90.toFixed(0)} ops50=${c.stats.ops.p50}`).join(' | '))
    expect(missingPrices).toEqual([])
    expect(candidates.length).toBeGreaterThanOrEqual(2)
    for (let i = 1; i < candidates.length; i++) expect(candidates[i].expectedCost).toBeGreaterThanOrEqual(candidates[i - 1].expectedCost * (1 - 1e-9))
    for (const c of candidates) {
      expect(Math.abs(c.stats.cost.mean - c.expectedCost) / c.expectedCost).toBeLessThan(0.05)
      expect(c.stats.cost.p10).toBeLessThan(c.stats.cost.p90)
    }
    expect(ms).toBeLessThan(15000)
  }, 60000)
})
