/**
 * poe.ninja PoE2 Exchange 补充行情纯逻辑单测：
 * - mapNinjaOverview（Divine/Exalted 计价、单位成交量换算、sparkline→history 与 trendPct 对齐、过滤无效行）
 * - mergeNinjaSupplement（跨分类英文名全局去重、自动追加 conquerors 分类、forgemarks 兼容、降序排序）
 * - ensureSupplementCategories（冷缓存补齐征服者分类、不重复追加）
 * author: wangjie
 */
import { describe, it, expect } from 'vitest'
import {
  ensureSupplementCategories,
  mapNinjaOverview,
  mergeNinjaSupplement,
  ninjaSparklineToHistory
} from '@main/prices/ninja'
import { categoryLabel, trendPct, type PriceMeta } from '@shared/prices'

describe('poe.ninja Exchange 行情映射', () => {
  it('按 core.rates.exalted 将 Divine 计价换算为 Exalted，并还原 7 天趋势与 24h 单位成交量', () => {
    const entries = mapNinjaOverview(
      {
        core: {
          primary: 'divine',
          rates: { exalted: 300, chaos: 25 },
          items: [{ id: 'divine', name: 'Divine Orb', image: 'https://assets.poe.ninja/div.webp' }]
        },
        items: [
          { id: 'bloodvial-of-komaki', name: 'Bloodvial of Komaki', image: 'https://assets.poe.ninja/komaki.webp' },
          { id: 'eternal-gold', name: 'Eternal Gold', image: 'https://assets.poe.ninja/gold.webp' },
          { id: 'crimson-copper', name: 'Sanguar Resin', image: 'https://assets.poe.ninja/resin.webp' }
        ],
        lines: [
          {
            id: 'bloodvial-of-komaki',
            primaryValue: 0.78,
            volumePrimaryValue: 1560,
            sparkline: { totalChange: 25, data: [10, 15, 25] }
          },
          {
            id: 'eternal-gold',
            primaryValue: 4.2,
            volumePrimaryValue: 420,
            sparkline: { totalChange: -20, data: [-5, -10, -20] }
          },
          { id: 'crimson-copper', primaryValue: 0.02, volumePrimaryValue: 2 },
          // 无效/零价行跳过
          { id: 'zero-item', primaryValue: 0, volumePrimaryValue: 10 },
          { id: 'unknown-id', primaryValue: 1, volumePrimaryValue: 10 }
        ]
      },
      'conquerors'
    )

    expect(entries.map((e) => e.name)).toEqual(['Eternal Gold', 'Bloodvial of Komaki', 'Sanguar Resin'])
    expect(entries[0].id).toBe('ninja:eternal-gold')
    expect(entries[0].currentPrice).toBeCloseTo(1260)
    expect(entries[0].quantity).toBe(100)
    expect(entries[0].category).toBe('conquerors')
    expect(trendPct(entries[0].history)).toBeCloseTo(-20, 4)

    expect(entries[1].currentPrice).toBeCloseTo(234)
    expect(entries[1].quantity).toBe(2000)
    expect(trendPct(entries[1].history)).toBeCloseTo(25, 4)

    expect(entries[2].currentPrice).toBeCloseTo(6)
    expect(entries[2].history).toEqual([])
  })

  it('primary=exalted 时直接按 1:1 计价；primary=divine 缺 rates 时使用 fallbackDivinePrice', () => {
    const exPrimary = mapNinjaOverview(
      {
        core: { primary: 'exalted', rates: {} },
        items: [{ id: 'a', name: 'A' }],
        lines: [{ id: 'a', primaryValue: 12 }]
      },
      'currency'
    )
    expect(exPrimary[0]?.currentPrice).toBe(12)

    const fallback = mapNinjaOverview(
      {
        core: { primary: 'divine', rates: {} },
        items: [{ id: 'b', name: 'B' }],
        lines: [{ id: 'b', primaryValue: 2 }]
      },
      'conquerors',
      250
    )
    expect(fallback[0]?.currentPrice).toBe(500)
  })

  it('sparkline 跌幅达到 -100% 时安全返回空序列避免除零', () => {
    expect(ninjaSparklineToHistory(10, { totalChange: -100, data: [-50, -100] })).toEqual([])
  })
})

describe('mergeNinjaSupplement 全局去重与分类补齐', () => {
  const baseMeta: PriceMeta = {
    leagues: [{ value: 'Conquerors of Wraeclast', isCurrent: true, divinePrice: 300 }],
    currency: [
      { apiId: 'currency', label: 'Currency', kind: 'currency' },
      { apiId: 'incursion', label: 'Incursion', kind: 'currency' },
      { apiId: 'fragments', label: 'Fragments', kind: 'currency' }
    ],
    unique: []
  }

  it('跨分类按英文名去重（不重复加入已存在于其他分类的条目），并追加缺失的新赛季 conquerors 分类', () => {
    const data = {
      'currency|currency': [
        { id: 'div', name: 'Divine Orb', iconUrl: '', category: 'currency', currentPrice: 300, quantity: 100, history: [] }
      ],
      'currency|incursion': [
        { id: 'inf', name: 'Ancient Infuser', iconUrl: '', category: 'incursion', currentPrice: 30, quantity: 10, history: [] }
      ],
      'currency|fragments': [
        { id: 'sim', name: 'Simulacrum', iconUrl: '', category: 'fragments', currentPrice: 20, quantity: 50, history: [] }
      ]
    }

    const res = mergeNinjaSupplement(baseMeta, data, [
      {
        categoryApiId: 'currency',
        entries: [
          // 已在 currency
          { id: 'ninja:div', name: 'Divine Orb', iconUrl: '', category: 'currency', currentPrice: 295, quantity: 90, history: [] },
          // 已在 incursion（跨分类不应重复进入 currency）
          { id: 'ninja:inf', name: 'Ancient Infuser', iconUrl: '', category: 'currency', currentPrice: 29, quantity: 9, history: [] }
        ]
      },
      {
        categoryApiId: 'fragments',
        entries: [
          { id: 'ninja:rav', name: "Raven's Reflection", iconUrl: '', category: 'fragments', currentPrice: 1100, quantity: 30, history: [] }
        ]
      },
      {
        categoryApiId: 'conquerors',
        entries: [
          { id: 'ninja:gold', name: 'Eternal Gold', iconUrl: '', category: 'conquerors', currentPrice: 1260, quantity: 40, history: [] },
          { id: 'ninja:resin', name: 'Sanguar Resin', iconUrl: '', category: 'conquerors', currentPrice: 5.4, quantity: 200, history: [] }
        ]
      }
    ])

    expect(res.addedCount).toBe(3)
    expect(res.meta.currency.map((c) => c.apiId)).toContain('conquerors')
    expect(res.data['currency|currency'].map((e) => e.name)).toEqual(['Divine Orb'])
    expect(res.data['currency|fragments'].map((e) => e.name)).toEqual(["Raven's Reflection", 'Simulacrum'])
    expect(res.data['currency|conquerors'].map((e) => e.name)).toEqual(['Eternal Gold', 'Sanguar Resin'])
  })

  it('poe2scout 已有 forgemarks 分类时自动归并到 forgemarks，不产生重复分类', () => {
    const metaWithForge: PriceMeta = {
      ...baseMeta,
      currency: [...baseMeta.currency, { apiId: 'forgemarks', label: 'Conquerors', kind: 'currency' }]
    }
    const res = mergeNinjaSupplement(
      metaWithForge,
      { 'currency|forgemarks': [] },
      [
        {
          categoryApiId: 'conquerors',
          entries: [{ id: 'ninja:gold', name: 'Eternal Gold', iconUrl: '', category: 'conquerors', currentPrice: 1260, quantity: 40, history: [] }]
        }
      ]
    )
    expect(res.meta.currency.filter((c) => c.apiId === 'conquerors' || c.apiId === 'forgemarks')).toHaveLength(1)
    expect(res.data['currency|forgemarks'][0].category).toBe('forgemarks')
  })

  it('ensureSupplementCategories 补齐 conquerors 且三语标签正确', () => {
    const m1 = ensureSupplementCategories(baseMeta)
    expect(m1.currency.map((c) => c.apiId)).toContain('conquerors')
    expect(ensureSupplementCategories(m1).currency.filter((c) => c.apiId === 'conquerors')).toHaveLength(1)
    expect(categoryLabel('currency', 'conquerors', 'cn')).toBe('征服者')
    expect(categoryLabel('currency', 'conquerors', 'tw')).toBe('征服者')
    expect(categoryLabel('currency', 'conquerors', 'en')).toBe('Conquerors')
  })
})
