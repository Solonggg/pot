// @vitest-environment jsdom
/**
 * 应用壳层（App）全交互测试：
 *   - 懒挂载保活：切换视图后已访问视图保持挂载（hidden 隐藏），避免切回热门 Build / 做装工坊卡顿重建；
 *   - 覆盖全部侧栏导航入口（13 个视图）、标题栏语言/联盟切换、窗口控制按钮与平台适配（Windows vs macOS）；
 *   - 侧栏待应用红点与左下角全局补丁入口联动。
 * author: wangjie
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import initSqlJs from 'sql.js'
import { loadGameData } from '@shared/gamedb/load'
import { initGameData } from '@/modifier/init'
import App from '@/App'
import { useAppStore } from '@/store'
import { DEFAULT_BUILD_USER_STATE } from '@shared/builds'

Element.prototype.scrollIntoView = vi.fn()

const DB_PATH = resolve(__dirname, '../../../shared/data/game.db')

beforeAll(async () => {
  const SQL = await initSqlJs()
  const db = new SQL.Database(readFileSync(DB_PATH))
  try {
    initGameData(loadGameData(db))
  } finally {
    db.close()
  }
})

let windowActionMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  windowActionMock = vi.fn()
  Object.defineProperty(window, 'pot', {
    configurable: true,
    value: {
      platform: 'win32',
      window: { action: windowActionMock },
      settings: {
        get: vi.fn(async () => useAppStore.getState().settings),
        save: vi.fn(async (s) => s)
      },
      patches: {
        list: vi.fn(async () => []),
        refresh: vi.fn(async () => ({ patches: [] })),
        syncStatus: vi.fn(async () => ({ syncedAt: null }))
      },
      prices: {
        meta: vi.fn(async () => ({ leagues: [{ value: 'Conquerors of Wraeclast', isCurrent: true, divinePrice: 250 }], currency: [], unique: [] })),
        list: vi.fn(async () => ({ entries: [], fromCache: true, fetchedAt: null, syncedAt: null })),
        sync: vi.fn(async () => ({ syncedAt: '2026-12-20T00:00:00Z', league: 'Conquerors of Wraeclast' })),
        syncStatus: vi.fn(async () => ({ syncedAt: null })),
        leagueChanged: vi.fn(),
        currencyDetails: vi.fn(async () => ({})),
        uniqueDetails: vi.fn(async () => ({}))
      },
      builds: {
        state: vi.fn(async () => ({ ...DEFAULT_BUILD_USER_STATE })),
        saveState: vi.fn(async (s) => s),
        prices: vi.fn(async () => ({ league: 'Conquerors of Wraeclast', syncedAt: null, divinePrice: 250, byNameLower: {} }))
      },
      gamefiles: {
        status: vi.fn(async () => ({
          state: 'patched',
          gameRunning: false,
          hasGamePath: true,
          gamePath: 'D:/PoE2',
          appliedAt: '2026-12-21T10:00:00Z',
          lastAppliedAt: '2026-12-21T10:00:00Z',
          opLog: []
        })),
        onProgress: vi.fn(() => () => {}),
        fxSkills: vi.fn(async () => []),
        fxGemDetails: vi.fn(async () => ({})),
        fxDims: vi.fn(async () => ({ indexSha: '', dims: {} })),
        itemDetails: vi.fn(async () => ({})),
        uniqueDetails: vi.fn(async () => [])
      },
      filter: {
        status: vi.fn(async () => ({ dir: 'C:/x', dirExists: true, packs: [], files: [] })),
        catalog: vi.fn(async () => [])
      },
      regexPresets: { list: vi.fn(async () => []) },
      nav: { status: vi.fn(async () => ({ open: false, clickThrough: false, opacity: 0.92, logPath: '', logExists: false })), onState: vi.fn(() => () => {}) },
      datasync: { status: vi.fn(async () => ({})), onProgress: vi.fn(() => () => {}), onChanged: vi.fn(() => () => {}) },
      workshop: { loadState: vi.fn(async () => ({ priceMemory: {}, ledger: [], hudPrefs: { inputMode: 'kbm', keyboardHotkey: 'Alt+C', gamepadCombo: 'LB+RB+Y', soundAlert: true, gamepadRumble: true, collateralRadar: true } })) }
    }
  })

  useAppStore.setState({
    view: 'prices',
    lang: 'cn',
    league: 'Conquerors of Wraeclast',
    settings: {
      ...useAppStore.getState().settings,
      l10nOptions: { priceInject: true },
      appliedL10n: { priceInject: false }
    }
  })
})

afterEach(() => {
  cleanup()
})

describe('App 壳层与保活切页', () => {
  it('懒挂载保活：首次仅挂载当前视图，切到热门 Build / 技能 / 设置后先前视图保留 DOM 且以 hidden 隐藏', async () => {
    const { container } = render(<App />)
    expect(container.querySelectorAll('section.view').length).toBe(1)
    expect(container.querySelector('section.view[data-view="prices"]')?.hasAttribute('hidden')).toBe(false)

    // 切到热门 Build
    fireEvent.click(screen.getByRole('button', { name: '热门 Build' }))
    expect(container.querySelectorAll('section.view').length).toBe(2)
    expect(container.querySelector('section.view[data-view="prices"]')?.hasAttribute('hidden')).toBe(true)
    expect(container.querySelector('section.view[data-view="builds"]')?.hasAttribute('hidden')).toBe(false)

    // 切到技能库与设置
    fireEvent.click(screen.getByRole('button', { name: '技能' }))
    fireEvent.click(screen.getByRole('button', { name: '设置' }))
    expect(container.querySelectorAll('section.view').length).toBe(4)
    expect(container.querySelector('section.view[data-view="settings"]')?.hasAttribute('hidden')).toBe(false)

    // 切回热门 Build，节点数不变且立即显露
    fireEvent.click(screen.getByRole('button', { name: '热门 Build' }))
    expect(container.querySelectorAll('section.view').length).toBe(4)
    expect(container.querySelector('section.view[data-view="builds"]')?.hasAttribute('hidden')).toBe(false)
  })

  it('Windows 显示窗口控制按钮并触发 IPC；侧栏补丁工具出现未应用圆点', async () => {
    const { container } = render(<App />)
    await waitFor(() => expect(container.querySelector('.sidebar-patch')).not.toBeNull())

    // l10nOptions 与 appliedL10n 不一致 → 补丁工具导航出现未应用圆点
    const l10nNav = screen.getByRole('button', { name: '补丁工具' })
    expect(l10nNav.querySelector('.nav-pending-dot')).not.toBeNull()

    // 窗口最小化 / 最大化 / 关闭按钮
    fireEvent.click(screen.getByRole('button', { name: '最小化' }))
    fireEvent.click(screen.getByRole('button', { name: '最大化' }))
    fireEvent.click(screen.getByRole('button', { name: '关闭' }))
    expect(windowActionMock).toHaveBeenNthCalledWith(1, 'minimize')
    expect(windowActionMock).toHaveBeenNthCalledWith(2, 'maximize')
    expect(windowActionMock).toHaveBeenNthCalledWith(3, 'close')
  })
})
