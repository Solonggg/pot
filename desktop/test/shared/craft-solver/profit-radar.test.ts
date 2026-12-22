/**
 * 做装工坊盈利雷达与求解器数学一致性测试：
 *   - 利润 / ROI / P90 安全线 / 底材最高收购红线公式精确性；
 *   - 通货消耗守恒检验（底材 + 通货期望花费 + 重开净底材 ≈ expectedCostEx，覆盖断裂底混沌循环）；
 *   - 状态图预算回归（高预算避免 240 截断导致成本虚高）；
 *   - 实时高预兆物价 vs 离线参考价的盈亏敏感性；
 *   - 社区需求汇总、排序、评分与降本建议。
 * author: wangjie
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { initRenderer } from '../../helpers/game-data'
import { initBuilds, buildsCatalog } from '@/modifier/builds'
import { buildCraftClassPools, resolveWorkshopRecipeTargets } from '@/lib/craft-pools'
import {
  WORKSHOP_RECIPE_TEMPLATES,
  baseCostsExFromDiv,
  buildCraftPriceTable,
  buildWorkshopRecipesWithDemand,
  computeWorkshopScore,
  evaluateThreeStarts,
  sortWorkshopItems,
  suggestCostDowngrades,
  type EvaluatedWorkshopItem
} from '@shared/craft-solver'

beforeAll(async () => {
  const data = await initRenderer()
  initBuilds(data.builds)
})

describe('做装工坊盈利雷达数学与回归检验', () => {
  it('利润、ROI、P90 安全线与底材收购红线严格满足数学定义', () => {
    const recipe = WORKSHOP_RECIPE_TEMPLATES.find((r) => r.id === 'early-es-helm')!
    const built = buildCraftClassPools(recipe.baseCode, recipe.armourCat)!
    const { targets, anchor } = resolveWorkshopRecipeTargets(recipe, built.cls, 'cn')
    const dp = 250
    const pt = buildCraftPriceTable({ entries: [], divinePrice: dp })
    const sellPriceEx = 40 * dp
    const salvageValueEx = 4 * dp
    const baseCostsEx = baseCostsExFromDiv(recipe.defaultBaseDiv, dp)

    const { starts, bestStart } = evaluateThreeStarts({
      baseCode: recipe.baseCode,
      itemLevel: recipe.itemLevel,
      targets,
      pools: built.pools,
      basePriceTable: pt,
      baseCostsEx,
      sellPriceEx,
      salvageValueEx,
      anchorTarget: anchor,
      maxStates: 800
    })

    for (const kind of ['white', 'blue', 'fracture'] as const) {
      const st = starts[kind]
      expect(st.reachable).toBe(true)
      expect(Number.isFinite(st.expectedCostEx)).toBe(true)
      expect(st.profitEx).toBeCloseTo(sellPriceEx - st.expectedCostEx, 5)
      expect(st.roiPct).toBeCloseTo((st.profitEx / st.expectedCostEx) * 100, 5)
      expect(st.p90NetEx).toBeCloseTo(sellPriceEx - st.p90CostEx, 5)
      expect(st.p90Safe).toBe(st.p90CostEx <= sellPriceEx)
      expect(st.p90CostEx).toBeGreaterThanOrEqual(st.p50CostEx)
    }

    // 分裂底 / 蓝底的收购红线满足：craftOnly + maxBuyBaseEx ≈ white.expectedCostEx
    for (const kind of ['blue', 'fracture'] as const) {
      const st = starts[kind]
      const craftOnly = st.expectedCostEx - st.baseCostEx
      if (starts.white.expectedCostEx > craftOnly) {
        expect(st.maxBuyBaseEx).toBe(Math.round(starts.white.expectedCostEx - craftOnly))
      } else {
        expect(st.maxBuyBaseEx).toBeNull()
      }
    }

    expect(['white', 'blue', 'fracture']).toContain(bestStart)
  })

  it('通货明细守恒：断裂底循环策略下 底材 + 通货明细合计 + 重开底材 与 expectedCostEx 一致', () => {
    const recipe = WORKSHOP_RECIPE_TEMPLATES.find((r) => r.id === 'early-es-helm')!
    const built = buildCraftClassPools(recipe.baseCode, recipe.armourCat)!
    const { targets, anchor } = resolveWorkshopRecipeTargets(recipe, built.cls, 'cn')
    const dp = 250
    const pt = buildCraftPriceTable({ entries: [], divinePrice: dp })
    const baseCostsEx = baseCostsExFromDiv(recipe.defaultBaseDiv, dp)

    const { starts } = evaluateThreeStarts({
      baseCode: recipe.baseCode,
      itemLevel: recipe.itemLevel,
      targets,
      pools: built.pools,
      basePriceTable: pt,
      baseCostsEx,
      sellPriceEx: recipe.defaultSellDiv * dp,
      salvageValueEx: 0,
      anchorTarget: anchor,
      maxStates: 900
    })

    const f = starts.fracture
    const currencySumEx = f.strategy.currencyBreakdown.reduce((a, b) => a + b.expectedCostEx, 0)
    const restartBaseEx = f.strategy.expectedRestarts * f.baseCostEx
    const reconstructedEx = f.baseCostEx + currencySumEx + restartBaseEx
    // 相对误差 < 2%（此前 visit 仅迭代 80 轮 Jacobi 会漏计 30%–60% 断裂底循环通货）
    const relErr = Math.abs(reconstructedEx - f.expectedCostEx) / Math.max(1, f.expectedCostEx)
    expect(relErr).toBeLessThan(0.02)
  })

  it('状态图预算回归：maxStates=900 消除 240 截断造成的成本虚高', () => {
    const recipe = WORKSHOP_RECIPE_TEMPLATES.find((r) => r.id === 'mirror-2h-sword')!
    const built = buildCraftClassPools(recipe.baseCode, recipe.armourCat)!
    const { targets, anchor } = resolveWorkshopRecipeTargets(recipe, built.cls, 'cn')
    const dp = 297
    // 模拟 1.0 赛季中后期高预兆物价
    const livePt = buildCraftPriceTable({
      divinePrice: dp,
      overrides: {
        'perfect exalted orb': 647,
        'perfect chaos orb': 835,
        'orb of annulment': 113,
        'omen of light': 4740,
        'omen of sinistral annulment': 1452,
        'omen of dextral annulment': 1520,
        'omen of sinistral erasure': 1458,
        'omen of dextral erasure': 1345,
        'ancient jawbone': 1360
      }
    })
    const baseCostsEx = baseCostsExFromDiv(recipe.defaultBaseDiv, dp)

    const low = evaluateThreeStarts({
      baseCode: recipe.baseCode,
      itemLevel: recipe.itemLevel,
      targets,
      pools: built.pools,
      basePriceTable: livePt,
      baseCostsEx,
      sellPriceEx: recipe.defaultSellDiv * dp,
      salvageValueEx: recipe.defaultSalvageDiv * dp,
      anchorTarget: anchor,
      maxStates: 240
    })
    const high = evaluateThreeStarts({
      baseCode: recipe.baseCode,
      itemLevel: recipe.itemLevel,
      targets,
      pools: built.pools,
      basePriceTable: livePt,
      baseCostsEx,
      sellPriceEx: recipe.defaultSellDiv * dp,
      salvageValueEx: recipe.defaultSalvageDiv * dp,
      anchorTarget: anchor,
      maxStates: 900
    })

    const lowBest = low.starts[low.bestStart]
    const highBest = high.starts[high.bestStart]
    // 900 状态预算相比 240 必须显著降低成本，不再被假截断重开拖入巨额亏损
    expect(highBest.expectedCostEx).toBeLessThan(lowBest.expectedCostEx * 0.6)
    expect(highBest.profitEx).toBeGreaterThan(0)
  })

  it('高通货市价 vs 低卖价自然得出负利润，调高卖价后立即翻正', () => {
    const recipe = WORKSHOP_RECIPE_TEMPLATES.find((r) => r.id === 'early-es-helm')!
    const built = buildCraftClassPools(recipe.baseCode, recipe.armourCat)!
    const { targets, anchor } = resolveWorkshopRecipeTargets(recipe, built.cls, 'cn')
    const dp = 297
    const expensivePt = buildCraftPriceTable({
      divinePrice: dp,
      overrides: {
        'omen of light': 4740,
        'perfect exalted orb': 647,
        'orb of annulment': 113,
        'omen of sinistral annulment': 1452,
        'chaos orb': 12
      }
    })
    const baseCostsEx = baseCostsExFromDiv(recipe.defaultBaseDiv, dp)
    const lowSell = evaluateThreeStarts({
      baseCode: recipe.baseCode,
      itemLevel: recipe.itemLevel,
      targets,
      pools: built.pools,
      basePriceTable: expensivePt,
      baseCostsEx,
      sellPriceEx: 1.5 * dp,
      salvageValueEx: 0,
      anchorTarget: anchor,
      maxStates: 800
    })
    const bestCost = lowSell.starts[lowSell.bestStart].expectedCostEx
    expect(lowSell.starts[lowSell.bestStart].profitEx).toBeLessThan(0)

    const highSell = evaluateThreeStarts({
      baseCode: recipe.baseCode,
      itemLevel: recipe.itemLevel,
      targets,
      pools: built.pools,
      basePriceTable: expensivePt,
      baseCostsEx,
      sellPriceEx: bestCost * 1.5,
      salvageValueEx: 0,
      anchorTarget: anchor,
      maxStates: 800
    })
    expect(highSell.starts[highSell.bestStart].profitEx).toBeGreaterThan(0)
    expect(highSell.starts[highSell.bestStart].roiPct).toBeCloseTo(50, 0)
  })

  it('需求占比汇总、评分排序与降本建议正常工作', () => {
    const recipes = buildWorkshopRecipesWithDemand(buildsCatalog, 'cn')
    expect(recipes.length).toBe(WORKSHOP_RECIPE_TEMPLATES.length)
    for (const r of recipes) {
      expect(r.demandPct).toBeGreaterThan(0)
      expect(r.demandPct).toBeLessThanOrEqual(100)
    }

    const r1 = recipes[0]
    const r2 = recipes[1]
    const makeEval = (recipe: typeof r1, profitEx: number, roiPct: number, p90CostEx: number): EvaluatedWorkshopItem => {
      const ev = {
        kind: 'white' as const,
        anchorTargetId: null,
        anchorLabel: null,
        baseCostEx: 100,
        expectedCostEx: 1000,
        p50CostEx: 900,
        p90CostEx,
        profitEx,
        roiPct,
        p90NetEx: 1000 + profitEx - p90CostEx,
        p90Safe: p90CostEx <= 1000 + profitEx,
        maxBuyBaseEx: null,
        reachable: true,
        strategy: {} as EvaluatedWorkshopItem['starts']['white']['strategy']
      }
      const { score, overBankroll } = computeWorkshopScore(ev, recipe.demandPct, 5000)
      return {
        recipe,
        targets: [],
        starts: { white: ev, blue: ev, fracture: ev },
        bestStart: 'white',
        sellPriceEx: 1000 + profitEx,
        salvageValueEx: 0,
        overBankroll,
        score
      }
    }

    const a = makeEval(r1, 500, 50, 1400)
    const b = makeEval(r2, 2000, 200, 8000)
    expect(a.overBankroll).toBe(false)
    expect(b.overBankroll).toBe(true)
    expect(sortWorkshopItems([a, b], 'profit')[0].recipe.id).toBe(r2.id)
    expect(sortWorkshopItems([a, b], 'roi')[0].recipe.id).toBe(r2.id)
    expect(sortWorkshopItems([a, b], 'score')[0].score).toBeGreaterThanOrEqual(sortWorkshopItems([a, b], 'score')[1].score)

    // 降本建议：对全 T1 镜子弓应能给出有效的降阶建议或稳定返回数组
    const bow = WORKSHOP_RECIPE_TEMPLATES.find((r) => r.id === 'late-bow-115d')!
    const built = buildCraftClassPools(bow.baseCode, bow.armourCat)!
    const { targets, anchor } = resolveWorkshopRecipeTargets(bow, built.cls, 'cn')
    const pt = buildCraftPriceTable({ entries: [], divinePrice: 250 })
    const res = evaluateThreeStarts({
      baseCode: bow.baseCode,
      itemLevel: bow.itemLevel,
      targets,
      pools: built.pools,
      basePriceTable: pt,
      baseCostsEx: baseCostsExFromDiv(bow.defaultBaseDiv, 250),
      sellPriceEx: bow.defaultSellDiv * 250,
      salvageValueEx: bow.defaultSalvageDiv * 250,
      anchorTarget: anchor,
      maxStates: 500
    })
    const suggestions = suggestCostDowngrades({
      startState: {
        baseCode: bow.baseCode,
        itemLevel: bow.itemLevel,
        rarity: 'normal',
        corrupted: false,
        prefix: [],
        suffix: [],
        sockets: [],
        craftedUsed: false,
        desecratedUsed: false
      },
      targets,
      pools: built.pools,
      priceTable: pt,
      current: res.starts.white.strategy
    })
    expect(Array.isArray(suggestions)).toBe(true)
  })

  it('长循环断裂底分位数回归：mirror-bow-6t1 的 P90 不得因蒙特卡洛步数截断而低于期望成本', () => {
    const recipe = WORKSHOP_RECIPE_TEMPLATES.find((r) => r.id === 'mirror-bow-6t1')!
    const built = buildCraftClassPools(recipe.baseCode, recipe.armourCat)!
    const { targets, anchor } = resolveWorkshopRecipeTargets(recipe, built.cls, 'cn')
    const dp = 297
    const pt = buildCraftPriceTable({
      divinePrice: dp,
      overrides: {
        'perfect exalted orb': 647,
        'perfect chaos orb': 835,
        'orb of annulment': 113,
        'omen of light': 4740,
        'omen of sinistral annulment': 1452,
        'omen of dextral annulment': 1520
      }
    })
    const { starts } = evaluateThreeStarts({
      baseCode: recipe.baseCode,
      itemLevel: recipe.itemLevel,
      targets,
      pools: built.pools,
      basePriceTable: pt,
      baseCostsEx: baseCostsExFromDiv(recipe.defaultBaseDiv, dp),
      sellPriceEx: recipe.defaultSellDiv * dp,
      salvageValueEx: recipe.defaultSalvageDiv * dp,
      anchorTarget: anchor,
      maxStates: 900
    })

    for (const kind of ['white', 'blue', 'fracture'] as const) {
      const st = starts[kind]
      if (!st.reachable || !Number.isFinite(st.expectedCostEx)) continue
      expect(st.p90CostEx).toBeGreaterThanOrEqual(st.p50CostEx)
      expect(st.p90CostEx).toBeGreaterThanOrEqual(st.expectedCostEx * 0.95)
    }
  })

  it('PoE2 1.0 真实通货行情门禁：全部 18 套选品词缀 100% 命中、零绝版同化预兆、且含 ≥8 套 P90 稳赚正利润方案', () => {
    const dp = 297
    // PoE2 1.0 Conquerors of Wraeclast 实测 poe.ninja 高预兆行情快照
    const live10Pt = buildCraftPriceTable({
      divinePrice: dp,
      overrides: {
        'exalted orb': 1,
        'greater exalted orb': 7.1,
        'perfect exalted orb': 647.5,
        'chaos orb': 11.7,
        'greater chaos orb': 33.8,
        'perfect chaos orb': 834.6,
        'orb of annulment': 113.3,
        'regal orb': 0.8,
        'greater regal orb': 2.2,
        'perfect regal orb': 22.9,
        'orb of transmutation': 0.3,
        'greater orb of transmutation': 0.6,
        'perfect orb of transmutation': 21,
        'orb of augmentation': 0.2,
        'greater orb of augmentation': 0.5,
        'perfect orb of augmentation': 72.5,
        'omen of light': 4740.1,
        'omen of whittling': 1161.3,
        'omen of sinistral erasure': 1458.3,
        'omen of dextral erasure': 1345.4,
        'omen of sinistral annulment': 1452.3,
        'omen of dextral annulment': 1520.6,
        'omen of sinistral exaltation': 11.4,
        'omen of dextral exaltation': 10.1,
        'omen of greater exaltation': 5.1,
        'omen of abyssal echoes': 715.8,
        'preserved jawbone': 3.6,
        'ancient jawbone': 1360.3,
        'preserved rib': 8.3,
        'ancient rib': 638.5,
        'preserved collarbone': 77.5,
        'ancient collarbone': 769.2,
        'greater essence of haste': 14.8,
        'greater essence of ruin': 1.3,
        'greater essence of sorcery': 0.6,
        'greater essence of battle': 0.2,
        'greater essence of abrasion': 3.5,
        'greater essence of enhancement': 0.6
      }
    })

    let positiveCount = 0
    let p90SafeCount = 0
    for (const recipe of WORKSHOP_RECIPE_TEMPLATES) {
      const built = buildCraftClassPools(recipe.baseCode, recipe.armourCat)
      expect(built, `missing pool for ${recipe.id}`).not.toBeNull()
      const { targets, anchor } = resolveWorkshopRecipeTargets(recipe, built!.cls, 'cn')
      expect(targets.length, `target resolution mismatch for ${recipe.id}`).toBe(recipe.mods.length)

      const { starts, bestStart } = evaluateThreeStarts({
        baseCode: recipe.baseCode,
        itemLevel: recipe.itemLevel,
        targets,
        pools: built!.pools,
        basePriceTable: live10Pt,
        baseCostsEx: baseCostsExFromDiv(recipe.defaultBaseDiv, dp),
        sellPriceEx: recipe.defaultSellDiv * dp,
        salvageValueEx: recipe.defaultSalvageDiv * dp,
        anchorTarget: anchor,
        maxStates: 700
      })
      const best = starts[bestStart]
      expect(best.reachable).toBe(true)
      // 严禁推荐 PoE2 0.3+/0.4+ 已移除掉落的 7 个绝版预兆
      const usedCurrencies = best.strategy.currencyBreakdown.map((c) => c.currency.toLowerCase())
      for (const removed of [
        'omen of homogenising exaltation',
        'omen of homogenising coronation',
        'omen of sinistral coronation',
        'omen of dextral coronation',
        'omen of sinistral alchemy',
        'omen of dextral alchemy',
        'omen of greater annulment'
      ]) {
        expect(usedCurrencies, `${recipe.id} must not use removed ${removed}`).not.toContain(removed)
      }
      if (best.profitEx > 0) positiveCount++
      if (best.profitEx > 0 && best.p90Safe) p90SafeCount++
    }

    expect(positiveCount).toBeGreaterThanOrEqual(12)
    expect(p90SafeCount).toBeGreaterThanOrEqual(8)
  })

  it('增强高阶精华（Greater Essence of Enhancement）精确映射到各防具/法器的 DefencesPercent 与对应 T 阶', () => {
    const helm = buildCraftClassPools('Helmet', 'int')!
    const helmEnh = helm.pools.essence.find((e) => e.essenceName === 'Greater Essence of Enhancement')
    expect(helmEnh).toBeDefined()
    expect(helmEnh?.family).toBe('DefencesPercent')
    expect(helmEnh?.tier).toBe(3)
    const helmEsTarget = helm.pools.normal.find((m) => m.gen === 'prefix' && m.family === 'DefencesPercent')!
    expect(helmEnh?.statId).toBe(helmEsTarget.statId)

    const body = buildCraftClassPools('Body Armour', 'int')!
    const bodyEnh = body.pools.essence.find((e) => e.essenceName === 'Greater Essence of Enhancement')
    expect(bodyEnh?.family).toBe('DefencesPercent')
    expect(bodyEnh?.tier).toBe(4)

    const focus = buildCraftClassPools('Focus', null)!
    const focusEnh = focus.pools.essence.find((e) => e.essenceName === 'Greater Essence of Enhancement')
    expect(focusEnh?.family).toBe('DefencesPercent')
    expect(focusEnh?.tier).toBe(3)
  })
})
