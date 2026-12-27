// @vitest-environment jsdom
/**
 * 过滤器页：改档位、加条件、搜索、应用；window.pot 桩化。
 * author: wangjie
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react'
import { FilterView } from '@/views/FilterView'
import { invalidateGameDataCache } from '@/lib/gamedataCache'
import { useAppStore } from '@/store'
import type { AppSettings } from '@shared/auth'
import type { ItemFilterStatus } from '@shared/filter/model'

Element.prototype.scrollIntoView = vi.fn()

const STATUS: ItemFilterStatus = {
  dir: 'C:/x',
  dirExists: true,
  packs: [{ name: '音效', files: ['任务物品', '神圣石'] }],
  files: [
    { profile: 'story', file: 'Pot-剧情阶段', state: 'none' },
    { profile: 'early', file: 'Pot-异界升级', state: 'none' },
    { profile: 'late', file: 'Pot-异界后期', state: 'none' },
    { profile: 'speed', file: 'Pot-速刷', state: 'none' }
  ]
}

let saveMock: ReturnType<typeof vi.fn>
let applyMock: ReturnType<typeof vi.fn>
let previewMock: ReturnType<typeof vi.fn>
let rebalanceMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  invalidateGameDataCache()
  saveMock = vi.fn(async (s: AppSettings) => s)
  applyMock = vi.fn(async () => ({ ok: true }))
  previewMock = vi.fn(async (profile: string) => ({
    profile,
    file: `Pot-${profile}`,
    text: 'Show # Pot quest\r\n\tClass == "Quest Items"',
    lines: 2,
    blocks: 1,
    warnings: []
  }))
  rebalanceMock = vi.fn(async () => ({
    ok: true,
    league: 'Conquerors',
    divinePrice: 180,
    pricedCount: 120,
    skippedManual: 1,
    changes: [{ ruleId: 'tablet', item: 'Delirium Tablet', from: 'D', to: 'A', priceEx: 50 }],
    nextConfig: { rules: { tablet: { items: { 'Delirium Tablet': 'A' } } } }
  }))
  ;(window as unknown as { pot: unknown }).pot = {
    settings: { save: saveMock, get: vi.fn() },
    filter: {
      status: vi.fn(async () => STATUS),
      catalog: vi.fn(async () => [{ en: 'Divine Orb', cn: '神圣石', tw: '神聖石', icon: '' }]),
      apply: applyMock,
      remove: vi.fn(async () => ({ ok: true })),
      sound: vi.fn(async () => null),
      preview: previewMock,
      rebalanceByPrices: rebalanceMock
    }
  }
  useAppStore.setState({ lang: 'cn', settings: { ...useAppStore.getState().settings, itemFilter: undefined } })
})

afterEach(() => {
  vi.restoreAllMocks()
  cleanup()
})

/** 打开自绘下拉并选中一项。 */
function pick(combo: HTMLElement, label: string): void {
  fireEvent.click(combo)
  const list = combo.parentElement!.querySelector('[role="listbox"]') as HTMLElement
  fireEvent.mouseDown(within(list).getByText(label))
}

const lastConfig = (): AppSettings['itemFilter'] => (saveMock.mock.calls.at(-1)![0] as AppSettings).itemFilter

describe('FilterView', () => {
  it('改单元格档位只存差异', async () => {
    render(<FilterView />)
    pick(screen.getByRole('combobox', { name: '知识卷轴 · 异界升级' }), '隐藏')
    await vi.waitFor(() => expect(saveMock).toHaveBeenCalled())
    expect(lastConfig()?.rules.wisdom).toEqual({ cells: ['E', 'hide', 'E', 'E'] })
  })

  it('选中规则后添加条件', async () => {
    render(<FilterView />)
    fireEvent.click(screen.getByText('崇高石 · 堆叠'))
    expect(screen.getByRole('heading', { name: '崇高石 · 堆叠' })).toBeTruthy()
    pick(screen.getByRole('combobox', { name: '添加条件' }), '品质')
    await vi.waitFor(() => expect(saveMock).toHaveBeenCalled())
    expect(lastConfig()?.rules['cur-exalt-stack'].conds?.at(-1)).toEqual({ key: 'quality', op: '>=', value: 20 })
  })

  it('搜索按物品中文名过滤规则', async () => {
    render(<FilterView />)
    await vi.waitFor(() => expect(window.pot.filter.catalog).toHaveBeenCalled())
    fireEvent.change(screen.getByRole('textbox', { name: '搜索规则或物品：中/繁/英' }), { target: { value: '神圣' } })
    await vi.waitFor(() => {
      expect(screen.queryByText('知识卷轴')).toBeNull()
      expect(screen.getByText('顶级通货')).toBeTruthy()
    })
  })

  it('切换分类后分组标题不残留', () => {
    const { container } = render(<FilterView />)
    fireEvent.click(screen.getByRole('button', { name: '兜底' }))
    fireEvent.click(screen.getByRole('button', { name: '全部' }))
    const heads = [...container.querySelectorAll('tr.group-row')].map((r) => r.textContent)
    expect(heads.length).toBe(new Set(heads).size)
    expect(container.querySelector('tbody tr')?.nextElementSibling?.classList.contains('group-row')).toBe(false)
  })

  it('自动选中匹配最多的语音包并能应用', async () => {
    render(<FilterView />)
    await vi.waitFor(() => expect(screen.getByRole('combobox', { name: '语音包' }).textContent).toContain('音效'))
    fireEvent.click(screen.getByRole('button', { name: '应用' }))
    await vi.waitFor(() => expect(applyMock).toHaveBeenCalled())
  })

  it('支持按市价重排分档与预览生成的 .filter', async () => {
    render(<FilterView />)
    fireEvent.click(screen.getByRole('button', { name: '按市价重排分档' }))
    await vi.waitFor(() => expect(rebalanceMock).toHaveBeenCalledWith(true))
    await vi.waitFor(() => expect(saveMock).toHaveBeenCalled())
    expect(screen.getByText(/Conquerors/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '预览代码' }))
    await vi.waitFor(() => expect(previewMock).toHaveBeenCalled())
    expect(screen.getByRole('dialog', { name: '预览生成的 .filter' })).toBeTruthy()
    await vi.waitFor(() => expect(screen.getByText(/Show # Pot quest/)).toBeTruthy())

    // 预览弹窗切阶段 + Esc 留给游戏
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '速刷' }))
    await vi.waitFor(() => expect(previewMock).toHaveBeenCalledWith('speed', expect.anything()))
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('dialog')).toBeTruthy()
    fireEvent.keyDown(window, { altKey: true, shiftKey: true, code: 'KeyV' })
    expect(screen.queryByRole('dialog', { name: '预览生成的 .filter' })).toBeNull()

    // 撤销重排恢复先前配置
    fireEvent.click(screen.getByRole('button', { name: '撤销重排' }))
    await vi.waitFor(() => expect(saveMock.mock.calls.length).toBeGreaterThanOrEqual(2))
  })
})
