// @vitest-environment jsdom
/**
 * 实时物价视图（§28）：无页内联盟下拉、随全局联盟联动、三语名与搜索、上次同步时间、手动同步。
 * 真实 game.db 注入词库（三语名走真实匹配链），window.pot.prices 桩化。
 * author: wangjie
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { PricesView } from '@/views/PricesView'
import { useAppStore } from '@/store'
import { initRenderer } from '../../helpers/game-data'
import type { PriceSnapshot } from '@shared/prices'

Element.prototype.scrollIntoView = vi.fn()

const META = {
  leagues: [
    { value: 'Runes of Aldur', isCurrent: true, divinePrice: 1000 },
    { value: 'Standard', isCurrent: false, divinePrice: 500 }
  ],
  currency: [{ apiId: 'currency', label: '通货', kind: 'currency' as const }],
  unique: [{ apiId: 'accessory', label: '饰品', kind: 'unique' as const }]
}

// 一条已知能三语命中的通货（Divine Orb=神圣石）+ 一条 miss（回退英文）
function currencySnap(): PriceSnapshot {
  return {
    entries: [
      { id: 'divine', name: 'Divine Orb', iconUrl: 'http://x/d.png', category: 'currency', currentPrice: 1000, quantity: 12, history: [900, 1000] },
      { id: 'zzz', name: 'Totally Unknown Widget', iconUrl: 'http://x/z.png', category: 'currency', currentPrice: 5, quantity: null, history: [] }
    ],
    fromCache: true,
    fetchedAt: '2026-07-05T10:00:00Z',
    syncedAt: '2026-07-05T10:00:00Z'
  }
}

let metaMock: ReturnType<typeof vi.fn>
let listMock: ReturnType<typeof vi.fn>
let syncMock: ReturnType<typeof vi.fn>
let leagueChangedMock: ReturnType<typeof vi.fn>

beforeAll(async () => {
  await initRenderer()
})

const NOW = Date.parse('2026-07-05T12:00:00Z')

beforeEach(() => {
  // 仅固定 Date.now（相对时间稳定：syncedAt 10:00 → 现在 12:00 = 2 小时前），保留真实定时器供 async 轮询
  vi.spyOn(Date, 'now').mockReturnValue(NOW)
  metaMock = vi.fn(async () => META)
  listMock = vi.fn(async () => currencySnap())
  syncMock = vi.fn(async (league: string) => ({ syncedAt: '2026-07-05T12:00:00Z', league }))
  leagueChangedMock = vi.fn()
  ;(globalThis as unknown as { window: Window }).window ??= globalThis as unknown as Window
  ;(window as unknown as { pot: unknown }).pot = {
    prices: {
      meta: metaMock,
      list: listMock,
      sync: syncMock,
      leagueChanged: leagueChangedMock,
      // 通货 / 暗金详情表：桩化为空表（PricesView 挂载时拉一次，未命中回退现价视图）
      currencyDetails: vi.fn(async () => ({})),
      uniqueDetails: vi.fn(async () => ({}))
    }
  }
  // 全局联盟置为当前联盟、语言简中
  useAppStore.setState({ league: 'Runes of Aldur', lang: 'cn' })
})

afterEach(() => {
  vi.restoreAllMocks()
  cleanup()
})

/** 渲染并等首屏行情加载完成 */
async function renderReady(): Promise<void> {
  render(<PricesView />)
  await vi.waitFor(() => expect(listMock).toHaveBeenCalled())
  await vi.waitFor(() => expect(screen.queryByText('神圣石')).toBeTruthy())
}

describe('PricesView 联盟联动', () => {
  it('无页内联盟下拉（分类改横排按钮条，无 combobox），list 用全局联盟拉取', async () => {
    await renderReady()
    // 分类已由下拉改为横排按钮条：页内不再有任何 combobox（含联盟）
    expect(screen.queryAllByRole('combobox').length).toBe(0)
    // 分类条含「全部」按钮 + 本大类分类按钮（通货）
    expect(screen.getByRole('button', { name: '全部' })).toBeTruthy()
    // list 首参 = 全局联盟
    expect(listMock).toHaveBeenCalledWith('Runes of Aldur', 'currency', 'currency')
  })

  it('全局联盟为 poe2scout 未收录联盟 → 回退当前联盟并显示提示', async () => {
    useAppStore.setState({ league: 'No Such League' })
    render(<PricesView />)
    await vi.waitFor(() => expect(listMock).toHaveBeenCalled())
    // 回退到 IsCurrent 联盟拉取
    expect(listMock).toHaveBeenCalledWith('Runes of Aldur', 'currency', 'currency')
    // 提示可见
    await vi.waitFor(() => expect(screen.queryByText(/回退至当前联盟/)).toBeTruthy())
  })
})

describe('PricesView 三语名与搜索', () => {
  it('通货名走三语匹配链：Divine Orb → 神圣石；miss 回退英文', async () => {
    await renderReady()
    expect(screen.getByText('神圣石')).toBeTruthy()
    expect(screen.getByText('Totally Unknown Widget')).toBeTruthy()
  })

  it('切换语言到 en：显示英文原名', async () => {
    await renderReady()
    useAppStore.setState({ lang: 'en' })
    await vi.waitFor(() => expect(screen.queryByText('Divine Orb')).toBeTruthy())
    expect(screen.queryByText('神圣石')).toBeNull()
  })

  it('搜索按显示名匹配（中文“神圣”只留 Divine Orb 行）', async () => {
    await renderReady()
    fireEvent.change(screen.getByPlaceholderText('搜索名称…'), { target: { value: '神圣' } })
    await vi.waitFor(() => expect(screen.queryByText('Totally Unknown Widget')).toBeNull())
    expect(screen.getByText('神圣石')).toBeTruthy()
  })

  it('搜索按英文原名匹配（en 关键词命中中文显示行）', async () => {
    await renderReady()
    fireEvent.change(screen.getByPlaceholderText('搜索名称…'), { target: { value: 'divine' } })
    await vi.waitFor(() => expect(screen.queryByText('Totally Unknown Widget')).toBeNull())
    expect(screen.getByText('神圣石')).toBeTruthy()
  })
})

describe('PricesView 同步时间与手动同步', () => {
  it('显示上次同步相对时间（syncedAt 10:00 vs 现在 12:00 → 2 小时前）', async () => {
    await renderReady()
    expect(screen.getByText(/上次同步 2 小时前/)).toBeTruthy()
  })

  it('点“立即同步”调用手动同步 IPC（用当前联盟）', async () => {
    await renderReady()
    fireEvent.click(screen.getByText('立即同步'))
    await vi.waitFor(() => expect(syncMock).toHaveBeenCalledWith('Runes of Aldur'))
  })
})

describe('PricesView 套利与异动雷达', () => {
  it('切到「套利与异动」页签可展示正负收益配方、过滤正收益并切换 7 日涨跌幅榜', async () => {
    listMock.mockImplementation(async () => ({
      entries: [
        { id: 'divine', name: 'Divine Orb', iconUrl: '', category: 'currency', currentPrice: 1000, quantity: 30, history: [800, 1000] },
        { id: 'sim-sp', name: 'Simulacrum Splinter', iconUrl: '', category: 'delirium', currentPrice: 0.5, quantity: 500, history: [0.5, 0.5] },
        { id: 'sim', name: 'Simulacrum', iconUrl: '', category: 'delirium', currentPrice: 180, quantity: 20, history: [200, 180] },
        { id: 'ch-sh', name: 'Chance Shard', iconUrl: '', category: 'currency', currentPrice: 2, quantity: 60, history: [2, 2] },
        { id: 'ch-orb', name: 'Orb of Chance', iconUrl: '', category: 'currency', currentPrice: 15, quantity: 80, history: [20, 15] }
      ],
      fromCache: true,
      fetchedAt: '2026-07-05T10:00:00Z',
      syncedAt: '2026-07-05T10:00:00Z'
    }))

    await renderReady()
    fireEvent.click(screen.getByRole('tab', { name: '套利与异动' }))

    // 正收益（+30.0 ex）与负收益（-5.00 ex）均展示
    await vi.waitFor(() => expect(screen.getByText('+30.0 ex')).toBeTruthy())
    expect(screen.getByText('-5.00 ex')).toBeTruthy()

    // 开启「仅看正收益」后负收益配方隐藏
    fireEvent.click(screen.getByRole('button', { name: '仅看正收益' }))
    expect(screen.getByText('+30.0 ex')).toBeTruthy()
    expect(screen.queryByText('-5.00 ex')).toBeNull()

    // 切到 7 日涨幅榜看到神圣石 (+25.0%)
    fireEvent.click(screen.getByRole('button', { name: '7日涨幅榜' }))
    await vi.waitFor(() => expect(screen.getByText('+25.0%')).toBeTruthy())

    // 切到 7 日跌幅榜看到机会石 (-25.0%)
    fireEvent.click(screen.getByRole('button', { name: '7日跌幅榜' }))
    await vi.waitFor(() => expect(screen.getByText('-25.0%')).toBeTruthy())
  })

  it('切到「暗金物品」页签显示「挂单」列头并加载对应暗金分类', async () => {
    listMock.mockImplementation(async (_league: string, kind: string) => {
      if (kind === 'unique') {
        return {
          entries: [
            { id: 'hh', name: 'Headhunter', iconUrl: '', category: 'accessory', currentPrice: 360000, quantity: 42, history: [350000, 360000] }
          ],
          fromCache: true,
          fetchedAt: '2026-07-05T10:00:00Z',
          syncedAt: '2026-07-05T10:00:00Z'
        }
      }
      return currencySnap()
    })

    await renderReady()
    expect(screen.getByText('24h 成交')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: '暗金物品' }))
    await vi.waitFor(() => expect(screen.getByText('挂单')).toBeTruthy())
    expect(screen.getByText('42')).toBeTruthy()
  })

  it('暗金变体行显示「符文师匠 / 符文锻造」徽章与底材，并支持按变体标签与底材搜索', async () => {
    listMock.mockImplementation(async (_league: string, kind: string) => {
      if (kind === 'unique') {
        return {
          entries: [
            { id: 'wg-rune', name: 'Waistgate', baseType: 'Runemastered Heavy Belt', iconUrl: '', category: 'accessory', currentPrice: 740, quantity: 42, history: [700, 740] },
            { id: 'wg-std', name: 'Waistgate', baseType: 'Heavy Belt', iconUrl: '', category: 'accessory', currentPrice: 3, quantity: 5927, history: [3, 3] },
            { id: 'br-rune', name: "Brutus' Lead Sprinkler", baseType: 'Runeforged Morning Star', iconUrl: '', category: 'weapon', currentPrice: 2630, quantity: 49, history: [2500, 2630] },
            { id: 'gs-sap', name: 'Grand Spectrum', baseType: 'Sapphire', iconUrl: '', category: 'jewel', currentPrice: 10000, quantity: 29, history: [10000, 10000] }
          ],
          fromCache: true,
          fetchedAt: '2026-07-05T10:00:00Z',
          syncedAt: '2026-07-05T10:00:00Z'
        }
      }
      return currencySnap()
    })

    await renderReady()
    fireEvent.click(screen.getByRole('tab', { name: '暗金物品' }))
    await vi.waitFor(() => expect(screen.getByText('符文师匠')).toBeTruthy())
    expect(screen.getByText('符文锻造')).toBeTruthy()
    expect(screen.getByText('符文师匠重革腰带')).toBeTruthy()
    expect(screen.getByText('重革腰带')).toBeTruthy()
    expect(screen.getByText('蓝玉')).toBeTruthy()

    // 搜索「符文师匠」仅保留 Runemastered 变体行
    fireEvent.change(screen.getByPlaceholderText('搜索名称…'), { target: { value: '符文师匠' } })
    await vi.waitFor(() => expect(screen.queryByText('蓝玉')).toBeNull())
    expect(screen.getByText('符文师匠重革腰带')).toBeTruthy()

    // 搜索「蓝玉」精准命中聚光之石蓝玉变体
    fireEvent.change(screen.getByPlaceholderText('搜索名称…'), { target: { value: '蓝玉' } })
    await vi.waitFor(() => expect(screen.getByText('蓝玉')).toBeTruthy())
    expect(screen.queryByText('符文师匠重革腰带')).toBeNull()
  })
})
