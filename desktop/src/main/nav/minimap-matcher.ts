/**
 * 图内小地图导航（第二层 · 0% 探索度 Tab 小地图视觉轮廓识别器，纯 TypeScript、零读内存）：
 *
 * 工作流：
 *   1. 输入一帧游戏画面（BGRA 或 RGBA，来自 Electron `desktopCapturer`），在屏幕中央安全区域内
 *      分割出「未探索浅冰蓝行走面」（由我们的 `minimapTintUnexplored` 渲染的 `float4(0.42, 0.62, 0.90, 0.22)`）
 *      及相邻的已探索小地图高亮边线；
 *   2. 对 160×90 工作掩码做去噪 + 连通域分析，锁定最大的居中 Tab 小地图连通轮廓及其屏幕外包框 `bbox`；
 *   3. 将观测轮廓与当前区域（来自 Client.txt）的 `.dgr/.tgr` 拓扑模板在 **16 组几何姿态**下比对：
 *      - 8 组等距 45° 旋转镜像（对齐 PoE2 实际 45° 等距视角 Tab 小地图）；
 *      - 8 组正交 0°/90°/180°/270° 旋转镜像（兼容无偏转模板与合成验证）；
 *   4. 用双向 Chamfer 距离相似度 + 扩张交并比（IoU）打分，选出最佳模板与变换，把全部
 *      `exit / reward / boss / waypoint / entrance` 语义地标精确投影为屏幕像素坐标。
 *
 * author: wangjie
 */
import type {
  CampaignLayoutTemplate,
  MinimapOverlayMarker
} from '@shared/campaign-layouts'

/** 识别输入帧（BGRA = Electron NativeImage.toBitmap()；RGBA = 测试/PNG）。 */
export interface CaptureFrame {
  width: number
  height: number
  data: Uint8Array
  format: 'bgra' | 'rgba'
}

export interface ContourBox {
  x: number
  y: number
  w: number
  h: number
}

export interface ExtractedContour {
  /** 原图坐标系中的小地图外包框（像素）。 */
  bbox: ContourBox
  /** 归一化 40×40 二值轮廓网格（1 = 可行走/边线前景）。 */
  grid: Uint8Array
  /** 前景像素占比（0..1）。 */
  density: number
}

export interface MinimapMatchResult {
  matched: boolean
  templateId: string | null
  transformLabel: string | null
  confidence: number
  bbox: ContourBox | null
  markers: MinimapOverlayMarker[]
  reason: 'matched' | 'low-confidence' | 'no-contour' | 'no-template'
}

/** 归一化匹配网格边长（40×40 = 1600 格，兼顾拓扑精度与 < 15ms 实时耗时）。 */
export const MATCH_GRID = 40

/** 置信度最低门槛：低于此值不强行贴假标，交由上层提示用户按 Tab 打开大地图或参考 HUD 指南针。 */
export const MATCH_CONFIDENCE_THRESHOLD = 0.42

/** 16 组候选姿态：8 组 45° 等距投影（PoE2 真实游戏视角）+ 8 组正交二面体群。 */
export interface LayoutTransform {
  label: string
  rot90: 0 | 1 | 2 | 3
  flipX: boolean
  isometric: boolean
}

export const LAYOUT_TRANSFORMS: readonly LayoutTransform[] = (() => {
  const list: LayoutTransform[] = []
  for (const isometric of [true, false]) {
    const mode = isometric ? 'iso' : 'ortho'
    for (const flipX of [false, true]) {
      for (const rot90 of [0, 1, 2, 3] as const) {
        list.push({
          label: `${mode}-${rot90 * 90}${flipX ? 'F' : ''}`,
          rot90,
          flipX,
          isometric
        })
      }
    }
  }
  return list
})()

/** 将单个模板坐标 (x, y) ∈ [0..1000] 按给定姿态与原始长宽比投影到临时 2D 平面。 */
export function applyTransformPoint(
  x: number,
  y: number,
  aspect: number,
  t: LayoutTransform
): [number, number] {
  // 还原真实纵横比例到 [-0.5*aspect, 0.5*aspect] × [-0.5, 0.5]
  let px = (x / 1000 - 0.5) * Math.max(0.25, Math.min(4, aspect))
  let py = y / 1000 - 0.5
  if (t.flipX) px = -px
  if (t.rot90 === 1) {
    const tmp = px
    px = -py
    py = tmp
  } else if (t.rot90 === 2) {
    px = -px
    py = -py
  } else if (t.rot90 === 3) {
    const tmp = px
    px = py
    py = -tmp
  }
  if (t.isometric) {
    // PoE2 等距 Tab 小地图：逆时针/顺时针 45° 旋转 + 纵轴微压缩（约 0.68 视角俯角）
    const u = (px - py) * Math.SQRT1_2
    const v = (px + py) * Math.SQRT1_2 * 0.68
    return [u, v]
  }
  return [px, py]
}

/** 投影整张模板全部节点与地标，并归一化回 [0..1]×[0..1] 与投影后外包框长宽比。 */
export function projectTemplate(
  tpl: CampaignLayoutTemplate,
  t: LayoutTransform
): {
  nodes: Array<[number, number]>
  pois: Array<{ k: CampaignLayoutTemplate['pois'][number]['k']; l: string; nx: number; ny: number }>
  aspect: number
} {
  const rawNodes = tpl.nodes.map(([x, y]) => applyTransformPoint(x, y, tpl.aspect, t))
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const [x, y] of rawNodes) {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  const spanX = Math.max(1e-4, maxX - minX)
  const spanY = Math.max(1e-4, maxY - minY)
  const nodes: Array<[number, number]> = rawNodes.map(([x, y]) => [(x - minX) / spanX, (y - minY) / spanY])
  const pois = tpl.pois.map((p) => {
    const [tx, ty] = applyTransformPoint(p.x, p.y, tpl.aspect, t)
    return {
      k: p.k,
      l: p.l,
      nx: Math.max(0, Math.min(1, (tx - minX) / spanX)),
      ny: Math.max(0, Math.min(1, (ty - minY) / spanY))
    }
  })
  return { nodes, pois, aspect: spanX / spanY }
}

/** 将投影后的节点与边光栅化为 MATCH_GRID × MATCH_GRID 二值骨架掩码。 */
export function rasterizeTemplateGrid(
  nodes: readonly [number, number][],
  edges: readonly [number, number][]
): Uint8Array {
  const g = new Uint8Array(MATCH_GRID * MATCH_GRID)
  const margin = 2
  const usable = MATCH_GRID - 1 - margin * 2
  const toGrid = (v: number): number => margin + v * usable

  const stamp = (cx: number, cy: number, radius: number): void => {
    const r2 = radius * radius
    const x0 = Math.max(0, Math.floor(cx - radius))
    const x1 = Math.min(MATCH_GRID - 1, Math.ceil(cx + radius))
    const y0 = Math.max(0, Math.floor(cy - radius))
    const y1 = Math.min(MATCH_GRID - 1, Math.ceil(cy + radius))
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx
        const dy = y - cy
        if (dx * dx + dy * dy <= r2) g[y * MATCH_GRID + x] = 1
      }
    }
  }

  for (const [u, v] of edges) {
    if (u >= nodes.length || v >= nodes.length) continue
    const x0 = toGrid(nodes[u][0])
    const y0 = toGrid(nodes[u][1])
    const x1 = toGrid(nodes[v][0])
    const y1 = toGrid(nodes[v][1])
    const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.5))
    for (let s = 0; s <= steps; s++) {
      const k = s / steps
      stamp(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k, 1.5)
    }
  }
  for (const [nx, ny] of nodes) {
    stamp(toGrid(nx), toGrid(ny), 2.1)
  }
  return g
}

/** 二维两趟 Chamfer 距离变换（L1/近似欧氏距离，用于容忍程序化地图轻微抖动）。 */
export function distanceTransform(grid: Uint8Array, size = MATCH_GRID): Float32Array {
  const n = size * size
  const dist = new Float32Array(n)
  const INF = 1e6
  for (let i = 0; i < n; i++) dist[i] = grid[i] ? 0 : INF

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x
      let d = dist[idx]
      if (d === 0) continue
      if (x > 0) d = Math.min(d, dist[idx - 1] + 1)
      if (y > 0) d = Math.min(d, dist[idx - size] + 1)
      if (x > 0 && y > 0) d = Math.min(d, dist[idx - size - 1] + 1.414)
      if (x + 1 < size && y > 0) d = Math.min(d, dist[idx - size + 1] + 1.414)
      dist[idx] = d
    }
  }
  for (let y = size - 1; y >= 0; y--) {
    for (let x = size - 1; x >= 0; x--) {
      const idx = y * size + x
      let d = dist[idx]
      if (d === 0) continue
      if (x + 1 < size) d = Math.min(d, dist[idx + 1] + 1)
      if (y + 1 < size) d = Math.min(d, dist[idx + size] + 1)
      if (x + 1 < size && y + 1 < size) d = Math.min(d, dist[idx + size + 1] + 1.414)
      if (x > 0 && y + 1 < size) d = Math.min(d, dist[idx + size - 1] + 1.414)
      dist[idx] = d
    }
  }
  return dist
}

/** 3×3 膨胀 1 像素（用于计算抗微抖动的 IoU）。 */
function dilate1(grid: Uint8Array, size = MATCH_GRID): Uint8Array {
  const out = new Uint8Array(size * size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!grid[y * size + x]) continue
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy
        if (ny < 0 || ny >= size) continue
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          if (nx >= 0 && nx < size) out[ny * size + nx] = 1
        }
      }
    }
  }
  return out
}

/**
 * 计算观测轮廓与模板轮廓的综合匹配分（0..1）：
 *   - 55% 双向 Chamfer 指数相似度（对局部残缺/多分支鲁棒）
 *   - 45% 扩张交并比 IoU（约束整体轮廓覆盖率）
 */
export function scoreGrids(
  obsGrid: Uint8Array,
  obsDist: Float32Array,
  tplGrid: Uint8Array,
  aspectDiffRatio: number
): number {
  const tplDist = distanceTransform(tplGrid)
  const obsDil = dilate1(obsGrid)
  const tplDil = dilate1(tplGrid)

  let sumTplToObs = 0
  let cntTpl = 0
  let sumObsToTpl = 0
  let cntObs = 0
  let inter = 0
  let uni = 0

  for (let i = 0; i < obsGrid.length; i++) {
    const o = obsGrid[i] !== 0
    const t = tplGrid[i] !== 0
    if (t) {
      sumTplToObs += Math.min(obsDist[i], 14)
      cntTpl++
    }
    if (o) {
      sumObsToTpl += Math.min(tplDist[i], 14)
      cntObs++
    }
    const od = obsDil[i] !== 0
    const td = tplDil[i] !== 0
    if (o && td) inter++
    else if (t && od) inter++
    if (o || t) uni++
  }

  if (cntTpl === 0 || cntObs === 0 || uni === 0) return 0
  const meanDist = 0.5 * (sumTplToObs / cntTpl + sumObsToTpl / cntObs)
  const chamferSim = Math.exp(-meanDist / 4.0)
  // 因为 inter 同时计了 o&td 和 t&od，除以 2 归一到 [0,1] 近似对称覆盖率
  const softIou = Math.min(1, inter / (uni * 1.55))
  const aspectPenalty = Math.exp(-aspectDiffRatio * 0.8)
  return (0.55 * chamferSim + 0.45 * softIou) * aspectPenalty
}

/**
 * 从一帧游戏画面中分割出 Tab 小地图轮廓（聚焦我们的浅冰蓝未探索底色 + 相邻亮边线）。
 * 返回主连通域的屏幕外包框与 40×40 归一化掩码；若画面中未打开 Tab 小地图返回 null。
 */
export function extractMinimapContour(frame: CaptureFrame): ExtractedContour | null {
  const { width, height, data, format } = frame
  if (width < 120 || height < 90 || data.length < width * height * 4) return null

  // 降采样到固定工作网格（160×90），过滤顶部 5% 标题、底部 14% 技能栏血球与左右 6% 边栏
  const workW = 160
  const workH = 90
  const roiX0 = Math.floor(width * 0.06)
  const roiX1 = Math.ceil(width * 0.94)
  const roiY0 = Math.floor(height * 0.05)
  const roiY1 = Math.ceil(height * 0.86)
  const roiW = Math.max(1, roiX1 - roiX0)
  const roiH = Math.max(1, roiY1 - roiY0)

  const blueMask = new Uint8Array(workW * workH)
  const wallMask = new Uint8Array(workW * workH)
  const isBgra = format === 'bgra'

  for (let wy = 0; wy < workH; wy++) {
    const sy = Math.min(height - 1, roiY0 + Math.floor(((wy + 0.5) / workH) * roiH))
    for (let wx = 0; wx < workW; wx++) {
      const sx = Math.min(width - 1, roiX0 + Math.floor(((wx + 0.5) / workW) * roiW))
      const o = (sy * width + sx) * 4
      const r = isBgra ? data[o + 2] : data[o]
      const g = data[o + 1]
      const b = isBgra ? data[o] : data[o + 2]

      // 1. 浅冰蓝未探索行走面特征（minimapTintUnexplored: rgb 偏冷蓝，B 明显高于 R 与 G）
      const isIceBlue = b >= 58 && b - r >= 16 && b >= g + 5 && r <= 195 && g <= 215
      if (isIceBlue) {
        blueMask[wy * workW + wx] = 1
      } else if (b >= 135 && g >= 125 && b >= r - 6 && b - r <= 60) {
        // 2. 已探索小地图亮蓝白/银灰墙壁边线
        wallMask[wy * workW + wx] = 1
      }
    }
  }

  // 仅吸收紧邻冰蓝区域的墙线（防止把白色聊天字或 UI 面板边误吸收进小地图）
  const mask = new Uint8Array(workW * workH)
  for (let y = 0; y < workH; y++) {
    for (let x = 0; x < workW; x++) {
      const i = y * workW + x
      if (blueMask[i]) {
        mask[i] = 1
        continue
      }
      if (!wallMask[i]) continue
      let nearBlue = false
      for (let dy = -2; dy <= 2 && !nearBlue; dy++) {
        const ny = y + dy
        if (ny < 0 || ny >= workH) continue
        for (let dx = -2; dx <= 2; dx++) {
          const nx = x + dx
          if (nx >= 0 && nx < workW && blueMask[ny * workW + nx]) {
            nearBlue = true
            break
          }
        }
      }
      if (nearBlue) mask[i] = 1
    }
  }

  // 轻度去孤立噪点（3×3 邻域内至少 2 个前景点才保留）
  const clean = new Uint8Array(workW * workH)
  for (let y = 1; y < workH - 1; y++) {
    for (let x = 1; x < workW - 1; x++) {
      const i = y * workW + x
      if (!mask[i]) continue
      let nb = 0
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (mask[(y + dy) * workW + (x + dx)]) nb++
        }
      }
      if (nb >= 3) clean[i] = 1
    }
  }

  // 8-邻域连通域聚类（允许 2 格内微断裂桥接，应对河流/桥断口）
  const labels = new Int32Array(workW * workH)
  let nextLabel = 1
  const queue = new Int32Array(workW * workH)

  let bestLabel = 0
  let bestScore = 0
  let bestBox = { minX: 0, maxX: 0, minY: 0, maxY: 0, area: 0 }

  for (let y = 0; y < workH; y++) {
    for (let x = 0; x < workW; x++) {
      const start = y * workW + x
      if (!clean[start] || labels[start] !== 0) continue
      const lbl = nextLabel++
      let qh = 0
      let qt = 0
      queue[qt++] = start
      labels[start] = lbl
      let minX = x
      let maxX = x
      let minY = y
      let maxY = y
      let area = 0

      while (qh < qt) {
        const cur = queue[qh++]
        const cx = cur % workW
        const cy = (cur - cx) / workW
        area++
        if (cx < minX) minX = cx
        if (cx > maxX) maxX = cx
        if (cy < minY) minY = cy
        if (cy > maxY) maxY = cy

        for (let dy = -2; dy <= 2; dy++) {
          const ny = cy + dy
          if (ny < 0 || ny >= workH) continue
          for (let dx = -2; dx <= 2; dx++) {
            const nx = cx + dx
            if (nx < 0 || nx >= workW) continue
            const ni = ny * workW + nx
            if (clean[ni] && labels[ni] === 0) {
              labels[ni] = lbl
              queue[qt++] = ni
            }
          }
        }
      }

      const bw = maxX - minX + 1
      const bh = maxY - minY + 1
      // 过小（非 Tab 大地图）或铺满整屏（纯蓝背景图/桌面）剔除
      if (area < 45 || bw < 14 || bh < 10) continue
      if (bw > workW * 0.92 && bh > workH * 0.92 && area > workW * workH * 0.72) continue
      // 偏好居中且面积大的主地图轮廓
      const centerDist = Math.hypot((minX + maxX) * 0.5 / workW - 0.5, (minY + maxY) * 0.5 / workH - 0.5)
      const compScore = area * (1.25 - centerDist)
      if (compScore > bestScore) {
        bestScore = compScore
        bestLabel = lbl
        bestBox = { minX, maxX, minY, maxY, area }
      }
    }
  }

  if (bestLabel === 0) return null

  const bw = Math.max(1, bestBox.maxX - bestBox.minX + 1)
  const bh = Math.max(1, bestBox.maxY - bestBox.minY + 1)
  const grid = new Uint8Array(MATCH_GRID * MATCH_GRID)
  const margin = 2
  const usable = MATCH_GRID - 1 - margin * 2
  let gridCount = 0

  for (let gy = 0; gy < MATCH_GRID; gy++) {
    const ny = (gy - margin) / usable
    if (ny < 0 || ny > 1) continue
    const wy = Math.min(bestBox.maxY, Math.max(bestBox.minY, Math.round(bestBox.minY + ny * (bh - 1))))
    for (let gx = 0; gx < MATCH_GRID; gx++) {
      const nx = (gx - margin) / usable
      if (nx < 0 || nx > 1) continue
      const wx = Math.min(bestBox.maxX, Math.max(bestBox.minX, Math.round(bestBox.minX + nx * (bw - 1))))
      if (labels[wy * workW + wx] === bestLabel) {
        grid[gy * MATCH_GRID + gx] = 1
        gridCount++
      }
    }
  }

  const x = roiX0 + Math.round((bestBox.minX / workW) * roiW)
  const y = roiY0 + Math.round((bestBox.minY / workH) * roiH)
  const w = Math.max(1, Math.round((bw / workW) * roiW))
  const h = Math.max(1, Math.round((bh / workH) * roiH))

  return {
    bbox: { x, y, w, h },
    grid,
    density: gridCount / (MATCH_GRID * MATCH_GRID)
  }
}

/**
 * 端到端识别：对一帧游戏画面提取 Tab 小地图轮廓，匹配该区域的官方 `.dgr/.tgr` 模板（16 姿态全搜），
 * 返回置信度与映射后的全屏标注坐标。
 */
export function matchMinimapFrame(
  frame: CaptureFrame,
  templates: readonly CampaignLayoutTemplate[],
  screenScaleX = 1,
  screenScaleY = 1
): MinimapMatchResult {
  if (!templates || templates.length === 0) {
    return {
      matched: false,
      templateId: null,
      transformLabel: null,
      confidence: 0,
      bbox: null,
      markers: [],
      reason: 'no-template'
    }
  }

  const contour = extractMinimapContour(frame)
  if (!contour) {
    return {
      matched: false,
      templateId: null,
      transformLabel: null,
      confidence: 0,
      bbox: null,
      markers: [],
      reason: 'no-contour'
    }
  }

  const obsAspect = contour.bbox.w / Math.max(1, contour.bbox.h)
  const obsDist = distanceTransform(contour.grid)

  let bestScore = -1
  let bestTpl: CampaignLayoutTemplate | null = null
  let bestTransform: LayoutTransform | null = null
  let bestPois: Array<{ k: CampaignLayoutTemplate['pois'][number]['k']; l: string; nx: number; ny: number }> = []

  for (const tpl of templates) {
    for (const t of LAYOUT_TRANSFORMS) {
      const proj = projectTemplate(tpl, t)
      const aspectDiffRatio = Math.abs(Math.log(Math.max(0.1, proj.aspect) / Math.max(0.1, obsAspect)))
      // 长宽比偏差超过 ~2× 直接剪枝加速
      if (aspectDiffRatio > 0.72) continue
      const tplGrid = rasterizeTemplateGrid(proj.nodes, tpl.edges)
      const score = scoreGrids(contour.grid, obsDist, tplGrid, aspectDiffRatio)
      if (score > bestScore) {
        bestScore = score
        bestTpl = tpl
        bestTransform = t
        bestPois = proj.pois
      }
    }
  }

  const scaledBox: ContourBox = {
    x: Math.round(contour.bbox.x * screenScaleX),
    y: Math.round(contour.bbox.y * screenScaleY),
    w: Math.round(contour.bbox.w * screenScaleX),
    h: Math.round(contour.bbox.h * screenScaleY)
  }

  if (!bestTpl || !bestTransform || bestScore < MATCH_CONFIDENCE_THRESHOLD) {
    return {
      matched: false,
      templateId: bestTpl?.id ?? null,
      transformLabel: bestTransform?.label ?? null,
      confidence: Math.max(0, Math.min(1, Number(bestScore.toFixed(3)))),
      bbox: scaledBox,
      markers: [],
      reason: 'low-confidence'
    }
  }

  const markers: MinimapOverlayMarker[] = bestPois.map((p) => ({
    kind: p.k,
    label: p.l,
    nx: Number(p.nx.toFixed(3)),
    ny: Number(p.ny.toFixed(3)),
    x: Math.round(scaledBox.x + p.nx * scaledBox.w),
    y: Math.round(scaledBox.y + p.ny * scaledBox.h)
  }))

  return {
    matched: true,
    templateId: bestTpl.id,
    transformLabel: bestTransform.label,
    confidence: Math.max(0, Math.min(1, Number(bestScore.toFixed(3)))),
    bbox: scaledBox,
    markers,
    reason: 'matched'
  }
}
