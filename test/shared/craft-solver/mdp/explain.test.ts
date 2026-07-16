/**
 * extractExplain(过程详解阶段聚合)单元测试:
 * 核心恒等式 Σ_s μ(s)·cost(π(s)) = V(start) —— 阶段期望花费之和必须等于起点期望总量;
 * 每阶段结果分布(前进/原地/侧移/回退)概率和 = 1;链接目标下标合法;账单与阶段通货一致。
 * author: wangjie
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { solveMdp } from '@shared/craft-solver/mdp/solve'
import { extractExplain, type MdpExplain } from '@shared/craft-solver/mdp/explain'
import { mdpCostItems } from '@shared/craft-solver/mdp/cost'
import type { CraftAffixInstance, CraftItemState, CraftRoutePools, SolEssence, SolMod, TargetAffixSpec } from '@shared/craft-solver'
import { getCraftJson } from '../../../helpers/game-data'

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

/** 全部阶段共用的结构不变式(概率和/链接下标/排序/账单一致) */
function expectInvariants(ex: MdpExplain, tol = 1e-6): void {
  let prevHits = -1
  const billOfStages = new Map<string, number>()
  for (const st of ex.stages) {
    expect(st.uses).toBeGreaterThan(0)
    const { forward, stay, lateral, backward } = st.outcome
    expect(forward + stay + lateral + backward).toBeCloseTo(1, 6)
    for (const link of [...st.forwardTo, ...st.lateralTo, ...st.backwardTo]) {
      expect(link.to).toBeGreaterThanOrEqual(-1)
      expect(link.to).toBeLessThan(ex.stages.length)
      expect(link.prob).toBeGreaterThan(0)
    }
    expect(st.meanHits + tol).toBeGreaterThanOrEqual(prevHits)
    prevHits = st.meanHits
    for (const r of st.targetHitRates) {
      expect(r).toBeGreaterThanOrEqual(0)
      expect(r).toBeLessThanOrEqual(1 + tol)
    }
    for (const it of st.costItems) billOfStages.set(it.currency, (billOfStages.get(it.currency) ?? 0) + it.count * st.uses)
  }
  // 账单 = Σ阶段(每轮通货 × 期望轮数)
  expect(ex.bill.length).toBe(billOfStages.size)
  for (const it of ex.bill) expect(it.count).toBeCloseTo(billOfStages.get(it.currency) ?? NaN, 6)
  // 恒等式:Σ阶段期望花费 = V(start)(PI 收敛容差内)
  expect(ex.costSum).toBeCloseTo(ex.expectedTotal, 3)
}

describe('extractExplain 合成用例', () => {
  const tg = [T({ targetId: 't1', statId: 'a', family: 'A', gen: 'suffix', source: 'normal' })]

  it('闭式对拍:单目标 p=1/400 基础崇高/混沌 → Σ阶段花费=400,重试全部折入 stay', () => {
    const p400 = pools({ normal: [mod({ statId: 'a', family: 'A', weight: 1 }), mod({ statId: 'f', family: 'F', weight: 399 })] })
    const basic = (a: { kind: string; greater?: boolean; lock?: boolean; minFloor?: number; homogenising?: boolean; removal?: string }): boolean =>
      (a.kind === 'exalt' && !a.greater && !a.lock && !a.minFloor && !a.homogenising) ||
      (a.kind === 'chaos' && !a.removal && !a.lock && !a.minFloor)
    const sol = solveMdp({ state: state({}), targets: tg, pools: p400 }, { costOf: (a) => (basic(a) ? 1 : 1e9) })
    const ex = extractExplain(sol, (a) => mdpCostItems(a, tg, p400, 'Ring'))!
    expect(ex).toBeTruthy()
    expectInvariants(ex)
    expect(ex.expectedTotal).toBeCloseTo(400, 0)
    // 期望总轮数 = Σ uses = 400(每轮成本 1)
    expect(ex.stages.reduce((s, st) => s + st.uses, 0)).toBeCloseTo(400, 0)
    // 重试环占绝对主导:全局按轮数加权的 stay 概率 ≈ 1 - 1/400
    const stayW = ex.stages.reduce((s, st) => s + st.uses * st.outcome.stay, 0) / 400
    expect(stayW).toBeGreaterThan(0.9)
  })

  it('精髓 1 步必成:单阶段,forward→完成 概率 1', () => {
    const ess: SolEssence[] = [{ statId: 'a', family: 'A', gen: 'suffix', essenceName: 'Essence of A', isPerfect: false, removes: false }]
    const pl = pools({ essence: ess, normal: [mod({ family: 'A', weight: 100 }), mod({ statId: 'fill', family: 'FILL', weight: 900 })] })
    const tgAny = [T({ targetId: 't1', statId: 'a', family: 'A', gen: 'suffix', tier: { mode: 'any' } })]
    const st = state({ rarity: 'magic', suffix: [affix({ statId: 'z', family: 'Z' })] })
    const sol = solveMdp({ state: st, targets: tgAny, pools: pl })
    const ex = extractExplain(sol, (a) => mdpCostItems(a, tgAny, pl, 'Ring'))!
    expectInvariants(ex)
    expect(ex.stages).toHaveLength(1)
    expect(ex.stages[0].kind).toBe('essence')
    expect(ex.stages[0].uses).toBeCloseTo(1, 6)
    expect(ex.stages[0].outcome.forward).toBeCloseTo(1, 6)
    expect(ex.stages[0].forwardTo).toEqual([{ to: -1, prob: 1 }])
  })

  it('起点已达成:阶段为空,期望 0', () => {
    const st = state({ suffix: [affix({ statId: 'a', family: 'A', tier: 1 })] })
    const pl = pools({ normal: [mod({ family: 'A' })] })
    const sol = solveMdp({ state: st, targets: tg, pools: pl })
    const ex = extractExplain(sol, (a) => mdpCostItems(a, tg, pl, 'Ring'))!
    expect(ex).toBeTruthy()
    expect(ex.stages).toHaveLength(0)
    expect(ex.expectedTotal).toBe(0)
    expect(ex.costSum).toBe(0)
  })

  it('不可解返回 null', () => {
    const sk = [T({ targetId: 'sk', statId: 'rune1', family: 'R', gen: 'suffix', source: 'socket' })]
    const pl = pools({ normal: [mod({ statId: 'rune1', family: 'R', weight: 100 })] })
    const sol = solveMdp({ state: state({}), targets: sk, pools: pl })
    expect(extractExplain(sol, (a) => mdpCostItems(a, sk, pl, 'Ring'))).toBeNull()
  })
})

// —— Warstaff 真实数据(前缀单侧 3T1 × 真实量级价格):恒等式与结构不变式 ——
type Row = [string, string, number, number, number, string, string | null]
interface CraftClassData {
  prefix: Row[]
  suffix: Row[]
  desecrated: { prefix: Row[]; suffix: Row[] }
  essence: [string, string, string, string | null, number, number][]
}

const wsPools: CraftRoutePools = { normal: [], desecrated: [], essence: [], socket: [] }
const wsTargets: TargetAffixSpec[] = []

const toMods = (rows: Row[], gen: 'prefix' | 'suffix'): SolMod[] =>
  rows.map((r) => ({ statId: r[6] ?? r[0], family: r[0], gen, tier: r[2], ilvl: r[3], weight: r[4] }))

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
}
const realPriceFor = (name: string): number => {
  if (name in REAL_PRICES) return REAL_PRICES[name]
  if (name.includes('Essence')) return 2
  if (/(Jawbone|Rib|Collarbone|Cranium|Vertebrae|Finger)/.test(name)) return 0.5
  return 1
}

describe('extractExplain Warstaff 前缀 3T1 真实价格', () => {
  beforeAll(async () => {
    const ws = ((await getCraftJson()) as unknown as { classes: Record<string, CraftClassData> }).classes.Warstaff
    wsPools.normal = [...toMods(ws.prefix, 'prefix'), ...toMods(ws.suffix, 'suffix')]
    wsPools.desecrated = [...toMods(ws.desecrated.prefix, 'prefix'), ...toMods(ws.desecrated.suffix, 'suffix')]
    wsPools.essence = ws.essence.map((e): SolEssence => ({
      statId: e[3], family: null, gen: e[0] === 'p' ? 'prefix' : 'suffix',
      essenceName: e[1], isPerfect: e[4] === 1, removes: e[5] === 1,
    }))
    const t1 = (family: string, name: string): Row => {
      const row = ws.prefix.find((r) => r[0] === family && r[1] === name && r[2] === 1)
      if (!row) throw new Error(`missing row ${family}`)
      return row
    }
    for (const [family, name] of [
      ['PhysicalDamage', 'Flaring'],
      ['LocalPhysicalDamagePercent', 'Merciless'],
      ['LocalIncreasedPhysicalDamagePercentAndAccuracyRating', "Dictator's"],
    ] as const) {
      const row = t1(family, name)
      wsTargets.push({
        targetId: `prefix|${row[1]}|${row[0]}`, statId: row[6] ?? row[0], family: row[0], gen: 'prefix',
        label: `${row[1]}: ${row[5]}`, tier: { mode: 'exact', tier: 1 }, source: 'any', required: true,
      })
    }
  }, 60000)

  it('Σ阶段期望花费 ≈ V0(<1%),结构不变式全通过,账单非空', () => {
    const blank: CraftItemState = {
      baseCode: 'Warstaff', itemLevel: 82, rarity: 'normal', corrupted: false,
      prefix: [], suffix: [], sockets: [], craftedUsed: false, desecratedUsed: false,
    }
    const sol = solveMdp(
      { state: blank, targets: wsTargets, pools: wsPools },
      { costOf: (a) => mdpCostItems(a, wsTargets, wsPools, 'Warstaff').reduce((s, it) => s + it.count * realPriceFor(it.currency), 0), homogenisingOk: true },
    )
    expect(sol.solvable).toBe(true)
    const ex = extractExplain(sol, (a) => mdpCostItems(a, wsTargets, wsPools, 'Warstaff'))!
    expect(ex).toBeTruthy()
    expect(ex.stages.length).toBeGreaterThan(1)
    // 真实图上恒等式放宽到相对 1%(PI 的 V 稳定容差 1e-6 × 大数值)
    expect(Math.abs(ex.costSum - ex.expectedTotal) / ex.expectedTotal).toBeLessThan(0.01)
    expect(ex.bill.length).toBeGreaterThan(0)
    // 结构不变式(排序/概率和/链接/账单)
    let prevHits = -1
    for (const st of ex.stages) {
      const { forward, stay, lateral, backward } = st.outcome
      expect(forward + stay + lateral + backward).toBeCloseTo(1, 6)
      expect(st.meanHits + 1e-6).toBeGreaterThanOrEqual(prevHits)
      prevHits = st.meanHits
      expect(st.targetHitRates).toHaveLength(wsTargets.length)
      for (const link of [...st.forwardTo, ...st.lateralTo, ...st.backwardTo]) {
        expect(link.to).toBeGreaterThanOrEqual(-1)
        expect(link.to).toBeLessThan(ex.stages.length)
      }
    }
    // 有阶段能到达完成
    expect(ex.stages.some((st) => st.forwardTo.some((l) => l.to === -1))).toBe(true)
  }, 120000)
})
