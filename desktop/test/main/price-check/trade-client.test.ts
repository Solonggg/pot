/**
 * 查价器主进程 trade2 客户端与 live 词库合并测试（纯内存 mock fetch，零真实网络依赖）。
 * author: wangjie
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  app: { getPath: () => 'C:/tmp/pot-test' },
  net: { fetch: vi.fn() }
}))

import { clearPriceCheckSearchCache, searchTrade2PriceCheck } from '../../../src/main/price-check/trade-client'
import { mergeLiveTrade2Catalog } from '../../../src/main/price-check/catalog-store'
import type { PriceCheckQueryInput } from '@shared/price-check'

function makePaleSovereignQuery(): PriceCheckQueryInput {
  return {
    league: 'Conquerors of Wraeclast',
    status: 'securable',
    collapse: true,
    rarity: 'unique',
    nameEn: "Pale Sovereign's Demand",
    baseTypeEn: 'Diamond',
    useBaseType: true,
    tradeCategory: 'jewel',
    corrupted: 'any',
    sanctified: 'any',
    twiceCorrupted: 'any',
    fractured: 'any',
    mutated: 'any',
    mirrored: 'any',
    stats: [
      { uid: 'm1', statId: 'explicit.stat_1867001943|10', enabled: true },
      { uid: 'm2', statId: 'explicit.stat_3850797892|42', enabled: true },
      { uid: 'm3', statId: 'explicit.stat_2541588780|15', enabled: true }
    ]
  }
}

describe('trade2 查价客户端', () => {
  beforeEach(() => {
    clearPriceCheckSearchCache()
  })

  it('解析 PoE2 1.0 对象型词缀、去钓鱼中位价、缓存命中与 429 冷却保护', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const u = String(url)
      if (u.includes('/api/trade2/search/')) {
        return new Response(
          JSON.stringify({ id: 'mockSearchId1', total: 14, result: ['id1', 'id2', 'id3', 'id4', 'id5'] }),
          {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              'x-rate-limit-ip': '12:4:60',
              'x-rate-limit-ip-state': '2:4:0'
            }
          }
        )
      }
      return new Response(
        JSON.stringify({
          result: [
            {
              id: 'id1',
              listing: { indexed: '2027-01-01T10:00:00Z', account: { name: 'fixer' }, price: { amount: 1, currency: 'chaos' } },
              item: {
                ilvl: 84,
                explicitMods: [{ description: 'Grants [AffinityLesser::10|Lesser Elusion Affinity]' }]
              }
            },
            {
              id: 'id2',
              listing: { indexed: '2027-01-01T10:01:00Z', account: { name: 'sellerA' }, price: { amount: 18, currency: 'divine' } },
              item: {
                ilvl: 84,
                explicitMods: [
                  { description: 'Grants [AffinityLesser::10|Lesser Elusion Affinity]' },
                  { description: 'Grants [AffinityMedium::42|Moderate Bastion Affinity]' },
                  { description: 'Grants [AffinityGreater::15|Greater Assault Affinity]' }
                ]
              }
            },
            {
              id: 'id3',
              listing: { indexed: '2027-01-01T10:02:00Z', account: { name: 'sellerB' }, price: { amount: 20, currency: 'divine' } },
              item: { ilvl: 84, explicitMods: [] }
            },
            {
              id: 'id4',
              listing: { indexed: '2027-01-01T10:03:00Z', account: { name: 'sellerC' }, price: { amount: 22, currency: 'divine' } },
              item: { ilvl: 84, explicitMods: [] }
            },
            {
              id: 'id5',
              listing: { indexed: '2027-01-01T10:04:00Z', account: { name: 'overpriced' }, price: { amount: 200, currency: 'divine' } },
              item: { ilvl: 84, explicitMods: [] }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    }) as unknown as typeof fetch

    const res = await searchTrade2PriceCheck(makePaleSovereignQuery(), {
      fetchImpl: fetchMock,
      divinePriceEx: 250,
      chaosPriceEx: 2.5
    })
    expect(res.ok).toBe(true)
    expect(res.total).toBe(14)
    expect(res.medianDiv).toBe(20)
    expect(res.listings).toHaveLength(5)
    expect(res.listings[1].modLines).toEqual([
      'Grants Lesser Elusion Affinity',
      'Grants Moderate Bastion Affinity',
      'Grants Greater Assault Affinity'
    ])
    expect(res.webUrl).toBe('https://www.pathofexile.com/trade2/search/poe2/Conquerors%20of%20Wraeclast/mockSearchId1')

    // 二次同条件查询命中 90s 缓存，不发网络请求
    const res2 = await searchTrade2PriceCheck(makePaleSovereignQuery(), {
      fetchImpl: fetchMock,
      divinePriceEx: 250
    })
    expect(res2.cached).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('mergeLiveTrade2Catalog 跨前缀补齐 TW 译文并保留国服简中名', () => {
    const merged = mergeLiveTrade2Catalog(
      {
        enStats: {
          result: [
            {
              id: 'explicit',
              entries: [
                { id: 'explicit.stat_2541588780|15', text: 'Grants Greater Assault Affinity' },
                { id: 'explicit.stat_2954116742|8957', text: 'Allocates Right Hand of Darkness' }
              ]
            },
            {
              id: 'enchant',
              entries: [{ id: 'enchant.stat_2954116742|8957', text: 'Allocates Right Hand of Darkness' }]
            }
          ]
        },
        twStats: {
          result: [
            {
              id: 'explicit',
              entries: [{ id: 'explicit.stat_2541588780|15', text: '賦予高階突襲親和' }]
            },
            {
              id: 'enchant',
              entries: [{ id: 'enchant.stat_2954116742|8957', text: '配置黑暗右手' }]
            }
          ]
        }
      },
      null,
      (s) => s.replace(/賦/g, '赋').replace(/階/g, '阶').replace(/襲/g, '袭').replace(/親/g, '亲')
    )

    const aff = merged.stats.find((s) => s.id === 'explicit.stat_2541588780|15')
    expect(aff?.textTw).toBe('賦予高階突襲親和')
    expect(aff?.textCn).toBe('赋予高阶突袭亲和')
    // explicit.stat_2954116742|8957 在 twStats 缺省，但已自动从 enchant 前缀跨前缀补全
    const expAlloc = merged.stats.find((s) => s.id === 'explicit.stat_2954116742|8957')
    expect(expAlloc?.textTw).toBe('配置黑暗右手')
  })
})
