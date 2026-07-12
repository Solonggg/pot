/**
 * canvas 渲染管线单测（canvas.ts）：用 mock 2D ctx + mock 图片仓库驱动 drawTreeCanvas，
 * 验证世界 transform、矢量连线描边（stroke/beginPath）、图标图集亮/暗态裁剪、节点框绘制、命中测试、
 * 搜索脉冲圆（fill+arc）。 author: wangjie
 */
import { describe, it, expect } from 'vitest'
import type { TreePayload } from '@shared/trees'
import { buildModel } from '../../../src/renderer/src/components/tree/model'
import type { SpriteSheet } from '../../../src/renderer/src/components/tree/frames'
import {
  createDrawScheduler,
  drawTreeCanvas,
  pickNode,
  type CanvasScene,
  type ImageStore
} from '../../../src/renderer/src/components/tree/canvas'

/** 记录调用的 mock 2D 上下文。 */
function mockCtx(): { ctx: CanvasRenderingContext2D; calls: unknown[][] } {
  const calls: unknown[][] = []
  const rec =
    (name: string) =>
    (...args: unknown[]): void => {
      calls.push([name, ...args])
    }
  const ctx = {
    setTransform: rec('setTransform'),
    clearRect: rec('clearRect'),
    drawImage: rec('drawImage'),
    save: rec('save'),
    restore: rec('restore'),
    translate: rec('translate'),
    rotate: rec('rotate'),
    beginPath: rec('beginPath'),
    moveTo: rec('moveTo'),
    lineTo: rec('lineTo'),
    arc: rec('arc'),
    fill: rec('fill'),
    fillText: rec('fillText'),
    stroke: rec('stroke'),
    globalAlpha: 1,
    imageSmoothingQuality: 'low',
    lineCap: 'butt',
    lineJoin: 'miter',
    filter: 'none',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 0
  } as unknown as CanvasRenderingContext2D
  return { ctx, calls }
}

/** 任意 URL 均返回同一 fake 图片的仓库（保证 drawImage 分支进入）。 */
function fakeStore(): ImageStore {
  const img = { complete: true, naturalWidth: 1 } as unknown as HTMLImageElement
  return { get: (url) => (url ? img : null) }
}

const sheet = (keys: string[], w = 8): SpriteSheet => ({
  frames: Object.fromEntries(keys.map((k) => [k, { frame: { x: 0, y: 0, w, h: w } }])),
  meta: { image: 'x.webp', size: { w: 64, h: 64 } }
})

const PATH_A = 'Art/2DArt/SkillIcons/passives/A.png'
const PATH_B = 'Art/2DArt/SkillIcons/passives/B.png'

function makePayload(): TreePayload {
  return {
    classes: [],
    groups: { '0': { x: 0, y: 0, orbits: [0], nodes: ['A', 'B'] } },
    nodes: {
      A: {
        skill: 1,
        group: 0,
        orbit: 0,
        orbitIndex: 0,
        x: 0,
        y: 0,
        kind: 'normal',
        out: [{ id: 'B', orbit: 0 }],
        icon: 'a.webp',
        iconPath: PATH_A,
        name: { en: 'A' },
        stats: { en: [] }
      },
      B: {
        skill: 2,
        group: 0,
        orbit: 0,
        orbitIndex: 0,
        x: 200,
        y: 0,
        kind: 'normal',
        out: [],
        icon: 'b.webp',
        iconPath: PATH_B,
        name: { en: 'B' },
        stats: { en: [] }
      }
    },
    constants: { skillsPerOrbit: [1], orbitRadii: [0] },
    points: { totalPoints: 100, ascendancyPoints: 8 },
    jewelSlots: [],
    min_x: -500,
    min_y: -500,
    max_x: 500,
    max_y: 500,
    imageZoomLevels: [],
    spriteAssets: {
      background: { json: 'background.json', image: 'background.webp' },
      'group-background': { json: 'group-background.json', image: 'group-background.webp' },
      frame: { json: 'frame.json', image: 'frame.webp' },
      skills: { json: 'skills.json', image: 'skills.webp' },
      'skills-disabled': { json: 'skills-disabled.json', image: 'skills-disabled.webp' }
    }
  }
}

function makeScene(payload: TreePayload): CanvasScene {
  const model = buildModel(payload)
  return {
    payload,
    model,
    tree: 'passive',
    allocated: new Set(['A']), // A 已分配、B 未分配 → 连线为 base（A 单端已分配但 B 不可达时 base）
    reachable: new Set(['B']), // A→B 属可加点连线
    hits: new Set<string>(),
    isVisible: () => true,
    visibleIds: ['A', 'B'],
    skillsSheet: sheet([`normalActive:${PATH_A}`, `normalActive:${PATH_B}`]),
    disabledSheet: sheet([`normalInactive:${PATH_A}`, `normalInactive:${PATH_B}`], 5),
    frameSheet: sheet(['frame:PSSkillFrame', 'frame:PSSkillFrameActive', 'frame:PSSkillFrameHighlighted'])
  }
}

describe('drawTreeCanvas', () => {
  it('应用世界 transform（含 dpr）并清屏', () => {
    const { ctx, calls } = mockCtx()
    drawTreeCanvas(ctx, 2, { k: 0.5, x: 100, y: 50 }, { w: 800, h: 600 }, makeScene(makePayload()), fakeStore())
    const st = calls.find((c) => c[0] === 'setTransform' && c[5] === 200)
    expect(st).toEqual(['setTransform', 1, 0, 0, 1, 200, 100])
    expect(calls.some((c) => c[0] === 'clearRect')).toBe(true)
  })

  it('绘制矢量连线（beginPath+stroke）与节点图标、节点框', () => {
    const { ctx, calls } = mockCtx()
    drawTreeCanvas(ctx, 1, { k: 0.5, x: 400, y: 300 }, { w: 800, h: 600 }, makeScene(makePayload()), fakeStore())
    const draws = calls.filter((c) => c[0] === 'drawImage')
    // 背景瓦片 + 两节点图标 + 两节点框（数量宽松）
    expect(draws.length).toBeGreaterThan(3)
    // 连线为矢量：出现 beginPath + stroke（可加点线含 moveTo/lineTo）
    expect(calls.some((c) => c[0] === 'stroke')).toBe(true)
    expect(calls.some((c) => c[0] === 'lineTo')).toBe(true)
  })

  it('已分配节点走 skills 亮态图集裁剪，未分配走 skills-disabled 暗态', () => {
    const payload = makePayload()
    const scene = makeScene(payload)
    const { ctx, calls } = mockCtx()
    drawTreeCanvas(ctx, 1, { k: 0.5, x: 400, y: 300 }, { w: 800, h: 600 }, scene, fakeStore())
    const draws = calls.filter((c) => c[0] === 'drawImage')
    // drawImage(img, sx, sy, sw, sh, ...)：源矩形宽 sw = c[4]。亮态帧 w=8、暗态帧 w=5 各至少一次。
    const srcW = new Set(draws.map((c) => c[4]))
    expect(srcW.has(8)).toBe(true) // 亮态帧（A 已分配）
    expect(srcW.has(5)).toBe(true) // 暗态帧（B 未分配）
  })

  it('搜索命中绘金黄脉冲圆（fill + arc）', () => {
    const payload = makePayload()
    const scene = makeScene(payload)
    scene.hits = new Set(['B'])
    const { ctx, calls } = mockCtx()
    drawTreeCanvas(ctx, 1, { k: 0.5, x: 400, y: 300 }, { w: 800, h: 600 }, scene, fakeStore(), 100)
    expect(calls.some((c) => c[0] === 'arc')).toBe(true)
    expect(calls.some((c) => c[0] === 'fill')).toBe(true)
  })

  it('hover 路径预览绘蓝紫线 + 发光圈 + 点数标注（fillText）', () => {
    const payload = makePayload()
    const scene = makeScene(payload)
    scene.hoverPath = ['A', 'B']
    const { ctx, calls } = mockCtx()
    drawTreeCanvas(ctx, 1, { k: 0.5, x: 400, y: 300 }, { w: 800, h: 600 }, scene, fakeStore(), 100)
    expect(calls.some((c) => c[0] === 'fillText')).toBe(true)
  })
})

describe('pickNode', () => {
  const payload = makePayload()
  it('命中半径内的最近节点', () => {
    expect(pickNode(2, 2, { k: 1, x: 0, y: 0 }, { payload, visibleIds: ['A', 'B'] })).toBe('A')
    expect(pickNode(200, 0, { k: 1, x: 0, y: 0 }, { payload, visibleIds: ['A', 'B'] })).toBe('B')
  })
  it('半径外返回 null', () => {
    expect(pickNode(1000, 1000, { k: 1, x: 0, y: 0 }, { payload, visibleIds: ['A', 'B'] })).toBeNull()
  })
})

describe('createDrawScheduler（rAF 守卫回归）', () => {
  function fakeRaf(): {
    raf: (cb: () => void) => number
    caf: (id: number) => void
    flush: () => void
    pending: () => number
    cancelled: number[]
  } {
    let nextId = 1
    const cbs = new Map<number, () => void>()
    const cancelled: number[] = []
    return {
      raf: (cb) => {
        const id = nextId++
        cbs.set(id, cb)
        return id
      },
      caf: (id) => {
        cbs.delete(id)
        cancelled.push(id)
      },
      flush: () => {
        const run = [...cbs.values()]
        cbs.clear()
        for (const cb of run) cb()
      },
      pending: () => cbs.size,
      cancelled
    }
  }

  it('同帧多次 schedule 合并为一帧，flush 后可再排', () => {
    const f = fakeRaf()
    let draws = 0
    const s = createDrawScheduler(() => draws++, f.raf, f.caf)
    s.schedule()
    s.schedule()
    s.schedule()
    expect(f.pending()).toBe(1)
    f.flush()
    expect(draws).toBe(1)
    s.schedule()
    f.flush()
    expect(draws).toBe(2)
  })

  it('cancel 后守卫复位：再 schedule 仍能排帧并绘制（StrictMode 双跑致全黑回归）', () => {
    const f = fakeRaf()
    let draws = 0
    const s = createDrawScheduler(() => draws++, f.raf, f.caf)
    s.schedule()
    s.cancel()
    expect(f.cancelled.length).toBe(1)
    expect(f.pending()).toBe(0)
    s.schedule()
    expect(f.pending()).toBe(1)
    f.flush()
    expect(draws).toBe(1)
  })

  it('空 cancel（无排帧）安全、不误 cancel', () => {
    const f = fakeRaf()
    const s = createDrawScheduler(() => {}, f.raf, f.caf)
    s.cancel()
    expect(f.cancelled.length).toBe(0)
  })
})
