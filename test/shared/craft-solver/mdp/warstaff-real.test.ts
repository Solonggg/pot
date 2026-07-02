import { beforeAll, describe, expect, it } from 'vitest'
import { solveMdp } from '@shared/craft-solver/mdp/solve'
import { extractPlan, extractPlanFrom, extractTopPlans } from '@shared/craft-solver/mdp/plan'
import { mdpCostItems } from '@shared/craft-solver/mdp/cost'
import { abstractSignature, toAbstract } from '@shared/craft-solver/mdp/state'
import { lowThreshold } from '@shared/craft-solver/mdp/transition'
import type { CraftAffixInstance, CraftItemState, CraftRoutePools, SolEssence, SolMod, TargetAffixSpec } from '@shared/craft-solver'
import craftJson from '@/assets/craft.json'

type Row = [string, string, number, number, number, string, string | null]
interface CraftClassData {
  prefix: Row[]
  suffix: Row[]
  desecrated: { prefix: Row[]; suffix: Row[] }
  essence: [string, string, string, string | null, number, number][]
}

const ws = (craftJson as { classes: Record<string, CraftClassData> }).classes.Warstaff

const toMods = (rows: Row[], gen: 'prefix' | 'suffix'): SolMod[] =>
  rows.map((r) => ({ statId: r[6] ?? r[0], family: r[0], gen, tier: r[2], ilvl: r[3], weight: r[4] }))

const pools: CraftRoutePools = {
  normal: [...toMods(ws.prefix, 'prefix'), ...toMods(ws.suffix, 'suffix')],
  desecrated: [...toMods(ws.desecrated.prefix, 'prefix'), ...toMods(ws.desecrated.suffix, 'suffix')],
  essence: ws.essence.map((e): SolEssence => ({
    statId: e[3],
    family: null,
    gen: e[0] === 'p' ? 'prefix' : 'suffix',
    essenceName: e[1],
    isPerfect: e[4] === 1,
    removes: e[5] === 1,
  })),
  socket: [],
}

const t1Row = (family: string, gen: 'prefix' | 'suffix', name: string): Row => {
  const row = (gen === 'prefix' ? ws.prefix : ws.suffix).find((r) => r[0] === family && r[1] === name && r[2] === 1)
  if (!row) throw new Error(`missing Warstaff T1 row: ${gen} ${name} ${family}`)
  return row
}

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

const flaringPhysicalDamage = t1Row('PhysicalDamage', 'prefix', 'Flaring')
const mercilessPhysicalPercent = t1Row('LocalPhysicalDamagePercent', 'prefix', 'Merciless')
const dictatorsPhysicalPercentAccuracy = t1Row('LocalIncreasedPhysicalDamagePercentAndAccuracyRating', 'prefix', "Dictator's")
const destructionCriticalMultiplier = t1Row('CriticalStrikeMultiplier', 'suffix', 'of Destruction')
const unmakingCriticalChance = t1Row('CriticalStrikeChanceIncrease', 'suffix', 'of Unmaking')
const warMeleeSkillLevel = t1Row('IncreaseSocketedGemLevel', 'suffix', 'of War')

// 前缀单侧真实组合：
// Flaring: Adds (37—55) to (63—94) Physical Damage
// Merciless: (170—179)% increased Physical Damage
// Dictator's: (75—79)% increased Physical Damage+(175—200) to Accuracy Rating
const prefixT1Targets: TargetAffixSpec[] = [
  targetFromRow(flaringPhysicalDamage, 'prefix'),
  targetFromRow(mercilessPhysicalPercent, 'prefix'),
  targetFromRow(dictatorsPhysicalPercentAccuracy, 'prefix'),
]

// 后缀单侧真实组合：
// of Destruction: +(23—25)% to Critical Damage Bonus
// of Unmaking: +(4.41—5)% to Critical Hit Chance
// of War: +5 to Level of all Melee Skills
const suffixT1Targets: TargetAffixSpec[] = [
  targetFromRow(destructionCriticalMultiplier, 'suffix'),
  targetFromRow(unmakingCriticalChance, 'suffix'),
  targetFromRow(warMeleeSkillLevel, 'suffix'),
]

// 全 6T1 真实组合 = 上面 3 前缀 + 3 后缀。
const targets: TargetAffixSpec[] = [...prefixT1Targets, ...suffixT1Targets]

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
