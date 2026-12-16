/**
 * 通货套利与 7 日异动雷达纯计算测试：覆盖碎片直合、符文/液化情感 3 合 1、负收益/正收益排序、
 * 同名多条目流动性优先、以及 7 日涨跌幅异动噪点过滤。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import {
  ARBITRAGE_RECIPES,
  computeArbitrage,
  computeMovers
} from '@shared/prices-arbitrage'
import type { PriceEntry } from '@shared/prices'

function makeEntry(
  name: string,
  currentPrice: number,
  opts: { quantity?: number | null; history?: number[]; category?: string; id?: string } = {}
): PriceEntry {
  return {
    id: opts.id ?? name.toLowerCase().replace(/\s+/g, '-'),
    name,
    iconUrl: '',
    category: opts.category ?? 'currency',
    currentPrice,
    quantity: opts.quantity === undefined ? 50 : opts.quantity,
    history: opts.history ?? [currentPrice, currentPrice]
  }
}

describe('prices-arbitrage · 内置配方库', () => {
  it('涵盖碎片直合、16×2 符文 3合1、常规/远古液化情感 3合1 且 ID 唯一', () => {
    const ids = new Set(ARBITRAGE_RECIPES.map((r) => r.id))
    expect(ids.size).toBe(ARBITRAGE_RECIPES.length)
    expect(ARBITRAGE_RECIPES.filter((r) => r.category === 'combine').length).toBe(7)
    expect(ARBITRAGE_RECIPES.filter((r) => r.category === 'rune').length).toBe(32)
    expect(ARBITRAGE_RECIPES.filter((r) => r.category === 'emotion').length).toBe(18)
  })

  it('液化情感 3合1 顺序严格对齐 1.0.0 baseitemtypes（Despair → Fear → Suffering → Isolation）', () => {
    const fear = ARBITRAGE_RECIPES.find((r) => r.outputName === 'Concentrated Liquid Fear')
    const suffering = ARBITRAGE_RECIPES.find((r) => r.outputName === 'Concentrated Liquid Suffering')
    const isolation = ARBITRAGE_RECIPES.find((r) => r.outputName === 'Concentrated Liquid Isolation')
    expect(fear?.inputName).toBe('Liquid Despair')
    expect(suffering?.inputName).toBe('Concentrated Liquid Fear')
    expect(isolation?.inputName).toBe('Concentrated Liquid Suffering')
  })
})

describe('computeArbitrage · 套利计算与排序', () => {
  it('正确计算单次成本、成品价、净利润、ROI 与最小流动性，按利润降序排', () => {
    const entries: PriceEntry[] = [
      // 正收益：300 × 0.5 = 150 ex → 180 ex（净赚 +30 ex, +20%）
      makeEntry('Simulacrum Splinter', 0.5, { quantity: 1200 }),
      makeEntry('Simulacrum', 180, { quantity: 18 }),
      // 更高正收益：3 × 20 = 60 ex → 110 ex（净赚 +50 ex, +83.3%）
      makeEntry('Liquid Despair', 20, { quantity: 40 }),
      makeEntry('Concentrated Liquid Fear', 110, { quantity: 12 }),
      // 负收益：10 × 2 = 20 ex → 15 ex（净亏 -5 ex, -25%）
      makeEntry('Chance Shard', 2, { quantity: 90 }),
      makeEntry('Orb of Chance', 15, { quantity: 200 }),
      // 缺成品报价（应跳过）
      makeEntry('Regal Shard', 0.2)
    ]

    const list = computeArbitrage(entries)
    expect(list.map((x) => x.recipe.id)).toEqual([
      'emotion:7-to-8',
      'combine:simulacrum',
      'combine:chance-shard'
    ])

    expect(list[0].inputCost).toBeCloseTo(60)
    expect(list[0].outputValue).toBeCloseTo(110)
    expect(list[0].profitEx).toBeCloseTo(50)
    expect(list[0].roiPct).toBeCloseTo((50 / 60) * 100)
    expect(list[0].minVolume).toBe(12)

    expect(list[1].inputCost).toBeCloseTo(150)
    expect(list[1].profitEx).toBeCloseTo(30)
    expect(list[1].minVolume).toBe(18)

    expect(list[2].profitEx).toBeCloseTo(-5)
    expect(list[2].roiPct).toBeCloseTo(-25)
  })

  it('忽略 0 价或非法价格；同名多条目优先取成交量更高者', () => {
    const entries: PriceEntry[] = [
      makeEntry('Lesser Iron Rune', 1, { id: 'low-vol', quantity: 2 }),
      makeEntry('Lesser Iron Rune', 2, { id: 'high-vol', quantity: 300 }),
      makeEntry('Iron Rune', 10, { quantity: 50 }),
      makeEntry('Greater Iron Rune', 0)
    ]
    const list = computeArbitrage(entries)
    expect(list).toHaveLength(1)
    expect(list[0].input.id).toBe('high-vol')
    expect(list[0].inputCost).toBe(6)
    expect(list[0].profitEx).toBe(4)
  })
})

describe('computeMovers · 7 日异动榜', () => {
  it('按 7 日涨跌幅分拆涨幅榜与跌幅榜，并过滤微价、低成交量与无波动条目', () => {
    const entries: PriceEntry[] = [
      makeEntry('Divine Orb', 1000, { quantity: 500, history: [800, 900, 1000] }), // +25%
      makeEntry('Mirror of Kalandra', 50000, { quantity: 10, history: [40000, 52000] }), // +30%
      makeEntry('Orb of Alchemy', 2, { quantity: 200, history: [4, 2] }), // -50%
      makeEntry('Chaos Orb', 5, { quantity: 300, history: [6, 5.4] }), // -10%
      // 应被过滤：低于 1 ex
      makeEntry('Dust Orb', 0.2, { quantity: 100, history: [0.1, 0.2] }),
      // 应被过滤：成交量过低 (<5)
      makeEntry('Illiquid Relic', 50, { quantity: 2, history: [10, 50] }),
      // 应被过滤：涨跌不足 1%
      makeEntry('Flat Orb', 10, { quantity: 100, history: [10, 10.05] })
    ]

    const { gainers, losers } = computeMovers(entries)
    expect(gainers.map((g) => g.entry.name)).toEqual(['Mirror of Kalandra', 'Divine Orb'])
    expect(gainers[0].changePct).toBeCloseTo(30)
    expect(losers.map((l) => l.entry.name)).toEqual(['Orb of Alchemy', 'Chaos Orb'])
    expect(losers[0].changePct).toBeCloseTo(-50)
  })
})
