// @vitest-environment jsdom
/**
 * 物品库视图（ItemsView）全交互测试：十大组切换、子分类芯片计数、跨组三语/拼音搜索、悬停基础/传奇 tooltip。
 * author: wangjie
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { initRenderer } from '../../helpers/game-data'
import { ItemsView } from '@/views/ItemsView'
import { invalidateGameDataCache } from '@/lib/gamedataCache'
import { useAppStore } from '@/store'
import type { ItemDetails, UniqueEntries } from '@shared/gamefiles'

const MOCK_ITEMS: ItemDetails = {
  Crude_Bow: {
    cls: 'Bows',
    grp: 'weapon',
    icon: 'item-icons/bow.webp',
    en: { name: 'Crude Bow', lines: [{ k: 'req', s: [{ t: 'Requires: Level 1' }] }] },
    cn: { name: '粗制弓', lines: [{ k: 'req', s: [{ t: '需求: 等级 1' }] }] },
    tw: { name: '粗製弓', lines: [{ k: 'req', s: [{ t: '需求: 等級 1' }] }] }
  },
  Gemini_Bow: {
    cls: 'Bows',
    grp: 'weapon',
    icon: 'item-icons/bow2.webp',
    en: { name: 'Gemini Bow', lines: [{ k: 'req', s: [{ t: 'Requires: Level 78' }] }] },
    cn: { name: '双弦弓', lines: [{ k: 'req', s: [{ t: '需求: 等级 78' }] }] },
    tw: { name: '雙弦弓', lines: [{ k: 'req', s: [{ t: '需求: 等級 78' }] }] }
  },
  Divine_Orb: {
    cls: 'Stackable_Currency',
    grp: 'currency',
    icon: 'item-icons/divine.webp',
    en: { name: 'Divine Orb', lines: [{ k: 'desc', s: [{ t: 'Randomises the numeric values' }] }] },
    cn: { name: '神圣石', lines: [{ k: 'desc', s: [{ t: '随机重置数值' }] }] },
    tw: { name: '神聖石', lines: [{ k: 'desc', s: [{ t: '隨機重置數值' }] }] }
  },
  Dnt_Test: {
    cls: 'Bows',
    grp: 'weapon',
    en: { name: '[DNT] Internal Bow', lines: [] }
  }
}

const MOCK_UNIQUES: UniqueEntries = [
  {
    nameEn: 'Headhunter',
    nameCn: '猎首',
    nameTw: '獵首',
    grp: 'other',
    base: 'Heavy Belt',
    baseCn: '重革腰带',
    baseTw: '重革腰帶',
    icon: 'unique-icons/hh.webp',
    en: { lines: [{ k: 'explicit', s: [{ t: 'Steal modifiers from Rare monsters' }] }] },
    cn: { lines: [{ k: 'explicit', s: [{ t: '偷取稀有怪物词缀' }] }] }
  }
]

beforeAll(async () => {
  await initRenderer()
})

beforeEach(() => {
  invalidateGameDataCache()
  Object.defineProperty(window, 'pot', {
    configurable: true,
    value: {
      gamefiles: {
        itemDetails: vi.fn(async () => MOCK_ITEMS),
        uniqueDetails: vi.fn(async () => MOCK_UNIQUES)
      }
    }
  })
  useAppStore.setState({ lang: 'cn' })
})

afterEach(() => {
  vi.useRealTimers()
  cleanup()
})

describe('ItemsView', () => {
  it('默认进入武器大组、剔除 [DNT] 条目，支持切到通货与传奇大组以及子分类筛选', async () => {
    render(<ItemsView />)
    await waitFor(() => expect(screen.getByText('粗制弓')).toBeTruthy())
    expect(screen.getByText('双弦弓')).toBeTruthy()
    expect(screen.queryByText('[DNT] Internal Bow')).toBeNull()

    // 切到通货大组
    fireEvent.click(screen.getByRole('tab', { name: '通货' }))
    expect(screen.getByText('神圣石')).toBeTruthy()
    expect(screen.queryByText('粗制弓')).toBeNull()

    // 切到传奇大组并点击子分类芯片
    fireEvent.click(screen.getByRole('tab', { name: '传奇' }))
    expect(screen.getByText('猎首')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /传奇其他/ }))
    expect(screen.getByText('猎首')).toBeTruthy()
  })

  it('跨大组全局搜索命中通货与传奇，点击大组页签自动清空搜索回到分类浏览', async () => {
    render(<ItemsView />)
    await waitFor(() => expect(screen.getByText('粗制弓')).toBeTruthy())

    const search = screen.getByRole('searchbox')
    fireEvent.change(search, { target: { value: 'Headhunter' } })
    expect(screen.getByText('猎首')).toBeTruthy()
    expect(screen.queryByText('粗制弓')).toBeNull()

    // 拼音 / 简繁搜索神圣石
    fireEvent.change(search, { target: { value: '神聖石' } })
    expect(screen.getByText('神圣石')).toBeTruthy()

    // 点击武器大组自动清搜索
    fireEvent.click(screen.getByRole('tab', { name: '武器' }))
    expect((search as HTMLInputElement).value).toBe('')
    expect(screen.getByText('粗制弓')).toBeTruthy()
  })

  it('悬停基础物品与传奇物品分别弹出对应 tooltip，滚离隐藏', async () => {
    vi.useFakeTimers()
    const { container } = render(<ItemsView />)
    await act(async () => {
      await vi.runOnlyPendingTimersAsync()
    })

    const bowCell = screen.getByText('粗制弓').closest('.items-cell') as HTMLElement
    act(() => {
      fireEvent.mouseEnter(bowCell)
      vi.advanceTimersByTime(200)
    })
    expect(container.querySelector('.poe-tt')).not.toBeNull()
    act(() => {
      fireEvent.mouseLeave(bowCell)
    })
    expect(container.querySelector('.poe-tt')).toBeNull()

    fireEvent.click(screen.getByRole('tab', { name: '传奇' }))
    const uCell = screen.getByText('猎首').closest('.items-cell') as HTMLElement
    act(() => {
      fireEvent.mouseEnter(uCell)
      vi.advanceTimersByTime(200)
    })
    expect(container.querySelector('.poe-tt')).not.toBeNull()
  })
})
