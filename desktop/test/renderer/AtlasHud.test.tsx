// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { AtlasHud } from '@/hud/AtlasHud'
import {
  DEFAULT_ATLAS_NAV_CONFIG, gridKey, gridToWorld, resolveAtlasOrigin,
  type AtlasNavSnapshot, type AtlasNodeRecord, type AtlasSearchMatch
} from '@shared/atlas-nav'

function node(gridX: number, gridY: number): AtlasNodeRecord {
  const { x, y } = gridToWorld(gridX, gridY)
  return {
    key: gridKey(gridX, gridY), gridX, gridY, worldX: x, worldY: y, worldZ: 0,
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
  recruits: [{ ...match, nodeKey: nodes[3].key, gridX: 12, gridY: -12, title: '拖网者', matchKind: 'recruit', beamTier: 'recruit' }],
  config: DEFAULT_ATLAS_NAV_CONFIG, lang: 'cn'
}

let progress: (p: Pick<AtlasNavSnapshot, 'jumpState' | 'jumpMessage'>) => void
let zoom: () => void
let update: (next: AtlasNavSnapshot) => void
const api = {
  status: async () => snapshot,
  onState: (fn: typeof update) => { update = fn; return () => {} },
  onJumpProgress: (fn: typeof progress) => { progress = fn; return () => {} },
  abortJump: vi.fn(), setRegions: vi.fn(), jump: vi.fn(), closeHud: vi.fn(),
  onZoom: (fn: () => void) => { zoom = fn; return () => {} }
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
  await screen.findByRole('tab', { name: '全部 2' })
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('异界悬浮层', () => {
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
    fireEvent.click(screen.getByRole('tab', { name: '藏身处 1' }))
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

  it('只更新跳转进度也能停止，取消、失败、到达后无需新地图帧即可继续点击', () => {
    fireEvent.click(screen.getByRole('tab', { name: '藏身处 1' }))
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
    expect(document.querySelector('.ahud-jump-msg')?.textContent).toBe('拖网者')
    act(() => update({ ...snapshot, ...error }))
    expect(document.querySelector('.ahud-jump-msg')?.textContent).toBe('拖网者')
    expect(document.querySelector('.ahud-jump-msg.err')).toBeNull()
  })

  it('可筛选和跳转全部城堡，地图点击也保留编号', () => {
    const target = { nodeKey: mark.key, gridX: mark.gridX, gridY: mark.gridY, worldX: mark.worldX, worldY: mark.worldY, label: '城堡#33' }
    const marks = Array.from({ length: 34 }, (_, index) => ({
      index, frontline: index === 33, target: index === 33 ? target : null
    }))
    const state: AtlasNavSnapshot = { ...snapshot, castles: { league: 'test', status: 'ready', updatedAt: 1, marks } }
    act(() => update(state))
    expect(screen.getByRole('tab', { name: '全部 2' })).toBeTruthy()
    const chip = screen.getByRole('tab', { name: '城堡 34' })
    fireEvent.click(chip)
    expect(document.querySelectorAll('.ahud-castles button')).toHaveLength(34)
    fireEvent.click(screen.getByRole('button', { name: '城堡#0' }))
    expect(api.jump).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '前线 1' }))
    expect(document.querySelectorAll('.ahud-castles button')).toHaveLength(1)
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
    expect(screen.getAllByText('城堡#33')[0]).toBeTruthy()
    fireEvent.click(full, pos)
    expect(api.jump).toHaveBeenNthCalledWith(3, target)
    expect(chip.getAttribute('aria-selected')).toBe('true')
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
    expect(screen.getAllByRole('tab').map((el) => el.textContent)).toEqual(['全部 2', '藏身处 1', '城堡 0', '招募前哨 1'])
    expect(screen.queryByRole('searchbox')).toBeNull()
    for (const name of ['藏身处 1', '城堡 0', '招募前哨 1']) {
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

  it('仅组合键开关预览，Esc 不退出', () => {
    act(() => zoom())
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(document.querySelector('.ahud-fs-card')).toBeTruthy()
    act(() => zoom())
    expect(document.querySelector('.ahud-fs-card')).toBeNull()
    expect(api.closeHud).not.toHaveBeenCalled()
  })

  it('连续点标记、相邻普通点、空白网格和原点，按缩放后位置直接定位', () => {
    const canvas = map()
    // 高度约束下 4200 世界单位映射为 (218 - 36) / 1.16 像素。
    for (const offset of [42, 50, 59, 0]) {
      fireEvent.click(canvas, { clientX: 40 + 1.5 * (160 + offset), clientY: 30 + 1.5 * 109 })
    }
    expect(api.jump.mock.calls.map(([req]) => req.nodeKey)).toEqual(['10,-10', '12,-12', '14,-14', '0,0'])
    expect(api.jump.mock.calls[0][0]).toMatchObject({ gridX: 10, gridY: -10, worldX: 1120, worldY: mark.worldY })
    expect(canvas.isConnected).toBe(true)
    const counter = document.querySelector('.ahud-step-count')!
    expect(counter.textContent).toBe('2')
    fireEvent.click(screen.getByRole('button', { name: '下一个' }))
    expect(counter.textContent).toBe('1/2')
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
