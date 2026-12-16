/**
 * 通货套利与 7 日异动雷达纯计算模块（零网络请求，完全复用 poe2scout 行情缓存）。
 *
 * 收录的配方均为 PoE2 1.0.0 100% 确定性合成 / 重铸台 3 合 1 升阶（无随机赌博配方）：
 *   1. combine：碎片 / 裂片满堆叠直合（以 1.0.0 game.db tooltip 为准）
 *   2. rune   ：重铸台 3 同阶符文 → 1 高一阶符文（16 基础符文 × Lesser→Normal→Greater）
 *   3. emotion：重铸台 3 同阶液化情感 → 1 下一阶液化情感（以 1.0.0 baseitemtypes.datc64 顺序为准）
 *
 * author: wangjie
 */
import { trendPct, type PriceEntry } from './prices'

export type ArbitrageCategory = 'combine' | 'rune' | 'emotion'

export interface ArbitrageRecipe {
  id: string
  category: ArbitrageCategory
  /** 原料英文原名（对齐 poe2scout PriceEntry.name） */
  inputName: string
  inputCount: number
  /** 成品英文原名（对齐 poe2scout PriceEntry.name） */
  outputName: string
  outputCount: number
}

export interface ArbitrageOpportunity {
  recipe: ArbitrageRecipe
  input: PriceEntry
  output: PriceEntry
  /** 总原料成本（ex） */
  inputCost: number
  /** 成品市价（ex） */
  outputValue: number
  /** 单次合成净利润（ex），正数表示有利润 */
  profitEx: number
  /** 收益率（%）：profitEx / inputCost * 100 */
  roiPct: number
  /** 原料与成品中较低的 24h 成交量（衡量流动性），均缺失时为 null */
  minVolume: number | null
}

export interface MoverEntry {
  entry: PriceEntry
  changePct: number
  startPrice: number
  endPrice: number
}

export interface MoversOptions {
  /** 过滤低于该价格（ex）的微价噪点，默认 1 ex */
  minPriceEx?: number
  /** 过滤 24h 成交量过低的冷门噪点（仅当 entry.quantity 非空时校验），默认 5 */
  minVolume?: number
  /** 触发异动的最小绝对涨跌幅（%），默认 1% */
  minChangePct?: number
  /** 涨幅榜 / 跌幅榜各自保留条数，默认 25 */
  limit?: number
}

/** PoE2 1.0.0 碎片 / 裂片确定性直合配方（已对照 1.0.0 game.db tooltip 实测）。 */
const COMBINE_RECIPES: ArbitrageRecipe[] = [
  {
    id: 'combine:simulacrum',
    category: 'combine',
    inputName: 'Simulacrum Splinter',
    inputCount: 300,
    outputName: 'Simulacrum',
    outputCount: 1
  },
  {
    id: 'combine:breach-wombgift',
    category: 'combine',
    inputName: 'Breach Splinter',
    inputCount: 300,
    outputName: 'Revelatory Wombgift',
    outputCount: 1
  },
  {
    id: 'combine:timeless-vaal',
    category: 'combine',
    inputName: 'Timeless Vaal Splinter',
    inputCount: 100,
    outputName: 'Timeless Vaal Emblem',
    outputCount: 1
  },
  {
    id: 'combine:chance-shard',
    category: 'combine',
    inputName: 'Chance Shard',
    inputCount: 10,
    outputName: 'Orb of Chance',
    outputCount: 1
  },
  {
    id: 'combine:artificer-shard',
    category: 'combine',
    inputName: "Artificer's Shard",
    inputCount: 10,
    outputName: "Artificer's Orb",
    outputCount: 1
  },
  {
    id: 'combine:regal-shard',
    category: 'combine',
    inputName: 'Regal Shard',
    inputCount: 10,
    outputName: 'Regal Orb',
    outputCount: 1
  },
  {
    id: 'combine:transmutation-shard',
    category: 'combine',
    inputName: 'Transmutation Shard',
    inputCount: 10,
    outputName: 'Orb of Transmutation',
    outputCount: 1
  }
]

/** PoE2 1.0.0 16 种基础符文（均含 Lesser / Normal / Greater 三阶）。 */
const BASE_RUNES = [
  'Adept',
  'Body',
  'Charging',
  'Desert',
  'Glacial',
  'Inspiration',
  'Iron',
  'Mind',
  'Rebirth',
  'Resolve',
  'Robust',
  'Stone',
  'Storm',
  'Tempered',
  'Vision',
  'Ward'
] as const

const RUNE_RECIPES: ArbitrageRecipe[] = BASE_RUNES.flatMap((base) => [
  {
    id: `rune:lesser-${base.toLowerCase()}`,
    category: 'rune' as const,
    inputName: `Lesser ${base} Rune`,
    inputCount: 3,
    outputName: `${base} Rune`,
    outputCount: 1
  },
  {
    id: `rune:normal-${base.toLowerCase()}`,
    category: 'rune' as const,
    inputName: `${base} Rune`,
    inputCount: 3,
    outputName: `Greater ${base} Rune`,
    outputCount: 1
  }
])

/**
 * PoE2 1.0.0 液化情感 10 阶重铸台 3:1 链（对照 1.0.0 baseitemtypes.datc64 DistilledEmotion1..10）。
 * 同步生成常规链与远古（Time-Lost）链；仅当上下阶均在 poe2scout 行情中有报价时展示。
 */
const LIQUID_EMOTION_LADDER = [
  'Diluted Liquid Ire',
  'Diluted Liquid Guilt',
  'Diluted Liquid Greed',
  'Liquid Paranoia',
  'Liquid Envy',
  'Liquid Disgust',
  'Liquid Despair',
  'Concentrated Liquid Fear',
  'Concentrated Liquid Suffering',
  'Concentrated Liquid Isolation'
] as const

function buildEmotionLadderRecipes(prefix: string, idPrefix: string): ArbitrageRecipe[] {
  const list: ArbitrageRecipe[] = []
  for (let i = 0; i < LIQUID_EMOTION_LADDER.length - 1; i++) {
    const inputName = `${prefix}${LIQUID_EMOTION_LADDER[i]}`
    const outputName = `${prefix}${LIQUID_EMOTION_LADDER[i + 1]}`
    list.push({
      id: `emotion:${idPrefix}${i + 1}-to-${i + 2}`,
      category: 'emotion',
      inputName,
      inputCount: 3,
      outputName,
      outputCount: 1
    })
  }
  return list
}

const EMOTION_RECIPES: ArbitrageRecipe[] = [
  ...buildEmotionLadderRecipes('', ''),
  ...buildEmotionLadderRecipes('Ancient ', 'ancient-')
]

/** PoE2 1.0.0 全部内置确定性套利配方。 */
export const ARBITRAGE_RECIPES: readonly ArbitrageRecipe[] = [
  ...COMBINE_RECIPES,
  ...RUNE_RECIPES,
  ...EMOTION_RECIPES
]

function normName(name: string): string {
  return name.trim().toLowerCase()
}

/** 按英文原名建立索引；同名多条目时优先保留 24h 成交量更高者。 */
function indexEntries(entries: readonly PriceEntry[]): Map<string, PriceEntry> {
  const map = new Map<string, PriceEntry>()
  for (const e of entries) {
    if (!e || typeof e.currentPrice !== 'number' || !Number.isFinite(e.currentPrice) || e.currentPrice <= 0) {
      continue
    }
    const key = normName(e.name)
    const prev = map.get(key)
    if (!prev) {
      map.set(key, e)
    } else {
      const prevQty = prev.quantity ?? -1
      const curQty = e.quantity ?? -1
      if (curQty > prevQty) map.set(key, e)
    }
  }
  return map
}

function minNullable(a: number | null, b: number | null): number | null {
  if (a == null && b == null) return null
  if (a == null) return b
  if (b == null) return a
  return Math.min(a, b)
}

/**
 * 基于当前通货行情快照计算所有有双边报价的确定性套利机会，
 * 按单次净利润降序排列（利润相同时按收益率降序）。
 */
export function computeArbitrage(
  entries: readonly PriceEntry[],
  recipes: readonly ArbitrageRecipe[] = ARBITRAGE_RECIPES
): ArbitrageOpportunity[] {
  const byName = indexEntries(entries)
  const out: ArbitrageOpportunity[] = []
  for (const recipe of recipes) {
    const input = byName.get(normName(recipe.inputName))
    const output = byName.get(normName(recipe.outputName))
    if (!input || !output) continue
    const inputCost = input.currentPrice * recipe.inputCount
    const outputValue = output.currentPrice * recipe.outputCount
    if (inputCost <= 0) continue
    const profitEx = outputValue - inputCost
    const roiPct = (profitEx / inputCost) * 100
    out.push({
      recipe,
      input,
      output,
      inputCost,
      outputValue,
      profitEx,
      roiPct,
      minVolume: minNullable(input.quantity, output.quantity)
    })
  }
  return out.sort((a, b) => b.profitEx - a.profitEx || b.roiPct - a.roiPct)
}

/**
 * 计算 7 日涨跌幅异动榜（自动过滤微价与低成交量噪点并按名称去重）。
 */
export function computeMovers(
  entries: readonly PriceEntry[],
  opts: MoversOptions = {}
): { gainers: MoverEntry[]; losers: MoverEntry[] } {
  const minPriceEx = opts.minPriceEx ?? 1
  const minVolume = opts.minVolume ?? 5
  const minChangePct = opts.minChangePct ?? 1
  const limit = opts.limit ?? 25

  const byName = indexEntries(entries)
  const gainers: MoverEntry[] = []
  const losers: MoverEntry[] = []

  for (const entry of byName.values()) {
    if (entry.currentPrice < minPriceEx) continue
    if (entry.quantity != null && entry.quantity < minVolume) continue
    const changePct = trendPct(entry.history)
    if (changePct == null || !Number.isFinite(changePct)) continue
    const valid = entry.history.filter((p) => typeof p === 'number' && p > 0)
    if (valid.length < 2) continue
    const item: MoverEntry = {
      entry,
      changePct,
      startPrice: valid[0],
      endPrice: valid[valid.length - 1]
    }
    if (changePct >= minChangePct) gainers.push(item)
    else if (changePct <= -minChangePct) losers.push(item)
  }

  gainers.sort((a, b) => b.changePct - a.changePct || b.entry.currentPrice - a.entry.currentPrice)
  losers.sort((a, b) => a.changePct - b.changePct || b.entry.currentPrice - a.entry.currentPrice)

  return {
    gainers: gainers.slice(0, limit),
    losers: losers.slice(0, limit)
  }
}
