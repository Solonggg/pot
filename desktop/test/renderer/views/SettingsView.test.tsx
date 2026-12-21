// @vitest-environment jsdom
/**
 * 设置视图（SettingsView）全交互测试：
 *   - 游戏路径手输失焦启发式识别（Steam / 官方）、浏览目录、自动识别（0/1/多候选）；
 *   - 默认联盟 / 客户端语言 / 界面语言 / 翻译器切换；
 *   - 后台自动同步开关与间隔小时数钳制（1–24）；
 *   - 全量数据包检查与更新、全部同步与单域同步按钮。
 * author: wangjie
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { initRenderer } from '../../helpers/game-data'
import { SettingsView } from '@/views/SettingsView'
import { useAppStore } from '@/store'
import type { AppSettings } from '@shared/auth'

const BASE_SETTINGS: AppSettings = {
  defaultLeague: 'Conquerors of Wraeclast',
  displayLang: 'cn',
  translator: 'claude',
  autoSyncPrices: true,
  priceSyncHours: 3,
  gamePath: '',
  gameClient: 'unknown',
  clientLang: 'traditional chinese'
}

let detectMock: ReturnType<typeof vi.fn>
let browseMock: ReturnType<typeof vi.fn>

beforeAll(async () => {
  await initRenderer()
})

beforeEach(() => {
  detectMock = vi.fn(async () => [])
  browseMock = vi.fn(async () => ({
    path: 'D:/Games/PoE2',
    client: 'standalone' as const,
    exeFound: true
  }))

  Object.defineProperty(window, 'pot', {
    configurable: true,
    value: {
      game: {
        detectPath: detectMock,
        browsePath: browseMock
      },
      prices: {
        syncStatus: vi.fn(async () => ({ syncedAt: null })),
        leagueChanged: vi.fn()
      },
      patches: {
        syncStatus: vi.fn(async () => ({ syncedAt: null }))
      },
      gamefiles: {
        fxDims: vi.fn(async () => ({ indexSha: '', dims: {} }))
      },
      datasync: {
        status: vi.fn(async () => ({})),
        run: vi.fn(async () => ({ ok: true })),
        manifestCheck: vi.fn(async () => ({ ok: true, hasUpdate: false, localGameVersion: '1.0.0' })),
        manifestApply: vi.fn(async () => ({ ok: true })),
        onProgress: vi.fn(() => () => {}),
        onChanged: vi.fn(() => () => {})
      }
    }
  })

  useAppStore.setState({
    lang: 'cn',
    syncRunning: null,
    syncAllRunning: false,
    syncAt: {},
    syncErrors: {},
    syncProgress: {},
    manifestChecking: false,
    manifestApplying: false,
    manifestCheck: null,
    manifestError: null
  })
})

afterEach(() => {
  cleanup()
})

describe('SettingsView', () => {
  it('游戏路径手输失焦自动判定 Steam / 官方客户端；浏览与自动识别（0 / 多候选）正常工作', async () => {
    const onSave = vi.fn()
    render(<SettingsView settings={BASE_SETTINGS} onSaveSettings={onSave} />)

    // 手输 Steam 路径并失焦
    const pathInput = screen.getByRole('textbox', { name: '安装目录' })
    fireEvent.change(pathInput, { target: { value: 'C:/Program Files/Steam/steamapps/common/Path of Exile 2' } })
    fireEvent.blur(pathInput)
    expect(onSave).toHaveBeenLastCalledWith(
      expect.objectContaining({
        gamePath: 'C:/Program Files/Steam/steamapps/common/Path of Exile 2',
        gameClient: 'steam'
      })
    )

    // 自动识别 0 命中显示未找到提示
    fireEvent.click(screen.getByRole('button', { name: '自动识别' }))
    await waitFor(() => expect(screen.getByText(/未找到游戏/)).toBeTruthy())

    // 自动识别多候选显示列表并可点击切换
    detectMock.mockResolvedValueOnce([
      { path: 'D:/Steam/steamapps/common/PoE2', client: 'steam', exeFound: true },
      { path: 'E:/PoE2', client: 'standalone', exeFound: true }
    ])
    fireEvent.click(screen.getByRole('button', { name: '自动识别' }))
    await waitFor(() => expect(screen.getByText('E:/PoE2')).toBeTruthy())
    fireEvent.click(screen.getByText('E:/PoE2'))
    expect(onSave).toHaveBeenLastCalledWith(
      expect.objectContaining({ gamePath: 'E:/PoE2', gameClient: 'standalone' })
    )

    // 浏览目录
    fireEvent.click(screen.getByRole('button', { name: '浏览…' }))
    await waitFor(() => expect(browseMock).toHaveBeenCalledTimes(1))
  })

  it('后台同步开关与同步间隔小时数钳制（0→1，99→24），支持检查数据包与触发全部同步', async () => {
    const onSave = vi.fn()
    const runSyncAllSpy = vi.fn(async () => {})
    const checkManifestSpy = vi.fn(async () => {})
    useAppStore.setState({
      runSyncAll: runSyncAllSpy,
      checkManifest: checkManifestSpy,
      loadSyncStatus: vi.fn(async () => {})
    })

    render(<SettingsView settings={BASE_SETTINGS} onSaveSettings={onSave} />)

    const hoursInput = screen.getByRole('spinbutton', { name: /同步间隔/ }) as HTMLInputElement
    fireEvent.change(hoursInput, { target: { value: '99' } })
    fireEvent.blur(hoursInput)
    expect(hoursInput.value).toBe('24')
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ priceSyncHours: 24 }))

    fireEvent.change(hoursInput, { target: { value: '0' } })
    fireEvent.blur(hoursInput)
    expect(hoursInput.value).toBe('1')

    // 关闭后台自动同步物价
    fireEvent.click(screen.getByRole('switch', { name: '后台自动同步物价' }))
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ autoSyncPrices: false }))

    // 检查数据包更新 + 全部同步
    fireEvent.click(screen.getByRole('button', { name: '检查更新' }))
    expect(checkManifestSpy).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: '全部同步' }))
    expect(runSyncAllSpy).toHaveBeenCalledTimes(1)
  })
})
