/**
 * 做装求解器 + 赛季插件 + 交互沙盒综合测试（含 6 词缀 T1 性能与内存红线回归锁）。
 * 验证：
 *   1. 插件插拔（禁用预兆/深渊/精华后推荐方案与花费实时响应）；
 *   2. 实时物价驱动路线切换（底材便宜 vs 昂贵时重开止损策略自动翻转）；
 *   3. 满 6 词缀 T1 真实目标求解耗时 < 500ms、堆内存增量 < 50MB（远低于 100MB 约束）；
 *   4. 交互沙盒按真实权重掷骰、累计花费、撤销与重开底材闭环。
 *
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import {
  buildCraftPriceTable,
  CRAFT_PLUGIN_PACKS,
  createSandboxSession,
  applySandboxAction,
  restartSandboxBase,
  undoSandboxStep,
  planCraftingStrategies,
  solveCraftStrategy,
  recommendNextAction,
  type CraftItemState,
  type CraftRoutePools,
  type SolMod,
  type TargetAffixSpec
} from '@shared/craft-solver'

const makeMod = (o: Partial<SolMod>): SolMod => ({
  statId: 's1',
  family: 'F1',
  gen: 'prefix',
  tier: 1,
  ilvl: 80,
  weight: 500,
  ...o
})

const makeTarget = (o: Partial<TargetAffixSpec>): TargetAffixSpec => ({
  targetId: 't1',
  statId: 's1',
  family: 'F1',
  gen: 'prefix',
  label: 'T1 物理伤害',
  tier: { mode: 'minimum', tier: 1 },
  source: 'any',
  required: true,
  ...o
})

const makeBase = (o: Partial<CraftItemState> = {}): CraftItemState => ({
  baseCode: 'Bow',
  itemLevel: 82,
  rarity: 'normal',
  corrupted: false,
  prefix: [],
  suffix: [],
  sockets: [],
  craftedUsed: false,
  desecratedUsed: false,
  ...o
})

/** 构造近似真实权重的武器前后缀词池（含 6 条 T1 目标 + 多条低/高档填充词）。 */
function makeRealisticPools(): { targets: TargetAffixSpec[]; pools: CraftRoutePools } {
  const targets: TargetAffixSpec[] = [
    makeTarget({ targetId: 'p1', statId: 'phys_pct', family: 'PhysPct', gen: 'prefix', label: 'T1 百分比物理' }),
    makeTarget({ targetId: 'p2', statId: 'phys_flat', family: 'PhysFlat', gen: 'prefix', label: 'T1 点伤物理' }),
    makeTarget({ targetId: 'p3', statId: 'phys_hyb', family: 'PhysHyb', gen: 'prefix', label: 'T1 复合命中物理' }),
    makeTarget({ targetId: 's1', statId: 'as', family: 'AttackSpeed', gen: 'suffix', label: 'T1 攻击速度' }),
    makeTarget({ targetId: 's2', statId: 'crit', family: 'CritChance', gen: 'suffix', label: 'T1 暴击率' }),
    makeTarget({ targetId: 's3', statId: 'proj', family: 'ProjLevel', gen: 'suffix', label: 'T1 投射物等级' })
  ]
  const normal: SolMod[] = [
    // 前缀目标 + 低阶同族
    makeMod({ statId: 'phys_pct', family: 'PhysPct', gen: 'prefix', tier: 1, ilvl: 82, weight: 250, tags: ['physical', 'attack'] }),
    makeMod({ statId: 'phys_pct', family: 'PhysPct', gen: 'prefix', tier: 2, ilvl: 60, weight: 750, tags: ['physical', 'attack'] }),
    makeMod({ statId: 'phys_flat', family: 'PhysFlat', gen: 'prefix', tier: 1, ilvl: 78, weight: 400, tags: ['physical', 'attack'] }),
    makeMod({ statId: 'phys_hyb', family: 'PhysHyb', gen: 'prefix', tier: 1, ilvl: 80, weight: 300, tags: ['physical', 'attack'] }),
    // 前缀杂词
    makeMod({ statId: 'fire_flat', family: 'FireFlat', gen: 'prefix', tier: 1, ilvl: 70, weight: 1500, tags: ['elemental'] }),
    makeMod({ statId: 'cold_flat', family: 'ColdFlat', gen: 'prefix', tier: 2, ilvl: 30, weight: 2000, tags: ['elemental'] }),
    // 后缀目标 + 杂词
    makeMod({ statId: 'as', family: 'AttackSpeed', gen: 'suffix', tier: 1, ilvl: 76, weight: 400, tags: ['speed', 'attack'] }),
    makeMod({ statId: 'crit', family: 'CritChance', gen: 'suffix', tier: 1, ilvl: 74, weight: 450, tags: ['critical', 'attack'] }),
    makeMod({ statId: 'proj', family: 'ProjLevel', gen: 'suffix', tier: 1, ilvl: 81, weight: 200, tags: ['gem'] }),
    makeMod({ statId: 'acc', family: 'Accuracy', gen: 'suffix', tier: 3, ilvl: 25, weight: 2500, tags: ['attack'] }),
    makeMod({ statId: 'str', family: 'Strength', gen: 'suffix', tier: 2, ilvl: 40, weight: 1800, tags: ['attribute'] })
  ]
  const desecrated: SolMod[] = [
    makeMod({ statId: 'phys_hyb', family: 'PhysHyb', gen: 'prefix', tier: 1, ilvl: 80, weight: 500, name: "Ulaman's Hybrid" })
  ]
  const essence = [
    { statId: 'as', family: 'AttackSpeed', gen: 'suffix' as const, essenceName: 'Perfect Essence of Haste', isPerfect: true, removes: true }
  ]
  return { targets, pools: { normal, desecrated, essence, socket: [] } }
}

describe('craft-solver/plugins · 赛季通货插拔', () => {
  it('注册表包含核心 + 7 个可插拔赛季包且 core 锁定不可关', () => {
    expect(CRAFT_PLUGIN_PACKS.length).toBeGreaterThanOrEqual(8)
    expect(CRAFT_PLUGIN_PACKS.find((p) => p.id === 'core')?.locked).toBe(true)
    expect(CRAFT_PLUGIN_PACKS.find((p) => p.id === 'abyss')?.defaultEnabled).toBe(true)
    expect(CRAFT_PLUGIN_PACKS.find((p) => p.id === 'expedition')?.seasonTag).toBe('1.0.0')
  })

  it('关闭预兆与深渊插件后不再推荐含预兆或遗骨的动作', () => {
    const { targets, pools } = makeRealisticPools()
    const priceTable = buildCraftPriceTable({ baseCostEx: 5 })
    const res = solveCraftStrategy(
      {
        startState: makeBase({ rarity: 'rare' }),
        targets: targets.slice(0, 2),
        pools,
        priceTable,
        enabledPacks: ['core'] // 仅保留核心通货，关掉精华/预兆/深渊/分裂
      },
      'optimal'
    )
    expect(res.reachable).toBe(true)
    expect(res.expectedCostEx).toBeGreaterThan(0)
    expect(res.currencyBreakdown.some((r) => /Omen|Jawbone|Essence|Fracturing/i.test(r.currency))).toBe(false)
  })
})

describe('craft-solver/planner · 成本最优求解与 6 词缀红线', () => {
  it('双词缀目标正确产出期望成本、P50 ≤ P90、通货明细与可读步骤', () => {
    const { targets, pools } = makeRealisticPools()
    const priceTable = buildCraftPriceTable({ baseCostEx: 5 })
    const bundle = planCraftingStrategies({
      startState: makeBase(),
      targets: [targets[0], targets[3]],
      pools,
      priceTable
    })
    expect(bundle.strategies.length).toBeGreaterThanOrEqual(1)
    const opt = bundle.strategies[0]
    expect(opt.reachable).toBe(true)
    expect(opt.expectedCostEx).toBeGreaterThan(0)
    expect(opt.p90CostEx).toBeGreaterThanOrEqual(opt.p50CostEx)
    expect(opt.steps.length).toBeGreaterThan(0)
    expect(opt.currencyBreakdown.length).toBeGreaterThan(0)
  })

  it('实时物价变化驱动方案成本联动（便宜精华 vs 天价精华）', () => {
    const { targets, pools } = makeRealisticPools()
    const cheap = solveCraftStrategy(
      {
        startState: makeBase({ rarity: 'rare' }),
        targets: [targets[3]], // AttackSpeed 有完美精华覆盖
        pools,
        priceTable: buildCraftPriceTable({
          baseCostEx: 10,
          overrides: { 'Perfect Essence of Haste': 5, 'Omen of Dextral Crystallisation': 5 }
        })
      },
      'optimal'
    )
    const pricey = solveCraftStrategy(
      {
        startState: makeBase({ rarity: 'rare' }),
        targets: [targets[3]],
        pools,
        priceTable: buildCraftPriceTable({
          baseCostEx: 10,
          overrides: { 'Perfect Essence of Haste': 5000, 'Omen of Dextral Crystallisation': 5000 }
        })
      },
      'optimal'
    )
    expect(cheap.reachable && pricey.reachable).toBe(true)
    expect(cheap.expectedCostEx).toBeLessThan(pricey.expectedCostEx)
  })

  it('满 6 词缀 T1 目标：严格遵守资源红线（耗时 < 500ms、堆内存增量 < 50MB）且可达', () => {
    const { targets, pools } = makeRealisticPools()
    const priceTable = buildCraftPriceTable({ baseCostEx: 20 })
    const heapBefore = process.memoryUsage().heapUsed
    const t0 = Date.now()
    const bundle = planCraftingStrategies({
      startState: makeBase(),
      targets, // 满 6 条 T1！
      pools,
      priceTable,
      homogenisingOk: true
    })
    const elapsed = Date.now() - t0
    const heapDeltaMb = (process.memoryUsage().heapUsed - heapBefore) / (1024 * 1024)

    expect(bundle.strategies[0]?.reachable).toBe(true)
    expect(bundle.strategies[0]?.expectedCostEx).toBeLessThan(Infinity)
    expect(elapsed).toBeLessThan(500)
    expect(heapDeltaMb).toBeLessThan(50)
  })
})

describe('craft-solver/sandbox · 交互试做沙盒', () => {
  it('支持按求解器推荐执行动作、累计花费、撤销与重开底材', () => {
    const { targets, pools } = makeRealisticPools()
    const two = [targets[0], targets[3]]
    const priceTable = buildCraftPriceTable({ baseCostEx: 5 })
    const strat = solveCraftStrategy({ startState: makeBase(), targets: two, pools, priceTable }, 'optimal')

    let sess = createSandboxSession(makeBase(), two)
    const next = recommendNextAction(sess.item, two, pools, strat)
    expect(next).toBeTruthy()

    sess = applySandboxAction(sess, next!, two, pools, priceTable, () => 0.1)
    expect(sess.history).toHaveLength(1)
    expect(sess.spentEx).toBeGreaterThan(0)
    expect(sess.item.rarity).not.toBe('normal')

    // 撤销后回到初始状态与 0 花费
    const undone = undoSandboxStep(sess, two)
    expect(undone.item.rarity).toBe('normal')
    expect(undone.spentEx).toBeCloseTo(0)

    // 重开底材扣底材价并重置词缀
    const restarted = restartSandboxBase(sess, two, priceTable)
    expect(restarted.item.rarity).toBe('normal')
    expect(restarted.spentEx).toBeCloseTo(sess.spentEx + 5)
  })
})
