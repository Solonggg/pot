// @vitest-environment jsdom
/**
 * PriceCheckPanel 交互测试：
 *   - 真实 Ctrl+Alt+C `(...) — 無法變動的值` 3 亲和苍白王谕自动全选、自动首查、挂单词缀中文化；
 *   - 点击整行词缀即时取消/勾选并自动重查；点击「仅高阶」快捷预设立即窄化重查；
 *   - 不再展示「按账号折叠 / 依帳號折疊」按钮。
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
  '蒼白君主的號令 39D',
  '鑽石',
  '--------',
  '物品等級: 82',
  '--------',
  '{ Unique Modifier }',
  '賦予低階閃避親和(...) — 無法變動的值',
  '{ Unique Modifier }',
  '賦予中階堡壘親和(...) — 無法變動的值',
  '{ Unique Modifier }',
  '賦予高階突襲親和(...) — 無法變動的值'
].join('\n')

let searchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  searchMock = vi.fn(async (input: PriceCheckQueryInput): Promise<PriceCheckSearchResult> => {
    const enabledCount = input.stats.filter((s) => s.enabled).length
    const priceDiv = enabledCount === 3 ? 45 : enabledCount === 2 ? 28 : 18
    return {
      ok: true,
      total: enabledCount === 1 ? 1036 : enabledCount === 2 ? 18 : 4,
      searchId: `id-${enabledCount}`,
      webUrl: `https://www.pathofexile.com/trade2/search/poe2/Conquerors%20of%20Wraeclast/id-${enabledCount}`,
      listings: [
        {
          id: 'l1',
          amount: priceDiv,
          currency: 'divine',
          priceEx: priceDiv * 250,
          priceDiv,
          account: 'ExileTrader',
          indexedAt: new Date().toISOString(),
          buyoutType: '~price',
          fee: 1200,
          ilvl: 82,
          corrupted: false,
          sanctified: false,
          mutated: false,
          modLines: ['Grants Greater Assault Affinity']
        }
      ],
      medianEx: priceDiv * 250,
      medianDiv: priceDiv,
      minEx: priceDiv * 250,
      minDiv: priceDiv,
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
          priceEx: 9750,
          priceDiv: 39,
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

describe('PriceCheckPanel 简化版查价交互', () => {
  it('解析 Ctrl+Alt+C 不可缩放亲和、整行点击即时重查、预设切换、挂单中文化且无账号折叠', async () => {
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
    // 确认无「按账号折叠」按钮
    expect(screen.queryByRole('button', { name: /折叠|折疊|Collapse/i })).toBeNull()

    await waitFor(() => expect(searchMock).toHaveBeenCalledTimes(1))
    const firstCall = searchMock.mock.calls[0][0] as PriceCheckQueryInput
    expect(firstCall.stats.filter((s) => s.enabled).map((s) => s.statId)).toEqual([
      'explicit.stat_1867001943|10',
      'explicit.stat_3850797892|42',
      'explicit.stat_2541588780|15'
    ])
    await waitFor(() => expect(screen.getAllByText('45 div').length).toBeGreaterThan(0))
    // 挂单中的英文亲和已自动中文化（不应残留英文 Grants Greater Assault Affinity）
    expect(screen.queryByText(/Grants Greater Assault Affinity/)).toBeNull()
    expect(screen.getByText('· 赋予高阶突袭亲和')).toBeTruthy()
    // 本地底价轻量化内联展示
    await waitFor(() => expect(screen.getByText(/底价 39d/)).toBeTruthy())

    // 点击低阶亲和词条行，应立即取消勾选并自动触发第 2 次查询（仅剩中+高）
    fireEvent.click(screen.getByText('赋予低阶闪避亲和'))
    await waitFor(() => expect(searchMock).toHaveBeenCalledTimes(2))
    const secondCall = searchMock.mock.calls[1][0] as PriceCheckQueryInput
    expect(secondCall.stats.filter((s) => s.enabled).map((s) => s.statId)).toEqual([
      'explicit.stat_3850797892|42',
      'explicit.stat_2541588780|15'
    ])
    await waitFor(() => expect(screen.getAllByText('28 div').length).toBeGreaterThan(0))

    // 点击「仅高阶」预设，立即只保留 Greater Affinity 重查
    fireEvent.click(screen.getByRole('button', { name: '仅高阶' }))
    await waitFor(() => expect(searchMock).toHaveBeenCalledTimes(3))
    const thirdCall = searchMock.mock.calls[2][0] as PriceCheckQueryInput
    expect(thirdCall.stats.filter((s) => s.enabled).map((s) => s.statId)).toEqual(['explicit.stat_2541588780|15'])
    await waitFor(() => expect(screen.getAllByText('18 div').length).toBeGreaterThan(0))
  })
})
