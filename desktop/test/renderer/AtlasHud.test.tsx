// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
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
  bookmarks: [], bookmarkLimit: 16, bookmarkState: 'idle', bookmarkMessage: null,
  nodes, origin: resolveAtlasOrigin(nodes), viewport: null, edges: [], clusters: [],
  highValueHideouts: [match], starredRecruits: [], searchQuery: '招募', searchMode: 'all',
  searchMatches: [{ ...match, title: '拖网者', matchKind: 'recruit', beamTier: 'recruit' }],
  activeMatchIndex: 0, activeRoute: [], config: DEFAULT_ATLAS_NAV_CONFIG, lang: 'cn'
}

let update: (next: AtlasNavSnapshot) => void
const api = {
  status: async () => snapshot,
  onState: (fn: typeof update) => { update = fn; return () => {} },
  setInteractive: vi.fn(), jump: vi.fn(), bookmark: vi.fn(), closeHud: vi.fn(), setSearch: vi.fn()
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
  await screen.findByRole('searchbox')
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('异界悬浮层', () => {
  it('原生书签已满时仍可筛选和跳转超出上限的城堡，地图点击也保留编号', () => {
    const target = { nodeKey: mark.key, gridX: mark.gridX, gridY: mark.gridY, worldX: mark.worldX, worldY: mark.worldY, label: '城堡#33' }
    const marks = Array.from({ length: 34 }, (_, index) => ({
      index, account: index === 33 ? 'Test#1234' : null, frontline: index === 33, target: index === 33 ? target : null
    }))
    const bookmarks = Array.from({ length: 16 }, (_, i) => ({ nodeKey: gridKey(i, i), gridX: i, gridY: i, label: 'old', icon: 0 }))
    const state: AtlasNavSnapshot = { ...snapshot, bookmarks, castles: { league: 'test', status: 'ready', updatedAt: 1, marks } }
    act(() => update(state))
    const chip = screen.getByRole('button', { name: '城堡 34' })
    fireEvent.click(chip)
    expect(document.querySelectorAll('.ahud-castles button')).toHaveLength(34)
    fireEvent.click(screen.getByRole('button', { name: '城堡#0' }))
    expect(api.jump).not.toHaveBeenCalled()
    fireEvent.change(screen.getByPlaceholderText('编号或领主'), { target: { value: 'test#' } })
    expect(document.querySelectorAll('.ahud-castles button')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: '城堡#33' }))
    expect(api.jump).toHaveBeenCalledWith(target)
    expect(chip.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(chip)
    fireEvent.change(screen.getByPlaceholderText('编号或领主'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: '前线 1' }))
    expect(document.querySelectorAll('.ahud-castles button')).toHaveLength(1)
    fireEvent.click(map(), { clientX: 40 + 1.5 * 202, clientY: 30 + 1.5 * 109 })
    expect(api.jump).toHaveBeenNthCalledWith(2, target)
    fireEvent.click(chip)
    act(() => update({ ...state, jumpState: 'flying' }))
    fireEvent.click(screen.getByRole('button', { name: '城堡#33' }))
    expect(api.jump).toHaveBeenCalledTimes(2)
    act(() => update(state))
    fireEvent.click(screen.getByTitle('全屏小地图 (M)'))
    const full = map()
    const { left, top, width, height } = full.getBoundingClientRect()
    const scale = Math.min((width - 54) / 5600, (height - 54) / 4200) / 1.16
    const pos = { clientX: left + width / 2 + mark.worldX * scale, clientY: top + height / 2 }
    fireEvent.mouseMove(full, pos)
    expect(screen.getByText('城堡#33 · Test#1234')).toBeTruthy()
    fireEvent.click(full, pos)
    expect(api.jump).toHaveBeenNthCalledWith(3, target)
    expect(chip.getAttribute('aria-expanded')).toBe('true')
    expect(api.setSearch).not.toHaveBeenCalled()
    expect(api.bookmark).not.toHaveBeenCalled()
  })

  it('实机仅保留面板内的小地图，旧配置也不再绘制屏外箭头与标签', () => {
    const legacy = { ...snapshot.config, showOffscreenArrows: true }
    act(() => update({ ...snapshot, config: legacy }))
    expect(document.querySelectorAll('canvas')).toHaveLength(1)
    expect(document.querySelector('.ahud-panel canvas.an-map-canvas')).toBeTruthy()
    act(() => update({ ...snapshot, demoMode: true }))
    expect(document.querySelector('.ahud-world-canvas')).toBeTruthy()
    act(() => update(snapshot))
    expect(document.querySelector('.ahud-world-canvas')).toBeNull()
  })

  it('统计和搜索共用跳转栏，切换保留输入、等级、价值与关闭入口', () => {
    expect(document.querySelectorAll('.ahud-panel')).toHaveLength(2)
    const button = screen.getByRole('button', { name: '高价值藏身处 1' })
    const panel = within(button.closest<HTMLElement>('.ahud-search-dock')!)
    fireEvent.click(button)
    expect(panel.getByText('T0')).toBeTruthy()
    expect(panel.getByText('120D')).toBeTruthy()
    expect(panel.getByText('魔血', { selector: '.ahud-row-title' })).toBeTruthy()
    fireEvent.focus(screen.getByRole('searchbox'))
    expect(panel.queryByText('T0')).toBeNull()
    expect(panel.getByText('拖网者')).toBeTruthy()
    expect(screen.getByDisplayValue('招募')).toBeTruthy()
    expect(api.setSearch).not.toHaveBeenCalled()
    expect(api.jump).not.toHaveBeenCalled()
    fireEvent.click(button)
    fireEvent.click(within(panel.getByText('T0').parentElement!).getByText('跳转'))
    expect(api.jump).toHaveBeenCalledWith(expect.objectContaining({ nodeKey: mark.key }))
    expect(panel.queryByText('T0')).toBeNull()
    act(() => update({ ...snapshot, highValueHideouts: [] }))
    fireEvent.click(panel.getByRole('button', { name: '高价值藏身处 0' }))
    expect(panel.getByText(/暂无 T0/)).toBeTruthy()
    fireEvent.click(panel.getByRole('button', { name: '关闭悬浮层' }))
    expect(api.closeHud).toHaveBeenCalledOnce()
  })

  it('连续点标记、相邻普通点、空白网格和原点，按缩放后位置直接定位', () => {
    const canvas = map()
    // 高度约束下 4200 世界单位映射为 (218 - 36) / 1.16 像素。
    for (const offset of [42, 50, 59, 0]) {
      fireEvent.click(canvas, { clientX: 40 + 1.5 * (160 + offset), clientY: 30 + 1.5 * 109 })
    }
    expect(api.jump.mock.calls.map(([req]) => req.nodeKey)).toEqual(['10,-10', '12,-12', '14,-14', '0,0'])
    expect(api.jump.mock.calls[0][0]).toMatchObject({ gridX: 10, gridY: -10, worldX: 1120, worldY: mark.worldY })
    expect(api.bookmark).not.toHaveBeenCalled()
    expect(canvas.isConnected).toBe(true)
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
    fireEvent.click(screen.getByTitle('全屏小地图 (M)'))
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

  it('拖动后移回、右键、双击第二次及繁忙或空图时均不触发跳转', () => {
    const canvas = map()
    const point = { clientX: 280, clientY: 194 }
    fireEvent.pointerDown(canvas, point)
    fireEvent.pointerMove(canvas, { ...point, clientX: 289 })
    fireEvent.click(canvas, point)
    fireEvent.click(canvas, { ...point, button: 2 })
    fireEvent.click(canvas, { ...point, detail: 2 })
    for (const patch of [{ jumpState: 'flying' }, { jumpState: 'centering' }, { bookmarkState: 'running' }, { nodes: [] }] as const) {
      act(() => update({ ...snapshot, ...patch } as AtlasNavSnapshot))
      fireEvent.click(canvas, point)
    }
    expect(api.jump).not.toHaveBeenCalled()
    act(() => update(snapshot))
    fireEvent.click(canvas, point)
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
