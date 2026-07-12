/**
 * 天赋树 / 异界树 canvas 底层渲染（照 renderer-spec 逆向官网 PixiJS 渲染器，单 2D canvas 复刻）：
 * 背景平铺 → 中心（职业立绘 / MainCircleActive 旋转 / MainCircle）→ mastery 特效 → 矢量连线
 * （基础灰 / 可加点暗琥珀脉冲 / 已加点金-白 + 蓝紫叠层）→ 节点（backing/图标/边框，按图集帧原生像素）
 * → 搜索脉冲金圆 → hover 最短路径预览（蓝紫线 + 发光圈 + 点数标注）。
 * 连线用 Graphics 式矢量描边（moveTo/lineTo/arc），非 line.json 纹理。全部世界坐标，dpr 并入 transform。
 * 命中/搜索半径用官网 getNodeRadius 世界值；边框/图标按图集帧原生 w/h 绘制（× SPRITE_SCALE 全局标定）。
 * author: wangjie
 */
import type { TreeNode, TreePayload } from '@shared/trees'
import type { TreeModel } from './model'
import type { SpriteSheet } from './frames'
import { frameKey, backingKey, getNodeRadius, resolveMasteryEffectKey } from './frames'
import { lookupIconFrame, classifyLine } from './sprites'
import { arcCenter } from './geom'
import { fxAssetSrc } from '../../lib/icon'

/** 图集帧原生像素 → 世界单位的全局标定系数（官网 sprite 直接按原生 px 落世界，1:1）。 */
const SPRITE_SCALE = 1
/** 背景平铺瓦片边长（世界单位）。 */
const BG_TILE = 900
/** 中心 MainCircle / MainCircleActive 世界直径（group-background 原生 2000，按职业起点环 ~1470 半径标定放大）。 */
const MAIN_CIRCLE_D = 3400
/** 中心职业立绘世界直径（background-<class> 原生 1500，居中放大填充中心区）。 */
const CLASS_ART_D = 2500
/** 连线基础灰（LINE_LAYER）/ 已加点金 / 升华未点纯黑 / 主树已加点蓝紫叠层。 */
const C_BASE = 'rgb(65,65,64)'
const C_ALLOC_GOLD = 'rgb(255,222,136)'
const C_ASC_BLACK = 'rgb(0,0,0)'
const C_OVERLAY = 'rgba(50,50,255,0.6)'

/** 惰性图片仓库：按 URL 缓存 HTMLImageElement，加载完成回调触发重绘。 */
export interface ImageStore {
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
      img.onerror = () => {}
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
  schedule(): void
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
        id = null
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

/** 连线绘制几何（直线 / 圆弧端点参数）。 */
type EdgeDrawGeom = {
  arc: boolean
  ax: number
  ay: number
  bx: number
  by: number
  r?: number
  sweep?: 0 | 1
}

/** canvas 场景数据（TreeGraph 每帧传入）。 */
export interface CanvasScene {
  payload: TreePayload
  model: TreeModel
  tree: 'passive' | 'atlas'
  allocated: Set<string>
  /** 可分配（微亮）集合——决定节点框 can 态与可加点连线。 */
  reachable: Set<string>
  /** 搜索命中集合——绘金黄脉冲圆。 */
  hits: Set<string>
  isVisible: (id: string) => boolean
  visibleIds: string[]
  /**
   * mastery 特效独立遍历列表（当前树全部 mastery 节点 id）；缺省回退按 visibleIds 过滤 mastery。
   * mastery 已从 visibleIds 排除（不画图标/框），特效由此列表单独绘制（renderer-spec §8）。
   */
  masteryIds?: string[]
  /**
   * 升华子树世界平移（renderer-spec §6.2）：ids=当前升华全部节点；dx/dy=平移量
   * （= (-offsetX,-offsetY) - 升华起点原坐标）。命中该集合的节点/连线端点统一加此偏移，
   * 把升华子树搬进中心圆盘区。offset 缺省时 dx=dy=0 回退原位。
   */
  ascShift?: { ids: Set<string>; dx: number; dy: number }
  /**
   * 升华 flavour 文本（renderer-spec §6.2）：选中升华时画于世界 (rect.x, rect.y*2)，
   * Cinzel、fontSize 50 世界单位、fill='#'+colour、居中、按 rect.width 词级断行，z 在节点层之上。
   */
  ascFlavour?: {
    text: string
    colour?: string
    rect?: { x: number; y: number; width: number; height: number }
  }
  /** hover 最短路径（从已分配前沿到悬浮节点的新增节点序列）；空/undefined 不画预览。 */
  hoverPath?: string[]
  /** 是否绘制中心图像（passive 且选了职业时 true；atlas 恒 false）。 */
  showCenter?: boolean
  /** 中心职业立绘 spriteAssets 键（如 'background-monk'）。 */
  classArtAsset?: string
  /** 中心职业立绘图集帧键（如 'classMonk:Class0'）。 */
  classArtFrame?: string
  /** 中心职业立绘图集 JSON（background-<class>.json）。 */
  classArtSheet?: SpriteSheet | null
  /**
   * 职业立绘世界偏移（renderer-spec §6.1 实现要点 7）：立绘中心 = (offset) × (CLASS_ART_D / 帧原生宽)
   * 等比标定（CLASS_ART_D 是对原生宽的放大估值）。缺省 → 居中 (0,0)。
   */
  classArtOffsetX?: number
  classArtOffsetY?: number
  /** MainCircleActive 旋转角（度，指向所选职业扇区）。 */
  classAngle?: number
  /** 官网图集 JSON（帧矩形）。 */
  skillsSheet?: SpriteSheet | null
  disabledSheet?: SpriteSheet | null
  groupBgSheet?: SpriteSheet | null
  frameSheet?: SpriteSheet | null
  masterySheet?: SpriteSheet | null
  /** mastery-effect-active 可用主题 token（供 masteryEffectKey 模糊匹配）。 */
  masteryTokens?: string[]
}

/**
 * 命中测试：屏幕点（相对画布左上）→ 世界坐标 → 最近可见节点（在其命中半径内）。无命中返回 null。
 * 命中半径用官网 getNodeRadius（下限 26 便于点小节点）。线性扫描可见集，5153 节点亚毫秒。
 */
export function pickNode(
  sx: number,
  sy: number,
  vp: Viewport,
  scene: Pick<CanvasScene, 'payload' | 'visibleIds' | 'ascShift'>
): string | null {
  const wx = (sx - vp.x) / vp.k
  const wy = (sy - vp.y) / vp.k
  const nodes = scene.payload.nodes
  const shift = scene.ascShift
  let best: string | null = null
  let bestD = Infinity
  for (const id of scene.visibleIds) {
    const n = nodes[id]
    const rr = Math.max(getNodeRadius(n), 26)
    const sh = shift && shift.ids.has(id)
    const dx = (sh ? n.x + shift.dx : n.x) - wx
    const dy = (sh ? n.y + shift.dy : n.y) - wy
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
function segVisible(ax: number, ay: number, bx: number, by: number, wr: WorldRect): boolean {
  if (inRect(ax, ay, wr) || inRect(bx, by, wr)) return true
  const minx = Math.min(ax, bx)
  const maxx = Math.max(ax, bx)
  const miny = Math.min(ay, by)
  const maxy = Math.max(ay, by)
  return maxx >= wr.l && minx <= wr.r && maxy >= wr.t && miny <= wr.b
}

/** 把一条边（直线 / 圆弧）追加进当前 path（供批量描边）。 */
function pathEdge(
  ctx: CanvasRenderingContext2D,
  g: { arc: boolean; ax: number; ay: number; bx: number; by: number; r?: number; sweep?: 0 | 1 }
): void {
  if (!g.arc || g.r == null || g.sweep == null) {
    ctx.moveTo(g.ax, g.ay)
    ctx.lineTo(g.bx, g.by)
    return
  }
  const c = arcCenter(g.ax, g.ay, g.bx, g.by, g.r, 0, g.sweep)
  if (!c) {
    ctx.moveTo(g.ax, g.ay)
    ctx.lineTo(g.bx, g.by)
    return
  }
  ctx.moveTo(g.ax, g.ay)
  ctx.arc(c.cx, c.cy, c.r, c.theta1, c.theta1 + c.dTheta, c.dTheta < 0)
}

/** 绘制一张图集帧（原生 px × SPRITE_SCALE，居中于世界坐标 cx,cy；rot 度可选）。 */
function drawFrame(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  sheet: SpriteSheet | null | undefined,
  key: string | null | undefined,
  cx: number,
  cy: number,
  scale = SPRITE_SCALE,
  rotDeg = 0
): boolean {
  if (!key || !sheet) return false
  const f = sheet.frames[key]?.frame
  if (!f) return false
  const w = f.w * scale
  const h = f.h * scale
  if (rotDeg) {
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate((rotDeg * Math.PI) / 180)
    ctx.drawImage(img, f.x, f.y, f.w, f.h, -w / 2, -h / 2, w, h)
    ctx.restore()
  } else {
    ctx.drawImage(img, f.x, f.y, f.w, f.h, cx - w / 2, cy - h / 2, w, h)
  }
  return true
}

/** 绝对尺寸绘制一张图集帧（居中，w/h 世界单位；mastery 特效等固定倍率用）。 */
function drawFrameSized(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  frame: { x: number; y: number; w: number; h: number },
  cx: number,
  cy: number,
  w: number,
  h: number
): void {
  ctx.drawImage(img, frame.x, frame.y, frame.w, frame.h, cx - w / 2, cy - h / 2, w, h)
}

/**
 * 主绘制入口。清屏 → 应用 world transform → 分层绘制。t=动画时间(ms) 驱动脉冲；静态帧传 0。
 */
export function drawTreeCanvas(
  ctx: CanvasRenderingContext2D,
  dpr: number,
  vp: Viewport,
  size: { w: number; h: number },
  scene: CanvasScene,
  store: ImageStore,
  t = 0
): void {
  const { payload, model } = scene
  const nodes = payload.nodes
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, size.w * dpr, size.h * dpr)
  ctx.setTransform(dpr * vp.k, 0, 0, dpr * vp.k, dpr * vp.x, dpr * vp.y)
  ctx.imageSmoothingQuality = 'high'
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  const wr = worldRect(vp, size.w, size.h, 300)

  // 升华平移 helper（renderer-spec §6.2）：命中 ascShift.ids 的节点/端点加偏移，把升华子树搬进中心圆盘。
  const shift = scene.ascShift
  const sxOf = (id: string, x: number): number => (shift && shift.ids.has(id) ? x + shift.dx : x)
  const syOf = (id: string, y: number): number => (shift && shift.ids.has(id) ? y + shift.dy : y)

  // 1) 背景平铺（官网单张全幅 TilingSprite，此处沿用瓦片平铺；alpha 略降以贴合暗底容器）。
  const bgImg = store.get(spriteUrl(payload, 'background'))
  if (bgImg) {
    const x0 = Math.floor(wr.l / BG_TILE) * BG_TILE
    const y0 = Math.floor(wr.t / BG_TILE) * BG_TILE
    ctx.globalAlpha = 0.85
    for (let x = x0; x < wr.r; x += BG_TILE) {
      for (let y = y0; y < wr.b; y += BG_TILE) {
        ctx.drawImage(bgImg, x, y, BG_TILE, BG_TILE)
      }
    }
    ctx.globalAlpha = 1
  }

  // 2) 中心图像（passive）：职业立绘（底）→ MainCircleActive（旋转）→ MainCircle（顶）。绘于树心 (0,0)。
  if (scene.showCenter) {
    const half = MAIN_CIRCLE_D / 2
    const inView = half >= wr.l && -half <= wr.r && half >= wr.t && -half <= wr.b
    if (inView) {
      // 职业立绘（自身图集 background-<class>）；按 artOffset 等比标定偏移立绘中心（renderer-spec §6.1）。
      if (scene.classArtAsset && scene.classArtFrame && scene.classArtSheet) {
        const artImg = store.get(spriteUrl(payload, scene.classArtAsset))
        const fr = scene.classArtSheet.frames[scene.classArtFrame]?.frame
        if (artImg && fr) {
          const s = CLASS_ART_D / (fr.w || CLASS_ART_D)
          const ox = (scene.classArtOffsetX ?? 0) * s
          const oy = (scene.classArtOffsetY ?? 0) * s
          drawFrameSized(ctx, artImg, fr, ox, oy, CLASS_ART_D, CLASS_ART_D)
        }
      }
      // MainCircleActive（旋转指向职业扇区）→ MainCircle（顶）
      const gbImg = store.get(spriteUrl(payload, 'group-background'))
      if (gbImg && scene.groupBgSheet) {
        drawFrameSizedByKey(ctx, gbImg, scene.groupBgSheet, 'startNode:MainCircleActive', MAIN_CIRCLE_D, scene.classAngle ?? 0)
        drawFrameSizedByKey(ctx, gbImg, scene.groupBgSheet, 'startNode:MainCircle', MAIN_CIRCLE_D, 0)
      }
    }
  }

  // 3) mastery 特效（MASTERY_LAYER，z 在连线之下）：独立遍历 masteryIds（mastery 已从 visibleIds 排除，
  // 不画图标/框，只画此特效底纹）；组内 keystone/notable 已点 alpha 1，否则 0.2；原生 ×1.35。
  const masteryImg = store.get(spriteUrl(payload, 'mastery-effect-active'))
  const masterySheet = scene.masterySheet
  if (masteryImg && masterySheet && scene.masteryTokens) {
    const hasKey = (k: string): boolean => !!masterySheet.frames[k]
    const masteryList =
      scene.masteryIds ?? scene.visibleIds.filter((id) => nodes[id].kind === 'mastery')
    for (const id of masteryList) {
      const n = nodes[id]
      if (!n || n.kind !== 'mastery') continue
      const mx = sxOf(id, n.x)
      const my = syOf(id, n.y)
      if (!inRect(mx, my, wr)) continue
      const key = resolveMasteryEffectKey(n, hasKey, scene.masteryTokens)
      if (!key) continue
      const fr = masterySheet.frames[key]?.frame
      if (!fr) continue
      const on = groupHasAllocated(model, payload, n.group, scene.allocated)
      ctx.globalAlpha = on ? 1 : 0.2
      drawFrameSized(ctx, masteryImg, fr, mx, my, fr.w * 1.35, fr.h * 1.35)
    }
    ctx.globalAlpha = 1
  }

  // 4) 连线（矢量描边）：主树基础灰 / 升华未点纯黑（§3.1）/ 可加点暗琥珀脉冲 /
  //    主树已加点金 + 蓝紫叠层 / 升华已加点纯金 width12 无叠层（§3.2 Dp.renderLinesBetweenAllocatedNodes）。
  const baseEdges: EdgeDrawGeom[] = []
  const baseAscEdges: EdgeDrawGeom[] = []
  const canEdges: EdgeDrawGeom[] = []
  const allocEdges: EdgeDrawGeom[] = []
  const allocAscEdges: EdgeDrawGeom[] = []
  for (const [key, g] of model.edgeGeom) {
    const pair = model.edgePair.get(key)
    if (!pair) continue
    if (!scene.isVisible(pair[0]) || !scene.isVisible(pair[1])) continue
    // 端点平移（升华边两端同属一升华，同偏移；主树边不偏移）。
    const ax = sxOf(pair[0], g.ax)
    const ay = syOf(pair[0], g.ay)
    const bx = sxOf(pair[1], g.bx)
    const by = syOf(pair[1], g.by)
    if (!segVisible(ax, ay, bx, by, wr)) continue
    const geom: EdgeDrawGeom = g.arc
      ? { arc: true, ax, ay, bx, by, r: g.r, sweep: g.sweep }
      : { arc: false, ax, ay, bx, by }
    const asc = !!nodes[pair[0]].ascendancy && !!nodes[pair[1]].ascendancy
    const aA = scene.allocated.has(pair[0])
    const bA = scene.allocated.has(pair[1])
    const cls = classifyLine(aA, bA, scene.reachable.has(pair[0]), scene.reachable.has(pair[1]))
    if (cls === 'allocated') (asc ? allocAscEdges : allocEdges).push(geom)
    else if (cls === 'canAllocate') canEdges.push(geom)
    else (asc ? baseAscEdges : baseEdges).push(geom)
  }
  // 主树基础灰
  ctx.strokeStyle = C_BASE
  ctx.lineWidth = 10
  ctx.beginPath()
  for (const g of baseEdges) pathEdge(ctx, g)
  ctx.stroke()
  // 升华未点纯黑（§3.1 ASCENDANCY_LINE_LAYER）
  if (baseAscEdges.length) {
    ctx.strokeStyle = C_ASC_BLACK
    ctx.lineWidth = 10
    ctx.beginPath()
    for (const g of baseAscEdges) pathEdge(ctx, g)
    ctx.stroke()
  }
  // 可加点暗琥珀（脉冲 alpha；主树 / 升华均维持）
  if (canEdges.length) {
    const pulse = 0.55 + 0.25 * (0.5 + 0.5 * Math.sin(t / 260))
    ctx.strokeStyle = `rgba(126,81,17,${pulse.toFixed(3)})`
    ctx.lineWidth = 10
    ctx.beginPath()
    for (const g of canEdges) pathEdge(ctx, g)
    ctx.stroke()
  }
  // 主树已加点：金底描 + 蓝紫叠层
  if (allocEdges.length) {
    ctx.lineWidth = 9
    ctx.strokeStyle = C_ALLOC_GOLD
    ctx.beginPath()
    for (const g of allocEdges) pathEdge(ctx, g)
    ctx.stroke()
    ctx.lineWidth = 4
    ctx.strokeStyle = C_OVERLAY
    ctx.beginPath()
    for (const g of allocEdges) pathEdge(ctx, g)
    ctx.stroke()
  }
  // 升华已加点：纯金 width12，无蓝紫叠层（§3.2）
  if (allocAscEdges.length) {
    ctx.lineWidth = 12
    ctx.strokeStyle = C_ALLOC_GOLD
    ctx.beginPath()
    for (const g of allocAscEdges) pathEdge(ctx, g)
    ctx.stroke()
  }

  // 5) 节点：backing（升华）→ 图标（图集亮/暗态，回退 tree-icons）→ 边框，皆按图集帧原生像素。
  const skillsImg = store.get(spriteUrl(payload, 'skills'))
  const disabledImg = store.get(spriteUrl(payload, 'skills-disabled'))
  const frameImg = store.get(spriteUrl(payload, 'frame'))
  const fallbackDark: { n: TreeNode; x: number; y: number }[] = []
  for (const id of scene.visibleIds) {
    const n = nodes[id]
    const nx = sxOf(id, n.x)
    const ny = syOf(id, n.y)
    if (!inRect(nx, ny, wr)) continue
    const active = scene.allocated.has(id)
    // backing（升华）
    if (frameImg && scene.frameSheet) drawFrame(ctx, frameImg, scene.frameSheet, backingKey(n), nx, ny)
    // 图标
    const sheet = active ? scene.skillsSheet : scene.disabledSheet
    const atlasImg = active ? skillsImg : disabledImg
    const hit = lookupIconFrame(n, sheet, active ? 'active' : 'inactive')
    if (hit && atlasImg) {
      drawFrameSized(ctx, atlasImg, hit.frame, nx, ny, hit.frame.w * SPRITE_SCALE, hit.frame.h * SPRITE_SCALE)
    } else if (n.icon) {
      const img = store.get(fxAssetSrc(`tree-icons/${n.icon}`))
      if (img) {
        if (active) {
          const d = Math.max(getNodeRadius(n) * 0.9, 30)
          ctx.drawImage(img, nx - d / 2, ny - d / 2, d, d)
        } else fallbackDark.push({ n, x: nx, y: ny })
      }
    }
    // 边框
    if (frameImg && scene.frameSheet) {
      const state = active ? 'alloc' : scene.reachable.has(id) ? 'can' : 'un'
      drawFrame(ctx, frameImg, scene.frameSheet, frameKey(n, state), nx, ny)
    }
  }
  if (fallbackDark.length) {
    ctx.filter = 'grayscale(0.85) brightness(0.55)'
    for (const { n, x, y } of fallbackDark) {
      const img = store.get(fxAssetSrc(`tree-icons/${n.icon}`))
      if (!img) continue
      const d = Math.max(getNodeRadius(n) * 0.9, 30)
      ctx.drawImage(img, x - d / 2, y - d / 2, d, d)
    }
    ctx.filter = 'none'
  }

  // 5.5) 升华 flavour 文本（TEXT_LAYER，z 在节点之上；renderer-spec §6.2）。
  if (scene.ascFlavour && scene.ascFlavour.text) {
    drawFlavourText(ctx, scene.ascFlavour)
  }

  // 6) 搜索命中：金黄脉冲实心圆（renderer-spec §10），半径 getNodeRadius。
  if (scene.hits.size) {
    const fillA = 0.3 + 0.15 * (1 + Math.sin(t / 159))
    const strokeA = 0.4 + 0.15 * (1 + Math.sin(t / 159))
    ctx.fillStyle = `rgba(255,213,47,${fillA.toFixed(3)})`
    ctx.strokeStyle = `rgba(255,213,47,${strokeA.toFixed(3)})`
    ctx.lineWidth = Math.max(2 / vp.k, 2)
    for (const id of scene.hits) {
      const n = nodes[id]
      const hx = sxOf(id, n.x)
      const hy = syOf(id, n.y)
      if (!inRect(hx, hy, wr)) continue
      const r = Math.max(getNodeRadius(n), 40)
      ctx.beginPath()
      ctx.arc(hx, hy, r, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }
  }

  // 7) hover 最短路径预览（renderer-spec §3.3）：蓝紫线 + 发光圈 + 点数标注。
  if (scene.hoverPath && scene.hoverPath.length) {
    drawHoverPath(ctx, dpr, vp, scene, t, sxOf, syOf)
  }
}

/**
 * 升华 flavour 文本（renderer-spec §6.2）：在世界变换下绘于 (rect.x, rect.y*2)，
 * Cinzel、fontSize 50 世界单位、fill='#'+colour、textAlign center、按 rect.width 词级断行、行高 1.2em。
 */
function drawFlavourText(
  ctx: CanvasRenderingContext2D,
  flavour: NonNullable<CanvasScene['ascFlavour']>
): void {
  const rect = flavour.rect
  const fontSize = 50
  const lineH = fontSize * 1.2
  ctx.font = `${fontSize}px "Cinzel", serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = flavour.colour ? `#${flavour.colour}` : '#f9e6ca'
  const cx = rect?.x ?? 0
  const cy = (rect?.y ?? 0) * 2
  const maxW = rect?.width ?? 1000
  const lines = wrapText(flavour.text, maxW, (s) => ctx.measureText(s).width)
  const top = cy - ((lines.length - 1) * lineH) / 2
  for (let i = 0; i < lines.length; i++) ctx.fillText(lines[i], cx, top + i * lineH)
}

/**
 * 词级断行（纯函数便于单测）：按空白切词，逐词累加，超 maxWidth 则换行。
 * @param measure 量测某串宽度（注入 ctx.measureText 或单测桩）。
 */
export function wrapText(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    const trial = cur ? `${cur} ${w}` : w
    if (cur && measure(trial) > maxWidth) {
      lines.push(cur)
      cur = w
    } else cur = trial
  }
  if (cur) lines.push(cur)
  return lines
}

/** 由 frame 键在指定世界直径下绘制 group-background 帧（正方，居中 (0,0)，rot 度）。 */
function drawFrameSizedByKey(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  sheet: SpriteSheet,
  key: string,
  d: number,
  rotDeg: number
): void {
  const f = sheet.frames[key]?.frame
  if (!f) return
  if (rotDeg) {
    ctx.save()
    ctx.translate(0, 0)
    ctx.rotate((rotDeg * Math.PI) / 180)
    ctx.drawImage(img, f.x, f.y, f.w, f.h, -d / 2, -d / 2, d, d)
    ctx.restore()
  } else {
    ctx.drawImage(img, f.x, f.y, f.w, f.h, -d / 2, -d / 2, d, d)
  }
}

/** 组内任一 mastery/keystone/notable 已加点（mastery 特效激活条件）。 */
function groupHasAllocated(
  _model: TreeModel,
  payload: TreePayload,
  group: number,
  allocated: Set<string>
): boolean {
  for (const id of allocated) {
    const n = payload.nodes[id]
    if (n && n.group === group && (n.kind === 'mastery' || n.kind === 'keystone' || n.kind === 'notable'))
      return true
  }
  return false
}

/**
 * hover 最短路径预览：蓝紫描边路径线（world）+ 路径节点发光圈（半透明蓝紫填充 + 白芯，近似官网
 * destination-out 挖洞效果，单 canvas 不用挖洞避免抹掉树本体）+ 首节点点数标注（屏幕空间文本）。
 */
function drawHoverPath(
  ctx: CanvasRenderingContext2D,
  dpr: number,
  vp: Viewport,
  scene: CanvasScene,
  t: number,
  sxOf: (id: string, x: number) => number,
  syOf: (id: string, y: number) => number
): void {
  const nodes = scene.payload.nodes
  const path = scene.hoverPath!
  const alpha = 0.55 + 0.35 * (0.5 + 0.5 * Math.sin(t / 240))
  const line = `rgba(50,50,255,${alpha.toFixed(3)})`
  // 路径连线：沿相邻对取 edgeGeom（有则用其弧/直线，无则直连）；端点经升华平移。
  ctx.strokeStyle = line
  ctx.lineWidth = Math.max(3 / vp.k, 3)
  ctx.beginPath()
  for (let i = 0; i + 1 < path.length; i++) {
    const ida = path[i]
    const idb = path[i + 1]
    const a = nodes[ida]
    const b = nodes[idb]
    if (!a || !b) continue
    const key = ida < idb ? `${ida}|${idb}` : `${idb}|${ida}`
    const g = scene.model.edgeGeom.get(key)
    if (g) {
      // 保留 geom 存序端点（sweep 依赖端点顺序），整体加同一偏移（同升华边两端同偏移，故按 ida 取 delta 即可）。
      const dx = sxOf(ida, 0)
      const dy = syOf(ida, 0)
      const ax = g.ax + dx
      const ay = g.ay + dy
      const bx = g.bx + dx
      const by = g.by + dy
      pathEdge(
        ctx,
        g.arc ? { arc: true, ax, ay, bx, by, r: g.r, sweep: g.sweep } : { arc: false, ax, ay, bx, by }
      )
    } else {
      ctx.moveTo(sxOf(ida, a.x), syOf(ida, a.y))
      ctx.lineTo(sxOf(idb, b.x), syOf(idb, b.y))
    }
  }
  ctx.stroke()
  // 路径节点发光圈
  for (const id of path) {
    const n = nodes[id]
    if (!n) continue
    const r = Math.max(getNodeRadius(n), 40)
    ctx.beginPath()
    ctx.arc(sxOf(id, n.x), syOf(id, n.y), r, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(180,180,255,0.35)'
    ctx.fill()
    ctx.lineWidth = Math.max(2 / vp.k, 2)
    ctx.strokeStyle = line
    ctx.stroke()
  }
  // 点数标注（屏幕空间，末节点=悬浮点）：需新加点数 = path.length。
  const tailId = path[path.length - 1]
  const tail = nodes[tailId]
  if (tail) {
    ctx.save()
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const sx = sxOf(tailId, tail.x) * vp.k + vp.x
    const sy = syOf(tailId, tail.y) * vp.k + vp.y
    const r = Math.max(getNodeRadius(tail) * vp.k, 20)
    ctx.font = '600 15px "Cinzel", serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const label = String(path.length)
    ctx.fillStyle = 'rgba(10,10,20,0.85)'
    ctx.beginPath()
    ctx.arc(sx, sy - r - 12, 12, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = 'rgba(150,150,255,1)'
    ctx.fillText(label, sx, sy - r - 12)
    ctx.restore()
  }
}
