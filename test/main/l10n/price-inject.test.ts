/**
 * 物价格式化 + 后缀映射单测。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import type { PricesCache } from '../../../src/shared/prices'
import {
  formatPrice,
  buildPriceSuffixMap,
  divinePriceOf,
  currencyEntries
} from '../../../src/main/l10n/price-inject'

describe('formatPrice', () => {
  const divine = 100 // 1 Divine = 100 Exalted

  it('≥1 Divine：<10 保留 1 位小数', () => {
    expect(formatPrice(650, divine)).toBe('[6.5D]') // 650/100 = 6.5
  })
  it('≥10 Divine：取整', () => {
    expect(formatPrice(635600, divine)).toBe('[6356D]') // doc 示例
  })
  it('<1 Divine：崇高石取整 E', () => {
    expect(formatPrice(50, divine)).toBe('[50E]')
  })
  it('恰好 1 Divine → D', () => {
    expect(formatPrice(100, divine)).toBe('[1.0D]')
  })
  it('无效价格返回空', () => {
    expect(formatPrice(0, divine)).toBe('')
    expect(formatPrice(50, 0)).toBe('')
  })
})

function fakeCache(): PricesCache {
  return {
    version: 1,
    league: 'Standard',
    syncedAt: new Date().toISOString(),
    meta: {
      leagues: [{ value: 'Standard', isCurrent: true, divinePrice: 100 }],
      currency: [
        { apiId: 'currency', label: '通货', kind: 'currency' },
        { apiId: 'fragments', label: '碎片', kind: 'currency' }
      ],
      unique: []
    },
    data: {
      'currency|currency': [
        entry('Divine Orb', 100),
        entry('Chaos Orb', 30),
        entry('Mirror of Kalandra', 635600)
      ],
      'currency|fragments': [entry('Some Fragment', 5)]
    }
  }
}
function entry(name: string, price: number) {
  return {
    id: name,
    name,
    iconUrl: '',
    category: 'currency',
    currentPrice: price,
    quantity: null,
    history: []
  }
}

describe('divinePriceOf', () => {
  it('取当前联盟 divinePrice', () => {
    expect(divinePriceOf(fakeCache())).toBe(100)
  })
})

describe('currencyEntries', () => {
  it('合并所有 currency 分类条目', () => {
    const names = currencyEntries(fakeCache())
      .map((e) => e.name)
      .sort()
    expect(names).toContain('Some Fragment')
    expect(names).toContain('Divine Orb')
    expect(names.length).toBe(4)
  })
})

describe('buildPriceSuffixMap', () => {
  it('英文名 → 价格后缀', () => {
    const m = buildPriceSuffixMap(fakeCache())
    expect(m.get('Mirror of Kalandra')).toBe('[6356D]')
    expect(m.get('Divine Orb')).toBe('[1.0D]')
    expect(m.get('Chaos Orb')).toBe('[30E]') // 30/100 <1 → E
    expect(m.get('Some Fragment')).toBe('[5E]')
  })
})
