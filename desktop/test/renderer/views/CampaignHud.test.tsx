// @vitest-environment jsdom
/**
 * 图内开荒导航 HUD 组件单测：
 *   - 永久奖励卡片与地形翻转规律渲染；
 *   - 章节快切与手动下拉联动 nav.setOptions；
 *   - 订阅主进程 Client.txt 进图推送（nav.onState）自动切换区域；
 *   - 鼠标穿透锁定与折叠态交互。
 * author: wangjie
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react'
import { CampaignHud } from '@/hud/CampaignHud'
import type { NavHudState } from '@shared/ipc'

let stateListener: ((s: NavHudState) => void) | null = null
let setOptionsMock: ReturnType<typeof vi.fn>
let closeMock: ReturnType<typeof vi.fn>

const BASE_STATE: NavHudState = {
  open: true,
  clickThrough: false,
  opacity: 0.92,
  logPath: 'C:/Games/PoE2/logs/Client.txt',
  logExists: true,
  detectedZone: null,
  areaId: 'G1_12',
  lang: 'cn'
}

beforeEach(() => {
  stateListener = null
  setOptionsMock = vi.fn().mockResolvedValue(BASE_STATE)
  closeMock = vi.fn().mockResolvedValue({ ...BASE_STATE, open: false })
  ;(window as unknown as { pot: unknown }).pot = {
    nav: {
      status: vi.fn().mockResolvedValue(BASE_STATE),
      open: vi.fn(),
      close: closeMock,
      toggle: vi.fn(),
      setOptions: setOptionsMock,
      browseLog: vi.fn(),
      onState: vi.fn((cb: (s: NavHudState) => void) => {
        stateListener = cb
        return () => {
          stateListener = null
        }
      })
    }
  }
})

afterEach(() => {
  cleanup()
})

describe('CampaignHud', () => {
  it('renders permanent reward, layout rules, and exits for current zone', async () => {
    render(<CampaignHud initialState={BASE_STATE} />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('弗雷索恩')
    expect(screen.getByText('+30精魂')).toBeTruthy()
    expect(screen.getByText(/3 座前置迷雾祭坛/)).toBeTruthy()
    expect(screen.getByText('迷雾之王祭坛')).toBeTruthy()
  })

  it('switches acts and syncs areaId back to main', () => {
    render(<CampaignHud initialState={BASE_STATE} />)
    fireEvent.click(screen.getByRole('button', { name: '5章' }))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('蓄水池')
    expect(screen.getByText('+5%生命')).toBeTruthy()
    expect(setOptionsMock).toHaveBeenCalledWith({ areaId: 'G5_3_1' })
  })

  it('auto-updates zone when Client.txt pushes a new NavHudState', () => {
    render(<CampaignHud initialState={BASE_STATE} />)
    act(() => {
      stateListener?.({
        ...BASE_STATE,
        areaId: 'G2_9_2',
        detectedZone: '戴斯哈尖塔'
      })
    })
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('戴斯哈尖塔')
    expect(screen.getByText('+10%电抗')).toBeTruthy()
    expect(screen.getByText(/当前进图：戴斯哈尖塔/)).toBeTruthy()
  })

  it('toggles click-through lock and collapse state', () => {
    const { container } = render(<CampaignHud initialState={BASE_STATE} />)
    const lockBtn = screen.getByRole('button', { name: /锁定鼠标穿透/ })
    fireEvent.click(lockBtn)
    expect(setOptionsMock).toHaveBeenCalledWith({ clickThrough: true })
    expect(container.querySelector('.nav-hud')?.getAttribute('data-locked')).toBe('true')

    const collapseBtn = screen.getByRole('button', { name: '收起' })
    fireEvent.click(collapseBtn)
    expect(container.querySelector('.nav-hud')?.getAttribute('data-collapsed')).toBe('true')
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull()
  })
})
