/**
 * 做装求解器实时物价解析器（纯函数，无 I/O）：
 * 消费 poe2scout 本地行情快照 + 内置合理兜底价 + 用户自定义覆写 + 底材重置成本，
 * 为任意 MdpCostItem[] 精确核算单次动作成本（ex）。
 *
 * author: wangjie
 */
import type { PriceEntry } from '../../prices'
import type { MdpCostItem } from '../mdp/behaviors/types'

export interface CraftPriceTable {
  /** 英文通货名（归一化小写） → 单价（Exalted Orb） */
  prices: Readonly<Record<string, number>>
  /** 1 Divine Orb = N Exalted Orb（用于界面换算与经济模式高价阈值） */
  divinePrice: number
  /** 废掉后重买一块干净底材的成本（ex），用于求解器计算「重开边」的最优止损点 */
  baseCostEx: number
  /** 半成品止损回血残值（ex，命中 ≥1 条核心词后若后续歪词选择止损挂市集可回收的估值，默认 0） */
  salvageValueEx?: number
  /** 物价来源：live=poe2scout 实时缓存，fallback=离线参考价 */
  source: 'live' | 'fallback'
}

/** 离线参考单价（ex，无 poe2scout 缓存时的保守兜底，避免全 0 失真）。 */
export const DEFAULT_CURRENCY_PRICES_EX: Readonly<Record<string, number>> = {
  'orb of transmutation': 0.05,
  'greater orb of transmutation': 0.4,
  'perfect orb of transmutation': 2.5,
  'orb of augmentation': 0.05,
  'greater orb of augmentation': 0.4,
  'perfect orb of augmentation': 2.5,
  'regal orb': 0.2,
  'greater regal orb': 2,
  'perfect regal orb': 8,
  'orb of alchemy': 0.5,
  'exalted orb': 1,
  'greater exalted orb': 12,
  'perfect exalted orb': 45,
  'chaos orb': 2.5,
  'greater chaos orb': 15,
  'perfect chaos orb': 60,
  'orb of annulment': 18,
  'divine orb': 250,
  'fracturing orb': 80,
  "artificer's orb": 0.4,
  "hinekora's lock": 15000,
  // 仪式预兆
  'omen of sinistral exaltation': 15,
  'omen of dextral exaltation': 15,
  'omen of greater exaltation': 20,
  'omen of homogenising exaltation': 120,
  'omen of sinistral coronation': 10,
  'omen of dextral coronation': 10,
  'omen of homogenising coronation': 60,
  'omen of sinistral alchemy': 6,
  'omen of dextral alchemy': 6,
  'omen of sinistral erasure': 140,
  'omen of dextral erasure': 140,
  'omen of whittling': 280,
  'omen of sinistral annulment': 110,
  'omen of dextral annulment': 110,
  'omen of greater annulment': 80,
  'omen of sinistral crystallisation': 40,
  'omen of dextral crystallisation': 40,
  // 深渊遗骨与预兆
  'preserved jawbone': 12,
  'ancient jawbone': 90,
  'preserved rib': 10,
  'ancient rib': 80,
  'preserved collarbone': 14,
  'ancient collarbone': 100,
  'preserved cranium': 18,
  'ancient cranium': 120,
  'preserved vertebrae': 8,
  'omen of sinistral necromancy': 25,
  'omen of dextral necromancy': 25,
  'omen of abyssal echoes': 35,
  'omen of light': 160,
  'omen of the sovereign': 180,
  'omen of the liege': 180,
  'omen of the blackblooded': 180,
  // 特化镶嵌
  "serle's triumph": 400,
  "astrid's creativity": 400,
  // 泛名兜底（具体精华/符文/合金未命中行情时使用）
  essence: 3,
  'perfect essence': 25,
  'abyssal bone': 15
}

export function normCurrencyName(name: string): string {
  return name.trim().toLowerCase()
}

/** 根据 poe2scout 条目 + 兜底价 + 用户覆写构建 CraftPriceTable。 */
export function buildCraftPriceTable(opts: {
  entries?: readonly PriceEntry[]
  divinePrice?: number
  baseCostEx?: number
  salvageValueEx?: number
  overrides?: Readonly<Record<string, number>>
}): CraftPriceTable {
  const prices: Record<string, number> = { ...DEFAULT_CURRENCY_PRICES_EX }
  let liveHits = 0
  for (const e of opts.entries ?? []) {
    if (!e?.name || typeof e.currentPrice !== 'number' || !Number.isFinite(e.currentPrice) || e.currentPrice <= 0) {
      continue
    }
    const key = normCurrencyName(e.name)
    prices[key] = e.currentPrice
    liveHits++
  }
  if (opts.overrides) {
    for (const [k, v] of Object.entries(opts.overrides)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
        prices[normCurrencyName(k)] = v
      }
    }
  }
  const divinePrice =
    opts.divinePrice && opts.divinePrice > 0
      ? opts.divinePrice
      : prices['divine orb'] && prices['divine orb'] > 0
        ? prices['divine orb']
        : 250
  const baseCostEx =
    typeof opts.baseCostEx === 'number' && Number.isFinite(opts.baseCostEx) && opts.baseCostEx >= 0
      ? opts.baseCostEx
      : 5
  const salvageValueEx =
    typeof opts.salvageValueEx === 'number' && Number.isFinite(opts.salvageValueEx) && opts.salvageValueEx > 0
      ? opts.salvageValueEx
      : 0

  return {
    prices,
    divinePrice,
    baseCostEx,
    salvageValueEx,
    source: liveHits > 0 ? 'live' : 'fallback'
  }
}

/** 查单个通货单价（ex）；按精确名 → 类别特征兜底（完美精华 / 普通精华 / 合金 / 液化情感 / 符文）。 */
export function currencyPriceEx(name: string, table: CraftPriceTable): number {
  const key = normCurrencyName(name)
  const exact = table.prices[key]
  if (exact != null && Number.isFinite(exact)) return exact
  if (key.includes('perfect essence')) return table.prices['perfect essence'] ?? 25
  if (key.includes('greater essence')) return (table.prices['essence'] ?? 3) * 2
  if (key.includes('essence')) return table.prices['essence'] ?? 3
  if (key.includes('alloy')) return 20
  if (key.includes('concentrated liquid')) return 45
  if (key.includes('potent liquid')) return 25
  if (key.includes('liquid')) return 10
  if (key.includes('soul core')) return 15
  if (key.includes('greater ') && key.includes('rune')) return 4
  if (key.includes('rune')) return 1
  if (key.includes('omen')) return 50
  return 5
}

/** 计算单次动作 MdpCostItem[] 的总期望花费（ex）。 */
export function actionCostEx(items: readonly MdpCostItem[], table: CraftPriceTable): number {
  let sum = 0
  for (const it of items) {
    sum += it.count * currencyPriceEx(it.currency, table)
  }
  return sum
}
