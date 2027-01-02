// @vitest-environment jsdom
/**
 * 侧栏全局补丁入口（SidebarPatchDock）测试：
 *   - 已套用/待套用数据明细标签（物价、小地图、异界全亮、视距、字体、换界石/碑牌/地图/探险、技能特效）；
 *   - 上次应用时间记录与直接展示（含浮层内完整分域明细 + 操作日志）；
 *   - 全部 6 种状态、应用进度条、还原、弹层关闭（Esc / 外部点击）。
 * author: wangjie
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { SidebarPatchDock, summarizePatchModules } from '@/components/SidebarPatchDock'
import { useAppStore } from '@/store'
import type { AppSettings } from '@shared/auth'
import type { GamePatchStatus } from '@shared/gamefiles'

const BASE_SETTINGS: AppSettings = {
  defaultLeague: 'Conquerors of Wraeclast',
  displayLang: 'cn',
  translator: 'claude',
  autoSyncPrices: true,
  priceSyncHours: 3,
  gamePath: 'D:/Games/Path of Exile 2',
  gameClient: 'standalone',
  clientLang: 'traditional chinese'
}

const PATCHED_STATUS: GamePatchStatus = {
  state: 'patched',
  gameRunning: false,
  hasGamePath: true,
  gamePath: 'D:/Games/Path of Exile 2',
  appliedAt: '2026-12-21T08:30:00.000Z',
  lastAppliedAt: '2026-12-21T08:30:00.000Z',
  opLog: [
    { ts: '2026-12-21T08:30:00.000Z', op: 'apply', ok: true, domain: 'all', replaced: 142 }
  ]
}

const ZERO_PENDING = {
  atlas: 0,
  l10n: 0,
  fx: 0,
  total: 0,
  navDot: { atlas: false, l10n: false, fx: false }
}

beforeEach(() => {
  useAppStore.setState({
    lang: 'cn',
    view: 'prices',
    settings: { ...BASE_SETTINGS },
    patchStatus: { ...PATCHED_STATUS },
    patchStatusError: false,
    patchBusy: false,
    patchProgress: null,
    patchResult: null
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  cleanup()
})

describe('summarizePatchModules', () => {
  it('已应用态汇总 applied* 数据；未应用态汇总当前勾选待套用数据', () => {
    const s: AppSettings = {
      ...BASE_SETTINGS,
      appliedL10n: {
        priceInject: true,
        minimapReveal: true,
        atlasReveal: true,
        viewDistance: 1.25,
        fontReplace: { preset: 'semibold' }
      },
      appliedFxSkills: ['metadata/effects/spells/arc', 'metadata/effects/spells/spark'],
      l10nOptions: { priceInject: false, minimapReveal: true }
    }
    const applied = summarizePatchModules(s, true)
    expect(applied.mode).toBe('applied')
    expect(applied.byDomain.l10n.map((x) => x.id)).toEqual([
      'priceInject',
      'minimapReveal',
      'atlasReveal',
      'viewDistance',
      'fontReplace'
    ])
    expect(applied.byDomain.fx.map((x) => x.vars?.n)).toEqual([2])

    const queued = summarizePatchModules(s, false)
    expect(queued.mode).toBe('queued')
    expect(queued.byDomain.l10n.map((x) => x.id)).toEqual(['minimapReveal'])

    // 仅含异界玩法关键词（如宏偉之鏡）时，侧栏补丁摘要也应计入自定义过滤模块
    const mechOnly = summarizePatchModules(
      { ...BASE_SETTINGS, atlasMarks: { mapKeywords: ['宏偉之鏡'] } as AppSettings['atlasMarks'] },
      false
    )
    expect(mechOnly.byDomain.atlas.find((x) => x.id === 'maps')?.vars?.n).toBe(1)
  })
})

describe('SidebarPatchDock', () => {
  it('已应用态直接显示套用模块标签（超出 4 个折叠为 +N）与上次应用时间，点击展开分域详情弹层并支持 Esc/点外关闭', () => {
    useAppStore.setState({
      settings: {
        ...BASE_SETTINGS,
        appliedL10n: {
          priceInject: true,
          minimapReveal: true,
          atlasReveal: true,
          viewDistance: 1.5,
          cxTabIcons: true
        },
        appliedFxSkills: ['metadata/effects/spells/arc']
      }
    })
    const { container } = render(<SidebarPatchDock pending={ZERO_PENDING} />)

    // 主卡片内直接可见状态、已套用数据标签、+2 折叠与上次时间
    expect(screen.getByText('已应用')).toBeTruthy()
    expect(screen.getByText('物价')).toBeTruthy()
    expect(screen.getByText('小地图')).toBeTruthy()
    expect(screen.getByText('+2')).toBeTruthy()
    expect(container.querySelector('.sp-time')?.textContent).toMatch(/^上次 \d+\/\d+ \d{2}:\d{2}$/)

    // 点击数据标签区打开弹层：展示完整分域模块 + 操作日志
    fireEvent.click(screen.getByRole('button', { name: '已套用数据' }))
    const dialog = screen.getByRole('dialog', { name: '补丁状态' })
    expect(dialog.textContent).toContain('通货图标')
    expect(dialog.textContent).toContain('特效 1')
    expect(dialog.textContent).toContain('写回 142 个文件')

    // 按 Escape 关闭
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: '补丁状态' })).toBeNull()

    // 再点状态行打开，点外部关闭
    fireEvent.click(screen.getByText('已应用'))
    expect(screen.getByRole('dialog', { name: '补丁状态' })).toBeTruthy()
    fireEvent.mouseDown(document.body)
    expect(screen.queryByRole('dialog', { name: '补丁状态' })).toBeNull()
  })

  it('未设置游戏目录时点击状态跳转到设置页；游戏运行中禁用应用和还原', () => {
    useAppStore.setState({
      patchStatus: { ...PATCHED_STATUS, state: 'unpatched', hasGamePath: false, gamePath: '', appliedAt: null }
    })
    render(<SidebarPatchDock pending={ZERO_PENDING} />)
    fireEvent.click(screen.getByText('未设游戏目录'))
    expect(useAppStore.getState().view).toBe('settings')
    expect((screen.getByRole('button', { name: '应用补丁' }) as HTMLButtonElement).disabled).toBe(true)

    cleanup()
    useAppStore.setState({
      patchStatus: { ...PATCHED_STATUS, gameRunning: true }
    })
    render(<SidebarPatchDock pending={ZERO_PENDING} />)
    expect(screen.getByText('请先关闭游戏')).toBeTruthy()
    expect((screen.getByRole('button', { name: '应用补丁' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '还原' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('支持应用进度条、应用/还原触发、错误反馈与读取失败重试', () => {
    const applySpy = vi.fn(async () => {})
    const restoreSpy = vi.fn(async () => {})
    const refreshSpy = vi.fn(async () => {})
    useAppStore.setState({
      applyAllPatches: applySpy,
      restoreAllPatches: restoreSpy,
      refreshPatchStatus: refreshSpy
    })

    const { rerender } = render(<SidebarPatchDock pending={{ ...ZERO_PENDING, l10n: 2, total: 2 }} />)
    expect(screen.getByText('2 项未应用')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '应用补丁' }))
    expect(applySpy).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: '还原' }))
    expect(restoreSpy).toHaveBeenCalledTimes(1)

    // 进度态显示四段进度条与当前阶段
    useAppStore.setState({ patchBusy: true, patchProgress: { stage: 'transform', done: 3, total: 10 } })
    rerender(<SidebarPatchDock pending={ZERO_PENDING} />)
    expect(screen.getByRole('progressbar', { name: '应用进度' })).toBeTruthy()
    expect(screen.getByText('转换 3/10')).toBeTruthy()

    // 失败态显示对应错误文案
    useAppStore.setState({ patchBusy: false, patchProgress: null, patchResult: { ok: false, errorCode: 'game-running' } })
    rerender(<SidebarPatchDock pending={ZERO_PENDING} />)
    expect(screen.getByText('请先关闭游戏')).toBeTruthy()

    // 状态加载失败点击重试
    useAppStore.setState({ patchStatus: null, patchStatusError: true, patchResult: null })
    rerender(<SidebarPatchDock pending={ZERO_PENDING} />)
    fireEvent.click(screen.getByText('读取失败'))
    expect(refreshSpy).toHaveBeenCalledTimes(1)
  })
})
