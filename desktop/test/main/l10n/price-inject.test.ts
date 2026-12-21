/**
 * 物价格式化 + 后缀映射单测。
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import type { PricesCache } from '../../../src/shared/prices'
import {
  formatPrice,
  buildPriceSuffixMap,
  buildUniquePriceSuffixMap,
  divinePriceOf,
  currencyEntries,
  uniqueEntries
} from '../../../src/main/l10n/price-inject'

describe('formatPrice', () => {
  const divine = 100 // 1 Divine = 100 Exalted

  it('≥1 Divine：<10 保留 1 位小数', () => {
    expect(formatPrice(650, divine)).toBe('6.5D') // 650/100 = 6.5
  })
  it('≥10 Divine：取整', () => {
    expect(formatPrice(635600, divine)).toBe('6356D') // doc 示例
  })
  it('<1 Divine：崇高石取整 E', () => {
    expect(formatPrice(50, divine)).toBe('50E')
  })
  it('恰好 1 Divine → D', () => {
    expect(formatPrice(100, divine)).toBe('1.0D')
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
      unique: [
        { apiId: 'accessory', label: '饰品', kind: 'unique' },
        { apiId: 'jewel', label: '珠宝', kind: 'unique' }
      ]
    },
    data: {
      'currency|currency': [
        entry('Divine Orb', 100),
        entry('Chaos Orb', 30),
        entry('Mirror of Kalandra', 635600)
      ],
      'currency|fragments': [entry('Some Fragment', 5)],
      'unique|accessory': [entry('Headhunter', 45000)],
      // 同名多变体（Grand Spectrum）取最高价
      'unique|jewel': [entry('Grand Spectrum', 200), entry('Grand Spectrum', 900)]
    }
  }
}
function entry(name: string, price: number, baseType?: string) {
  return {
    id: name,
    name,
    baseType,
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
  it('英文名 → 价格后缀（含新赛季 conquerors 补充分类与未在 meta 注册的通货桶）', () => {
    const cache = fakeCache()
    cache.meta.currency.push({ apiId: 'conquerors', label: 'Conquerors', kind: 'currency' })
    cache.data['currency|conquerors'] = [
      entry('Eternal Gold', 420),
      entry('Bloodvial of Komaki', 78),
      entry('Sanguar Oil', 33)
    ]
    // 兜底：即使 data 里出现 meta 未列出的 currency|* 键也能收录进物价补丁
    cache.data['currency|extra_season'] = [entry("Silas' Hunger", 12500)]
    const m = buildPriceSuffixMap(cache)
    expect(m.get('Mirror of Kalandra')).toBe('6356D')
    expect(m.get('Divine Orb')).toBe('1.0D')
    expect(m.get('Chaos Orb')).toBe('30E') // 30/100 <1 → E
    expect(m.get('Some Fragment')).toBe('5E')
    expect(m.get('Eternal Gold')).toBe('4.2D')
    expect(m.get('Bloodvial of Komaki')).toBe('78E')
    expect(m.get('Sanguar Oil')).toBe('33E')
    expect(m.get("Silas' Hunger")).toBe('125D')
    expect(m.get('Headhunter')).toBeUndefined() // 暗金不进通货映射
  })
})

describe('uniqueEntries / buildUniquePriceSuffixMap', () => {
  it('合并 unique 分类，同名取最高价', () => {
    const names = uniqueEntries(fakeCache()).map((e) => e.name).sort()
    expect(names).toEqual(['Grand Spectrum', 'Headhunter'])
  })
  it('暗金英文名 → 价格后缀（同名同时含 Runemastered/Runeforged 变体时优先常规底材，避免普通暗金被误标高价）', () => {
    const cache = fakeCache()
    cache.data['unique|accessory'].push(
      entry('Waistgate', 100, 'Runemastered Heavy Belt'),
      entry('Waistgate', 1, 'Heavy Belt'),
      entry("Brutus' Lead Sprinkler", 300, 'Runeforged Morning Star'),
      entry("Brutus' Lead Sprinkler", 93, 'Morning Star')
    )
    const m = buildUniquePriceSuffixMap(cache)
    expect(m.get('Headhunter')).toBe('450D')
    expect(m.get('Grand Spectrum')).toBe('9.0D') // 900/100，多变体取最高
    expect(m.get('Waistgate')).toBe('1E') // 优先常规底材 Heavy Belt，不被 Runemastered 1.0D 污染
    expect(m.get("Brutus' Lead Sprinkler")).toBe('93E') // 优先常规底材 Morning Star
    expect(m.get('Chaos Orb')).toBeUndefined() // 通货不进暗金映射
  })
})
