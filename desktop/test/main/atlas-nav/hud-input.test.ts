import { describe, expect, it, vi } from 'vitest'
import type { BrowserWindow } from 'electron'
import { AtlasHudInput, hudShape } from '@main/atlas-nav/hud-input'

const panels = [
  { left: 200.5, top: 40.5, right: 600.5, bottom: 120.5 },
  { left: 660, top: 10, right: 980, bottom: 270 }
]
const full = [{ left: 0, top: 0, right: 1280, bottom: 720 }]
function overlay() {
  const win = {
    isDestroyed: () => false,
    isVisible: vi.fn(() => true),
    getContentBounds: () => ({ x: -1920, y: 50, width: 1280, height: 720 }),
    webContents: { getZoomFactor: () => 1 },
    setShape: vi.fn(), setIgnoreMouseEvents: vi.fn()
  }
  return { win, input: new AtlasHudInput(win as unknown as BrowserWindow) }
}

describe('异界浮窗点击区域', () => {
  it('只换算网页缩放，向外取整并裁掉超出窗口的部分', () => {
    expect(hudShape([...panels, { left: -10, top: -10, right: 0, bottom: 40 }],
      { width: 1280, height: 720 }, 1.5)).toEqual([
      { x: 300, y: 60, width: 601, height: 121 },
      { x: 990, y: 15, width: 290, height: 390 }
    ])
  })

  it('未布局时透传，仅面板可点，重显时恢复原区域而不等待鼠标移动', () => {
    const { win, input } = overlay()
    input.setRegions([])
    expect(win.setShape).not.toHaveBeenCalled()
    expect(win.setIgnoreMouseEvents).toHaveBeenCalledWith(true)
    input.setRegions(panels)
    input.refresh()
    expect(win.setShape).toHaveBeenCalledTimes(2)
    expect(win.setShape).toHaveBeenLastCalledWith([
      { x: 200, y: 40, width: 401, height: 81 },
      { x: 660, y: 10, width: 320, height: 260 }
    ])
    expect(win.setIgnoreMouseEvents.mock.calls).toEqual([[true], [false]])
    input.setRegions([])
    expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true)
  })

  it('不遮挡安全拖动路径时保留顶部页签和停止按钮', () => {
    const { win, input } = overlay()
    input.setRegions([panels[0]])
    input.setJump('safe-drag')
    expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false)
  })

  it('安全拖动时新布局不能抢回输入，结束后立即恢复最新面板', () => {
    const { win, input } = overlay()
    input.setRegions(full)
    input.setJump('safe-drag')
    input.setRegions(panels)
    input.setJump('safe-drag')
    expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true)
    input.setJump(null)
    expect(win.setIgnoreMouseEvents.mock.calls).toEqual([[true], [false], [true], [false]])
    expect(win.setShape.mock.lastCall?.[0]).toHaveLength(2)
  })

  it('直跳不再操纵系统鼠标，置中面板和大地图都无需临时透传', () => {
    const { win, input } = overlay()
    input.setRegions(panels)
    input.setJump('camera-write')
    expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false)
    input.setRegions([{ left: 648, top: 400, right: 990, bottom: 690 }])
    expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false)
    input.setRegions(panels)
    expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false)
    input.setRegions(full)
    expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false)
    input.setJump(null)
    expect(win.setIgnoreMouseEvents.mock.calls).toEqual([[true], [false]])
  })

  it('按窗口 DPI 和网页缩放换算系统按放坐标，两端必须都在同一个面板', () => {
    const { input, win } = overlay()
    input.setRegions(panels)
    input.shown()
    const down = Date.now(), up = down
    const raw = { down, up, x: 600, y: 120, endX: 603, endY: 117, dpi: 144 }
    expect(input.toHudInput(raw)).toEqual({ down, up, x: 400, y: 80, endX: 402, endY: 78 })
    expect(input.toHudInput({ ...raw, endX: 945 })).toBeNull()
    expect(input.toHudInput({ ...raw, endX: 945 }, true)).toMatchObject({ endX: 630 })
    expect(input.toHudInput({ ...raw, x: 945 }, true)).toBeNull()
    expect(input.toHudInput({ ...raw, endX: 1050 })).toBeNull()
    expect(input.toHudInput({ ...raw, dpi: 0 })).toBeNull()
    expect(input.toHudInput({ ...raw, x: NaN })).toBeNull()
    win.webContents.getZoomFactor = () => 1.25
    expect(input.toHudInput(raw)).toMatchObject({ x: 320, y: 64 })
  })

  it('未显示、隐藏、过期、重显前按下及拖动透传期间的点击不能补发', () => {
    vi.useFakeTimers()
    try {
      const { input, win } = overlay()
      const down = Date.now()
      const raw = { down, up: down, x: 70, y: 50, endX: 71, endY: 50, dpi: 96 }
      input.setRegions(full)
      expect(input.toHudInput(raw)).toBeNull()
      input.shown()
      win.isVisible.mockReturnValueOnce(false)
      expect(input.toHudInput(raw)).toBeNull()
      input.setJump('safe-drag')
      expect(input.toHudInput(raw)).toBeNull()
      input.setJump(null)
      expect(input.toHudInput(raw)).not.toBeNull()
      vi.advanceTimersByTime(401)
      expect(input.toHudInput(raw)).toBeNull()
      input.shown()
      expect(input.toHudInput({ ...raw, up: Date.now() })).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})
