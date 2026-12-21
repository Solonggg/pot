/**
 * 热门 Build 实时暗金造价计算纯函数（对接 poe.ninja 缓存行情）
 * author: wangjie
 */
import type {
  BuildEntry,
  BuildPriceIndex,
  BuildStage,
  BuildStageCostSummary,
  BuildUniqueInfo
} from './types'

/** 计算单个阶段内所有暗金槽的实时估价（必需与可选分开汇总） */
export function computeStageCost(
  stage: BuildStage,
  uniques: Record<number, BuildUniqueInfo>,
  prices: BuildPriceIndex | null
): BuildStageCostSummary {
  const divRate = prices && prices.divinePrice > 0 ? prices.divinePrice : 0
  let requiredEx = 0
  let optionalEx = 0
  let pricedCount = 0
  let missingCount = 0
  const bySlotId: BuildStageCostSummary['bySlotId'] = {}
  let mostExpensive: BuildStageCostSummary['mostExpensive'] = null

  for (const sl of stage.slots) {
    if (sl.itemKind !== 'unique' || sl.itemId == null) continue
    const u = uniques[sl.itemId]
    if (!u) continue
    const hit = prices?.byNameLower[u.nameEn.toLowerCase()]
    if (!hit || !Number.isFinite(hit.priceEx) || hit.priceEx <= 0) {
      missingCount++
      continue
    }
    const priceEx = hit.priceEx
    const priceDiv = divRate > 0 ? priceEx / divRate : 0
    bySlotId[sl.id] = { priceEx, priceDiv, quantity: hit.quantity }
    pricedCount++
    if (sl.isRequired) requiredEx += priceEx
    else optionalEx += priceEx
    if (!mostExpensive || priceEx > mostExpensive.priceEx) {
      mostExpensive = { slotId: sl.id, nameEn: u.nameEn, priceEx, priceDiv }
    }
  }

  const totalEx = requiredEx + optionalEx
  const toDiv = (ex: number): number => (divRate > 0 ? ex / divRate : 0)
  return {
    requiredEx,
    requiredDiv: toDiv(requiredEx),
    optionalEx,
    optionalDiv: toDiv(optionalEx),
    totalEx,
    totalDiv: toDiv(totalEx),
    pricedCount,
    missingCount,
    bySlotId,
    mostExpensive
  }
}

/** 列表卡片摘要估价：取开荒必需暗金价 + 后期低配必需暗金价 + 后期毕业必需暗金价 */
export interface BuildCostOverview {
  starterEx: number
  starterDiv: number
  budgetEx: number
  budgetDiv: number
  bisEx: number
  bisDiv: number
  hasPrices: boolean
  hasAnyUnique: boolean
}

export function computeBuildCostOverview(
  entry: BuildEntry,
  uniques: Record<number, BuildUniqueInfo>,
  prices: BuildPriceIndex | null
): BuildCostOverview {
  const byKey = new Map(entry.stages.map((st) => [st.stageKey, st]))
  const stStarter = byKey.get('starter') ?? byKey.get('leveling')
  const stBudget = byKey.get('endgame_budget')
  const stBis = byKey.get('endgame_bis')

  const cStarter = stStarter ? computeStageCost(stStarter, uniques, prices) : null
  const cBudget = stBudget ? computeStageCost(stBudget, uniques, prices) : null
  const cBis = stBis ? computeStageCost(stBis, uniques, prices) : null

  const hasAnyUnique = entry.stages.some((st) => st.slots.some((sl) => sl.itemKind === 'unique'))
  const hasPrices = Boolean(
    prices && ((cStarter?.pricedCount ?? 0) + (cBudget?.pricedCount ?? 0) + (cBis?.pricedCount ?? 0) > 0)
  )

  return {
    starterEx: cStarter?.requiredEx ?? 0,
    starterDiv: cStarter?.requiredDiv ?? 0,
    budgetEx: cBudget?.requiredEx ?? 0,
    budgetDiv: cBudget?.requiredDiv ?? 0,
    bisEx: cBis?.requiredEx ?? 0,
    bisDiv: cBis?.requiredDiv ?? 0,
    hasPrices,
    hasAnyUnique
  }
}

/** 将 Exalted / Divine 金额格式化为紧凑标签（如 `0d` / `45e` / `12.5d`） */
export function formatBuildCost(ex: number, div: number, divinePrice: number): string {
  if (!Number.isFinite(ex) || ex <= 0) return '0e'
  if (divinePrice > 0 && div >= 1) {
    return div >= 100 ? `${Math.round(div)}d` : `${Number(div.toFixed(1))}d`
  }
  if (ex >= 10) return `${Math.round(ex)}e`
  return `${Number(ex.toFixed(1))}e`
}
