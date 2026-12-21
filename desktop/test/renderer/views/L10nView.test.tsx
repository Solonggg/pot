// @vitest-environment jsdom
/**
 * 补丁工具视图（L10nView）交互测试：
 *   - 6 项补丁开关、视距单选芯片、客户端字体预设与本地字体选择/覆盖率提示；
 *   - 开荒导航 HUD 开关、鼠标穿透、透明度挡位与 Client.txt 日志浏览。
 * author: wangjie
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { L10nView } from '@/views/L10nView'
import { useAppStore } from '@/store'
import type { AppSettings } from '@shared/auth'
import type { NavHudState } from '@shared/ipc'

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

const HUD_INIT: NavHudState = {
  open: false,
  clickThrough: false,
  opacity: 0.92,
  logPath: 'D:/Games/PoE2/logs/Client.txt',
  logExists: true,
  detectedZone: 'Clearfell',
  areaId: 'G1_1',
  lang: 'cn'
}

let browseFontMock: ReturnType<typeof vi.fn>
let navToggleMock: ReturnType<typeof vi.fn>
let navSetOptsMock: ReturnType<typeof vi.fn>
let navBrowseLogMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  browseFontMock = vi.fn(async () => ({
    ok: true,
    path: 'C:/Fonts/NotoSans.ttf',
    family: 'Noto Sans',
    twCoverage: { covered: 500, total: 500, missing: '' }
  }))
  navToggleMock = vi.fn(async () => ({ ...HUD_INIT, open: true }))
  navSetOptsMock = vi.fn(async (patch: Partial<NavHudState>) => ({ ...HUD_INIT, ...patch }))
  navBrowseLogMock = vi.fn(async () => null)

  Object.defineProperty(window, 'pot', {
    configurable: true,
    value: {
      game: { browseFont: browseFontMock },
      nav: {
        status: vi.fn(async () => HUD_INIT),
        onState: vi.fn(() => () => {}),
        toggle: navToggleMock,
        setOptions: navSetOptsMock,
        browseLog: navBrowseLogMock
      }
    }
  })
  useAppStore.setState({ lang: 'cn', patchBusy: false })
})

afterEach(() => {
  cleanup()
})

describe('L10nView', () => {
  it('切换补丁开关、视距倍率与客户端字体预设均立即保存', async () => {
    const onSave = vi.fn()
    render(<L10nView settings={BASE_SETTINGS} onSaveSettings={onSave} />)

    // 开启「显示物品物价」
    fireEvent.click(screen.getByRole('switch', { name: '显示物品物价' }))
    expect(onSave).toHaveBeenLastCalledWith(
      expect.objectContaining({ l10nOptions: expect.objectContaining({ priceInject: true }) })
    )

    // 选择视距 1.25×
    fireEvent.click(screen.getByRole('radio', { name: '1.25×' }))
    expect(onSave).toHaveBeenLastCalledWith(
      expect.objectContaining({ l10nOptions: expect.objectContaining({ viewDistance: 1.25 }) })
    )

    // 切换自定义字体并浏览选择本地 .ttf
    fireEvent.click(screen.getByRole('radio', { name: '自定义字体' }))
    fireEvent.click(screen.getByRole('button', { name: '选择 .ttf / .otf…' }))
    await waitFor(() => expect(browseFontMock).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByText(/繁中字形完整覆盖/)).toBeTruthy())
    expect(onSave).toHaveBeenLastCalledWith(
      expect.objectContaining({
        l10nOptions: expect.objectContaining({
          fontReplace: { preset: 'custom', customPath: 'C:/Fonts/NotoSans.ttf', customFamily: 'Noto Sans' }
        })
      })
    )
  })

  it('开荒导航 HUD：开关浮窗、鼠标穿透、透明度档位与日志选择全部联通 IPC', async () => {
    render(<L10nView settings={BASE_SETTINGS} onSaveSettings={vi.fn()} />)
    await waitFor(() => expect(screen.getByText('已连接')).toBeTruthy())
    expect(screen.getByText(/最近进图：Clearfell/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /开启浮窗/ }))
    await waitFor(() => expect(navToggleMock).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.getByText('已开启')).toBeTruthy())

    fireEvent.click(screen.getByRole('switch', { name: /鼠标穿透/ }))
    await waitFor(() => expect(navSetOptsMock).toHaveBeenCalledWith({ clickThrough: true }))

    fireEvent.click(screen.getByRole('radio', { name: '80%' }))
    await waitFor(() => expect(navSetOptsMock).toHaveBeenCalledWith({ opacity: 0.8 }))

    fireEvent.click(screen.getByRole('button', { name: '选择日志…' }))
    expect(navBrowseLogMock).toHaveBeenCalledTimes(1)
  })
})
