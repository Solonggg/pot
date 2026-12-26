/**
 * 异界全局小地图共享 Canvas2D 组件（桌面端右侧深色预览 + 游戏内 HUD 角落/全屏小地图共用）：
 *   - 自动归一化全部独立区块的世界坐标并绘制凸包孤岛轮廓与阵营配色；
 *   - 标注 T0 绯红星标、T1 锻金菱形、招募天青信标、当前命中目标靶环、BFS 路径与白色虚线视口框；
 *   - 支持悬停节点/区块提示与点击任意区块/节点立即跨区跳转。
 * author: wangjie
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { AtlasCluster, AtlasJumpRequest, AtlasNodeRecord, AtlasSearchMatch, AtlasViewport } from '@shared/atlas-nav'

interface FactionPalette {
  fill: string
  stroke: string
  text: string
}

const FACTION_PALETTE: Record<string, FactionPalette> = {
  Vampire: { fill: 'rgba(185, 28, 72, 0.16)', stroke: 'rgba(244, 63, 94, 0.55)', text: '#fda4af' },
  Ezomyte: { fill: 'rgba(37, 99, 235, 0.16)', stroke: 'rgba(96, 165, 250, 0.55)', text: '#93c5fd' },
  Karui: { fill: 'rgba(16, 185, 129, 0.15)', stroke: 'rgba(52, 211, 153, 0.55)', text: '#6ee7b7' },
  Maraketh: { fill: 'rgba(217, 119, 6, 0.16)', stroke: 'rgba(251, 191, 36, 0.58)', text: '#fcd34d' },
  default: { fill: 'rgba(180, 140, 72, 0.14)', stroke: 'rgba(212, 168, 83, 0.52)', text: '#e5cf9c' }
}

function paletteFor(factionId: string | null): FactionPalette {
  return (factionId && FACTION_PALETTE[factionId]) || FACTION_PALETTE.default
}

interface Bounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
  scale: number
  offX: number
  offY: number
}

function computeFit(
  nodes: AtlasNodeRecord[],
  viewport: AtlasViewport | null,
  width: number,
  height: number,
  pad: number
): Bounds {
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const n of nodes) {
    if (n.worldX < minX) minX = n.worldX
    if (n.worldX > maxX) maxX = n.worldX
    if (n.worldY < minY) minY = n.worldY
    if (n.worldY > maxY) maxY = n.worldY
  }
  if (viewport) {
    minX = Math.min(minX, viewport.centerX - viewport.worldWidth * 0.5)
    maxX = Math.max(maxX, viewport.centerX + viewport.worldWidth * 0.5)
    minY = Math.min(minY, viewport.centerY - viewport.worldHeight * 0.5)
    maxY = Math.max(maxY, viewport.centerY + viewport.worldHeight * 0.5)
  }
  if (!Number.isFinite(minX)) {
    minX = 0
    maxX = 1000
    minY = 0
    maxY = 700
  }
  const spanX = Math.max(240, maxX - minX)
  const spanY = Math.max(240, maxY - minY)
  // 给孤岛四周留 10% 世界缓冲，避免凸包圆角贴边裁切
  const marginX = spanX * 0.08
  const marginY = spanY * 0.08
  minX -= marginX
  maxX += marginX
  minY -= marginY
  maxY += marginY

  const innerW = Math.max(40, width - pad * 2)
  const innerH = Math.max(40, height - pad * 2)
  const scale = Math.min(innerW / (maxX - minX), innerH / (maxY - minY))
  const drawW = (maxX - minX) * scale
  const drawH = (maxY - minY) * scale
  const offX = (width - drawW) * 0.5
  const offY = (height - drawH) * 0.5
  return { minX, maxX, minY, maxY, scale, offX, offY }
}

function drawRoundedHull(ctx: CanvasRenderingContext2D, pts: { x: number; y: number }[], padPx: number): void {
  if (pts.length === 0) return
  if (pts.length === 1) {
    ctx.beginPath()
    ctx.arc(pts[0].x, pts[0].y, padPx + 6, 0, Math.PI * 2)
    ctx.closePath()
    return
  }
  if (pts.length === 2) {
    const cx = (pts[0].x + pts[1].x) * 0.5
    const cy = (pts[0].y + pts[1].y) * 0.5
    const r = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) * 0.5 + padPx
    ctx.beginPath()
    ctx.arc(cx, cy, r, 0, Math.PI * 2)
    ctx.closePath()
    return
  }
  // 向外膨胀凸包点并做平滑二次曲线连接
  const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length
  const cy = pts.reduce((a, p) => a + p.y, 0) / pts.length
  const expanded = pts.map((p) => {
    const dx = p.x - cx
    const dy = p.y - cy
    const len = Math.hypot(dx, dy) || 1
    return { x: p.x + (dx / len) * padPx, y: p.y + (dy / len) * padPx }
  })
  ctx.beginPath()
  const last = expanded[expanded.length - 1]
  const first = expanded[0]
  ctx.moveTo((last.x + first.x) * 0.5, (last.y + first.y) * 0.5)
  for (let i = 0; i < expanded.length; i++) {
    const cur = expanded[i]
    const next = expanded[(i + 1) % expanded.length]
    ctx.quadraticCurveTo(cur.x, cur.y, (cur.x + next.x) * 0.5, (cur.y + next.y) * 0.5)
  }
  ctx.closePath()
}

export interface AtlasMinimapCanvasProps {
  nodes: AtlasNodeRecord[]
  edges: [string, string][]
  clusters: AtlasCluster[]
  highValueHideouts: AtlasSearchMatch[]
  starredRecruits: AtlasSearchMatch[]
  searchMatches: AtlasSearchMatch[]
  activeMatchKey: string | null
  activeRoute: string[]
  viewport: AtlasViewport | null
  width: number
  height: number
  showClusterLabels?: boolean
  onJump?(req: AtlasJumpRequest): void
  className?: string
}

export function AtlasMinimapCanvas({
  nodes,
  edges,
  clusters,
  highValueHideouts,
  starredRecruits,
  searchMatches,
  activeMatchKey,
  activeRoute,
  viewport,
  width,
  height,
  showClusterLabels = true,
  onJump,
  className
}: AtlasMinimapCanvasProps): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [hoverInfo, setHoverInfo] = useState<{ x: number; y: number; text: string } | null>(null)

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.key, n])), [nodes])
  const fit = useMemo(() => computeFit(nodes, viewport, width, height, showClusterLabels ? 18 : 12), [nodes, viewport, width, height, showClusterLabels])

  const matchByKey = useMemo(() => {
    const m = new Map<string, AtlasSearchMatch>()
    for (const x of starredRecruits) m.set(x.nodeKey, x)
    for (const x of highValueHideouts) m.set(x.nodeKey, x)
    for (const x of searchMatches) m.set(x.nodeKey, x)
    return m
  }, [highValueHideouts, starredRecruits, searchMatches])

  const toCanvas = (wx: number, wy: number): { x: number; y: number } => ({
    x: fit.offX + (wx - fit.minX) * fit.scale,
    y: fit.offY + (wy - fit.minY) * fit.scale
  })

  const toWorld = (cx: number, cy: number): { wx: number; wy: number } => ({
    wx: fit.minX + (cx - fit.offX) / fit.scale,
    wy: fit.minY + (cy - fit.offY) / fit.scale
  })

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = Math.round(width * dpr)
    canvas.height = Math.round(height * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    // 深色异界星图底板
    const bg = ctx.createRadialGradient(width * 0.5, height * 0.5, 10, width * 0.5, height * 0.5, Math.max(width, height) * 0.72)
    bg.addColorStop(0, '#131722')
    bg.addColorStop(1, '#080b12')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, width, height)

    // 柔和坐标参考网格
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.07)'
    ctx.lineWidth = 1
    const step = Math.max(36, Math.round(Math.min(width, height) / 6))
    for (let x = step; x < width; x += step) {
      ctx.beginPath()
      ctx.moveTo(x + 0.5, 0)
      ctx.lineTo(x + 0.5, height)
      ctx.stroke()
    }
    for (let y = step; y < height; y += step) {
      ctx.beginPath()
      ctx.moveTo(0, y + 0.5)
      ctx.lineTo(width, y + 0.5)
      ctx.stroke()
    }

    // 1. 独立区块凸包孤岛
    const hullPad = width > 500 ? 22 : 12
    for (const cl of clusters) {
      const pal = paletteFor(cl.factionId)
      const pts = cl.hull.map((p) => toCanvas(p.x, p.y))
      drawRoundedHull(ctx, pts, hullPad)
      ctx.fillStyle = pal.fill
      ctx.fill()
      ctx.strokeStyle = pal.stroke
      ctx.lineWidth = cl.t0Count > 0 ? 1.6 : 1.1
      ctx.stroke()
    }

    // 2. 连线（大规模真实异界降低线透明度，避免数百节点糊成一团）
    ctx.strokeStyle = nodes.length > 200 ? 'rgba(203, 213, 225, 0.14)' : 'rgba(203, 213, 225, 0.24)'
    ctx.lineWidth = width > 500 ? 1.2 : nodes.length > 200 ? 0.8 : 1
    ctx.beginPath()
    for (const [aKey, bKey] of edges) {
      const a = nodeMap.get(aKey)
      const b = nodeMap.get(bKey)
      if (!a || !b) continue
      const pa = toCanvas(a.worldX, a.worldY)
      const pb = toCanvas(b.worldX, b.worldY)
      ctx.moveTo(pa.x, pa.y)
      ctx.lineTo(pb.x, pb.y)
    }
    ctx.stroke()

    // 3. 当前命中目标的 BFS 路径
    if (activeRoute.length >= 2) {
      ctx.save()
      ctx.strokeStyle = '#38bdf8'
      ctx.lineWidth = width > 500 ? 2.4 : 1.8
      ctx.setLineDash([4, 3])
      ctx.beginPath()
      activeRoute.forEach((k, idx) => {
        const n = nodeMap.get(k)
        if (!n) return
        const p = toCanvas(n.worldX, n.worldY)
        if (idx === 0) ctx.moveTo(p.x, p.y)
        else ctx.lineTo(p.x, p.y)
      })
      ctx.stroke()
      ctx.restore()
    }

    // 4. 普通节点与城堡节点
    const baseR = width > 500 ? (nodes.length > 200 ? 2.2 : 3.2) : nodes.length > 200 ? 1.3 : 2.1
    for (const n of nodes) {
      const p = toCanvas(n.worldX, n.worldY)
      ctx.beginPath()
      if (n.kind === 'castle') {
        ctx.fillStyle = '#e5c171'
        ctx.arc(p.x, p.y, baseR + 1.4, 0, Math.PI * 2)
      } else if (n.completed) {
        ctx.fillStyle = 'rgba(100, 116, 139, 0.45)'
        ctx.arc(p.x, p.y, baseR * 0.8, 0, Math.PI * 2)
      } else if (n.accessible) {
        ctx.fillStyle = '#e2e8f0'
        ctx.arc(p.x, p.y, baseR + 0.4, 0, Math.PI * 2)
      } else {
        ctx.fillStyle = 'rgba(148, 163, 184, 0.6)'
        ctx.arc(p.x, p.y, baseR * 0.9, 0, Math.PI * 2)
      }
      ctx.fill()
    }

    // 5. 高亮信标（招募天青 / T1 锻金 / T0 绯红）
    const drawMarker = (m: AtlasSearchMatch): void => {
      const p = toCanvas(m.worldX, m.worldY)
      const big = width > 500
      if (m.beamTier === 't0') {
        ctx.save()
        ctx.beginPath()
        ctx.strokeStyle = 'rgba(255, 77, 109, 0.8)'
        ctx.lineWidth = 1.6
        ctx.arc(p.x, p.y, big ? 9.5 : 6.8, 0, Math.PI * 2)
        ctx.stroke()
        ctx.fillStyle = '#ff3b5c'
        ctx.beginPath()
        ctx.arc(p.x, p.y, big ? 5.2 : 3.8, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = '#fff1f2'
        ctx.beginPath()
        ctx.arc(p.x, p.y, big ? 2.1 : 1.5, 0, Math.PI * 2)
        ctx.fill()
        ctx.restore()
      } else if (m.beamTier === 't1') {
        const s = big ? 5.6 : 4.2
        ctx.save()
        ctx.translate(p.x, p.y)
        ctx.rotate(Math.PI / 4)
        ctx.fillStyle = '#fbbf24'
        ctx.strokeStyle = '#78350f'
        ctx.lineWidth = 1.2
        ctx.fillRect(-s * 0.5, -s * 0.5, s, s)
        ctx.strokeRect(-s * 0.5, -s * 0.5, s, s)
        ctx.restore()
      } else if (m.beamTier === 'recruit') {
        ctx.save()
        ctx.beginPath()
        ctx.fillStyle = '#38bdf8'
        ctx.strokeStyle = '#0c4a6e'
        ctx.lineWidth = 1.2
        ctx.arc(p.x, p.y, big ? 4.8 : 3.4, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
        ctx.restore()
      }
    }

    for (const m of starredRecruits) drawMarker(m)
    for (const m of searchMatches) drawMarker(m)
    for (const m of highValueHideouts) drawMarker(m)

    // 6. 当前选中的顺序跳转目标靶环
    if (activeMatchKey) {
      const target = nodeMap.get(activeMatchKey)
      if (target) {
        const p = toCanvas(target.worldX, target.worldY)
        ctx.save()
        ctx.strokeStyle = '#ffffff'
        ctx.lineWidth = 1.8
        ctx.setLineDash([3, 2])
        ctx.beginPath()
        ctx.arc(p.x, p.y, width > 500 ? 13 : 9.5, 0, Math.PI * 2)
        ctx.stroke()
        ctx.restore()
      }
    }

    // 7. 实时视口白虚线框
    if (viewport) {
      const tl = toCanvas(viewport.centerX - viewport.worldWidth * 0.5, viewport.centerY - viewport.worldHeight * 0.5)
      const br = toCanvas(viewport.centerX + viewport.worldWidth * 0.5, viewport.centerY + viewport.worldHeight * 0.5)
      ctx.save()
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)'
      ctx.fillStyle = 'rgba(255, 255, 255, 0.06)'
      ctx.lineWidth = 1.3
      ctx.setLineDash([4, 3])
      ctx.fillRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y)
      ctx.strokeRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y)
      ctx.restore()
    }

    // 8. 区块名称与高价值角标（过滤 1~3 节点碎片，避免真实大图标签堆叠）
    if (showClusterLabels) {
      ctx.font = width > 500 ? '600 12px "Microsoft YaHei UI", sans-serif' : '600 10px "Microsoft YaHei UI", sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'bottom'
      for (const cl of clusters) {
        if (clusters.length > 6 && cl.nodeCount < 4) continue
        const pal = paletteFor(cl.factionId)
        const topY = toCanvas(cl.centroid.x, cl.bounds.minY).y - (width > 500 ? 22 : 12)
        const cx = toCanvas(cl.centroid.x, cl.centroid.y).x
        const y = Math.max(14, Math.min(height - 6, topY))
        const label = cl.label
        ctx.fillStyle = 'rgba(8, 11, 18, 0.78)'
        const tw = ctx.measureText(label).width + 8
        ctx.fillRect(cx - tw * 0.5, y - 12, tw, 13)
        ctx.fillStyle = pal.text
        ctx.fillText(label, cx, y)
      }
    }
  }, [nodes, edges, clusters, highValueHideouts, starredRecruits, searchMatches, activeMatchKey, activeRoute, viewport, width, height, showClusterLabels, fit, nodeMap])

  const hitTest = (clientX: number, clientY: number): { target: AtlasJumpRequest; tip: string } | null => {
    const canvas = canvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    const cx = ((clientX - rect.left) / rect.width) * width
    const cy = ((clientY - rect.top) / rect.height) * height

    // 优先命中附近的高亮节点（藏身处/招募/搜索命中）
    let bestMatch: { m: AtlasSearchMatch; d: number } | null = null
    for (const m of matchByKey.values()) {
      const p = toCanvas(m.worldX, m.worldY)
      const d = Math.hypot(p.x - cx, p.y - cy)
      if (d <= 14 && (!bestMatch || d < bestMatch.d)) bestMatch = { m, d }
    }
    if (bestMatch) {
      const m = bestMatch.m
      return {
        target: { worldX: m.worldX, worldY: m.worldY, nodeKey: m.nodeKey, label: m.title },
        tip: `${m.title} · ${m.clusterLabel}`
      }
    }

    // 其次命中最近的区块质心
    let bestCluster: { cl: AtlasCluster; d: number } | null = null
    for (const cl of clusters) {
      const p = toCanvas(cl.centroid.x, cl.centroid.y)
      const d = Math.hypot(p.x - cx, p.y - cy)
      if (d <= 44 && (!bestCluster || d < bestCluster.d)) bestCluster = { cl, d }
    }
    if (bestCluster) {
      const cl = bestCluster.cl
      return {
        target: { worldX: cl.centroid.x, worldY: cl.centroid.y, label: cl.label },
        tip: `${cl.label} (${cl.nodeCount})`
      }
    }

    // 任意点击支持跨空洞直飞
    const { wx, wy } = toWorld(cx, cy)
    return {
      target: { worldX: wx, worldY: wy },
      tip: `(${Math.round(wx)}, ${Math.round(wy)})`
    }
  }

  return (
    <div className={`an-map-wrap${className ? ` ${className}` : ''}`} style={{ width, height }}>
      <canvas
        ref={canvasRef}
        className="an-map-canvas"
        style={{ width, height }}
        onMouseMove={(e) => {
          const hit = hitTest(e.clientX, e.clientY)
          if (!hit) {
            setHoverInfo(null)
            return
          }
          const rect = e.currentTarget.getBoundingClientRect()
          setHoverInfo({
            x: Math.min(width - 140, Math.max(8, e.clientX - rect.left + 10)),
            y: Math.max(8, e.clientY - rect.top - 26),
            text: hit.tip
          })
        }}
        onMouseLeave={() => setHoverInfo(null)}
        onClick={(e) => {
          if (!onJump) return
          const hit = hitTest(e.clientX, e.clientY)
          if (hit) onJump(hit.target)
        }}
      />
      {hoverInfo && (
        <div className="an-map-tip" style={{ left: hoverInfo.x, top: hoverInfo.y }}>
          {hoverInfo.text}
        </div>
      )}
    </div>
  )
}
