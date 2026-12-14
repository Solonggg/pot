import { describe, it, expect } from 'vitest'
import { mapCurrency, mapUnique } from '@main/prices/client'
import { formatPrice, normalizePriceLeagues, trendPct } from '@shared/prices'

describe('poe2scout 行情映射', () => {
  it('通货：PriceLogs 新→旧反转为旧→新，CurrentPrice 优先', () => {
    const e = mapCurrency({
      ApiId: 'mirror',
      Text: 'Mirror of Kalandra',
      IconUrl: 'http://x/m.png',
      CategoryApiId: 'currency',
      CurrentPrice: 1299758,
      CurrentQuantity: 36,
      PriceLogs: [{ Price: 1261500 }, { Price: 1026783 }, null, { Price: 584270 }]
    })
    expect(e.id).toBe('mirror')
    expect(e.currentPrice).toBe(1299758)
    expect(e.quantity).toBe(36)
    // 反转 + 过滤 null
    expect(e.history).toEqual([584270, 1026783, 1261500])
  })

  it('通货：无 CurrentPrice 时回退到最新历史价', () => {
    const e = mapCurrency({
      ApiId: 'exalted',
      Text: 'Exalted Orb',
      IconUrl: 'http://x/e.png',
      CategoryApiId: 'currency',
      PriceLogs: [{ Price: 1.0 }, { Price: 0.9 }]
    })
    expect(e.currentPrice).toBe(1.0)
  })

  it('暗金：取 Name、base_type、UniqueItemId 转字符串', () => {
    const e = mapUnique({
      UniqueItemId: 1865,
      Text: 'Mageblood Utility Belt',
      Name: 'Mageblood',
      IconUrl: 'http://x/mb.png',
      CategoryApiId: 'accessory',
      CurrentPrice: 200056,
      ItemMetadata: { base_type: 'Utility Belt' },
      PriceLogs: [{ Price: 200056 }, { Price: 115345 }]
    })
    expect(e.id).toBe('1865')
    expect(e.name).toBe('Mageblood')
    expect(e.baseType).toBe('Utility Belt')
    expect(e.currentPrice).toBe(200056)
  })
})

describe('价格展示', () => {
  it('达到神圣石价折算为 div，否则用 ex', () => {
    expect(formatPrice(1299758, 314)).toMatch(/div$/)
    expect(formatPrice(50, 314)).toBe('50.0 ex')
    expect(formatPrice(0.5, 314)).toBe('0.50 ex')
  })

  it('divinePrice 为 0 时不折算', () => {
    expect(formatPrice(500, 0)).toMatch(/ex$/)
  })
})

describe('7 天趋势', () => {
  it('首尾涨跌百分比', () => {
    expect(trendPct([100, 120, 150])).toBeCloseTo(50)
    expect(trendPct([200, 100])).toBeCloseTo(-50)
  })
  it('样本不足或过滤后不足两点时返回 null', () => {
    expect(trendPct([100])).toBeNull()
    expect(trendPct([])).toBeNull()
    expect(trendPct([0, 0, 50])).toBeNull() // 仅 50 一个有效值
  })
  it('过滤非正数后计算有效区间', () => {
    expect(trendPct([0, 100, 150])).toBeCloseTo(50)
  })
})

describe('联盟过滤与排序（normalizePriceLeagues）', () => {
  it('剔除全部已结束旧赛季，按「当前 SC → 当前 HC → Standard → Hardcore」倒序排列', () => {
    const raw = [
      { value: 'Runes of Aldur', isCurrent: false, divinePrice: 414 },
      { value: 'HC Runes of Aldur', isCurrent: false, divinePrice: 312 },
      { value: 'Forbidden Rites', isCurrent: false, divinePrice: 487 },
      { value: 'Hardcore', isCurrent: false, divinePrice: 80 },
      { value: 'HC Conquerors of Wraeclast', isCurrent: true, divinePrice: 120 },
      { value: 'Dawn of the Hunt', isCurrent: false, divinePrice: 1828 },
      { value: 'Standard', isCurrent: false, divinePrice: 157 },
      { value: 'Conquerors of Wraeclast', isCurrent: true, divinePrice: 260 },
      { value: 'Fate of the Vaal', isCurrent: false, divinePrice: 187 }
    ]
    expect(normalizePriceLeagues(raw).map((l) => l.value)).toEqual([
      'Conquerors of Wraeclast',
      'HC Conquerors of Wraeclast',
      'Standard',
      'Hardcore'
    ])
  })

  it('无当前联盟且无永久联盟时兜底保留原列表，避免列表变空', () => {
    const raw = [
      { value: 'Alpha', isCurrent: false, divinePrice: 1 },
      { value: 'Beta', isCurrent: false, divinePrice: 2 }
    ]
    expect(normalizePriceLeagues(raw).map((l) => l.value)).toEqual(['Alpha', 'Beta'])
  })
})
