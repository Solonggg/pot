// @vitest-environment jsdom
/**
 * 热门 Build 视图交互测试：双轨切换、阶段切换、搜索、收藏、模拟做装/正则/过滤器桥接、.build 导出与 PoB2 导入弹窗。
 * author: wangjie
 */
import { describe, it, expect, vi, beforeEach, afterEach, beforeAll } from 'vitest'
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import initSqlJs from 'sql.js'
import { loadGameData } from '@shared/gamedb/load'
import { initGameData } from '@/modifier/init'
import { BuildsView } from '@/views/BuildsView'
import { useAppStore } from '@/store'
import { DEFAULT_BUILD_USER_STATE } from '@shared/builds'
import type { AppSettings } from '@shared/auth'

const DB_PATH = resolve(__dirname, '../../../../shared/data/game.db')

beforeAll(async () => {
  const SQL = await initSqlJs()
  const db = new SQL.Database(readFileSync(DB_PATH))
  try {
    initGameData(loadGameData(db))
  } finally {
    db.close()
  }
})

let exportMock: ReturnType<typeof vi.fn>
let openExtMock: ReturnType<typeof vi.fn>
let saveStateMock: ReturnType<typeof vi.fn>
let saveSettingsMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  exportMock = vi.fn(async () => ({ ok: true, fileName: 'deadeye-fire-ice-shot-starter.build', filePath: '/tmp/a.build' }))
  openExtMock = vi.fn(async () => ({ ok: true }))
  saveStateMock = vi.fn(async (st) => st)
  saveSettingsMock = vi.fn(async (s: AppSettings) => s)

  Object.defineProperty(window, 'pot', {
    configurable: true,
    value: {
      platform: 'darwin',
      settings: { save: saveSettingsMock },
      prices: { leagueChanged: vi.fn() },
      builds: {
        state: vi.fn(async () => ({ ...DEFAULT_BUILD_USER_STATE })),
        saveState: saveStateMock,
        prices: vi.fn(async () => ({
          league: 'Conquerors of Wraeclast',
          syncedAt: '2026-12-16T00:00:00Z',
          divinePrice: 120,
          byNameLower: {
            headhunter: { nameEn: 'Headhunter', priceEx: 4800, quantity: 20, history: [] }
          }
        })),
        importPob: vi.fn(async () => ({ ok: false, error: 'invalid' })),
        exportIngame: exportMock,
        openExternal: openExtMock
      }
    }
  })

  useAppStore.setState({
    view: 'builds',
    lang: 'cn',
    league: 'Conquerors of Wraeclast',
    pendingCraftBridge: null,
    pendingRegexBridge: null,
    pendingFilterRuleId: null
  })
})

afterEach(() => {
  cleanup()
})

describe('BuildsView', () => {
  it('默认展示 Season 1.0 当季验证列表，支持切换 Standard 与拼音/中文搜索', async () => {
    render(<BuildsView lang="cn" />)

    expect(screen.getByRole('heading', { name: '武器大师剔骨瞬闪' })).toBeTruthy()
    expect(screen.getByText(/本季核心改动/)).toBeTruthy()
    expect(screen.getByText('天赋树与涂油')).toBeTruthy()
    expect(screen.getByText('推荐项链涂油')).toBeTruthy()

    // 默认选中「毕业」阶段，且阶段页签顺序为 毕业 → 异界 → 开荒
    const bisTab = screen.getByRole('tab', { name: /毕业/ })
    expect(bisTab.getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('tab', { name: /异界/ })).toBeTruthy()
    expect(screen.getByRole('tab', { name: /开荒/ })).toBeTruthy()
    const stageTabLabels = screen.getAllByRole('tab').map((el) => (el.textContent || '').trim()).filter((t) => /^(毕业|异界|开荒)/.test(t))
    expect(stageTabLabels.map((t) => t.slice(0, 2))).toEqual(['毕业', '异界', '开荒'])

    // 技能行不展示「剔骨毕业六连」等冗长标题，仅列出技能石与辅助石并标注关键
    expect(screen.queryByText(/毕业六连/)).toBeNull()
    expect(screen.getAllByText('关键').length).toBeGreaterThan(0)

    // 装备栏按主手武器 → 武器组 II → 武器组 II 副手 → 头盔顺序展示（剔骨瞬闪含双武器组绿牙 + 坚毅颂歌）
    const gearSlots = Array.from(document.querySelectorAll('.bd-slot-pos')).map((el) => (el.textContent || '').trim())
    expect(gearSlots.length).toBeGreaterThanOrEqual(8)
    expect(gearSlots.slice(0, 4)).toEqual(['主手武器', '武器组 II', '武器组 II 副手', '头盔'])

    // 页面排版顺序校验：技能 → 装备 → 天赋
    const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent || '')
    const iSkills = headings.findIndex((t) => t.includes('技能'))
    const iGear = headings.findIndex((t) => t.includes('装备'))
    const iPassive = headings.findIndex((t) => t.includes('天赋'))
    expect(iSkills).toBeGreaterThanOrEqual(0)
    expect(iGear).toBeGreaterThan(iSkills)
    expect(iPassive).toBeGreaterThan(iGear)

    // 拼音首字母搜索巫妖
    const search = screen.getByRole('searchbox')
    fireEvent.change(search, { target: { value: 'wyjh' } })
    expect(screen.getByRole('heading', { name: '巫妖精华吸取瘟疫' })).toBeTruthy()
    fireEvent.change(search, { target: { value: '' } })

    // 切到 Standard 常驻经典轨道：1.0 起建立 BD 库，常驻区待 2.0 归档 1.0 时填充
    fireEvent.click(screen.getByRole('tab', { name: '常驻经典' }))
    expect(screen.queryByText(/本季核心改动/)).toBeNull()
    expect(screen.getAllByText('暂无常驻归档').length).toBeGreaterThan(0)
  })

  it('支持切换阶段、一键跳转模拟做装 / 正则工具 / 过滤器以及导出 .build', async () => {
    render(<BuildsView lang="cn" />)

    // 默认已选中毕业阶段并看到 Headhunter 实时估价；支持切到异界再切回毕业
    await waitFor(() => {
      expect(screen.getAllByText('40d').length).toBeGreaterThan(0)
    })
    fireEvent.click(screen.getByRole('tab', { name: /开荒/ }))
    fireEvent.click(screen.getByRole('tab', { name: /毕业/ }))
    await waitFor(() => {
      expect(screen.getAllByText('40d').length).toBeGreaterThan(0)
    })

    // 点击黄装槽的「模拟做装 →」触发 CraftSim 桥接
    const craftBtns = screen.getAllByRole('button', { name: /模拟做装/ })
    fireEvent.click(craftBtns[0])
    expect(useAppStore.getState().view).toBe('craftsim')
    expect(useAppStore.getState().pendingCraftBridge?.baseCode).toBe('Two Hand Sword')

    // 点击「全屏天赋树」打开官网级原生 Canvas 模态
    fireEvent.click(screen.getAllByRole('button', { name: /全屏天赋树/ })[0])
    expect(screen.getByRole('dialog', { name: '全屏天赋树' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /关闭/ }))

    // 点击「生成避坑洗图正则 →」触发 Regex 桥接
    fireEvent.click(screen.getByRole('button', { name: /生成避坑洗图正则/ }))
    expect(useAppStore.getState().view).toBe('regex')
    expect(useAppStore.getState().pendingRegexBridge?.scene).toBe('waystone')
    expect(useAppStore.getState().pendingRegexBridge?.exclude).toBe(true)

    // 点击「导出游戏 .build」调用主进程导出
    fireEvent.click(screen.getByRole('button', { name: '导出游戏 .build' }))
    await waitFor(() => expect(exportMock).toHaveBeenCalledTimes(1))

    // 点击「同步底材高亮到过滤器」写回设置并跳转过滤器
    fireEvent.click(screen.getByRole('button', { name: '同步底材高亮到过滤器' }))
    await waitFor(() => expect(saveSettingsMock).toHaveBeenCalledTimes(1))
    expect(useAppStore.getState().view).toBe('filter')
    expect(useAppStore.getState().pendingFilterRuleId).toBe('build-gear')
  })

  it('支持收藏并打开 PoB2 导入弹窗', async () => {
    render(<BuildsView lang="cn" />)

    fireEvent.click(screen.getByRole('button', { name: /☆ 收藏/ }))
    await waitFor(() => expect(saveStateMock).toHaveBeenCalled())

    fireEvent.click(screen.getByRole('button', { name: '导入 PoB2 / pobb.in' }))
    expect(screen.getByRole('dialog', { name: '导入 PoB2 / pobb.in 分享码' })).toBeTruthy()
  })
})
