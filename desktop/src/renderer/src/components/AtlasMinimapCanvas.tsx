/**
 * 异界全局小地图共享 Canvas2D 组件（桌面端右侧深色预览 + 游戏内 HUD 角落/全屏小地图共用）：
 *   - 离屏静态图缓存层：已经绘制过的探索区块、节点与连线缓存在离屏画布中直接复用，仅在地图出现新增/更新时增量重绘；
 *   - 轻量动态层：每帧仅叠画 T0/T1/招募信标、当前选中目标靶标与白色虚线视口框，零闪烁且不自动绘制路径；
 *   - 按实际显示比例反算单击位置，标记附近吸附到节点，空白处以网格定位。
 * author: wangjie
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import type { CastleMark } from '@shared/atlas-castles'
import { formatAtlasMechanics } from '@shared/atlas-mechanics'
import {
  formatGridCoord,
  gridKey,
  gridToWorld,
  resolveAtlasOrigin,
  worldToGrid,
  type AtlasCluster,
  type AtlasJumpRequest,
  type AtlasNodeRecord,
  type AtlasOrigin,
  type AtlasSearchMatch,
  type AtlasViewport
} from '@shared/atlas-nav'

const CLICK_TOLERANCE = 6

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
  if (!Number.isFinite(minX)) {
    minX = 0
    maxX = 1000
    minY = 0
    maxY = 700
  }
  const spanX = Math.max(240, maxX - minX)
  const spanY = Math.max(240, maxY - minY)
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
  mapMatches: AtlasSearchMatch[]
  castles?: CastleMark[]
  activeMatchKey: string | null
  selectedPoint?: AtlasJumpRequest | null
  /** 高地神塔庇护所金点位置 */
  origin?: AtlasOrigin | null
  viewport: AtlasViewport | null
  width: number
  height: number
  lang?: 'cn' | 'tw' | 'en'
  showClusterLabels?: boolean
  disabled?: boolean
  onSelect?(req: AtlasJumpRequest): void
  pickRef?: MutableRefObject<((x: number, y: number) => void) | null>
  className?: string
}

export function AtlasMinimapCanvas({
  nodes,
  edges,
  clusters,
  highValueHideouts,
  starredRecruits,
  mapMatches,
  castles,
  activeMatchKey,
  selectedPoint,
  origin,
  viewport,
  width,
  height,
  lang = 'cn',
  showClusterLabels = true,
  disabled = false,
  onSelect,
  pickRef,
  className
}: AtlasMinimapCanvasProps): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const press = useRef<{ x: number; y: number; cancelled: boolean } | null>(null)
  const lastClick = useRef<string | null>(null)
  const enabled = !disabled && nodes.length > 0 && !!onSelect
  // 密集时把蓝点的合计面积控制在画布的 2% 左右，保留最小可见半径。
  const recruitRadius = Math.max(1.8, Math.min(width > 500 ? 4.8 : 3.4,
    Math.sqrt(width * height * 0.02 / (Math.PI * Math.max(1, starredRecruits.length)))))
  const staticCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const staticSigRef = useRef<string>('')
  const clusterBoxes = useRef<{ x: number; y: number; w: number }[]>([])
  const mapBoxes = useRef<{ x: number; y: number; w: number; match: AtlasSearchMatch }[]>([])
  const [hoverInfo, setHoverInfo] = useState<{ x: number; y: number; text: string } | null>(null)

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.key, n])), [nodes])
  const resolvedOrigin = useMemo(() => origin ?? resolveAtlasOrigin(nodes), [origin, nodes])
  // 静态坐标系仅依赖已探索节点包络，拖动游戏视口时不引起小地图缩放抖动，直接复用已绘制静态地图层
  const fit = useMemo(
    () => computeFit(nodes, width, height, showClusterLabels ? 18 : 12),
    [nodes, width, height, showClusterLabels]
  )

  // 计算静态地图拓扑签名：签名不变则 100% 复用离屏画布
  const staticSig = useMemo(() => {
    let done = 0
    let acc = 0
    for (const n of nodes) {
      if (n.completed) done++
      else if (n.accessible) acc++
    }
    return [
      nodes.length,
      edges.length,
      clusters.length,
      done,
      acc,
      Math.round(fit.minX),
      Math.round(fit.maxX),
      Math.round(fit.minY),
      Math.round(fit.maxY),
      width,
      height,
      showClusterLabels ? 1 : 0
    ].join(':')
  }, [nodes, edges.length, clusters.length, fit, width, height, showClusterLabels])

  const matchByKey = useMemo(() => {
    const m = new Map<string, AtlasSearchMatch>()
    if (castles) return m
    for (const x of starredRecruits) m.set(x.nodeKey, x)
    for (const x of mapMatches) m.set(x.nodeKey, x)
    for (const x of highValueHideouts) m.set(x.nodeKey, x)
    return m
  }, [highValueHideouts, starredRecruits, mapMatches, castles])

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
    const pw = Math.round(width * dpr)
    const ph = Math.round(height * dpr)
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw
      canvas.height = ph
    }

    // 1. 离屏静态地图层：已绘制过的地图直接记忆复用，仅在地图节点/连线/完成态有更新时增量重绘
    if (!staticCanvasRef.current) {
      staticCanvasRef.current = document.createElement('canvas')
    }
    const staticCanvas = staticCanvasRef.current
    if (staticSigRef.current !== staticSig || staticCanvas.width !== pw || staticCanvas.height !== ph) {
      staticSigRef.current = staticSig
      staticCanvas.width = pw
      staticCanvas.height = ph
      const sctx = staticCanvas.getContext('2d')
      if (sctx) {
        sctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        const bg = sctx.createRadialGradient(
          width * 0.5,
          height * 0.5,
          10,
          width * 0.5,
          height * 0.5,
          Math.max(width, height) * 0.72
        )
        bg.addColorStop(0, '#131722')
        bg.addColorStop(1, '#080b12')
        sctx.fillStyle = bg
        sctx.fillRect(0, 0, width, height)

        sctx.strokeStyle = 'rgba(148, 163, 184, 0.07)'
        sctx.lineWidth = 1
        const step = Math.max(36, Math.round(Math.min(width, height) / 6))
        for (let x = step; x < width; x += step) {
          sctx.beginPath()
          sctx.moveTo(x + 0.5, 0)
          sctx.lineTo(x + 0.5, height)
          sctx.stroke()
        }
        for (let y = step; y < height; y += step) {
          sctx.beginPath()
          sctx.moveTo(0, y + 0.5)
          sctx.lineTo(width, y + 0.5)
          sctx.stroke()
        }

        const dense = nodes.length > width * height / 60
        const hullPad = dense ? 3 : width > 500 ? 22 : 12
        for (const cl of clusters) {
          const pal = paletteFor(cl.factionId)
          if (dense && cl.nodeCount < 8) continue
          const pts = cl.hull.map((p) => toCanvas(p.x, p.y))
          drawRoundedHull(sctx, pts, hullPad)
          sctx.fillStyle = pal.fill
          sctx.fill()
          sctx.strokeStyle = pal.stroke
          sctx.lineWidth = cl.t0Count > 0 ? 1.6 : 1.1
          sctx.stroke()
        }

        sctx.strokeStyle = nodes.length > 200 ? 'rgba(203, 213, 225, 0.14)' : 'rgba(203, 213, 225, 0.24)'
        sctx.lineWidth = width > 500 ? 1.2 : nodes.length > 200 ? 0.8 : 1
        sctx.beginPath()
        for (const [aKey, bKey] of edges) {
          const a = nodeMap.get(aKey)
          const b = nodeMap.get(bKey)
          if (!a || !b) continue
          const pa = toCanvas(a.worldX, a.worldY)
          const pb = toCanvas(b.worldX, b.worldY)
          sctx.moveTo(pa.x, pa.y)
          sctx.lineTo(pb.x, pb.y)
        }
        sctx.stroke()

        const baseR = dense ? (width > 500 ? 1.15 : 0.68) : width > 500 ? (nodes.length > 200 ? 2.2 : 3.2) : nodes.length > 200 ? 1.3 : 2.1
        for (const n of nodes) {
          const p = toCanvas(n.worldX, n.worldY)
          sctx.beginPath()
          if (n.kind === 'castle') {
            sctx.fillStyle = '#e5c171'
            sctx.arc(p.x, p.y, baseR + 1.4, 0, Math.PI * 2)
          } else if (n.completed) {
            sctx.fillStyle = 'rgba(100, 116, 139, 0.45)'
            sctx.arc(p.x, p.y, baseR * 0.8, 0, Math.PI * 2)
          } else if (n.accessible) {
            sctx.fillStyle = '#e2e8f0'
            sctx.arc(p.x, p.y, baseR + 0.4, 0, Math.PI * 2)
          } else {
            sctx.fillStyle = 'rgba(148, 163, 184, 0.6)'
            sctx.arc(p.x, p.y, baseR * 0.9, 0, Math.PI * 2)
          }
          sctx.fill()
        }

        clusterBoxes.current = []
        if (showClusterLabels) {
          sctx.font = width > 500 ? '600 12px "Microsoft YaHei UI", sans-serif' : '600 10px "Microsoft YaHei UI", sans-serif'
          sctx.textAlign = 'center'
          sctx.textBaseline = 'bottom'
          const labels = clusterBoxes.current
          for (const cl of [...clusters].sort((a, b) => b.nodeCount - a.nodeCount)) {
            if (clusters.length > 6 && cl.nodeCount < 4) continue
            const pal = paletteFor(cl.factionId)
            const topY = toCanvas(cl.centroid.x, cl.bounds.minY).y - (width > 500 ? 22 : 12)
            const cx = toCanvas(cl.centroid.x, cl.centroid.y).x
            const y = Math.max(14, Math.min(height - 6, topY))
            const label = cl.label
            sctx.fillStyle = 'rgba(8, 11, 18, 0.78)'
            const tw = sctx.measureText(label).width + 8
            if (cx < tw / 2 || cx + tw / 2 > width ||
                labels.some((l) => Math.abs(l.y - y) < 15 && Math.abs(l.x - cx) < (l.w + tw) / 2 + 2)) continue
            labels.push({ x: cx, y, w: tw })
            sctx.fillRect(cx - tw * 0.5, y - 12, tw, 13)
            sctx.fillStyle = pal.text
            sctx.fillText(label, cx, y)
          }
        }
      }
    }

    // 2. 复写缓存的静态地图 + 仅绘制动态高亮信标、选中靶环与实时视口框
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.drawImage(staticCanvas, 0, 0)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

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
      } else if (m.beamTier === 'map') {
        const r = big ? 3 : 2
        ctx.fillStyle = m.matchKind === 'map' ? '#c65b39' : '#34d399'
        ctx.fillRect(p.x - r, p.y - r, 2 * r, 2 * r)
      } else if (m.beamTier === 'recruit') {
        ctx.save()
        ctx.beginPath()
        ctx.fillStyle = '#38bdf8'
        ctx.strokeStyle = '#0c4a6e'
        ctx.lineWidth = 1.2
        ctx.arc(p.x, p.y, recruitRadius, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
        ctx.restore()
      }
    }

    if (!castles) {
      for (const m of starredRecruits) drawMarker(m)
      for (const m of mapMatches) drawMarker(m)
      for (const m of highValueHideouts) drawMarker(m)
    }

    // 高地神塔庇护所金点
    const originPt = toCanvas(resolvedOrigin.worldX, resolvedOrigin.worldY)
    if (originPt.x >= -12 && originPt.x <= width + 12 && originPt.y >= -12 && originPt.y <= height + 12) {
      const sz = width > 500 ? 6.5 : 4.8
      ctx.save()
      ctx.translate(originPt.x, originPt.y)
      ctx.rotate(Math.PI / 4)
      ctx.fillStyle = '#f5c65c'
      ctx.strokeStyle = '#1f1607'
      ctx.lineWidth = 1.4
      ctx.fillRect(-sz * 0.5, -sz * 0.5, sz, sz)
      ctx.strokeRect(-sz * 0.5, -sz * 0.5, sz, sz)
      ctx.restore()
    }

    // 城堡列表展开时显示独立标记，小图通过悬停查看编号，放大后直接标号。
    if (castles?.length) {
      ctx.save()
      const big = width > 500
      ctx.font = 'bold 10px monospace'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      for (const { target, frontline, index, marked } of castles) {
        if (!target) continue
        const p = toCanvas(target.worldX, target.worldY)
        ctx.beginPath()
        ctx.arc(p.x, p.y, big ? 9 : 3.5, 0, Math.PI * 2)
        ctx.fillStyle = frontline ? '#fcd34d' : '#93c5fd'
        ctx.fill()
        ctx.strokeStyle = '#0c192d'
        ctx.lineWidth = 1
        ctx.stroke()
        if (marked) {
          ctx.beginPath()
          ctx.arc(p.x, p.y, big ? 11 : 5.5, 0, Math.PI * 2)
          ctx.strokeStyle = '#34d399'
          ctx.lineWidth = big ? 2 : 1.5
          ctx.stroke()
        }
        if (big) {
          ctx.fillStyle = '#0c192d'
          ctx.fillText(String(index), p.x, p.y)
        }
      }
      ctx.restore()
    }

    // 标出最近选中的目标
    const pinPt = selectedPoint
      ? toCanvas(selectedPoint.worldX, selectedPoint.worldY)
      : !castles && activeMatchKey && nodeMap.get(activeMatchKey)
        ? toCanvas(nodeMap.get(activeMatchKey)!.worldX, nodeMap.get(activeMatchKey)!.worldY)
        : null
    if (pinPt) {
      ctx.save()
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 1.8
      ctx.setLineDash([3, 2])
      ctx.beginPath()
      ctx.arc(pinPt.x, pinPt.y, width > 500 ? 13 : 9.5, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }

    // 实时视口白虚线框
    if (viewport) {
      const tl = toCanvas(viewport.centerX - viewport.worldWidth * 0.5, viewport.centerY - viewport.worldHeight * 0.5)
      const br = toCanvas(viewport.centerX + viewport.worldWidth * 0.5, viewport.centerY + viewport.worldHeight * 0.5)
      ctx.save()
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)'
      ctx.fillStyle = 'rgba(255, 255, 255, 0.06)'
      ctx.lineWidth = 1.3
      ctx.setLineDash([4, 3])
      ctx.fillRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y)
      ctx.strokeRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y)
      ctx.restore()
    }
    // 同一自定义文字只排一次，选中的点优先。文字也能直接点击。
    mapBoxes.current = []
    if (!castles && mapMatches.length) {
      const big = width > 500
      const seen = new Set<string>()
      const boxes = mapBoxes.current
      const selected = mapMatches.find((m) => m.nodeKey === selectedPoint?.nodeKey)
      ctx.save()
      ctx.font = big ? '600 12px "Microsoft YaHei UI", sans-serif' : '600 10px "Microsoft YaHei UI", sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      for (const match of selected ? [selected, ...mapMatches] : mapMatches) {
        if (boxes.length >= (big ? 12 : 3)) break
        if (!match.customLabel || seen.has(match.customLabel)) continue
        const p = toCanvas(match.worldX, match.worldY)
        const text = Array.from(match.customLabel)
        const max = big ? 24 : 12
        const label = text.length > max ? text.slice(0, max).join('') + '…' : match.customLabel
        const w = ctx.measureText(label).width + 10
        const x = Math.max(w / 2 + 2, Math.min(p.x, width - w / 2 - 2))
        const y = [p.y - 16, p.y + 16, p.y + 24, p.y - 24, p.y + 32, p.y - 32].find((cy) => cy > 9 && cy < height - 9 &&
          !(Math.abs(originPt.y - cy) < 11 && Math.abs(originPt.x - x) < w / 2 + 4) &&
          !clusterBoxes.current.some((b) => Math.abs(b.y - 6 - cy) < 16 && Math.abs(b.x - x) < (w + b.w) / 2 + 2) &&
          !boxes.some((b) => Math.abs(b.y - cy) < 18 && Math.abs(b.x - x) < (w + b.w) / 2 + 2))
        if (y === undefined) continue
        boxes.push({ x, y, w, match })
        seen.add(match.customLabel)
        ctx.strokeStyle = '#c65b39'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(p.x, p.y)
        ctx.lineTo(x, y)
        ctx.stroke()
        ctx.fillStyle = 'rgba(8, 11, 18, 0.95)'
        ctx.fillRect(x - w / 2, y - 8, w, 16)
        ctx.fillStyle = '#c65b39'
        ctx.fillRect(x - w / 2, y + (y < p.y ? 7 : -8), w, 1)
        ctx.fillStyle = '#f4e7c8'
        ctx.fillText(label, x, y)
      }
      ctx.restore()
    }
  }, [staticSig, resolvedOrigin, nodes, edges, clusters, highValueHideouts, starredRecruits, recruitRadius, mapMatches, castles, activeMatchKey, selectedPoint, viewport, width, height, showClusterLabels, fit, nodeMap])

  const hitTest = (clientX: number, clientY: number): { target: AtlasJumpRequest; tip: string } | null => {
    const canvas = canvasRef.current
    if (!canvas || !nodes.length) return null
    const rect = canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return null
    const cx = ((clientX - rect.left) / rect.width) * width
    const cy = ((clientY - rect.top) / rect.height) * height

    if (cx < 0 || cy < 0 || cx > width || cy > height) return null

    // 1. 吸附半径跟随实际图标，避免密集区跨过相邻节点。
    const big = width > 500
    let castleHit: { target: AtlasJumpRequest; tip: string } | null = null
    let closest = big ? 9.5 : 4
    for (const { target, marked } of castles ?? []) {
      if (!target) continue
      const p = toCanvas(target.worldX, target.worldY)
      const d = Math.hypot(p.x - cx, p.y - cy)
      if (d <= closest) {
        closest = d
        castleHit = { target, tip: target.label + ' ' + formatGridCoord(target.gridX, target.gridY) + (marked ? ' · ✓' : '') }
      }
    }
    if (castleHit) return castleHit
    const box = mapBoxes.current.find((b) => Math.abs(cx - b.x) <= b.w / 2 && Math.abs(cy - b.y) <= 8)
    if (box) {
      const { nodeKey, gridX, gridY, worldX, worldY, title, subtitle } = box.match
      return { target: { nodeKey, gridX, gridY, worldX, worldY, label: title }, tip: title + ' ' + formatGridCoord(gridX, gridY) + ' · ' + subtitle }
    }
    const home = toCanvas(resolvedOrigin.worldX, resolvedOrigin.worldY)
    const homeDistance = Math.hypot(home.x - cx, home.y - cy)
    let bestMatch: { m: AtlasSearchMatch; d: number } | null = null
    for (const m of matchByKey.values()) {
      const p = toCanvas(m.worldX, m.worldY)
      const d = Math.hypot(p.x - cx, p.y - cy)
      const radius = m.beamTier === 't0' ? (big ? 10 : 7)
        : m.beamTier === 'recruit' ? Math.max(3, recruitRadius + 0.6) : (big ? 5 : 4)
      if (d <= radius && (!bestMatch || d < bestMatch.d)) bestMatch = { m, d }
    }
    if (homeDistance <= (big ? 5 : 4) && (!bestMatch || homeDistance < bestMatch.d)) {
      const { worldX, worldY, gridX, gridY, nodeKey, name } = resolvedOrigin
      const label = name
      return { target: { worldX, worldY, gridX, gridY, nodeKey, label }, tip: label }
    }
    if (bestMatch) {
      const m = bestMatch.m
      const coord = formatGridCoord(m.gridX, m.gridY)
      const detail = m.matchKind === 'map' ? (m.subtitle || m.clusterLabel) : (m.clusterLabel || m.subtitle)
      return {
        target: {
          worldX: m.worldX,
          worldY: m.worldY,
          gridX: m.gridX,
          gridY: m.gridY,
          nodeKey: m.nodeKey,
          label: `${m.title} ${coord}`
        },
        tip: detail ? `${m.title} ${coord} · ${detail}` : `${m.title} ${coord}`
      }
    }

    // 2. 普通节点只在点附近吸附。用距离平方减少万节点鼠标移动时的运算量。
    const radius = big ? 4 : 2.5
    let bestNode: { n: AtlasNodeRecord; d: number } | null = null
    for (const n of nodes) {
      const dx = fit.offX + (n.worldX - fit.minX) * fit.scale - cx
      const dy = fit.offY + (n.worldY - fit.minY) * fit.scale - cy
      const d = dx * dx + dy * dy
      if (d <= radius * radius && (!bestNode || d < bestNode.d)) bestNode = { n, d }
    }
    if (bestNode) {
      const n = bestNode.n
      const coord = formatGridCoord(n.gridX, n.gridY)
      const title = n.name || n.areaId
      const mech = formatAtlasMechanics(n.mechanics, lang)
      return {
        target: {
          worldX: n.worldX,
          worldY: n.worldY,
          gridX: n.gridX,
          gridY: n.gridY,
          nodeKey: n.key,
          label: `${title} ${coord}`
        },
        tip: mech ? `${title} ${coord} · ${mech}` : `${title} ${coord}`
      }
    }

    // 3. 点击空白空洞处时反算为整数网格坐标点
    const { wx, wy } = toWorld(cx, cy)
    const snapped = worldToGrid(wx, wy)
    const wSnapped = gridToWorld(snapped.gx, snapped.gy)
    const coord = formatGridCoord(snapped.gx, snapped.gy)
    return {
      target: {
        worldX: wSnapped.x,
        worldY: wSnapped.y,
        gridX: snapped.gx,
        gridY: snapped.gy,
        nodeKey: gridKey(snapped.gx, snapped.gy),
        label: coord
      },
      tip: coord
    }
  }

  useLayoutEffect(() => {
    if (!pickRef) return
    pickRef.current = (x, y) => {
      if (!enabled) return
      const hit = hitTest(x, y)
      if (hit) onSelect(hit.target)
    }
    return () => { pickRef.current = null }
  })

  return (
    <div className={`an-map-wrap${className ? ` ${className}` : ''}`} style={{ width, height }}>
      <canvas
        ref={canvasRef}
        className="an-map-canvas"
        aria-disabled={!enabled}
        style={{ width, height, cursor: enabled ? 'crosshair' : 'default' }}
        onPointerDown={(e) => {
          press.current = { x: e.clientX, y: e.clientY, cancelled: !enabled || e.button !== 0 }
        }}
        onPointerMove={(e) => {
          const start = press.current
          if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > CLICK_TOLERANCE) start.cancelled = true
        }}
        onPointerCancel={() => { if (press.current) press.current.cancelled = true }}
        onMouseMove={(e) => {
          const hit = hitTest(e.clientX, e.clientY)
          if (!hit) {
            setHoverInfo(null)
            return
          }
          const rect = e.currentTarget.getBoundingClientRect()
          setHoverInfo({
            x: ((e.clientX - rect.left) / rect.width) * 100,
            y: ((e.clientY - rect.top) / rect.height) * height,
            text: hit.tip
          })
        }}
        onMouseLeave={() => setHoverInfo(null)}
        onClick={(e) => {
          const start = press.current
          press.current = null
          if (e.detail <= 1) lastClick.current = null
          if (!enabled || e.button !== 0 || start?.cancelled) return
          if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > CLICK_TOLERANCE) return
          // 轻微抖动仍按落点定位。浏览器按画布累计连击次数，只有同一目标才去重。
          const hit = hitTest(start?.x ?? e.clientX, start?.y ?? e.clientY)
          if (!hit) return
          const key = hit.target.nodeKey ?? `world:${hit.target.worldX},${hit.target.worldY}`
          if (key === lastClick.current) return
          lastClick.current = key
          onSelect(hit.target)
        }}
      />
      {hoverInfo && (
        <div
          className="an-map-tip"
          style={{
            // 同比例对齐画布和提示框的锚点，长兵种名在两侧都可完整显示。
            left: `${hoverInfo.x}%`,
            transform: `translateX(-${hoverInfo.x}%)`,
            ...(hoverInfo.y < height / 2 ? { top: hoverInfo.y + 14 } : { bottom: height - hoverInfo.y + 10 })
          }}
        >
          {hoverInfo.text}
        </div>
      )}
    </div>
  )
}
