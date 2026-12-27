// @vitest-environment jsdom
/**
 * 异界标记视图（AtlasMarksView）全交互测试：
 *   - 换界石 / 地图 / 碑牌 / 探险页签切换；
 *   - 探险 4 子分段（碑牌 / 遗物 / 符文 / 岛屿传言）切换与开关保存；
 *   - 词缀搜索、标记开关与恢复预设、重点地图光柱与备注。
 * author: wangjie
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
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
})

describe('AtlasMarksView', () => {
  it('首项默认展示异界导航，切到换界石后支持搜索、切换词缀开关、恢复预设', () => {
    const onSave = vi.fn()
    render(<AtlasMarksView lang="cn" settings={BASE_SETTINGS} onSaveSettings={onSave} />)

    const first = screen.getAllByRole('tab')[0]
    expect(first.textContent).toContain('异界导航')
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

  it('切到地图页签支持标记重点地图并输入备注；切到探险页签支持碑牌/遗物/符文/岛屿传言四段切换', () => {
    const onSave = vi.fn()
    const { container } = render(
      <AtlasMarksView lang="cn" settings={BASE_SETTINGS} onSaveSettings={onSave} />
    )

    // 地图页签
    fireEvent.click(screen.getByRole('tab', { name: '地图' }))
    expect(screen.getByPlaceholderText(/搜索地图/)).toBeTruthy()
    const firstMapChip = container.querySelector('.atlas-left button.chip') as HTMLElement
    expect(firstMapChip).toBeTruthy()
    fireEvent.click(firstMapChip)
    expect(onSave).toHaveBeenCalled()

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

  it('同一龙蜥只显示一次，可按国服名查找，悬停头像和键盘聚焦显示资料', () => {
    const onSave = vi.fn()
    const atlasNav = normalizeAtlasNavConfig({ starredTroops: ['Vampire/ChimeraElite'], beamTroops: ['Vampire/Chimera'] })
    const { container } = render(<AtlasMarksView lang="cn" settings={{ ...BASE_SETTINGS, atlasNav }} onSaveSettings={onSave} />)
    fireEvent.click(screen.getByRole('tab', { name: '异界导航' }))
    fireEvent.click(screen.getByRole('button', { name: '招募兵种' }))
    expect(container.querySelectorAll('.an-troop img')).toHaveLength(77)
    expect(screen.getAllByText('Sanguar Chimera')).toHaveLength(1)
    const search = screen.getByPlaceholderText(/搜索兵种/)
    fireEvent.change(search, { target: { value: '奇美拉血兽' } })
    const trigger = screen.getByText('桑古尔龙蜥').closest('.an-troop')!
    expect(trigger.closest('tr')?.textContent).toContain('普通老兵精英900G')
    const avatar = trigger.querySelector('img')!
    expect(avatar.src).toContain('pot-icon://r/hover-art/troop-vampires-smallportraitchimera.webp')
    expect(screen.getByRole('switch', { name: /桑古尔龙蜥搜索光柱/ }).getAttribute('aria-checked')).toBe('true')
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

  it('全部招募点常亮独立于搜索，关闭后恢复兵种选择', () => {
    const onSave = vi.fn()
    const nav = normalizeAtlasNavConfig({ beamTroops: ['Vampire/Chimera'] })
    const view = (settings: AppSettings) => <AtlasMarksView lang="cn" settings={settings} onSaveSettings={onSave} />
    const { rerender } = render(view({ ...BASE_SETTINGS, atlasNav: nav }))
    fireEvent.click(screen.getByRole('tab', { name: '异界导航' }))
    fireEvent.click(screen.getByRole('button', { name: '招募兵种' }))
    const mode = () => screen.getByRole('combobox', { name: '招募光柱' })
    fireEvent.click(mode())
    fireEvent.mouseDown(screen.getByRole('option', { name: '全部招募点常亮' }))
    const all = onSave.mock.calls.at(-1)![0]
    expect(all.atlasMarks.conquerors.recruitBeam).toBe(true)
    expect(all.atlasMarks.conquerors.searchBeam).toBe(nav.staticFallback.searchBeam)
    expect(all.atlasNav.beamTroops).toEqual(nav.beamTroops)
    rerender(view(all))
    expect(screen.queryByText(/复制游戏搜索词/)).toBeNull()
    expect(screen.getByText('需应用补丁并重启游戏')).toBeTruthy()
    fireEvent.click(mode())
    fireEvent.mouseDown(screen.getByRole('option', { name: '搜索光柱' }))
    rerender(view(onSave.mock.calls.at(-1)![0]))
    expect(screen.getByRole('switch', { name: /桑古尔龙蜥搜索光柱/ }).getAttribute('aria-checked')).toBe('true')
  })

  it('新配置默认按所选兵种常亮，适用范围独立于收藏、搜索与探针', () => {
    const save = vi.fn()
    const view = (s: AppSettings) => <AtlasMarksView lang="cn" settings={s} onSaveSettings={save} />
    const { rerender } = render(view(BASE_SETTINGS))
    fireEvent.click(screen.getByRole('button', { name: '招募兵种' }))
    expect(screen.getByText('所选兵种常亮')).toBeTruthy()
    expect(screen.queryByText(/复制游戏搜索词|需应用补丁并重启游戏/)).toBeNull()
    fireEvent.change(screen.getByPlaceholderText(/搜索兵种/), { target: { value: 'Trawler' } })
    const toggle = () => screen.getByRole('switch', { name: /拖网者常亮光柱/ })
    fireEvent.click(toggle())
    const next = save.mock.calls.at(-1)![0]
    expect(next.atlasMarks.conquerors).toMatchObject({
      selectedRecruitBeam: true, recruitBeam: false, searchBeam: false, beamTroops: ['Karui/KaruiTrawler']
    })
    expect(next.atlasNav.probeEnabled).toBe(false)
    expect(next.atlasNav.starredTroops).toEqual(['Vampire/ExecratusSpear'])
    rerender(view(next))
    expect(screen.getByText('已选 1 种')).toBeTruthy()
    expect(screen.getByText('先开启 HUD 并打开异界以识别据点')).toBeTruthy()
    expect(screen.getByText('需应用补丁并重启游戏')).toBeTruthy()
    expect(screen.queryByText(/◆/)).toBeNull()
    rerender(view({ ...next, appliedAtlasMarks: next.atlasMarks }))
    expect(screen.queryByText('需应用补丁并重启游戏')).toBeNull()
    fireEvent.click(toggle())
    const cleared = save.mock.calls.at(-1)![0]
    expect(cleared.atlasMarks.conquerors.beamTroops).toEqual([])
    expect(cleared.atlasMarks.conquerors.selectedRecruitBeam).toBe(false)
    rerender(view(cleared))
    expect(screen.getByText('需应用补丁并重启游戏')).toBeTruthy()
  })

  it('按兵种开关搜索光柱并保存颜色，不更改原关注、探针或全部招募设置', () => {
    const onSave = vi.fn()
    const view = (settings: AppSettings) => <AtlasMarksView lang="cn" settings={settings} onSaveSettings={onSave} />
    const { rerender } = render(view({ ...BASE_SETTINGS, atlasNav: normalizeAtlasNavConfig({
      staticFallback: { ...normalizeAtlasNavConfig(null).staticFallback, selectedRecruitBeam: false }
    }) }))
    fireEvent.click(screen.getByRole('tab', { name: '异界导航' }))
    fireEvent.click(screen.getByRole('button', { name: '招募兵种' }))
    fireEvent.change(screen.getByPlaceholderText(/搜索兵种/), { target: { value: 'Trawler' } })
    const toggle = () => screen.getByRole('switch', { name: /拖网者搜索光柱/ })
    fireEvent.click(toggle())
    const enabled = onSave.mock.calls.at(-1)![0]
    expect(enabled.atlasNav.beamTroops).toEqual(['Karui/KaruiTrawler'])
    expect(enabled.atlasNav.starredTroops).toEqual(['Vampire/ExecratusSpear'])
    expect(enabled.atlasNav.probeEnabled).toBe(false)
    expect(enabled.atlasNav.jumpMode).toBe('safe-drag')
    expect(enabled.atlasMarks.conquerors).toMatchObject({ recruitBeam: false, searchBeam: true })
    rerender(view(enabled))
    expect(toggle().getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('button', { name: /复制游戏搜索词 ◆ · 1 种/ })).toBeTruthy()
    fireEvent.click(toggle())
    const cleared = onSave.mock.calls.at(-1)![0]
    expect(cleared.atlasNav.beamTroops).toEqual([])
    rerender(view(cleared))
    expect(toggle().getAttribute('aria-checked')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: '原生光柱与着色' }))
    const input = screen.getByLabelText('游戏内搜索命中颜色')
    fireEvent.change(input, { target: { value: '#e840a2' } })
    const tinted = onSave.mock.calls.at(-1)![0]
    expect(tinted.atlasNav.staticFallback.beamColors.search).toBe('#e840a2')
    expect(tinted.atlasMarks.conquerors.beamColors.search).toBe('#e840a2')
    rerender(view(tinted))
    fireEvent.click(screen.getByRole('button', { name: '恢复默认颜色' }))
    const reset = onSave.mock.calls.at(-1)![0]
    expect(reset.atlasMarks.conquerors.beamColors).toEqual({
      search: '#c65b39', hideout: '#d9041f', recruit: '#da0862', map: '#871ce2'
    })
    rerender(view(reset))
    fireEvent.click(screen.getByRole('combobox', { name: '招募光柱过滤器配色' }))
    fireEvent.mouseDown(screen.getByRole('option', { name: 'B · 紫' }))
    expect(onSave.mock.calls.at(-1)![0].atlasMarks.conquerors.beamColors.recruit).toBe('#871ce2')
  })

  it('切到异界导航页签支持藏身处、招募兵种搜索关注、小地图设置与零内存兜底同步', () => {
    const onSave = vi.fn()
    render(<AtlasMarksView lang="cn" settings={BASE_SETTINGS} onSaveSettings={onSave} />)

    fireEvent.click(screen.getByRole('tab', { name: '异界导航' }))
    expect(screen.getByRole('radiogroup', { name: '异界导航分区' })).toBeTruthy()
    expect(screen.getByPlaceholderText(/搜索奖励/)).toBeTruthy()

    // 切到招募兵种分段并搜索咒逐者长斧手
    fireEvent.click(screen.getByRole('button', { name: '招募兵种' }))
    const troopSearch = screen.getByPlaceholderText(/咒逐者长斧手/)
    fireEvent.change(troopSearch, { target: { value: '咒逐者长斧手' } })
    expect(screen.getAllByText('咒逐者长斧手').length).toBeGreaterThan(0)

    // 切到小地图与跳转分段并切换跳转模式显示风险提示
    fireEvent.click(screen.getByRole('button', { name: '小地图与跳转' }))
    const more = screen.getByText('高级设置')
    expect(more.closest('details')?.open).toBe(false)
    fireEvent.click(more)
    expect(screen.getByRole('switch', { name: /隐藏 0 余量/ }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: '标签式镜头直跳' }))
    expect(onSave).toHaveBeenCalled()
    expect(onSave.mock.calls.at(-1)?.[0].atlasNav?.jumpMode).toBe('camera-write')

    // 切到原生光柱与着色并开启藏身处掉落光柱，确认同步写入 atlasMarks.conquerors 且不渲染 2D 贴图光柱开关
    fireEvent.click(screen.getByRole('button', { name: '原生光柱与着色' }))
    const sw = screen.getByRole('switch', { name: /玩家藏身处光柱/ })
    fireEvent.click(sw)
    const lastSaved = onSave.mock.calls.at(-1)?.[0]
    expect(lastSaved?.atlasNav?.staticFallback.hideoutBeam).toBe(true)
    expect(lastSaved?.atlasMarks?.conquerors?.hideoutBeam).toBe(true)
    expect(lastSaved?.atlasMarks?.conquerors?.recruitBeam).toBe(false)
    expect(screen.queryByRole('switch', { name: /锁钉掉落光柱/ })).toBeNull()
    fireEvent.click(screen.getByText('高级设置'))
    expect(screen.getByRole('switch', { name: /已关注招募兵种着色/ })).toBeTruthy()
  })
})
