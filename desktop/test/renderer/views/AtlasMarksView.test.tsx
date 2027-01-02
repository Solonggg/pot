// @vitest-environment jsdom
/**
 * 异界标记视图（AtlasMarksView）全交互测试：
 *   - 换界石 / 过滤器 / 碑牌 / 探险页签切换；
 *   - 探险 4 子分段（碑牌 / 遗物 / 符文 / 岛屿传言）切换与开关保存；
 *   - 词缀搜索、标记开关与恢复预设、地图关键词与配色。
 * author: wangjie
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import initSqlJs from 'sql.js'
import { loadGameData } from '@shared/gamedb/load'
import { normalizeAtlasNavConfig } from '@shared/atlas-nav'
import { initGameData } from '@/modifier/init'
import { AtlasMarksView } from '@/views/AtlasMarksView'
import { useAppStore } from '@/store'
import type { AppSettings } from '@shared/auth'

const DB_PATH = resolve(__dirname, '../../../../shared/data/game.db')

const BASE_SETTINGS: AppSettings = {
  defaultLeague: 'Conquerors of Wraeclast',
  displayLang: 'cn',
  translator: 'claude',
  autoSyncPrices: true,
  priceSyncHours: 3,
  gamePath: 'D:/Games/PoE2',
  gameClient: 'standalone',
  clientLang: 'traditional chinese'
}

beforeAll(async () => {
  Element.prototype.scrollIntoView = vi.fn()
  const SQL = await initSqlJs()
  const db = new SQL.Database(readFileSync(DB_PATH))
  try {
    initGameData(loadGameData(db))
  } finally {
    db.close()
  }
})

beforeEach(() => {
  useAppStore.setState({ lang: 'cn' })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('AtlasMarksView', () => {
  it('离线可手动标记尚未定位的城堡，其他窗口取消后同步更新筛选，期间不跳转或修改补丁', async () => {
    const league = BASE_SETTINGS.defaultLeague
    const onSave = vi.fn()
    const jump = vi.fn()
    let notify: (league: string, index: number, marked: boolean) => void
    const setCastleMarked = vi.fn(async (name: string, index: number, marked: boolean) => {
      notify(name, index, marked)
      return true
    })
    vi.stubGlobal('pot', { atlasNav: {
      status: async () => ({
        lang: 'cn', attached: false, atlasOpen: false, nodes: [], recruits: [], hideouts: [],
        castles: { league, faction: 'Karui', status: 'ready', gameTotal: null, recorded: [],
          marks: [{ index: 0, faction: 'Karui', target: null, frontline: false }] }
      }),
      onState: () => () => {}, onJumpProgress: () => () => {},
      onCastleMarked: (fn: typeof notify) => { notify = fn; return () => {} },
      setCastleMarked, jump
    } })
    render(<AtlasMarksView lang="cn" settings={BASE_SETTINGS} onSaveSettings={onSave} />)
    fireEvent.click(screen.getByRole('tab', { name: '征服' }))
    fireEvent.click(screen.getByRole('button', { name: '城堡' }))
    fireEvent.click(await screen.findByRole('button', { name: '未标记 1' }))
    const box = screen.getByRole('checkbox', { name: '标记 城堡#0' })
    expect((screen.getByRole('button', { name: '跳转' }) as HTMLButtonElement).disabled).toBe(true)
    await act(async () => { fireEvent.click(box) })
    expect(setCastleMarked).toHaveBeenCalledWith(league, 0, true)
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.getByRole('button', { name: '未标记 0' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: '已标记 1' }))
    expect(screen.getByRole('button', { name: '未标记 0' }).getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByRole('checkbox', { name: '标记 城堡#0' }).getAttribute('aria-checked')).toBe('true')
    act(() => notify(league, 0, false))
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.getByRole('button', { name: '已标记 0' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: '未标记 1' }))
    expect(screen.getByRole('checkbox', { name: '标记 城堡#0' }).getAttribute('aria-checked')).toBe('false')
    expect(jump).not.toHaveBeenCalled()
    expect(onSave).not.toHaveBeenCalled()
  })

  it('首项默认展示过滤器，切到换界石后支持搜索、切换词缀开关、恢复预设', () => {
    const onSave = vi.fn()
    render(<AtlasMarksView lang="cn" settings={BASE_SETTINGS} onSaveSettings={onSave} />)

    const first = screen.getAllByRole('tab')[0]
    expect(first.textContent).toContain('过滤器')
    expect(first.getAttribute('aria-selected')).toBe('true')
    fireEvent.click(screen.getByRole('tab', { name: '换界石' }))
    expect(screen.getByRole('tab', { name: '换界石' }).getAttribute('aria-selected')).toBe('true')
    const markChips = screen.getAllByRole('button', { name: '高价值' })
    expect(markChips.length).toBeGreaterThan(5)

    // 切换首条预设词缀 → 保存 atlasMarks
    fireEvent.click(markChips[0])
    expect(onSave).toHaveBeenCalled()
    expect(onSave.mock.calls[0][0].atlasMarks).toBeDefined()

    // 搜索词缀过滤列表
    const search = screen.getByPlaceholderText(/搜索词缀/)
    fireEvent.change(search, { target: { value: 'zzzz_no_match' } })
    expect(screen.getAllByText('没有匹配的词缀').length).toBeGreaterThan(0)
  })

  it('切到探险页签支持碑牌/遗物/符文/岛屿传言四段切换', () => {
    const onSave = vi.fn()
    render(<AtlasMarksView lang="cn" settings={BASE_SETTINGS} onSaveSettings={onSave} />)
    // 探险页签 → 4 分段
    fireEvent.click(screen.getByRole('tab', { name: '探险' }))
    const segGroup = screen.getByRole('radiogroup', { name: '探险内容' })
    expect(segGroup.textContent).toContain('碑牌')
    expect(segGroup.textContent).toContain('遗物')
    expect(segGroup.textContent).toContain('符文')
    expect(segGroup.textContent).toContain('岛屿传言')

    // 切到遗物并应用「通用」预设
    fireEvent.click(screen.getByRole('button', { name: '遗物' }))
    expect(screen.getByText('遗物词缀高亮')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '通用' }))
    expect(onSave).toHaveBeenCalled()

    // 切到符文并点「全部开启」
    fireEvent.click(screen.getByRole('button', { name: '符文' }))
    expect(screen.getByText('遗物符文')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '全部开启' }))
    expect(onSave).toHaveBeenCalled()

    // 切到岛屿传言并支持搜索传言
    fireEvent.click(screen.getByRole('button', { name: '岛屿传言' }))
    expect(screen.getByPlaceholderText(/搜索传言或地图/)).toBeTruthy()
  })

  it('符文石图例跟随强化小地图图标开关，按孔数、覆盖和配方列出十二种样式', () => {
    const onSave = vi.fn()
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    try {
      const view = (settings: AppSettings) => <AtlasMarksView lang="cn" settings={settings} onSaveSettings={onSave} />
      const { rerender } = render(view(BASE_SETTINGS))
      fireEvent.click(screen.getByRole('tab', { name: '探险' }))
      fireEvent.click(screen.getByRole('button', { name: '符文' }))
      const name = '强化小地图图标'
      expect(screen.queryByRole('table', { name })).toBeNull()
      fireEvent.click(screen.getByRole('switch', { name }))
      rerender(view(onSave.mock.calls[0][0]))
      const legend = screen.getByRole('table', { name })
      expect(legend.querySelectorAll('canvas')).toHaveLength(12)
      expect(Array.from(legend.querySelectorAll('tbody th'), th => th.textContent)).toEqual(['≤ 5', '6–8', '9–10'])
      expect(legend.textContent).toContain('炸药未覆盖炸药已覆盖')
      expect(legend.textContent).toContain('未选配方已选配方未选配方已选配方')
      fireEvent.click(screen.getByRole('switch', { name }))
      rerender(view(onSave.mock.calls[1][0]))
      expect(screen.queryByRole('table', { name })).toBeNull()
    } finally {
      canvas.mockRestore()
    }
  })

  it('同一龙蜥只显示一次，可按国服名查找，悬停头像和键盘聚焦显示资料', () => {
    const onSave = vi.fn()
    const atlasNav = normalizeAtlasNavConfig({ starredTroops: ['Vampire/ChimeraElite'], beamTroops: ['Vampire/Chimera'] })
    const { container } = render(<AtlasMarksView lang="cn" settings={{ ...BASE_SETTINGS, atlasNav }} onSaveSettings={onSave} />)
    fireEvent.click(screen.getByRole('tab', { name: '征服' }))
    fireEvent.click(screen.getByRole('button', { name: '招募前哨' }))
    expect(container.querySelectorAll('.an-troop img')).toHaveLength(77)
    expect(screen.getAllByText('Sanguar Chimera')).toHaveLength(1)
    const search = screen.getByPlaceholderText(/搜索兵种/)
    fireEvent.change(search, { target: { value: '奇美拉血兽' } })
    const trigger = screen.getByText('桑古尔龙蜥').closest('.an-troop')!
    expect(trigger.closest('tr')?.textContent).toContain('普通老兵精英900G')
    const avatar = trigger.querySelector('img')!
    expect(avatar.src).toContain('pot-icon://r/hover-art/troop-vampires-smallportraitchimera.webp')
    expect(trigger.closest('tr')?.querySelector('button[aria-pressed=true]')).toBeTruthy()
    fireEvent.mouseEnter(avatar)
    const tip = screen.getByRole('tooltip')
    expect(trigger.getAttribute('aria-describedby')).toBe(tip.id)
    for (const value of ['奇美拉血兽', '亡灵 近战', '战力 36', '生命 3600', '伤害 125', '20%', '100%', '900G']) {
      expect(tip.textContent).toContain(value)
    }
    fireEvent.mouseLeave(trigger)
    expect(screen.queryByRole('tooltip')).toBeNull()
    fireEvent.focus(trigger)
    expect(screen.getByRole('tooltip')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('tooltip')).toBeNull()
    fireEvent.mouseEnter(trigger)
    fireEvent.scroll(window)
    expect(screen.queryByRole('tooltip')).toBeNull()
    fireEvent.error(avatar)
    expect(trigger.querySelector('img')).toBeNull()
    fireEvent.change(search, { target: { value: 'Spined Necromancer' } })
    fireEvent.mouseEnter(screen.getByText('Spined Necromancer'))
    expect(screen.getByRole('tooltip').textContent).toContain('要塞招募 78G')
    expect(screen.getByRole('tooltip').textContent).toContain('异界招募 150G')
    expect(onSave).not.toHaveBeenCalled()
  })


  it('仅精英筛选目录、标签与补丁设置，关注兵种数独立于收录点数', () => {
    const onSave = vi.fn()
    const view = (settings: AppSettings) => <AtlasMarksView lang="cn" settings={settings} onSaveSettings={onSave} />
    const atlasNav = normalizeAtlasNavConfig({ starredTroops: ['Vampire/ChimeraElite'] })
    const { rerender, container } = render(view({ ...BASE_SETTINGS, atlasNav }))
    fireEvent.click(screen.getByRole('tab', { name: '征服' }))
    fireEvent.click(screen.getByRole('button', { name: '招募前哨' }))
    fireEvent.click(screen.getByRole('combobox', { name: '最低兵种品级' }))
    fireEvent.mouseDown(screen.getByRole('option', { name: '仅精英' }))
    const saved = onSave.mock.calls.at(-1)![0]
    expect(saved.atlasMarks.conquerors.recruitMinTier).toBe('elite')
    rerender(view(saved))
    expect(container.querySelectorAll('.an-troop img')).toHaveLength(30)
    expect(container.querySelector('.an-tier-pills')?.textContent).not.toMatch(/普通|老兵/)
    expect(screen.getByRole('button', { name: '关注兵种 1' })).toBeTruthy()
    fireEvent.change(screen.getByPlaceholderText(/搜索兵种/), { target: { value: '招募前哨+狡活 菁英' } })
    expect(container.querySelectorAll('.an-troop')).toHaveLength(1)
    expect(container.querySelector('.an-troop')?.textContent).toContain('狡猾活尸')
    fireEvent.click(screen.getByRole('button', { name: '收录前哨 0' }))
    expect(screen.getByRole('button', { name: '返回目录' })).toBeTruthy()
  })

  it('过滤器支持传言表里的探险首领及其国服别名', () => {
    render(<AtlasMarksView lang="cn" settings={BASE_SETTINGS} onSaveSettings={vi.fn()} />)
    for (const value of ['隱密神廟', '静谧神庙']) {
      fireEvent.change(screen.getByLabelText('匹配关键词'), { target: { value } })
      expect(screen.getByText('匹配 1 张地图')).toBeTruthy()
      expect(screen.getByText(/隐密神庙/)).toBeTruthy()
    }
  })

  it('第一项过滤器仅提供内置配色，关键词可多选和移除', () => {
    const onSave = vi.fn()
    const view = (settings: AppSettings) => <AtlasMarksView lang="cn" settings={settings} onSaveSettings={onSave} />
    const { rerender } = render(view(BASE_SETTINGS))
    expect(screen.getAllByRole('tab')[1].textContent).toContain('征服')
    expect(screen.queryByRole('tab', { name: '地图' })).toBeNull()
    expect(document.querySelector('input[type=color]')).toBeNull()
    expect(document.querySelectorAll('.an-palette button')).toHaveLength(8)
    fireEvent.click(screen.getByRole('button', { name: '招募兵种 B' }))
    rerender(view(onSave.mock.calls.at(-1)![0]))
    expect(screen.getByRole('button', { name: '招募兵种 B' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('自定义过滤')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('显示文字'), { target: { value: '奖励地图' } })
    fireEvent.change(screen.getByLabelText('匹配关键词'), { target: { value: '河，丛林,河' } })
    fireEvent.click(screen.getByRole('button', { name: '添加' }))
    const saved = onSave.mock.calls.at(-1)![0]
    expect(saved.atlasMarks.mapKeywords).toEqual(['河', '丛林'])
    expect(saved.atlasMarks.mapKeywordLabels).toEqual({ 河: '奖励地图', 丛林: '奖励地图' })
    rerender(view(saved))
    fireEvent.click(screen.getByRole('button', { name: '编辑 河' }))
    fireEvent.change(screen.getByLabelText('显示文字'), { target: { value: '乌特雷boss战' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    const edited = onSave.mock.calls.at(-1)![0]
    expect(edited.atlasMarks.mapKeywordLabels).toEqual({ 河: '乌特雷boss战', 丛林: '奖励地图' })
    rerender(view(edited))
    fireEvent.click(screen.getByRole('button', { name: '移除 河' }))
    expect(onSave.mock.calls.at(-1)![0].atlasMarks.mapKeywordLabels).toEqual({ 丛林: '奖励地图' })
    expect(onSave.mock.calls.at(-1)![0].atlasMarks.mapKeywords).toEqual(['丛林'])
    // 自定义过滤同时支持匹配异界玩法（如宏伟之镜/宏伟之境）
    fireEvent.change(screen.getByLabelText('显示文字'), { target: { value: '大镜' } })
    fireEvent.change(screen.getByLabelText('匹配关键词'), { target: { value: '宏伟之境' } })
    expect(screen.getByText('匹配 1 种玩法')).toBeTruthy()
    expect(screen.getByText('宏伟之镜 · 大镜')).toBeTruthy()
  })

  it('关注和取消关注同步更新招募光柱和兵种配色', () => {
    const onSave = vi.fn()
    const atlasNav = normalizeAtlasNavConfig({ starredTroops: [] })
    const view = (settings: AppSettings) => <AtlasMarksView lang="cn" settings={settings} onSaveSettings={onSave} />
    const { rerender } = render(view({ ...BASE_SETTINGS, atlasNav }))
    fireEvent.click(screen.getByRole('tab', { name: '征服' }))
    fireEvent.click(screen.getByRole('button', { name: '招募前哨' }))
    fireEvent.click(screen.getAllByRole('button', { name: '关注' })[0])
    const saved = onSave.mock.calls.at(-1)![0]
    expect(saved.atlasNav.starredTroops).toHaveLength(1)
    expect(saved.atlasMarks.conquerors.beamTroops).toEqual(saved.atlasNav.starredTroops)
    rerender(view(saved))
    fireEvent.click(screen.getByRole('button', { name: '已关注' }))
    expect(onSave.mock.calls.at(-1)![0].atlasMarks.conquerors.beamTroops).toEqual([])
  })
})
