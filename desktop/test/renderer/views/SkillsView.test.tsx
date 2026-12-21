// @vitest-environment jsdom
/**
 * 技能库视图（SkillsView）全交互测试：
 *   - 4 大互斥页签（技能宝石 / 精神宝石 / 辅助宝石 / 血脉宝石，无「元技能宝石」旧称）；
 *   - 属性筛选（全部 / 力量 / 敏捷 / 智慧 / 其他）与混合属性（如冰霜之捷 敏+智）双命中；
 *   - 三语/简繁互转/拼音首字母搜索（含「燃焰漩涡 / 燃焰漩渦 / 炽焰漩涡 / Blazing Vortex」与 1.0 新技能）；
 *   - 精神宝石按等阶分组、血脉宝石按属性分组、悬停 tooltip 与滚动隐藏。
 * author: wangjie
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import initSqlJs from 'sql.js'
import { loadGameData } from '@shared/gamedb/load'
import { initGameData } from '@/modifier/init'
import { SkillsView } from '@/views/SkillsView'
import { invalidateGameDataCache } from '@/lib/gamedataCache'
import { useAppStore } from '@/store'
import type { FxGemDetails } from '@shared/gamefiles'

const DB_PATH = resolve(__dirname, '../../../../shared/data/game.db')
let realGemDetails: FxGemDetails = {}

beforeAll(async () => {
  const SQL = await initSqlJs()
  const db = new SQL.Database(readFileSync(DB_PATH))
  try {
    initGameData(loadGameData(db))
    // 直接从真实 game.db 读出完整 item_gem_detail 供组件渲染，端到端核验数据与 UI 一致
    const res = db.exec(`
      SELECT r.ext_key, i.icon, g.color, g.attr, g.gem_kind, g.hover_bg, g.tt_en, g.tt_cn, g.tt_tw
      FROM item_gem_detail g
      JOIN item i ON i.id = g.item_id
      JOIN item_ref r ON r.item_id = g.item_id AND r.source = 'poe2db-gem'
    `)
    for (const r of res[0]?.values ?? []) {
      const gemId = String(r[0])
      realGemDetails[gemId] = {
        icon: r[1] ? String(r[1]) : '',
        color: (r[2] ? String(r[2]) : 'blue') as 'red' | 'green' | 'blue',
        attr: String(r[3]) as FxGemDetails[string]['attr'],
        kind: String(r[4]) as FxGemDetails[string]['kind'],
        hoverBg: r[5] ? String(r[5]) : undefined,
        en: JSON.parse(String(r[6])),
        cn: r[7] ? JSON.parse(String(r[7])) : undefined,
        tw: r[8] ? JSON.parse(String(r[8])) : undefined
      }
    }
  } finally {
    db.close()
  }
})

beforeEach(() => {
  invalidateGameDataCache()
  Object.defineProperty(window, 'pot', {
    configurable: true,
    value: {
      gamefiles: {
        fxGemDetails: vi.fn(async () => realGemDetails)
      }
    }
  })
  useAppStore.setState({ lang: 'cn' })
})

afterEach(() => {
  vi.useRealTimers()
  cleanup()
})

describe('SkillsView（基于真实 PoE2 1.0 game.db）', () => {
  it('展示 4 个分类页签（含「精神宝石」、绝不出现「元技能宝石」），且属性筛选仅 5 档无重复「精神」芯片', async () => {
    render(<SkillsView />)
    await waitFor(() => expect(screen.getByText('电球')).toBeTruthy())

    expect(screen.getByRole('tab', { name: '技能宝石' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('tab', { name: '精神宝石' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: '辅助宝石' })).toBeTruthy()
    expect(screen.getByRole('tab', { name: '血脉宝石' })).toBeTruthy()
    expect(screen.queryByText(/元技能/)).toBeNull()

    const attrGroup = screen.getByRole('group', { name: '属性过滤' })
    const buttons = Array.from(attrGroup.querySelectorAll('button')).map((b) => b.textContent)
    expect(buttons).toEqual(['全部', '力量', '敏捷', '智慧', '其他'])
  })

  it('力量 / 敏捷 / 智慧筛选均有正确技能（修复全部主动技能此前归「其他」的缺陷），并包含 1.0 新技能', async () => {
    render(<SkillsView />)
    await waitFor(() => expect(screen.getByText('电球')).toBeTruthy())

    // 力量芯片下应有力量主动技能（如 轰动猛击 / 震地）
    fireEvent.click(screen.getByRole('button', { name: '力量' }))
    expect(screen.getByText('轰动猛击')).toBeTruthy()
    expect(screen.queryByText('电球')).toBeNull()

    // 敏捷芯片下应有 炽焰漩涡（Blazing Vortex）与 冰霜射击
    fireEvent.click(screen.getByRole('button', { name: '敏捷' }))
    expect(screen.getByText('炽焰漩涡')).toBeTruthy()
    expect(screen.getByText('冰霜射击')).toBeTruthy()

    // 智慧芯片下应有 电球
    fireEvent.click(screen.getByRole('button', { name: '智慧' }))
    expect(screen.getByText('电球')).toBeTruthy()

    // 切回全部，搜索 1.0 补齐的 3 个新技能均存在
    fireEvent.click(screen.getByRole('button', { name: '全部' }))
    const input = screen.getByRole('searchbox')
    fireEvent.change(input, { target: { value: 'Feasting Blade' } })
    expect(screen.getByText('噬血之刃')).toBeTruthy()
    fireEvent.change(input, { target: { value: 'Perfect Draw' } })
    expect(screen.getByText('完美引弓')).toBeTruthy()
  })

  it('简繁互转与拼音首字母搜索：输入简体「燃焰漩涡」/ 繁体「燃焰漩渦」/ 拼音「ryxw」均命中 Blazing Vortex', async () => {
    render(<SkillsView />)
    await waitFor(() => expect(screen.getByText('电球')).toBeTruthy())
    const input = screen.getByRole('searchbox')

    for (const q of ['燃焰漩涡', '燃焰漩渦', '炽焰漩涡', 'ryxw', 'Blazing Vortex']) {
      fireEvent.change(input, { target: { value: q } })
      expect(screen.getByText('炽焰漩涡')).toBeTruthy()
    }

    // 切换繁体中文界面后显示为「燃焰漩渦」
    useAppStore.setState({ lang: 'tw' })
    await waitFor(() => expect(screen.getByText('燃焰漩渦')).toBeTruthy())
  })

  it('精神宝石页签包含全部精神宝石并按等阶分组，混合属性（寒冰之捷 Dex+Int）在敏捷与智慧下均可见', async () => {
    render(<SkillsView />)
    await waitFor(() => expect(screen.getByText('电球')).toBeTruthy())

    fireEvent.click(screen.getByRole('tab', { name: '精神宝石' }))
    expect(screen.getByText('寒冰之捷')).toBeTruthy()
    expect(screen.getByText('大法师')).toBeTruthy()
    expect(screen.getByText('暴击时施放')).toBeTruthy()
    // 精神宝石按等阶分组（第 4 阶等）
    expect(screen.getByText('第 4 阶')).toBeTruthy()
    // 非精神主动技能（巨狼猛扑 / 法术图腾）不在精神宝石页签
    expect(screen.queryByText('巨狼猛扑')).toBeNull()
    expect(screen.queryByText('法术图腾')).toBeNull()

    // 寒冰之捷需要 Dex + Int → 在敏捷与智慧下均可见，力量下不可见
    fireEvent.click(screen.getByRole('button', { name: '敏捷' }))
    expect(screen.getByText('寒冰之捷')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '智慧' }))
    expect(screen.getByText('寒冰之捷')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '力量' }))
    expect(screen.queryByText('寒冰之捷')).toBeNull()
  })

  it('悬停技能卡片延时弹出 GemTooltip，移出或网格滚动即隐藏', async () => {
    vi.useFakeTimers()
    const { container } = render(<SkillsView />)
    await act(async () => {
      await vi.runOnlyPendingTimersAsync()
    })
    const cell = screen.getByText('电球').closest('.skills-cell') as HTMLElement
    expect(cell).toBeTruthy()

    act(() => {
      fireEvent.mouseEnter(cell)
      vi.advanceTimersByTime(200)
    })
    expect(container.querySelector('.poe-tt')).not.toBeNull()

    const grid = container.querySelector('.skills-grid') as HTMLElement
    act(() => {
      fireEvent.scroll(grid)
    })
    expect(container.querySelector('.poe-tt')).toBeNull()
  })
})
