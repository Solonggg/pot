// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { AtlasHud } from '@/hud/AtlasHud'
import type { AtlasHudClick, AtlasHudDrag } from '@shared/ipc'
import {
  DEFAULT_ATLAS_NAV_CONFIG, gridKey, gridToWorld, resolveAtlasOrigin,
  type AtlasNavSnapshot, type AtlasNodeRecord, type AtlasSearchMatch
} from '@shared/atlas-nav'

function node(gridX: number, gridY: number): AtlasNodeRecord {
  const { x, y } = gridToWorld(gridX, gridY)
  return {
    key: gridKey(gridX, gridY), gridX, gridY, worldX: x, worldY: y,
    kind: 'normal', loaded: true, accessible: true, completed: false, failed: false,
    areaId: 'map', name: '地图', lastSeenAt: 1, biome: 0
  }
}

const mark = node(10, -10)
const match: AtlasSearchMatch = {
  ...mark, nodeKey: mark.key, title: '魔血', subtitle: '北区', clusterId: 'north', clusterLabel: '北区',
  beamTier: 't0', matchKind: 'hideout', divineValue: 120, steps: null, screenX: null, screenY: null
}
const nodes = [node(-50, 0), node(50, 0), mark, node(12, -12)]
const snapshot: AtlasNavSnapshot = {
  hudOpen: true, probeRunning: true, attached: true, atlasOpen: true, demoMode: false,
  probeStatus: '', probeError: null, jumpState: 'idle', jumpMessage: null,
  nodes, origin: resolveAtlasOrigin(nodes), viewport: null, edges: [], clusters: [],
  highValueHideouts: [match], hideouts: [match], starredRecruits: [], keywordMaps: [],
  recruits: [{ ...match, ...nodes[3], screenX: null, screenY: null, nodeKey: nodes[3].key, title: '拖网者', matchKind: 'recruit', beamTier: 'recruit' }],
  config: DEFAULT_ATLAS_NAV_CONFIG, lang: 'cn'
}

snapshot.starredRecruits = snapshot.recruits

let progress: (p: Pick<AtlasNavSnapshot, 'jumpState' | 'jumpMessage'>) => void
let zoom: () => void
let update: (next: AtlasNavSnapshot) => void
let castleMarked: (league: string, index: number, marked: boolean) => void
let mouse: (click: AtlasHudClick) => void
const dragListeners = new Set<(drag: AtlasHudDrag | null) => void>()
const notifyDrag = (sample: AtlasHudDrag | null): void => {
  for (const fn of dragListeners) fn(sample)
}
const api = {
  status: async () => snapshot,
  onState: (fn: typeof update) => { update = fn; return () => {} },
  onCastleMarked: (fn: typeof castleMarked) => { castleMarked = fn; return () => {} },
  setCastleMarked: vi.fn(async (league: string, index: number, marked: boolean) => {
    castleMarked(league, index, marked)
    return true
  }),
  onHudClick: (fn: typeof mouse) => { mouse = fn; return () => {} },
  onHudDrag: (fn: (drag: AtlasHudDrag | null) => void) => {
    dragListeners.add(fn)
    return () => dragListeners.delete(fn)
  },
  onJumpProgress: (fn: typeof progress) => { progress = fn; return () => {} },
  setEditing: vi.fn(), abortJump: vi.fn(), setRegions: vi.fn(), jump: vi.fn(), closeHud: vi.fn(),
  onZoom: (fn: () => void) => { zoom = fn; return () => {} }
}

function windowsPress(el: Element, x = 280, y = 194): AtlasHudClick {
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => el })
  const up = Date.now()
  return { x, y, endX: x + 1, endY: y, down: up - 90, up }
}

function map(): HTMLCanvasElement {
  const canvas = document.querySelector<HTMLCanvasElement>('canvas.an-map-canvas')!
  // 画布显示区域有偏移并按 150% 缩放。
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(
    40, 30, parseFloat(canvas.style.width) * 1.5, parseFloat(canvas.style.height) * 1.5
  ))
  return canvas
}

beforeEach(async () => {
  vi.stubGlobal('pot', { atlasNav: api })
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('PointerEvent', MouseEvent)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  render(<AtlasHud />)
  await screen.findByRole('tab', { name: '玩家藏身处 1' })
})

afterEach(() => {
  cleanup()
  Reflect.deleteProperty(document, 'elementFromPoint')
  vi.useRealTimers()
  localStorage.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('异界悬浮层', () => {
  it('浏览器漏掉点击时，系统按放可分别切换页签、跳转列表和定位小地图', () => {
    vi.useFakeTimers()
    const recover = (el: Element): void => {
      act(() => {
        mouse(windowsPress(el))
        vi.advanceTimersByTime(150)
      })
    }
    recover(screen.getByRole('tab', { name: '其他 0' }))
    const tab = screen.getByRole('tab', { name: '玩家藏身处 1' })
    recover(tab)
    expect(tab.getAttribute('aria-selected')).toBe('true')
    recover(screen.getByText('魔血', { selector: '.ahud-row-title' }))
    recover(map())
    expect(api.jump.mock.calls.map(([v]) => v.nodeKey)).toEqual([mark.key, '0,0'])
  })

  it.each(['before', 'pending', 'after'])('浏览器点击在系统消息处理 %s 阶段到达，同一次按放只跳一次', (order) => {
    vi.useFakeTimers()
    const button = screen.getByRole('button', { name: '跳转' })
    const press = windowsPress(button)
    const click = (): void => { fireEvent.click(button, { detail: 1, clientX: 281, clientY: 194 }) }
    if (order === 'before') click()
    act(() => mouse(press))
    if (order === 'pending') click()
    act(() => vi.advanceTimersByTime(75))
    if (order === 'after') click()
    expect(api.jump).toHaveBeenCalledOnce()
    fireEvent.pointerDown(button, { clientX: 281, clientY: 194 })
    click()
    expect(api.jump).toHaveBeenCalledTimes(2)
  })

  it('松开时换了控件、控件变灰、焦点切换或按到拖动条都不能触发后备点击', () => {
    vi.useFakeTimers()
    const btn = screen.getByRole('button', { name: '跳转' })
    const grip = screen.getAllByRole('button', { name: /拖动移动/ })[0]
    const cb = vi.spyOn(grip, 'click')
    const press = windowsPress(btn)
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: (x: number) => x === press.x ? btn : grip })
    mouse(press)
    mouse(windowsPress(grip))
    act(() => vi.advanceTimersByTime(100))
    expect(cb).not.toHaveBeenCalled()
    mouse(windowsPress(btn))
    document.dispatchEvent(new Event('visibilitychange'))
    act(() => vi.advanceTimersByTime(100))
    const canvas = map()
    mouse(windowsPress(canvas))
    act(() => progress({ jumpState: 'flying', jumpMessage: null }))
    act(() => vi.advanceTimersByTime(100))
    mouse(windowsPress(canvas))
    act(() => progress({ jumpState: 'arrived', jumpMessage: null }))
    act(() => vi.advanceTimersByTime(100))
    expect(api.jump).not.toHaveBeenCalled()
  })

  it('面板在首帧定位，移动、展开和放大同步范围，移入移出不再切换穿透', async () => {
    expect(api.setRegions.mock.lastCall?.[0]).toHaveLength(2)
    const [top, mini] = Array.from(document.querySelectorAll<HTMLElement>('.ahud-panel'))
    vi.spyOn(top, 'getBoundingClientRect').mockImplementation(() =>
      new DOMRect(40, 20, 540, top.querySelector('.ahud-match-pop') ? 300 : 90))
    vi.spyOn(mini, 'getBoundingClientRect').mockImplementation(() =>
      new DOMRect(parseInt(mini.style.left || '0'), 0, 320, 248))
    fireEvent(window, new Event('resize'))
    const calls = api.setRegions.mock.calls.length
    fireEvent.mouseEnter(top)
    fireEvent.mouseLeave(top)
    fireEvent.mouseEnter(mini)
    expect(api.setRegions).toHaveBeenCalledTimes(calls)
    fireEvent.click(screen.getByRole('tab', { name: '其他 0' }))
    // 不等待窗口 resize 或下一次 ResizeObserver 回调，展开和折叠应立即上报。
    expect(api.setRegions.mock.lastCall?.[0][0].bottom).toBe(320)
    fireEvent.click(screen.getByRole('button', { name: '收起列表' }))
    expect(api.setRegions.mock.lastCall?.[0][0].bottom).toBe(110)
    await act(async () => {
      fireEvent.keyDown(mini.querySelector('.ahud-grip')!, { key: 'ArrowRight' })
    })
    expect(api.setRegions.mock.lastCall?.[0][1].left).toBe(10)
    act(() => zoom())
    expect(api.setRegions.mock.lastCall?.[0]).toHaveLength(1)
    act(() => zoom())
    expect(api.setRegions.mock.lastCall?.[0]).toHaveLength(2)
  })

  it('快速拖动时保留捕获范围，松手或取消后立即恢复两块面板', async () => {
    const [grip] = screen.getAllByRole('button', { name: /拖动移动/ })
    grip.setPointerCapture = vi.fn()
    for (const end of [fireEvent.pointerUp, fireEvent.pointerCancel, fireEvent.lostPointerCapture]) {
      await act(async () => { fireEvent.pointerDown(grip, { clientX: 10, clientY: 5, buttons: 1 }) })
      expect(api.setRegions.mock.lastCall?.[0]).toEqual([{ left: 0, top: 0, right: innerWidth, bottom: innerHeight }])
      const count = api.setRegions.mock.calls.length
      await act(async () => { fireEvent.pointerMove(grip, { clientX: 500, clientY: 150, buttons: 1 }) })
      expect(api.setRegions).toHaveBeenCalledTimes(count)
      await act(async () => { end(grip) })
      expect(api.setRegions.mock.lastCall?.[0]).toHaveLength(2)
    }
  })

  it('切回游戏后缺少 pointerdown，仍能将两块面板分别拖出原边界，放开记住位置且不会跳转', async () => {
    const grips = screen.getAllByRole('button', { name: /拖动移动/ })
    expect(dragListeners.size).toBe(2)
    for (const [index, grip] of grips.entries()) {
      const panel = grip.parentElement!
      const key = index ? 'mini-br' : 'search'
      const point = windowsPress(grip, 40, 8)
      const endX = index ? 450 : 320
      await act(async () => { notifyDrag({ ...point, phase: 'start', endX, endY: 108 }) })
      expect(panel.hasAttribute('data-dragging')).toBe(true)
      expect(panel.style.left).toBe(endX - 40 + 'px')
      expect(api.setRegions.mock.lastCall?.[0]).toHaveLength(1)
      await act(async () => { notifyDrag({ ...point, phase: 'move', endX: endX + 30, endY: 208 }) })
      expect(panel.style.top).toBe('200px')
      await act(async () => { notifyDrag({ ...point, phase: 'end', endX: endX + 40, endY: 188 }) })
      expect(panel.hasAttribute('data-dragging')).toBe(false)
      expect(api.setRegions.mock.lastCall?.[0]).toHaveLength(2)
      expect(JSON.parse(localStorage.getItem('pot.atlas.hud.' + key)!)).toEqual({ left: endX, top: 180 })
    }
    expect(api.jump).not.toHaveBeenCalled()
  })

  it('切窗中断后释放拖动，忽略迟到的移动，普通条目和地图不能带动浮窗', async () => {
    const [grip] = screen.getAllByRole('button', { name: /拖动移动/ })
    const point = windowsPress(grip, 20, 8)
    await act(async () => { notifyDrag({ ...point, phase: 'start', endX: 300 }) })
    await act(async () => { notifyDrag(null) })
    notifyDrag({ ...point, phase: 'move', endX: 500 })
    expect(grip.parentElement!.style.left).toBe('280px')
    for (const el of [map(), document.querySelector('.ahud-match-row')!]) {
      notifyDrag({ ...windowsPress(el), phase: 'start', endX: 700 })
      expect(document.querySelector('[data-dragging]')).toBeNull()
    }
    expect(api.jump).not.toHaveBeenCalled()
  })

  it('拖动列表右边的滚动条只滚动列表', () => {
    const list = document.querySelector<HTMLElement>('.ahud-match-pop')!
    Object.defineProperties(list, { clientWidth: { value: 500 }, clientHeight: { value: 100 }, scrollHeight: { value: 450 } })
    const point = windowsPress(list, 502, 5)
    notifyDrag({ ...point, phase: 'start', endY: 15 })
    notifyDrag({ ...point, phase: 'end', endY: 35 })
    expect(list.scrollTop).toBe(135)
    expect(document.querySelector('[data-dragging]')).toBeNull()
    expect(api.jump).not.toHaveBeenCalled()
  })

  it('只更新跳转进度也能停止，取消、失败、到达后无需新地图帧即可继续点击', () => {
    const row = screen.getByText('魔血', { selector: '.ahud-row-title' })
    for (const end of ['aborted', 'error', 'arrived'] as const) {
      act(() => progress({ jumpState: 'flying', jumpMessage: '定位中' }))
      fireEvent.click(row)
      fireEvent.click(screen.getByRole('button', { name: '停止' }))
      act(() => progress({ jumpState: end, jumpMessage: end }))
      fireEvent.click(row)
    }
    expect(api.abortJump).toHaveBeenCalledTimes(3)
    expect(api.jump).toHaveBeenCalledTimes(3)
    expect(api.jump).toHaveBeenLastCalledWith(expect.objectContaining({ nodeKey: mark.key }))
  })

  it.each([
    ['tab', '招募前哨 1'],
    ['button', '下一个']
  ])('跳转失败后点击 %s「%s」，后续快照不再显示上个目标的错误', (role, name) => {
    fireEvent.click(screen.getByRole('button', { name: '跳转' }))
    expect(api.jump).toHaveBeenCalledWith(expect.objectContaining({ nodeKey: mark.key }))
    const error = { jumpState: 'error', jumpMessage: '已定位，游戏尚未加载目标区块' } as const
    act(() => progress({ jumpState: 'flying', jumpMessage: '定位中' }))
    act(() => progress(error))
    expect(document.querySelector('.ahud-jump-msg.err')?.textContent).toBe(error.jumpMessage)
    fireEvent.click(screen.getByRole(role, { name }))
    expect(document.querySelector('.ahud-jump-msg')?.textContent).toBe(role === 'tab' ? '拖网者' : '魔血')
    act(() => update({ ...snapshot, ...error }))
    expect(document.querySelector('.ahud-jump-msg')?.textContent).toBe(role === 'tab' ? '拖网者' : '魔血')
    expect(document.querySelector('.ahud-jump-msg.err')).toBeNull()
  })

  it('可筛选和跳转全部城堡，地图点击也保留编号', () => {
    const target = { nodeKey: mark.key, gridX: mark.gridX, gridY: mark.gridY, worldX: mark.worldX, worldY: mark.worldY, label: '城堡#33' }
    const marks = Array.from({ length: 34 }, (_, index) => ({
      index, faction: 'Ezomyte' as const, frontline: index === 33, target: index === 33 ? target : null
    }))
    const state: AtlasNavSnapshot = { ...snapshot, castles: { league: 'test', faction: 'Ezomyte', gameTotal: 34, status: 'ready', updatedAt: 1, marks, recorded: [marks[33]] } }
    act(() => update(state))
    expect(screen.getByRole('tab', { name: '玩家藏身处 1' })).toBeTruthy()
    const chip = screen.getByRole('tab', { name: '城堡 34' })
    fireEvent.click(chip)
    expect(document.querySelectorAll('.ahud-castles .ahud-match-row')).toHaveLength(34)
    expect(screen.getAllByRole('checkbox')).toHaveLength(34)
    fireEvent.click(screen.getByRole('button', { name: '城堡#0' }))
    expect(api.jump).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '前线 1' }))
    expect(document.querySelectorAll('.ahud-castles .ahud-match-row')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: '城堡#33' }))
    expect(api.jump).toHaveBeenCalledWith(target)
    fireEvent.click(map(), { clientX: 40 + 1.5 * 202, clientY: 30 + 1.5 * 109 })
    expect(api.jump).toHaveBeenNthCalledWith(2, target)
    act(() => update({ ...state, jumpState: 'flying' }))
    fireEvent.click(screen.getByRole('button', { name: '城堡#33' }))
    expect(api.jump).toHaveBeenCalledTimes(2)
    act(() => update(state))
    fireEvent.click(screen.getByRole('button', { name: '放大小地图' }))
    const full = map()
    const { left, top, width, height } = full.getBoundingClientRect()
    const scale = Math.min((width - 54) / 5600, (height - 54) / 4200) / 1.16
    const pos = { clientX: left + width / 2 + mark.worldX * scale, clientY: top + height / 2 }
    fireEvent.mouseMove(full, pos)
    expect(screen.getByText('城堡#33 (10, -10)')).toBeTruthy()
    fireEvent.click(full, pos)
    expect(api.jump).toHaveBeenNthCalledWith(3, target)
    expect(chip.getAttribute('aria-selected')).toBe('true')
  })

  it('手动标记独立于跳转，按编号同步搜索、地图提示、全部收录和已标记筛选', async () => {
    const target = { ...mark, nodeKey: mark.key, label: '城堡#0' }
    const row = { index: 0, faction: 'Karui' as const, frontline: true, target }
    const other = { index: 1, faction: 'Karui' as const, frontline: false, target: null }
    act(() => update({ ...snapshot, castles: { league: 'test', faction: 'Karui', gameTotal: 2,
      status: 'ready', updatedAt: 1, marks: [row, other], recorded: [row] } }))
    fireEvent.click(screen.getByRole('tab', { name: '城堡 2' }))
    const check = () => screen.getByRole('checkbox', { name: '标记 城堡#0' })
    expect(check().getAttribute('aria-checked')).toBe('false')
    act(() => castleMarked('HC test', 0, true))
    expect(check().getAttribute('aria-checked')).toBe('false')
    await act(async () => { fireEvent.click(check().querySelector('svg')!) })
    expect(api.setCastleMarked).toHaveBeenCalledExactlyOnceWith('test', 0, true)
    expect(check().getAttribute('aria-checked')).toBe('true')
    expect(api.jump).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '已标记 1' }))
    expect(screen.queryByRole('button', { name: '城堡#1' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '全部收录 1' }))
    expect(check().getAttribute('aria-checked')).toBe('true')
    fireEvent.mouseMove(map(), { clientX: 40 + 1.5 * 202, clientY: 30 + 1.5 * 109 })
    expect(screen.getByText('城堡#0 (10, -10) · ✓')).toBeTruthy()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '#0' } })
    expect(check().getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: '城堡#0' }))
    expect(api.jump).toHaveBeenCalledExactlyOnceWith(target)
    fireEvent.click(screen.getByRole('button', { name: '已标记 1' }))
    await act(async () => { fireEvent.click(check()) })
    expect(api.setCastleMarked).toHaveBeenLastCalledWith('test', 0, false)
    expect(screen.queryByRole('button', { name: '城堡#0' })).toBeNull()
    expect(screen.getByRole('button', { name: '已标记 0' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '跳转' }))
    expect(api.jump).toHaveBeenCalledOnce()
  })

  it('未标记筛选可与前线、全部收录及搜索组合，勾选移出后清除原跳转目标', async () => {
    const target = { ...mark, nodeKey: mark.key, label: '城堡#10' }
    const current = { index: 10, faction: 'Karui' as const, frontline: true, target }
    const marked = { ...current, index: 11, target: null, marked: true }
    const other = { ...current, index: 12, frontline: false, target: null, marked: false }
    const previous = { ...current, index: 20, faction: 'Ezomyte' as const,
      target: { ...nodes[3], nodeKey: nodes[3].key, label: '城堡#20' } }
    act(() => update({ ...snapshot, castles: { league: 'test', faction: 'Karui', gameTotal: 3,
      status: 'ready', updatedAt: 1, marks: [current, marked, other], recorded: [current, previous] } }))
    const button = (name: string) => screen.getByRole('button', { name })
    fireEvent.click(screen.getByRole('tab', { name: '城堡 3' }))
    fireEvent.click(button('未标记 2'))
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
    expect(screen.queryByRole('button', { name: '城堡#11' })).toBeNull()
    fireEvent.click(button('前线 2'))
    expect(button('未标记 1').getAttribute('aria-pressed')).toBe('true')
    expect(screen.getAllByRole('checkbox')).toHaveLength(1)
    const position = { clientX: 40 + 1.5 * 202, clientY: 30 + 1.5 * 109 }
    fireEvent.mouseMove(map(), position)
    expect(screen.getByText('城堡#10 (10, -10)')).toBeTruthy()
    fireEvent.click(button('城堡#10'))
    expect(api.jump).toHaveBeenCalledExactlyOnceWith(target)
    await act(async () => { fireEvent.click(screen.getByRole('checkbox', { name: '标记 城堡#10' })) })
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(button('未标记 0').getAttribute('aria-pressed')).toBe('true')
    expect((button('跳转') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.mouseMove(map(), position)
    expect(screen.queryByText(/^城堡#10 \(/)).toBeNull()
    expect(api.jump).toHaveBeenCalledOnce()
    fireEvent.click(button('已标记 2'))
    expect(screen.getAllByRole('checkbox')).toHaveLength(2)
    expect(button('未标记 0').getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(button('全部收录 2'))
    fireEvent.click(button('未标记 1'))
    expect(button('城堡#20')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '城堡#10' })).toBeNull()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '#1' } })
    fireEvent.click(button('未标记 1'))
    expect(screen.getAllByRole('checkbox')).toHaveLength(1)
    expect(button('城堡#12')).toBeTruthy()
    act(() => castleMarked('test', 10, false))
    expect(button('未标记 2').getAttribute('aria-pressed')).toBe('true')
    expect(button('城堡#10')).toBeTruthy()
    fireEvent.click(button('未标记 2'))
    expect(screen.getAllByRole('checkbox')).toHaveLength(3)
    expect(api.setCastleMarked).toHaveBeenCalledExactlyOnceWith('test', 10, true)
  })

  it('未定位也可标记，保存失败后可重试，系统补点只勾选一次', async () => {
    const row = { index: 55, faction: 'Karui' as const, frontline: false, target: null }
    act(() => update({ ...snapshot, castles: { league: 'test', faction: 'Karui', gameTotal: 1,
      status: 'ready', updatedAt: 1, marks: [row], recorded: [] } }))
    fireEvent.click(screen.getByRole('tab', { name: '城堡 1' }))
    const check = screen.getByRole('checkbox', { name: '标记 城堡#55' })
    api.setCastleMarked.mockResolvedValueOnce(false)
    await act(async () => { fireEvent.click(check) })
    expect(screen.getByRole('alert').textContent).toContain('城堡#55')
    expect(check.getAttribute('aria-checked')).toBe('false')
    vi.useFakeTimers()
    await act(async () => {
      mouse(windowsPress(check.querySelector('rect')!))
      vi.advanceTimersByTime(100)
    })
    expect(check.getAttribute('aria-checked')).toBe('true')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(api.setCastleMarked).toHaveBeenCalledTimes(2)
    expect(api.jump).not.toHaveBeenCalled()
  })

  it('切换阵营立即替换编号、清除前线筛选和旧目标，显示官方计数延迟', () => {
    const directory = { league: 'test', status: 'ready' as const, updatedAt: 1 }
    const target = { ...mark, nodeKey: mark.key, label: '城堡#91' }
    const old = { index: 91, faction: 'Ezomyte' as const, frontline: true, target, marked: true }
    act(() => update({ ...snapshot, castles: { ...directory, faction: 'Ezomyte', gameTotal: 1,
      marks: [old], recorded: [old] } }))
    fireEvent.click(screen.getByRole('tab', { name: '城堡 1' }))
    fireEvent.click(screen.getByRole('button', { name: '前线 1' }))
    fireEvent.click(screen.getByRole('button', { name: '城堡#91' }))
    expect(screen.getByText('艾兹麦 · 1')).toBeTruthy()
    const next = { ...nodes[3], nodeKey: nodes[3].key, label: '城堡#70' }
    const current = { index: 70, faction: 'Karui' as const, frontline: false, target: next }
    act(() => update({ ...snapshot, castles: { ...directory, faction: 'Karui', gameTotal: 2,
      marks: [current], recorded: [current, old] } }))
    expect(screen.getByText('卡鲁 · 1')).toBeTruthy()
    expect(screen.getByText('游戏内 2')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '城堡#91' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '跳转' }))
    expect(api.jump).toHaveBeenLastCalledWith(expect.objectContaining({ nodeKey: next.nodeKey }))
    fireEvent.click(screen.getByRole('button', { name: '全部收录 2' }))
    fireEvent.click(screen.getByRole('button', { name: '已标记 1' }))
    expect(screen.queryByRole('button', { name: '城堡#70' })).toBeNull()
    expect(screen.getByRole('button', { name: '城堡#91' }).title).toContain('已标记')
    fireEvent.click(screen.getByRole('button', { name: '全部收录 2' }))
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '#91' } })
    expect(screen.getByRole('tab', { name: '城堡 1' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '城堡#91' }))
    expect(api.jump).toHaveBeenLastCalledWith(target)
  })

  it('实机仅保留面板内的小地图，旧配置也不再绘制屏外箭头与标签', () => {
    const legacy = { ...snapshot.config, showOffscreenArrows: true }
    act(() => update({ ...snapshot, config: legacy }))
    expect(document.querySelectorAll('canvas')).toHaveLength(1)
    expect(document.querySelector('.ahud-panel canvas.an-map-canvas')).toBeTruthy()
    act(() => update({ ...snapshot, demoMode: true }))
    expect(document.querySelector('.ahud-world-canvas')).toBeNull()
    act(() => update(snapshot))
    expect(document.querySelector('.ahud-world-canvas')).toBeNull()
  })

  it('四个页签按类别展开，可折叠，跳转后保持展开', () => {
    expect(document.querySelectorAll('.ahud-panel')).toHaveLength(2)
    expect(screen.getAllByRole('tab').map((el) => el.textContent)).toEqual(['玩家藏身处 1', '城堡 0', '招募前哨 1', '其他 0'])
    expect(screen.getByRole('searchbox')).toBeTruthy()
    expect(screen.getByRole('tab', { name: '玩家藏身处 1' }).getAttribute('aria-selected')).toBe('true')
    for (const name of ['其他 0', '玩家藏身处 1', '城堡 0', '招募前哨 1']) {
      fireEvent.click(screen.getByRole('tab', { name }))
      fireEvent.click(screen.getByRole('button', { name: '收起列表' }))
      fireEvent.click(screen.getByRole('button', { name: '展开列表' }))
    }
    fireEvent.click(screen.getByText('拖网者', { selector: '.ahud-row-title' }))
    expect(api.jump).toHaveBeenCalledWith(expect.objectContaining({ nodeKey: nodes[3].key }))
    expect(screen.getByRole('button', { name: '收起列表' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '关闭浮窗' }))
    expect(api.closeHud).toHaveBeenCalledOnce()
  })

  it('招募只列收藏，大小图同步，未收藏前哨仍可按普通坐标跳转', () => {
    const chosen = { ...snapshot.recruits[0], ...mark, nodeKey: mark.key, title: '指定兵种' }
    const other = { ...snapshot.recruits[0], ...nodes[3], title: '其他兵种' }
    act(() => update({ ...snapshot, recruits: [chosen, other], starredRecruits: [chosen] }))
    fireEvent.click(screen.getByRole('tab', { name: '招募前哨 1' }))
    expect(screen.queryByText('其他兵种', { selector: '.ahud-row-title' })).toBeNull()
    const select = (grid: number): void => {
      const c = map()
      const { width, height, left, top } = c.getBoundingClientRect()
      const scale = Math.min((width - 54) / 5600, (height - 54) / 4200) / 1.16
      fireEvent.click(c, { clientX: left + width / 2 + grid * 112 * scale, clientY: top + height / 2 })
    }
    select(10)
    select(12)
    act(() => zoom())
    select(12)
    act(() => zoom())
    select(12)
    expect(api.jump.mock.calls.map(([v]) => v.nodeKey)).toEqual([mark.key, '12,-12', '12,-12', '12,-12'])
    expect(api.jump.mock.calls.map(([v]) => v.label.split(' ')[0])).toEqual(['指定兵种', '地图', '地图', '地图'])
  })

  it('未关注的新前哨可以从全部可用中查看和直跳，默认仍只显示关注', () => {
    fireEvent.click(screen.getByRole('tab', { name: '招募前哨 1' }))
    const fresh = { ...snapshot.recruits[0], ...mark, nodeKey: mark.key, title: '新兵种' }
    act(() => update({ ...snapshot, recruits: [...snapshot.recruits, fresh] }))
    expect(screen.queryByText('新兵种')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '全部可用 2' }))
    fireEvent.click(screen.getByText('新兵种', { selector: '.ahud-row-title' }))
    expect(api.jump).toHaveBeenCalledWith(expect.objectContaining({ nodeKey: mark.key }))
    fireEvent.click(screen.getByRole('button', { name: '关注 1' }))
    expect(screen.queryByText('新兵种')).toBeNull()
  })

  it('四类全局模糊搜索，支持简繁、全角、原名与别名，空结果不能跳旧坐标', () => {
    const target = { ...mark, nodeKey: mark.key, label: '城堡#33' }
    const area = { ...match, ...nodes[3], nodeKey: nodes[3].key, title: '乌特雷boss战', subtitle: '静谧陵墓',
      matchKind: 'map' as const, searchNames: ['靜謐陵墓', '静谧陵墓', 'Crypt'] }
    const state: AtlasNavSnapshot = {
      ...snapshot, keywordMaps: [area], hideouts: [{ ...match, title: '神聖石', searchNames: ['神圣石', 'Divine Orb'] }],
      castles: { league: 'test', faction: 'Karui', gameTotal: 1, status: 'ready', updatedAt: 1, recorded: [],
        marks: [{ index: 33, faction: 'Karui', target, frontline: false }] }
    }
    act(() => update(state))
    const input = screen.getByRole('searchbox')
    const type = (value: string): void => { fireEvent.change(input, { target: { value } }) }
    for (const [term, expected] of [['神石', '玩家藏身处 1'], ['dIv ORB', '玩家藏身处 1'], ['拖者', '招募前哨 1'],
      ['＃３３', '城堡 1'], ['城堡33', '城堡 1'], ['静陵', '其他 1'], ['靜謐', '其他 1'], ['ＣＲＹ', '其他 1'], ['乌BOSS', '其他 1']]) {
      type(term)
      expect(screen.getByRole('tab', { selected: true }).textContent).toBe(expected)
    }
    fireEvent.click(screen.getByText('乌特雷boss战', { selector: '.ahud-row-title' }))
    expect(api.jump).toHaveBeenCalledWith(expect.objectContaining({ gridX: 12, gridY: -12, label: '乌特雷boss战' }))
    type('无此名字')
    fireEvent.click(screen.getByRole('button', { name: '跳转' }))
    expect(api.jump).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: '清空搜索' }))
    expect(screen.getByRole('tab', { selected: true }).textContent).toBe('玩家藏身处 1')
  })

  it('搜索历史已完成地图，实时更新收藏和规则，不用重开浮窗', () => {
    act(() => update({ ...snapshot, starredRecruits: [], nodes: [{ ...mark, loaded: false, completed: true, name: '旧地图' }] }))
    fireEvent.click(screen.getByRole('tab', { name: '招募前哨 0' }))
    expect(screen.queryByText('拖网者')).toBeNull()
    const input = screen.getByRole('searchbox')
    fireEvent.change(input, { target: { value: '旧图' } })
    fireEvent.click(screen.getByText('已完成'))
    expect(api.jump).toHaveBeenCalledWith(expect.objectContaining({ gridX: 10, gridY: -10 }))
    fireEvent.click(screen.getByRole('button', { name: '清空搜索' }))
    act(() => update(snapshot))
    fireEvent.click(screen.getByText('拖网者', { selector: '.ahud-row-title' }))
    act(() => update({ ...snapshot, starredRecruits: [] }))
    expect(screen.getByRole('button', { name: '跳转' }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByRole('searchbox')).toBe(input)
  })

  it('输入框可补点，中文组词回车不退出，回车完成和点击结果时归还键盘', () => {
    vi.useFakeTimers()
    const input = screen.getByRole('searchbox')
    act(() => { mouse(windowsPress(input)); vi.advanceTimersByTime(90) })
    expect(document.activeElement).toBe(input)
    expect(api.setEditing).toHaveBeenCalledWith(true)
    fireEvent.compositionStart(input)
    fireEvent.change(input, { target: { value: '拖者' } })
    expect(screen.getByRole('tab', { selected: true }).textContent).toBe('玩家藏身处 1')
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    fireEvent.compositionEnd(input)
    expect(screen.getByRole('tab', { selected: true }).textContent).toBe('招募前哨 1')
    fireEvent.change(input, { target: { value: '' } })
    expect(api.setEditing).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(api.setEditing).toHaveBeenLastCalledWith(false)
    fireEvent.click(input)
    fireEvent.click(screen.getByText('魔血', { selector: '.ahud-row-title' }))
    expect(api.setEditing.mock.calls.flat()).toEqual([true, false, true, false])
    expect(api.jump).toHaveBeenCalledOnce()
  })

  it('窗口置前激活后重绑输入框焦点以挂接中文输入法，切输入法短暂失焦不退出编辑态', () => {
    vi.useFakeTimers()
    const input = screen.getByRole('searchbox')
    const hasFocus = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    fireEvent.click(input)
    expect(api.setEditing).toHaveBeenCalledWith(true)
    expect(document.activeElement).toBe(input)
    // Windows 置前完成后 window.focus 触发 blur -> focus 重绑，确保 TSF 中文输入法生效
    const blurSpy = vi.spyOn(input, 'blur')
    const focusSpy = vi.spyOn(input, 'focus')
    hasFocus.mockReturnValue(true)
    act(() => { window.dispatchEvent(new Event('focus')) })
    expect(blurSpy).toHaveBeenCalledOnce()
    expect(focusSpy).toHaveBeenCalledOnce()
    expect(document.activeElement).toBe(input)
    // 模拟 Win+Space 切换输入法产生短暂 blur 后回到 focus，不退出编辑态
    hasFocus.mockReturnValue(false)
    act(() => { window.dispatchEvent(new Event('blur')) })
    act(() => { vi.advanceTimersByTime(300) })
    hasFocus.mockReturnValue(true)
    act(() => { window.dispatchEvent(new Event('focus')) })
    expect(document.activeElement).toBe(input)
    // 真正切走超过宽限期后才退出编辑态
    hasFocus.mockReturnValue(false)
    act(() => { window.dispatchEvent(new Event('blur')) })
    act(() => { vi.advanceTimersByTime(800) })
    expect(document.activeElement).not.toBe(input)
  })

  it('浮窗可直接搜索宏伟之镜等异界玩法并精准定位，不包含同名普通图', () => {
    const mirror = { ...node(-37, 182), areaId: 'MapAridPlains', name: '旱原', mechanics: ['DeliriumGigaMirror'] }
    const plain = { ...node(20, 20), areaId: 'MapAridPlains', name: '旱原' }
    act(() => update({ ...snapshot, nodes: [...snapshot.nodes, plain, mirror] }))
    const input = screen.getByRole('searchbox')
    fireEvent.change(input, { target: { value: '宏伟之境' } })
    expect(screen.getByRole('tab', { selected: true }).textContent).toBe('其他 1')
    expect(screen.getByText('宏伟之镜')).toBeTruthy()
    fireEvent.click(screen.getByText('旱原', { selector: '.ahud-row-title' }))
    expect(api.jump).toHaveBeenCalledWith(expect.objectContaining({ gridX: -37, gridY: 182, nodeKey: '-37,182' }))
  })

  it('庇护所位置不偏移前哨原始坐标，离线收录的前哨也可以直跳', () => {
    const home = { ...node(8, 7), areaId: 'G_Endgame_Town', name: '高地神塔庇护所' }
    const post = (x: number, y: number, loaded: boolean): AtlasSearchMatch => ({
      ...match, ...node(x, y), nodeKey: gridKey(x, y), screenX: null, screenY: null,
      title: '狡猾活尸', matchKind: 'recruit', beamTier: 'recruit', loaded
    })
    const active = post(51, 265, true), archived = post(-116, 121, false)
    act(() => update({ ...snapshot, origin: resolveAtlasOrigin([home]), starredRecruits: [active], recruits: [archived, active] }))
    fireEvent.click(screen.getByRole('tab', { name: '招募前哨 1' }))
    expect(screen.queryByText('(-116, 121)')).toBeNull()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '狡活' } })
    expect(screen.getByText('(-116, 121)').closest('button')?.disabled).toBe(false)
    expect(screen.queryByText(/历史记录 · 未加载/)).toBeNull()
    fireEvent.click(screen.getByText('(-116, 121)'))
    expect(api.jump).toHaveBeenCalledWith(expect.objectContaining({ gridX: -116, gridY: 121, nodeKey: '-116,121' }))
    expect(screen.queryByText('(-124, 114)')).toBeNull()
    fireEvent.click(screen.getByText('(51, 265)'))
    expect(api.jump).toHaveBeenCalledWith(expect.objectContaining({ gridX: 51, gridY: 265, nodeKey: '51,265' }))
    fireEvent.click(screen.getByTitle('高地神塔庇护所'))
    expect(api.jump).toHaveBeenLastCalledWith(expect.objectContaining({ gridX: 8, gridY: 7, nodeKey: '8,7' }))
  })

  it('去迷雾时原版隐藏的前哨和地图仍可直跳，不和历史未加载混淆', () => {
    const post = { ...snapshot.recruits[0], ...node(51, 265), nodeKey: '51,265', pinVisible: false, title: '狡猾活尸' }
    const crypt = { ...match, pinVisible: false, matchKind: 'map' as const, title: '乌特雷boss战', searchNames: ['静谧陵墓'] }
    act(() => update({ ...snapshot, starredRecruits: [post], recruits: [post], keywordMaps: [crypt] }))
    fireEvent.click(screen.getByRole('tab', { name: '招募前哨 1' }))
    expect(screen.getByText(/迷雾外/).closest('button')?.disabled).toBe(false)
    fireEvent.click(screen.getByText('(51, 265)'))
    expect(api.jump).toHaveBeenCalledWith(expect.objectContaining({ gridX: 51, gridY: 265 }))
    const input = screen.getByRole('searchbox')
    for (const word of ['乌boss', '静陵', '狡活']) {
      fireEvent.change(input, { target: { value: word } })
      fireEvent.click(screen.getByText(/迷雾外/))
    }
    expect(api.jump.mock.calls.map(([v]) => v.nodeKey)).toEqual(['51,265', mark.key, mark.key, '51,265'])
  })

  it('仅组合键开关预览，Esc 不退出', () => {
    act(() => zoom())
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(document.querySelector('.ahud-fs-card')).toBeTruthy()
    act(() => zoom())
    expect(document.querySelector('.ahud-fs-card')).toBeNull()
    expect(api.closeHud).not.toHaveBeenCalled()
  })

  it('连续点标记、相邻普通点、空白网格和原点，按缩放后位置直接定位', () => {
    act(() => update({ ...snapshot, starredRecruits: [] }))
    const canvas = map()
    // 高度约束下 4200 世界单位映射为 (218 - 36) / 1.16 像素。
    for (const offset of [42, 50, 59, 0]) {
      fireEvent.click(canvas, { clientX: 40 + 1.5 * (160 + offset), clientY: 30 + 1.5 * 109 })
    }
    expect(api.jump.mock.calls.map(([req]) => req.nodeKey)).toEqual(['10,-10', '12,-12', '14,-14', '0,0'])
    expect(api.jump.mock.calls[0][0]).toMatchObject({ gridX: 10, gridY: -10, worldX: 1120, worldY: mark.worldY })
    expect(canvas.isConnected).toBe(true)
    const counter = document.querySelector('.ahud-step-count')!
    expect(counter.textContent).toBe('1')
    fireEvent.click(screen.getByRole('button', { name: '下一个' }))
    expect(counter.textContent).toBe('1/1')
  })

  it('悬停提示按实际画布比例锚定，在上下边缘自动换向', () => {
    const canvas = map()
    fireEvent.mouseMove(canvas, { clientX: 472, clientY: 33 })
    const tip = document.querySelector<HTMLElement>('.an-map-tip')!
    expect(tip.style.left).toBe('90%')
    expect(tip.style.transform).toBe('translateX(-90%)')
    expect(tip.style.top).toBe('16px')
    fireEvent.mouseMove(canvas, { clientX: 64, clientY: 354 })
    expect(tip.style.bottom).toBe('12px')
    expect(tip.style.top).toBe('')
    fireEvent.mouseLeave(canvas)
    expect(tip.isConnected).toBe(false)
    expect(api.jump).not.toHaveBeenCalled()
  })

  it('放大地图连续定位后仍展开，收起后小图可继续点击', () => {
    fireEvent.click(screen.getByRole('button', { name: '放大小地图' }))
    const canvas = map()
    const { left, top, width, height } = canvas.getBoundingClientRect()
    for (const x of [0.4, 0.5, 0.6]) {
      fireEvent.click(canvas, { clientX: left + x * width, clientY: top + 0.5 * height })
    }
    expect(api.jump).toHaveBeenCalledTimes(3)
    expect(api.jump.mock.calls[1][0].nodeKey).toBe('0,0')
    expect(canvas.closest('.ahud-fs-card')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '收起大地图' }))
    fireEvent.click(map(), { clientX: 280, clientY: 194 })
    expect(api.jump).toHaveBeenCalledTimes(4)
    expect(api.closeHud).not.toHaveBeenCalled()
  })

  it('连点相邻目标可分别定位，同一目标的双击只跳一次', () => {
    act(() => update({ ...snapshot, starredRecruits: [] }))
    const canvas = map()
    const click = (offset: number, detail: number): void => {
      const point = { clientX: 40 + 1.5 * (160 + offset), clientY: 194 }
      fireEvent.pointerDown(canvas, point)
      fireEvent.click(canvas, { ...point, detail })
    }
    click(48, 1)
    click(50, 2)
    click(51, 3)
    click(50, 1)
    click(51, 2)
    expect(api.jump.mock.calls.map(([req]) => req.nodeKey)).toEqual(['10,-10', '12,-12', '12,-12'])
  })

  it('按下后轻微抖动，仍定位到按下时的标记', () => {
    act(() => update({ ...snapshot, starredRecruits: [] }))
    const canvas = map()
    fireEvent.pointerDown(canvas, { clientX: 352, clientY: 194 })
    fireEvent.pointerMove(canvas, { clientX: 357, clientY: 194 })
    fireEvent.click(canvas, { clientX: 357, clientY: 194 })
    expect(api.jump).toHaveBeenCalledOnce()
    expect(api.jump).toHaveBeenCalledWith(expect.objectContaining({ nodeKey: mark.key }))
  })

  it('拖动后移回、取消、右键及繁忙或空图时均不触发跳转', () => {
    const canvas = map()
    const point = { clientX: 280, clientY: 194 }
    fireEvent.pointerDown(canvas, point)
    fireEvent.pointerMove(canvas, { ...point, clientX: 289 })
    fireEvent.click(canvas, point)
    fireEvent.pointerDown(canvas, point)
    fireEvent.pointerCancel(canvas, point)
    fireEvent.click(canvas, point)
    fireEvent.click(canvas, { ...point, button: 2 })
    for (const patch of [{ jumpState: 'flying' }, { jumpState: 'centering' }, { nodes: [] }] as const) {
      act(() => update({ ...snapshot, ...patch } as AtlasNavSnapshot))
      fireEvent.click(canvas, point)
    }
    expect(api.jump).not.toHaveBeenCalled()
    act(() => update(snapshot))
    fireEvent.click(canvas, { ...point, detail: 2 })
    expect(api.jump).toHaveBeenCalledOnce()
  })

  it('窗口缩小后屏外面板恢复默认停靠，不把导航与小地图堆到同一个角落', () => {
    cleanup()
    vi.stubGlobal('innerWidth', 1440)
    localStorage.setItem('pot.atlas.hud.search', JSON.stringify({ left: 1458, top: 0 }))
    localStorage.setItem('pot.atlas.hud.mini-br', JSON.stringify({ left: 2143, top: 0 }))
    render(<AtlasHud />)
    act(() => update(snapshot))
    const offsets = (): string[] => Array.from(document.querySelectorAll<HTMLElement>('.ahud-panel'), (panel) => panel.style.left)
    expect(offsets()).toEqual(['', ''])
    vi.stubGlobal('innerWidth', 2560)
    fireEvent(window, new Event('resize'))
    expect(offsets()).toEqual(['1458px', '2143px'])
  })

  it('顶部拖动条支持键盘微调、独立记忆和双击复位，不触发跳转', () => {
    const [search, mini] = screen.getAllByRole('button', { name: /拖动移动/ })
    fireEvent.keyDown(mini, { key: 'ArrowRight', shiftKey: true })
    expect(mini.parentElement!.style.left).toBe('1px')
    expect(search.parentElement!.style.left).toBe('')
    expect(JSON.parse(localStorage.getItem('pot.atlas.hud.mini-br')!).left).toBe(1)
    fireEvent.doubleClick(mini)
    expect(localStorage.getItem('pot.atlas.hud.mini-br')).toBeNull()
    expect(mini.parentElement!.hasAttribute('data-moved')).toBe(false)
    expect(api.jump).not.toHaveBeenCalled()
  })
})
