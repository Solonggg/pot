import { beforeAll, describe, expect, it } from 'vitest'
import { solveMdp } from '@shared/craft-solver/mdp/solve'
import { extractPlan, extractPlanFrom, extractTopPlans } from '@shared/craft-solver/mdp/plan'
import { mdpCostItems } from '@shared/craft-solver/mdp/cost'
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

  it.each([1, 2, 3, 4])('底材已有 %i 条目标词缀:变体能跑出完整方案', (existingCount) => {
    const plan = extractPlanFrom(solution, variantSig(stateWithExisting(existingCount)))

    expectSolvedGraph(solution)
    expect(plan.solvable).toBe(true)
    expect(plan.steps.length).toBeGreaterThan(0)
    expect(Number.isFinite(plan.expectedTotal)).toBe(true)
  })
})
