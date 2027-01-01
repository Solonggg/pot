// @vitest-environment jsdom
/**
 * PriceCheckPanel 交互测试：
 *   - 3 亲和苍白王谕自动全选、自动触发首查、展示去钓鱼中位价与挂单明细；
 *   - 一键点击「仅高阶亲和」快捷预设立即窄化筛选并重新发起 trade2 查询。
 * author: wangjie
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { PriceCheckPanel } from '@/components/price-check/PriceCheckPanel'
import {
  DEFAULT_PRICE_CHECK_CONFIG,
  type PriceCheckCatalog,
  type PriceCheckQueryInput,
  type PriceCheckSearchResult
} from '@shared/price-check'

const TEST_CATALOG: PriceCheckCatalog = {
  version: 'test',
  syncedAt: '2027-01-01T00:00:00Z',
  source: 'live',
  statCount: 3,
  stats: [
    {
      id: 'explicit.stat_1867001943|10',
      domain: 'explicit',
      textEn: 'Grants Lesser Elusion Affinity',
      textTw: '賦予低階閃避親和',
      textCn: '赋予低阶闪避亲和'
    },
    {
      id: 'explicit.stat_3850797892|42',
      domain: 'explicit',
      textEn: 'Grants Moderate Bastion Affinity',
      textTw: '賦予中階堡壘親和',
      textCn: '赋予中阶堡垒亲和'
    },
    {
      id: 'explicit.stat_2541588780|15',
      domain: 'explicit',
      textEn: 'Grants Greater Assault Affinity',
      textTw: '賦予高階突襲親和',
      textCn: '赋予高阶突袭亲和'
    }
  ],
  items: [
    {
      category: 'jewel',
      typeEn: 'Diamond',
      nameEn: "Pale Sovereign's Demand",
      typeTw: '鑽石',
      typeCn: '宝钻',
      nameTw: '蒼白君主的號令',
      nameCn: '苍白王谕',
      isUnique: true
    }
  ]
}

const SAMPLE_PALE_SOVEREIGN = [
  'Item Class: Jewels',
  'Rarity: Unique',
  '蒼白君主的號令',
  '鑽石',
  '--------',
  '物品等級: 84',
  '--------',
  '賦予低階閃避親和',
  '賦予中階堡壘親和',
  '賦予高階突襲親和'
].join('\n')

let searchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  searchMock = vi.fn(async (input: PriceCheckQueryInput): Promise<PriceCheckSearchResult> => {
    const enabledCount = input.stats.filter((s) => s.enabled).length
    return {
      ok: true,
      total: enabledCount === 1 ? 1036 : 4,
      searchId: `id-${enabledCount}`,
      webUrl: `https://www.pathofexile.com/trade2/search/poe2/Conquerors%20of%20Wraeclast/id-${enabledCount}`,
      listings: [
        {
          id: 'l1',
          amount: enabledCount === 1 ? 18 : 45,
          currency: 'divine',
          priceEx: (enabledCount === 1 ? 18 : 45) * 250,
          priceDiv: enabledCount === 1 ? 18 : 45,
          account: 'ExileTrader',
          indexedAt: new Date().toISOString(),
          buyoutType: '~price',
          fee: 1200,
          ilvl: 84,
          corrupted: false,
          sanctified: false,
          mutated: false,
          modLines: ['Grants Greater Assault Affinity']
        }
      ],
      medianEx: (enabledCount === 1 ? 18 : 45) * 250,
      medianDiv: enabledCount === 1 ? 18 : 45,
      minEx: (enabledCount === 1 ? 18 : 45) * 250,
      minDiv: enabledCount === 1 ? 18 : 45,
      p25Ex: null,
      p75Ex: null,
      divinePriceEx: 250,
      cached: false,
      fetchedAt: new Date().toISOString()
    }
  })

  Object.defineProperty(window, 'pot', {
    configurable: true,
    value: {
      priceCheck: {
        search: searchMock,
        localEstimate: vi.fn(async () => ({
          kind: 'unique',
          matchedName: "Pale Sovereign's Demand",
          baseType: 'Diamond',
          priceEx: 2500,
          priceDiv: 10,
          trend7d: 5.2,
          quantity: 320,
          syncedAt: '2027-01-01T00:00:00Z',
          isVariableUnique: true
        })),
        openWeb: vi.fn(async () => ({ ok: true }))
      }
    }
  })
})

afterEach(() => {
  cleanup()
})

describe('PriceCheckPanel 查价交互', () => {
  it('苍白王谕自动全选 3 条亲和并支持点击「仅高阶亲和」一键重查', async () => {
    render(
      <PriceCheckPanel
        mode="overlay"
        lang="cn"
        league="Conquerors of Wraeclast"
        divinePriceEx={250}
        config={DEFAULT_PRICE_CHECK_CONFIG}
        catalog={TEST_CATALOG}
        rawText={SAMPLE_PALE_SOVEREIGN}
        scanSeq={1}
      />
    )

    expect(screen.getByText('苍白王谕')).toBeTruthy()
    await waitFor(() => expect(searchMock).toHaveBeenCalledTimes(1))
    const firstCall = searchMock.mock.calls[0][0] as PriceCheckQueryInput
    expect(firstCall.stats.filter((s) => s.enabled).map((s) => s.statId)).toEqual([
      'explicit.stat_1867001943|10',
      'explicit.stat_3850797892|42',
      'explicit.stat_2541588780|15'
    ])
    await waitFor(() => expect(screen.getAllByText('45 div').length).toBeGreaterThan(0))

    // 点击「仅高阶亲和」预设，立即只保留 Greater Affinity 重查
    fireEvent.click(screen.getByRole('button', { name: '仅高阶亲和' }))
    await waitFor(() => expect(searchMock).toHaveBeenCalledTimes(2))
    const secondCall = searchMock.mock.calls[1][0] as PriceCheckQueryInput
    expect(secondCall.stats.filter((s) => s.enabled).map((s) => s.statId)).toEqual(['explicit.stat_2541588780|15'])
    await waitFor(() => expect(screen.getAllByText('18 div').length).toBeGreaterThan(0))
  })
})
