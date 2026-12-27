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

  it('镜头定位保留页签操作，遮住操作区的面板或放大地图临时透传', () => {
    const { win, input } = overlay()
    input.setRegions(panels)
    input.setJump('camera-write')
    expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false)
    input.setRegions([{ left: 648, top: 400, right: 990, bottom: 690 }])
    expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true)
    input.setRegions(panels)
    expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false)
    input.setRegions(full)
    expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(true)
    input.setJump(null)
    expect(win.setIgnoreMouseEvents).toHaveBeenLastCalledWith(false)
  })
})
