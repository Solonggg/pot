// @vitest-environment jsdom
/**
 * 独立悬浮实操做装 HUD（CraftHud）交互测试：
 *   - 初始等待态与键鼠/手柄提示；
 *   - 剪贴板解析命中全部目标切换「出货停手」高对比横幅；
 *   - 立即解析按钮与关闭按钮触发 IPC。
 * author: wangjie
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { initRenderer } from '../../helpers/game-data'
import { CraftHud } from '@/hud/CraftHud'
import { DEFAULT_CRAFT_HUD_PREFS, type CraftHudStateSnapshot } from '@shared/workshop'

let onStateCb: ((s: CraftHudStateSnapshot) => void) | null = null
let readClipMock: ReturnType<typeof vi.fn>
let hudCloseMock: ReturnType<typeof vi.fn>

beforeAll(async () => {
  await initRenderer()
})

beforeEach(() => {
  onStateCb = null
  readClipMock = vi.fn(async () => ({ ok: true }))
  hudCloseMock = vi.fn(async () => {})
  Object.defineProperty(window, 'pot', {
    configurable: true,
    value: {
      workshop: {
        hudStatus: vi.fn(async (): Promise<CraftHudStateSnapshot> => ({
          open: true,
          lang: 'cn',
          prefs: { ...DEFAULT_CRAFT_HUD_PREFS, soundAlert: false, gamepadRumble: false },
          session: null,
          lastClipboardText: null,
          lastScanAt: null
        })),
        onHudState: vi.fn((cb: (s: CraftHudStateSnapshot) => void) => {
          onStateCb = cb
          return () => {
            onStateCb = null
          }
        }),
        readClipboard: readClipMock,
        hudClose: hudCloseMock
      }
    }
  })
})

afterEach(() => {
  cleanup()
})

describe('CraftHud', () => {
  it('空状态展示操作指引、手柄/键鼠热键，支持「立即解析」与关闭窗口', async () => {
    render(<CraftHud />)
    await waitFor(() => expect(screen.getByText('等待解析装备')).toBeTruthy())
    expect(screen.getAllByText('Alt+C').length).toBeGreaterThan(0)

    fireEvent.click(screen.getByRole('button', { name: '立即解析' }))
    expect(readClipMock).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'close' }))
    expect(hudCloseMock).toHaveBeenCalledTimes(1)
  })

  it('推送命中全部目标的剪贴板快照后切换「出货停手」状态并显示手柄组合键', async () => {
    const { container } = render(<CraftHud />)
    await waitFor(() => expect(onStateCb).not.toBeNull())

    const clipboardText = [
      'Item Class: Boots',
      'Rarity: Rare',
      'Storm Stride',
      'Velvet Slippers',
      '--------',
      'Item Level: 82',
      '--------',
      '35% increased Movement Speed'
    ].join('\n')

    act(() => {
      onStateCb!({
        open: true,
        lang: 'cn',
        prefs: { ...DEFAULT_CRAFT_HUD_PREFS, inputMode: 'gamepad', soundAlert: false, gamepadRumble: false },
        session: {
          active: true,
          recipeName: '35% 移速鞋',
          baseCode: 'Boots',
          armourCat: null,
          itemLevel: 82,
          divinePrice: 250,
          baseCostEx: 100,
          sellPriceEx: 4000,
          salvageValueEx: 500,
          spentEx: 0,
          stepCount: 0,
          defaultNextAction: '完美崇高石',
          defaultNextMeta: '',
          batchRegexEn: '',
          batchRegexTw: '',
          targets: [
            {
              targetId: 'prefix|MovementVelocity',
              statId: 'explicit.stat_2250533757',
              family: 'MovementVelocity',
              gen: 'prefix',
              tier: 1,
              label: '移动速度 35%'
            }
          ]
        },
        lastClipboardText: clipboardText,
        lastScanAt: '2026-12-21T12:00:00Z'
      })
    })

    expect(container.querySelector('.pad-mode')).not.toBeNull()
    expect(screen.getByText('LB + RB + Y')).toBeTruthy()
    expect(screen.getByText('35% 移速鞋')).toBeTruthy()
    expect(screen.getByText('出货停手')).toBeTruthy()
    expect(screen.getByText('停手！目标已出货')).toBeTruthy()
  })
})
