/**
 * mdp2 策略迭代单测：真实 Warstaff 词缀池的 2/3 目标小用例，对拍旧 solveMdp 的 V0 与首步动作；
 * 禁用通货后与同样禁用的旧求解器一致，且期望成本不降。
 * author: wangjie
 */
import { describe, expect, it, beforeAll } from 'vitest'
import { solveMdp } from '@shared/craft-solver/mdp/solve'
import { extractPlan } from '@shared/craft-solver/mdp/plan'
import { mdpCostItems } from '@shared/craft-solver/mdp/cost'
import { solve } from '@shared/craft-solver/mdp2/solve'
import { decodeAction } from '@shared/craft-solver/mdp2/graph'
import type { CraftItemState, CraftRouteInput, CraftRoutePools, SolEssence, SolMod, TargetAffixSpec } from '@shared/craft-solver'
import { getCraftJson } from '../../../helpers/game-data'

type Row = [string, string, number, number, number, string, string | null]
type EssRow = [string, string, string, string | null, number, number]
interface CraftClassData {
  prefix: Row[]
  suffix: Row[]
  desecrated: { prefix: Row[]; suffix: Row[] }
  essence: EssRow[]
}

let classes: Record<string, CraftClassData> = {}
beforeAll(async () => {
  classes = ((await getCraftJson()) as unknown as { classes: Record<string, CraftClassData> }).classes
})

const toMods = (rows: Row[], gen: 'prefix' | 'suffix'): SolMod[] =>
  rows.map((r) => ({ statId: r[6] ?? r[0], family: r[0], gen, tier: r[2], ilvl: r[3], weight: r[4] }))

/** 近似真实物价（与基准脚本同口径的简化表，只需保证各通货价差明显） */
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

const makeInput = (baseCode: string, specs: { gen: 'prefix' | 'suffix'; family: string; name: string }[]): CraftRouteInput => {
  const cls = classes[baseCode]
  if (!cls) throw new Error('missing craft class: ' + baseCode)
  const pools: CraftRoutePools = {
    normal: [...toMods(cls.prefix, 'prefix'), ...toMods(cls.suffix, 'suffix')],
    desecrated: [...toMods(cls.desecrated.prefix, 'prefix'), ...toMods(cls.desecrated.suffix, 'suffix')],
    essence: cls.essence.map((e): SolEssence => ({
      statId: e[3], family: null, gen: e[0] === 'p' ? 'prefix' : 'suffix',
      essenceName: e[1], isPerfect: e[4] === 1, removes: e[5] === 1,
    })),
    socket: [],
  }
  const targets = specs.map((sp) => {
    const row = cls[sp.gen].find((r) => r[0] === sp.family && r[1] === sp.name && r[2] === 1)
    if (!row) throw new Error('missing T1 row: ' + baseCode + ' ' + sp.gen + ' ' + sp.name)
    return {
      targetId: sp.gen + '|' + row[1] + '|' + row[0], statId: row[6] ?? row[0], family: row[0], gen: sp.gen,
      label: row[1] + ': ' + row[5], tier: { mode: 'exact', tier: 1 }, source: 'any', required: true,
    } as TargetAffixSpec
  })
  const state: CraftItemState = {
    baseCode, itemLevel: 82, rarity: 'normal', corrupted: false,
    prefix: [], suffix: [], sockets: [], craftedUsed: false, desecratedUsed: false,
  }
  return { state, targets, pools }
}

const T2 = (): CraftRouteInput => makeInput('Warstaff', [
  { gen: 'prefix', family: 'PhysicalDamage', name: 'Flaring' },
  { gen: 'suffix', family: 'CriticalStrikeMultiplier', name: 'of Destruction' },
])
const T3 = (): CraftRouteInput => makeInput('Warstaff', [
  { gen: 'prefix', family: 'PhysicalDamage', name: 'Flaring' },
  { gen: 'prefix', family: 'LocalPhysicalDamagePercent', name: 'Merciless' },
  { gen: 'suffix', family: 'CriticalStrikeMultiplier', name: 'of Destruction' },
])

const costFn = (input: CraftRouteInput) =>
  (a: Parameters<typeof mdpCostItems>[0]): number =>
    mdpCostItems(a, input.targets, input.pools, input.state.baseCode).reduce((s, it) => s + it.count * priceFor(it.currency), 0)

/** 新内核起点首动作文案 */
const firstLabel = (r: ReturnType<typeof solve>): string => {
  const j = r.policy[r.startId]
  expect(j).toBeGreaterThanOrEqual(0)
  return decodeAction(r.graph, r.graph.actStart[r.startId] + j).label
}

interface Both { oldV0: number; newV0: number; oldFirst: string; newFirst: string; rel: number }
const runBoth = (input: CraftRouteInput, disabled?: string[]): Both => {
  const costOf = costFn(input)
  const sol = solveMdp(input, { costOf, homogenisingOk: true, disabled })
  const r = solve(input, { costOf, homogenisingOk: true, disabled })
  expect(sol.converged).toBe(true)
  expect(r.converged).toBe(true)
  const oldV0 = sol.value[sol.startId]
  const newV0 = r.value[r.startId]
  return {
    oldV0, newV0,
    oldFirst: extractPlan(sol).steps[0].action.label,
    newFirst: firstLabel(r),
    rel: Math.abs(newV0 - oldV0) / Math.max(1, Math.abs(oldV0)),
  }
}

describe('mdp2 策略迭代对拍旧求解器', () => {
  it('Warstaff 2 目标：V0 相对误差 ≤1e-5，首步动作一致', () => {
    const b = runBoth(T2())
    expect(Number.isFinite(b.newV0)).toBe(true)
    expect(b.rel).toBeLessThanOrEqual(1e-5)
    expect(b.newFirst).toBe(b.oldFirst)
  })

  it('Warstaff 3 目标：V0 相对误差 ≤1e-5，首步动作一致', () => {
    const b = runBoth(T3())
    expect(Number.isFinite(b.newV0)).toBe(true)
    expect(b.rel).toBeLessThanOrEqual(1e-5)
    expect(b.newFirst).toBe(b.oldFirst)
  })

  it('禁用崇高石后期望成本不降，且与同样禁用的旧求解器一致', () => {
    const input = T2()
    const base = runBoth(input)
    const off = runBoth(input, ['Exalted Orb'])
    expect(Number.isFinite(off.newV0)).toBe(true)
    expect(off.rel).toBeLessThanOrEqual(1e-5)
    expect(off.newV0).toBeGreaterThan(base.newV0 * (1 - 1e-9))
    // 禁用后图里不应再有任何成本清单包含崇高石的动作
    const g = solve(input, { costOf: costFn(input), homogenisingOk: true, disabled: ['Exalted Orb'] }).graph
    let used = 0
    for (let a = 0; a < g.actionCount; a++) {
      if (mdpCostItems(decodeAction(g, a), input.targets, input.pools, input.state.baseCode).some((it) => it.currency === 'Exalted Orb')) used++
    }
    expect(used).toBe(0)
  })
})
