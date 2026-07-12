/**
 * 天赋树 canvas 底层渲染：背景平铺 → 群组底图 → 职业底图 → 纹理连线（line.json 三态贴图）
 * → 节点图标（skills / skills-disabled 图集裁剪，未命中回退 tree-icons 逐图 + 灰度暗态）。
 * 与上层 SVG 共用同一 world transform（translate+scale），平移/缩放 rAF 节流重绘、加点变化重绘。
 * 5153 节点 × ~1.1 万边：视口裁剪 + 圆弧按屏幕弧长自适应细分，单帧重绘可接受。SVG 层保留节点框 /
 * 命中区 / 搜索圈 / tooltip。 author: wangjie
 */
import type { TreeNode, TreePayload } from '@shared/trees'
import type { TreeModel } from './model'
import type { SpriteSheet } from './frames'
import { ICON_D, frameKey, frameDiameter } from './frames'
import { lookupIconFrame, lineState, type LineState } from './sprites'
import { tessellateArc, type Pt } from './geom'
import { fxAssetSrc } from '../../lib/icon'

/** 连线纹理世界厚度（line.json LineConnector 原生高 17，取略粗以贴观感）。 */
const CONN_THICK = 22
/** 圆弧细分目标段长（世界单位）——按屏幕弧长换算段数，兼顾平滑与开销。 */
const CONN_SEG = 70
/** 背景平铺瓦片边长（世界单位，沿用旧 SVG 值）。 */
const BG_TILE = 900
/** 群组中心底图（MainCircle）世界直径——绘于树心 (0,0)，覆盖六职业起点环。 */
const GROUP_BG_D = 3800
/** 职业底图世界直径（绘于当前职业起点）。 */
const CLASS_BG_D = 2600

/** 惰性图片仓库：按 URL 缓存 HTMLImageElement，加载完成回调触发重绘。 */
export interface ImageStore {
  /** 取已加载图片；未加载则发起加载并返回 null（加载完成后触发 onLoad）。 */
  get(url: string | undefined): HTMLImageElement | null
}

/** 创建图片仓库（浏览器环境）。onLoad 在任一新图片加载完成后调用（供调用方安排重绘）。 */
export function createImageStore(onLoad: () => void): ImageStore {
  const cache = new Map<string, HTMLImageElement>()
  return {
    get(url) {
      if (!url) return null
      const hit = cache.get(url)
      if (hit) return hit.complete && hit.naturalWidth > 0 ? hit : null
      const img = new Image()
      cache.set(url, img)
      img.onload = onLoad
      img.onerror = () => {} // 失败静默（回退路径处理缺图）
      img.src = url
      return null
    }
  }
}

/**
 * rAF 单帧重绘调度器：schedule 合并同帧多次请求；cancel 后**必须复位内部 id**——
 * React 18 StrictMode（dev）effect 双跑会 cancel 掉首挂排的帧，若只 cancel 不复位，
 * 「已排帧」守卫将永久早退、canvas 一像素不画（实测致全黑）。抽为纯工厂便于回归单测。
 */
export interface DrawScheduler {
  /** 请求一次重绘（同帧内多次调用合并为一帧）。 */
  schedule(): void
  /** 取消未执行的帧并复位（卸载清理用；取消后再 schedule 仍可正常排帧）。 */
  cancel(): void
}

/** 创建调度器。raf/caf 可注入（单测用假实现），默认浏览器全局。 */
export function createDrawScheduler(
  draw: () => void,
  raf: (cb: () => void) => number = (cb) => requestAnimationFrame(cb),
  caf: (id: number) => void = (id) => cancelAnimationFrame(id)
): DrawScheduler {
  let id: number | null = null
  return {
    schedule() {
      if (id != null) return
      id = raf(() => {
        id = null
        draw()
      })
    },
    cancel() {
      if (id != null) {
        caf(id)
        id = null // 关键：复位，避免 StrictMode 双跑后守卫死锁
      }
    }
  }
}

/** 当前视口（world transform）。 */
export interface Viewport {
  k: number
  x: number
  y: number
}

/** canvas 场景数据（TreeGraph 每帧传入）。 */
export interface CanvasScene {
  payload: TreePayload
  model: TreeModel
  tree: 'passive' | 'atlas'
  allocated: Set<string>
  /** 可分配（微亮）集合——决定节点框 can 态。 */
  reachable: Set<string>
  /** 搜索命中集合——绘金色描边圈。 */
  hits: Set<string>
  isVisible: (id: string) => boolean
  visibleIds: string[]
  /** passive 当前职业起点节点（用于职业底图定位）；无则不画。 */
  classStartNode?: TreeNode
  /** 当前职业底图 spriteAssets 键（如 'background-monk'）；无对应底图则 undefined。 */
  classBgAsset?: string
  /** 官网图集 JSON（帧矩形）。 */
  lineSheet?: SpriteSheet | null
  skillsSheet?: SpriteSheet | null
  disabledSheet?: SpriteSheet | null
  groupBgSheet?: SpriteSheet | null
  frameSheet?: SpriteSheet | null
}

/**
 * 命中测试：屏幕点（相对画布左上）→ 世界坐标 → 最近可见节点（在其图标半径内）。无命中返回 null。
 * 线性扫描可见集，点击/悬浮频次低，5153 节点亚毫秒。
 */
export function pickNode(
  sx: number,
  sy: number,
  vp: Viewport,
  scene: Pick<CanvasScene, 'payload' | 'visibleIds'>
): string | null {
  const wx = (sx - vp.x) / vp.k
  const wy = (sy - vp.y) / vp.k
  const nodes = scene.payload.nodes
  let best: string | null = null
  let bestD = Infinity
  for (const id of scene.visibleIds) {
    const n = nodes[id]
    const rr = Math.max((ICON_D[n.kind] || 46) / 2, 26) // 命中半径下限，便于点小节点
    const dx = n.x - wx
    const dy = n.y - wy
    const d2 = dx * dx + dy * dy
    if (d2 <= rr * rr && d2 < bestD) {
      bestD = d2
      best = id
    }
  }
  return best
}

/** 图集图片 URL（tree-sprites 下）。 */
function spriteUrl(payload: TreePayload, asset: string | undefined): string | undefined {
  const a = asset ? payload.spriteAssets?.[asset] : undefined
  return a ? fxAssetSrc(`tree-sprites/${a.image}`) : undefined
}

/** 世界视口矩形（屏幕四角逆变换），含 margin 便于裁剪。 */
interface WorldRect {
  l: number
  t: number
  r: number
  b: number
}
function worldRect(vp: Viewport, w: number, h: number, margin: number): WorldRect {
  return {
    l: (0 - vp.x) / vp.k - margin,
    t: (0 - vp.y) / vp.k - margin,
    r: (w - vp.x) / vp.k + margin,
    b: (h - vp.y) / vp.k + margin
  }
}
function inRect(x: number, y: number, wr: WorldRect): boolean {
  return x >= wr.l && x <= wr.r && y >= wr.t && y <= wr.b
}
/** 线段/包围盒与视口相交（粗判：任一端点在内，或包围盒跨视口）。 */
function segVisible(ax: number, ay: number, bx: number, by: number, wr: WorldRect): boolean {
  if (inRect(ax, ay, wr) || inRect(bx, by, wr)) return true
  const minx = Math.min(ax, bx)
  const maxx = Math.max(ax, bx)
  const miny = Math.min(ay, by)
  const maxy = Math.max(ay, by)
  return maxx >= wr.l && minx <= wr.r && maxy >= wr.t && miny <= wr.b
}

/** 沿折线绘制连线纹理（每段一贴图，旋转贴合段向）。 */
function drawTexturedPolyline(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  fx: number,
  fy: number,
  fw: number,
  fh: number,
  pts: Pt[]
): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]
    const b = pts[i + 1]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const len = Math.hypot(dx, dy)
    if (len < 0.01) continue
    ctx.save()
    ctx.translate(a.x, a.y)
    ctx.rotate(Math.atan2(dy, dx))
    ctx.drawImage(img, fx, fy, fw, fh, 0, -CONN_THICK / 2, len, CONN_THICK)
    ctx.restore()
  }
}

/**
 * 主绘制入口。清屏 → 应用 world transform → 分层绘制。全部世界坐标，dpr 已并入 transform。
 */
export function drawTreeCanvas(
  ctx: CanvasRenderingContext2D,
  dpr: number,
  vp: Viewport,
  size: { w: number; h: number },
  scene: CanvasScene,
  store: ImageStore
): void {
  const { payload, model } = scene
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, size.w * dpr, size.h * dpr)
  ctx.setTransform(dpr * vp.k, 0, 0, dpr * vp.k, dpr * vp.x, dpr * vp.y)
  ctx.imageSmoothingQuality = 'high'

  const wr = worldRect(vp, size.w, size.h, 200)

  // 1) 背景平铺
  const bgImg = store.get(spriteUrl(payload, 'background'))
  if (bgImg) {
    const x0 = Math.floor(wr.l / BG_TILE) * BG_TILE
    const y0 = Math.floor(wr.t / BG_TILE) * BG_TILE
    ctx.globalAlpha = 0.5
    for (let x = x0; x < wr.r; x += BG_TILE) {
      for (let y = y0; y < wr.b; y += BG_TILE) {
        ctx.drawImage(bgImg, x, y, BG_TILE, BG_TILE)
      }
    }
    ctx.globalAlpha = 1
  }

  // 2) 群组中心底图（MainCircle）：绘于树心 (0,0)，覆盖六职业起点环。整圈巨大，仅在其包围盒与视口
  //    相交时绘（单次 drawImage，canvas 自裁剪）。
  const groupBgImg = store.get(spriteUrl(payload, 'group-background'))
  const mainFrame =
    scene.groupBgSheet?.frames['startNode:MainCircle'] ??
    scene.groupBgSheet?.frames['startNode:MainCircleActive']
  const gr = GROUP_BG_D / 2
  if (groupBgImg && mainFrame && gr >= wr.l && -gr <= wr.r && gr >= wr.t && -gr <= wr.b) {
    const f = mainFrame.frame
    ctx.globalAlpha = 0.9
    ctx.drawImage(groupBgImg, f.x, f.y, f.w, f.h, -gr, -gr, GROUP_BG_D, GROUP_BG_D)
    ctx.globalAlpha = 1
  }

  // 3) 职业底图（passive 当前职业起点整图）
  if (scene.tree === 'passive' && scene.classStartNode && scene.classBgAsset) {
    const cImg = store.get(spriteUrl(payload, scene.classBgAsset))
    if (cImg) {
      const cx = scene.classStartNode.x
      const cy = scene.classStartNode.y
      ctx.drawImage(cImg, cx - CLASS_BG_D / 2, cy - CLASS_BG_D / 2, CLASS_BG_D, CLASS_BG_D)
    }
  }

  // 4) 纹理连线（三态：Normal → Intermediate → Active，后者覆前者）
  const lineImg = store.get(spriteUrl(payload, 'line'))
  const lineSheet = scene.lineSheet
  if (lineImg && lineSheet) {
    const connFrame = (st: LineState): { x: number; y: number; w: number; h: number } | undefined =>
      lineSheet.frames[`line:LineConnector${st}`]?.frame
    // 分桶：三态各收集可见边的折线点串，再按序绘制（保证 Active 在最上）。
    const buckets: Record<LineState, Pt[][]> = { Normal: [], Intermediate: [], Active: [] }
    const zoomSeg = CONN_SEG / Math.max(vp.k, 0.001) // 屏幕段长恒定：世界段长随缩放反比
    for (const [key, g] of model.edgeGeom) {
      const pair = model.edgePair.get(key)
      if (!pair) continue
      if (!scene.isVisible(pair[0]) || !scene.isVisible(pair[1])) continue
      if (!segVisible(g.ax, g.ay, g.bx, g.by, wr)) continue
      const st = lineState(scene.allocated.has(pair[0]), scene.allocated.has(pair[1]))
      const pts = g.arc
        ? tessellateArc(g.ax, g.ay, g.bx, g.by, g.r, 0, g.sweep, Math.min(zoomSeg, 600))
        : [
            { x: g.ax, y: g.ay },
            { x: g.bx, y: g.by }
          ]
      buckets[st].push(pts)
    }
    for (const st of ['Normal', 'Intermediate', 'Active'] as LineState[]) {
      const cf = connFrame(st)
      if (!cf) continue
      for (const pts of buckets[st]) drawTexturedPolyline(ctx, lineImg, cf.x, cf.y, cf.w, cf.h, pts)
    }
  }

  // 5) 节点图标：图集裁剪优先（亮/暗态），回退 tree-icons（暗态灰度）。
  const skillsImg = store.get(spriteUrl(payload, 'skills'))
  const disabledImg = store.get(spriteUrl(payload, 'skills-disabled'))
  const nodes = payload.nodes
  const fallbackDark: TreeNode[] = [] // 需灰度暗态的回退图标（批量末尾统一 filter）

  for (const id of scene.visibleIds) {
    const n = nodes[id]
    if (!inRect(n.x, n.y, wr)) continue
    const d = ICON_D[n.kind] || 46
    const active = scene.allocated.has(id)
    // 图集裁剪
    const sheet = active ? scene.skillsSheet : scene.disabledSheet
    const atlasImg = active ? skillsImg : disabledImg
    const hit = lookupIconFrame(n, sheet, active ? 'active' : 'inactive')
    if (hit && atlasImg) {
      const f = hit.frame
      ctx.drawImage(atlasImg, f.x, f.y, f.w, f.h, n.x - d / 2, n.y - d / 2, d, d)
      continue
    }
    // 回退 tree-icons 逐图
    if (!n.icon) continue
    const img = store.get(fxAssetSrc(`tree-icons/${n.icon}`))
    if (!img) continue
    if (active) {
      ctx.drawImage(img, n.x - d / 2, n.y - d / 2, d, d)
    } else {
      fallbackDark.push(n) // 延后批量灰度
    }
  }
  // 回退暗态：统一设 filter 一次，减少状态切换开销。
  if (fallbackDark.length) {
    ctx.filter = 'grayscale(0.85) brightness(0.55)'
    for (const n of fallbackDark) {
      const d = ICON_D[n.kind] || 46
      const img = store.get(fxAssetSrc(`tree-icons/${n.icon}`))
      if (img) ctx.drawImage(img, n.x - d / 2, n.y - d / 2, d, d)
    }
    ctx.filter = 'none'
  }

  // 6) 节点框（frame.json 三态：un/can/alloc）——绘于图标之上（框中心透明）。mastery 无框。
  const frameImg = store.get(spriteUrl(payload, 'frame'))
  const frameSheet = scene.frameSheet
  if (frameImg && frameSheet) {
    for (const id of scene.visibleIds) {
      const n = nodes[id]
      if (!inRect(n.x, n.y, wr)) continue
      const state = scene.allocated.has(id) ? 'alloc' : scene.reachable.has(id) ? 'can' : 'un'
      const key = frameKey(n, state)
      if (!key) continue
      const f = frameSheet.frames[key]?.frame
      if (!f) continue
      const d = frameDiameter(n)
      ctx.drawImage(frameImg, f.x, f.y, f.w, f.h, n.x - d / 2, n.y - d / 2, d, d)
    }
  }

  // 7) 搜索命中金色描边圈（带发光）。
  if (scene.hits.size) {
    ctx.save()
    ctx.strokeStyle = '#ffdd88'
    ctx.lineWidth = 8
    ctx.shadowColor = 'rgba(255,221,136,0.8)'
    ctx.shadowBlur = 10
    for (const id of scene.hits) {
      const n = nodes[id]
      if (!inRect(n.x, n.y, wr)) continue
      const r = (ICON_D[n.kind] || 46) / 2 + 14
      ctx.beginPath()
      ctx.arc(n.x, n.y, r, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.restore()
  }
}
