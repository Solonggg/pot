import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AtlasVisibility, cursorOverHud } from '@main/atlas-nav/visibility'

describe('异界浮窗可见性', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('跳转后以实际光标重新命中移动过的卡片，兼容副屏、缩放和空白区域', () => {
    const panels = [
      { left: 200, top: 40, right: 600, bottom: 120 },
      { left: 660, top: 10, right: 980, bottom: 270 }
    ]
    const origin = { x: -1920, y: 50 }
    const hit = (x: number, y: number) => cursorOverHud(panels, { x, y }, origin, 1.5)
    expect(hit(-930, 65)).toBe(true)
    expect(hit(-450, 100)).toBe(false)
    expect(hit(-1550, 140)).toBe(true)
    expect(hit(-1000, 140)).toBe(false)
    expect(hit(-850, 456)).toBe(false)
  })

  it('短暂误报后新帧恢复，撤销延迟关闭', () => {
    const closed = vi.fn()
    const state = new AtlasVisibility(closed)
    state.update(true, true)
    state.update(true, false)
    vi.advanceTimersByTime(799)
    expect(state.open).toBe(true)
    state.update(true, true)
    vi.advanceTimersByTime(2000)
    expect(state.open).toBe(true)
    expect(closed).not.toHaveBeenCalled()
  })

  it('跨区跳转期间忽略临时关闭，结束后等待真实帧，断开立即关闭', () => {
    const closed = vi.fn()
    const state = new AtlasVisibility(closed)
    state.update(true, true)
    state.update(true, false)
    state.jumping(true)
    state.update(true, false)
    vi.advanceTimersByTime(4000)
    state.jumping(false)
    vi.advanceTimersByTime(750)
    state.update(true, true)
    vi.advanceTimersByTime(1000)
    expect(closed).not.toHaveBeenCalled()
    state.jumping(true)
    state.update(false, false)
    expect(closed).toHaveBeenCalledOnce()
    expect(state.open).toBe(false)
  })

  it('持续关闭的帧不延迟确认，单次通知也能关闭', () => {
    const closed = vi.fn()
    const state = new AtlasVisibility(closed)
    state.update(true, true)
    state.update(true, false)
    vi.advanceTimersByTime(540)
    state.update(true, false)
    vi.advanceTimersByTime(260)
    expect(state.open).toBe(false)
    state.update(true, true)
    state.update(true, false)
    vi.advanceTimersByTime(800)
    expect(closed).toHaveBeenCalledTimes(2)
  })

  it('断开立即关闭，遗留定时器不能关掉重连的地图', () => {
    const closed = vi.fn()
    const state = new AtlasVisibility(closed)
    state.update(true, true)
    state.update(true, false)
    state.update(false, false)
    expect(state.open).toBe(false)
    state.update(true, true)
    vi.advanceTimersByTime(1200)
    expect(state.open).toBe(true)
    expect(closed).toHaveBeenCalledTimes(1)
  })
})
