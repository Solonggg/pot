/**
 * 官方 PoE2 1.0 官网级天赋树三层渐进式视图（桌面端）：
 *   1. PassiveTreeBlueprintCard：嵌入 Build 详情页（技能 → 装备 → 天赋），双官方式画布并排展示：
 *      左为主天赋星图（平铺官网星盘底纹 + 中央固定升华油画圆盘 + 真实弧形连线 + 官网节点图标与金属雕花框），
 *      右为当前固定升华的官方油画圆盘与 1→4 阶顺序标号；下方紧跟项链涂油、基石/核心大点（带真实官方图标）、武器套与珠宝建议；
 *   2. PassiveTreeModal：全屏官网级 60fps 交互星图（默认展示完整 5,000+ 官方暗态星图与亮金路线、自动框选职业起点与已点区域、
 *      点击中央升华圆盘直达升华树、鼠标悬停官方风暗金悬浮窗、阶段切换对比、武器套 I/II 切换、树内三语/拼音搜索与属性汇总）。
 * author: wangjie
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type WheelEvent
} from 'react'
import {
  formatAnointEmotion,
  summarizePassiveStats,
  type BuildStage,
  type BuildStageKey,
  type PassiveEdge,
  type PassiveNode,
  type PassiveTreeData
} from '@shared/builds'
import { normalizeForMatch } from '@shared/modifier/normalize'
import { t, useT } from '../i18n'
import { fxAssetSrc } from '../lib/icon'
import {
  CLASS_START_ANGLE,
  lookupSkillRect,
  usePassiveAtlas,
  type PassiveAtlasBundle,
  type SpriteRect
} from '../lib/passive-atlas'
import type { DisplayLang } from '../modifier/match'

const MAIN_CIRCLE_WORLD_SIZE = 3620
const MAIN_MEDALLION_WORLD_RADIUS = 1430

interface TreeRenderSpec {
  tree: PassiveTreeData
  atlas: PassiveAtlasBundle
  allocated: Set<number>
  newlyAdded: Set<number>
  weaponSet1: Set<number>
  weaponSet2: Set<number>
  showWs1: boolean
  showWs2: boolean
  anointSkill: number | null
  ascOrderMap: Map<number, number>
  classCode: string | null
  ascendancyId: string | null
  ascendancyLabel: string
  mode: 'main' | 'ascendancy'
  focusOnly: boolean
  searchMatches: Set<number>
  selectedSkill: number | null
  hoveredSkill: number | null
  medallionHovered: boolean
  lang: DisplayLang
}

const pickNodeName = (n: PassiveNode, lang: DisplayLang): string =>
  lang === 'cn' ? n.name.cn || n.name.en : lang === 'tw' ? n.name.tw || n.name.cn || n.name.en : n.name.en

const pickNodeStats = (n: PassiveNode, lang: DisplayLang): string[] =>
  lang === 'cn' ? n.statsCn : lang === 'tw' ? n.statsTw : n.statsEn

function nodeKindLabel(kind: PassiveNode['kind'], lang: DisplayLang): string {
  const map: Record<PassiveNode['kind'], [string, string, string]> = {
    keystone: ['关键基石', '關鍵基石', 'Keystone'],
    notable: ['核心大点', '核心大點', 'Notable'],
    asc_notable: ['升华大点', '昇華大點', 'Ascendancy'],
    jewel: ['珠宝插槽', '珠寶插槽', 'Jewel Socket'],
    class_start: ['职业起点', '職業起點', 'Class Start'],
    asc_start: ['升华起点', '昇華起點', 'Ascendancy Start'],
    asc_small: ['升华小点', '昇華小點', 'Ascendancy Small'],
    mastery: ['簇心纹章', '簇心紋章', 'Cluster Emblem'],
    small: ['小天赋', '小天賦', 'Small Passive']
  }
  const [cn, tw, en] = map[kind] ?? map.small
  return lang === 'cn' ? cn : lang === 'tw' ? tw : en
}

/** 升华子图匹配判断（Abyssal Lich = Witch3b + 共享 Witch3 节点） */
function matchesAscendancy(n: PassiveNode, ascendancyId: string | null): boolean {
  if (!n.ascendancyId) return false
  if (!ascendancyId) return true
  if (ascendancyId === 'Witch3b') return n.ascendancyId === 'Witch3b' || n.ascendancyId === 'Witch3'
  return n.ascendancyId === ascendancyId
}

/** 根据模式收集可交互节点与 Mastery 装饰节点 */
function buildVisibility(spec: TreeRenderSpec): { visibleNodes: PassiveNode[]; masteryNodes: PassiveNode[] } {
  const { tree, allocated, weaponSet1, weaponSet2, showWs1, showWs2, anointSkill, ascendancyId, mode, focusOnly } = spec
  const activeAll = new Set<number>(allocated)
  if (showWs1) for (const id of weaponSet1) activeAll.add(id)
  if (showWs2) for (const id of weaponSet2) activeAll.add(id)
  if (anointSkill != null && mode === 'main') activeAll.add(anointSkill)

  const isModeNode = (n: PassiveNode): boolean =>
    mode === 'ascendancy' ? matchesAscendancy(n, ascendancyId) : !n.ascendancyId

  const focusNodes = new Set<number>(activeAll)
  if (focusOnly && mode === 'main') {
    for (const edge of tree.edges) {
      const a = edge[0]
      const b = edge[1]
      if (activeAll.has(a) && tree.nodes[b] && isModeNode(tree.nodes[b])) focusNodes.add(b)
      else if (activeAll.has(b) && tree.nodes[a] && isModeNode(tree.nodes[a])) focusNodes.add(a)
    }
  }

  const visibleNodes: PassiveNode[] = []
  const masteryNodes: PassiveNode[] = []
  for (const n of Object.values(tree.nodes)) {
    if (!isModeNode(n)) continue
    if (n.kind === 'mastery') {
      if (!focusOnly || n.linkedSkills?.some((id) => activeAll.has(id))) masteryNodes.push(n)
      continue
    }
    if (focusOnly && mode === 'main' && !focusNodes.has(n.skill)) continue
    visibleNodes.push(n)
  }
  return { visibleNodes, masteryNodes }
}

/** 计算节点集的世界坐标包围盒；includeOrigin=true 时将中央升华圆盘 (0,0) 一并纳入构图 */
function computeBounds(
  nodes: PassiveNode[],
  fallbackAll: PassiveNode[],
  options: { includeOrigin?: boolean; padRatio?: number; minPad?: number } = {}
): { minX: number; maxX: number; minY: number; maxY: number } {
  const src = nodes.length > 0 ? nodes : fallbackAll
  if (src.length === 0) return { minX: -1500, maxX: 1500, minY: -1500, maxY: 1500 }
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const n of src) {
    if (n.x < minX) minX = n.x
    if (n.x > maxX) maxX = n.x
    if (n.y < minY) minY = n.y
    if (n.y > maxY) maxY = n.y
  }
  if (options.includeOrigin) {
    minX = Math.min(minX, -1550)
    maxX = Math.max(maxX, 1550)
    minY = Math.min(minY, -1550)
    maxY = Math.max(maxY, 1550)
  }
  const span = Math.max(maxX - minX, maxY - minY)
  const pad = Math.max(options.minPad ?? 480, span * (options.padRatio ?? 0.14))
  return { minX: minX - pad, maxX: maxX + pad, minY: minY - pad, maxY: maxY + pad }
}

/** 计算固定升华子图的圆盘中心与半径（使官方升华油画圆盘精准包裹全部升华分支） */
function computeAscWheelCircle(nodes: PassiveNode[]): { cx: number; cy: number; radius: number } | null {
  if (nodes.length === 0) return null
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const n of nodes) {
    if (n.x < minX) minX = n.x
    if (n.x > maxX) maxX = n.x
    if (n.y < minY) minY = n.y
    if (n.y > maxY) maxY = n.y
  }
  const cx = (minX + maxX) / 2
  const cy = (minY + maxY) / 2
  let maxDist = 700
  for (const n of nodes) {
    const d = Math.hypot(n.x - cx, n.y - cy)
    if (d > maxDist) maxDist = d
  }
  return { cx, cy, radius: maxDist + 320 }
}

/** 根据节点类型与加点状态选择官方 frame.webp 对应的金属雕花框 */
function pickFrameKey(
  kind: PassiveNode['kind'],
  isActive: boolean,
  isAnoint: boolean,
  isBlighted: boolean
): string {
  if (kind === 'keystone') return isActive ? 'KeystoneFrameAllocated' : 'KeystoneFrameUnallocated'
  if (kind === 'asc_notable') return isActive ? 'AscendancyFrameNotableAllocated' : 'AscendancyFrameNotableUnallocated'
  if (kind === 'asc_small') return isActive ? 'AscendancyFrameNormalAllocated' : 'AscendancyFrameNormalUnallocated'
  if (kind === 'asc_start') return 'AscendancyStartNode'
  if (kind === 'jewel') return isActive ? 'JewelFrameAllocated' : 'JewelFrameUnallocated'
  if (kind === 'notable') {
    if (isAnoint || isBlighted) return isActive || isAnoint ? 'BlightedNotableFrameAllocated' : 'BlightedNotableFrameUnallocated'
    return isActive ? 'NotableFrameAllocated' : 'NotableFrameUnallocated'
  }
  return isActive ? 'PSSkillFrameActive' : 'PSSkillFrame'
}

/** 将一条官方连线（直线或精确圆弧）追加到当前 Canvas Path */
function appendEdgePath(
  ctx: CanvasRenderingContext2D,
  edge: PassiveEdge,
  na: PassiveNode,
  nb: PassiveNode,
  zoom: number,
  panX: number,
  panY: number
): void {
  const x1 = na.x * zoom + panX
  const y1 = na.y * zoom + panY
  const x2 = nb.x * zoom + panX
  const y2 = nb.y * zoom + panY
  if (edge.length === 4) {
    const cx = edge[2]
    const cy = edge[3]
    const r = Math.hypot(na.x - cx, na.y - cy) * zoom
    if (r > 1 && r < 40000) {
      const a1 = Math.atan2(na.y - cy, na.x - cx)
      const a2 = Math.atan2(nb.y - cy, nb.x - cx)
      let da = a2 - a1
      while (da > Math.PI) da -= Math.PI * 2
      while (da < -Math.PI) da += Math.PI * 2
      ctx.moveTo(x1, y1)
      ctx.arc(cx * zoom + panX, cy * zoom + panY, r, a1, a2, da < 0)
      return
    }
  }
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y2)
}

/** 节点世界坐标半径（用于命中检测、光环与矢量回退） */
function nodeWorldRadius(kind: PassiveNode['kind']): number {
  switch (kind) {
    case 'keystone':
      return 144
    case 'asc_notable':
      return 108
    case 'class_start':
      return 130
    case 'notable':
    case 'jewel':
      return 98
    case 'asc_small':
      return 74
    case 'asc_start':
      return 66
    default:
      return 64
  }
}

/** 节点在画布上的绘制尺寸（带视觉下限，确保迷你预览和远景仍清晰可辨） */
function nodeScreenRadius(kind: PassiveNode['kind'], zoom: number, isMini: boolean): number {
  const raw = nodeWorldRadius(kind) * zoom
  if (isMini) {
    switch (kind) {
      case 'keystone':
        return Math.max(6.2, raw)
      case 'asc_notable':
        return Math.max(9.5, raw)
      case 'notable':
      case 'jewel':
        return Math.max(4.6, raw)
      case 'asc_small':
        return Math.max(5.5, raw)
      case 'asc_start':
        return Math.max(5.2, raw)
      default:
        return Math.max(2.1, raw)
    }
  }
  switch (kind) {
    case 'keystone':
      return Math.max(8, Math.min(46, raw))
    case 'asc_notable':
      return Math.max(10, Math.min(44, raw))
    case 'notable':
    case 'jewel':
      return Math.max(5.5, Math.min(34, raw))
    case 'asc_small':
      return Math.max(5.5, Math.min(28, raw))
    case 'asc_start':
      return Math.max(6, Math.min(26, raw))
    default:
      return Math.max(2.5, Math.min(22, raw))
  }
}

/** 官网级矢量 + 官方图集混合天赋树渲染引擎（迷你图、升华圆盘与全屏图共用） */
function renderOfficialTreeCanvas(
  canvas: HTMLCanvasElement,
  spec: TreeRenderSpec,
  camera: { panX: number; panY: number; zoom: number },
  options: { isMini?: boolean; showAscLabelsInMini?: boolean } = {}
): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const w = canvas.clientWidth
  const h = canvas.clientHeight
  if (w <= 0 || h <= 0) return
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
  }

  const isMini = Boolean(options.isMini)
  const {
    tree,
    atlas,
    allocated,
    newlyAdded,
    weaponSet1,
    weaponSet2,
    showWs1,
    showWs2,
    anointSkill,
    ascOrderMap,
    classCode,
    ascendancyId,
    mode,
    searchMatches,
    selectedSkill,
    hoveredSkill,
    medallionHovered,
    lang
  } = spec

  const zoom = camera.zoom
  const panX = camera.panX
  const panY = camera.panY
  const toSX = (wx: number) => wx * zoom + panX
  const toSY = (wy: number) => wy * zoom + panY

  ctx.save()
  ctx.scale(dpr, dpr)

  // 1. 官网暗黑星盘纹理平铺背景 + 深邃暗角
  ctx.fillStyle = '#0c0a08'
  ctx.fillRect(0, 0, w, h)
  if (atlas.background) {
    const pat = ctx.createPattern(atlas.background, 'repeat')
    if (pat) {
      ctx.save()
      ctx.globalAlpha = 0.85
      ctx.translate(panX % 128, panY % 128)
      ctx.fillStyle = pat
      ctx.fillRect(-128, -128, w + 256, h + 256)
      ctx.restore()
    }
  }
  const vignette = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.12, w * 0.5, h * 0.5, Math.max(w, h) * 0.78)
  vignette.addColorStop(0, 'rgba(28, 22, 14, 0.08)')
  vignette.addColorStop(1, 'rgba(6, 4, 3, 0.62)')
  ctx.fillStyle = vignette
  ctx.fillRect(0, 0, w, h)

  const { visibleNodes, masteryNodes } = buildVisibility(spec)
  const visibleSet = new Set<number>(visibleNodes.map((n) => n.skill))
  const ascImg = ascendancyId ? atlas.ascImages[ascendancyId] ?? null : null

  // 2. 固定升华专属底图：
  //    - 主树模式：在 (0, 0) MainCircle 中央直接绘制本 BD 固定升华的官方油画圆盘 + 哥特石环 + 职业起始高光弧
  //    - 升华圆盘模式：在升华节点群中心绘制大幅官方升华油画圆盘 + 双层刻金罗盘框
  if (mode === 'main') {
    const cx = toSX(0)
    const cy = toSY(0)
    const medR = MAIN_MEDALLION_WORLD_RADIUS * zoom
    const ringSize = MAIN_CIRCLE_WORLD_SIZE * zoom
    if (cx + ringSize > -40 && cx - ringSize < w + 40 && cy + ringSize > -40 && cy - ringSize < h + 40) {
      if (ascImg && medR > 6) {
        ctx.save()
        ctx.beginPath()
        ctx.arc(cx, cy, medR, 0, Math.PI * 2)
        ctx.clip()
        ctx.drawImage(ascImg, cx - medR, cy - medR, medR * 2, medR * 2)
        // 柔和边缘暗角，使油画自然融入星盘石环
        const mVig = ctx.createRadialGradient(cx, cy, medR * 0.55, cx, cy, medR)
        mVig.addColorStop(0, 'rgba(12, 9, 6, 0.05)')
        mVig.addColorStop(1, 'rgba(8, 6, 4, 0.62)')
        ctx.fillStyle = mVig
        ctx.fillRect(cx - medR, cy - medR, medR * 2, medR * 2)
        ctx.restore()
      } else if (medR > 6) {
        ctx.beginPath()
        ctx.arc(cx, cy, medR, 0, Math.PI * 2)
        ctx.fillStyle = 'rgba(26, 20, 13, 0.85)'
        ctx.fill()
      }

      if (atlas.mainCircle) {
        ctx.drawImage(atlas.mainCircle, cx - ringSize / 2, cy - ringSize / 2, ringSize, ringSize)
      }
      if (atlas.mainCircleActive && classCode && CLASS_START_ANGLE[classCode] !== undefined) {
        ctx.save()
        ctx.translate(cx, cy)
        ctx.rotate(CLASS_START_ANGLE[classCode])
        ctx.drawImage(atlas.mainCircleActive, -ringSize / 2, -ringSize / 2, ringSize, ringSize)
        ctx.restore()
      }

      // 悬停中央固定升华圆盘时的金色微光反馈（一键切入升华树）
      if (medallionHovered && !isMini && medR > 16) {
        ctx.save()
        ctx.beginPath()
        ctx.arc(cx, cy, medR + 2, 0, Math.PI * 2)
        ctx.strokeStyle = 'rgba(255, 224, 138, 0.85)'
        ctx.lineWidth = 2.5
        ctx.stroke()
        ctx.restore()
      }
    }
  } else {
    const wheel = computeAscWheelCircle(visibleNodes)
    if (wheel) {
      const cx = toSX(wheel.cx)
      const cy = toSY(wheel.cy)
      const r = wheel.radius * zoom
      if (ascImg && r > 12) {
        ctx.save()
        ctx.beginPath()
        ctx.arc(cx, cy, r, 0, Math.PI * 2)
        ctx.clip()
        ctx.drawImage(ascImg, cx - r, cy - r, r * 2, r * 2)
        // 微暗叠加层，确保升华连线、雕花框与 ①②③④ 标号高对比清晰可读
        const scrim = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r)
        scrim.addColorStop(0, 'rgba(12, 9, 6, 0.28)')
        scrim.addColorStop(0.75, 'rgba(10, 8, 5, 0.48)')
        scrim.addColorStop(1, 'rgba(7, 5, 3, 0.78)')
        ctx.fillStyle = scrim
        ctx.fillRect(cx - r, cy - r, r * 2, r * 2)
        ctx.restore()
      }
      // 双层刻金罗盘外环
      ctx.save()
      ctx.beginPath()
      ctx.arc(cx, cy, r, 0, Math.PI * 2)
      ctx.strokeStyle = 'rgba(214, 178, 102, 0.65)'
      ctx.lineWidth = Math.max(1.5, 22 * zoom)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(cx, cy, r + Math.max(4, 52 * zoom), 0, Math.PI * 2)
      ctx.strokeStyle = 'rgba(138, 112, 68, 0.35)'
      ctx.lineWidth = Math.max(0.8, 10 * zoom)
      ctx.stroke()
      ctx.restore()
    }
  }

  // 3. Mastery 官方簇心星纹底图（已点簇亮金呈现，未点簇淡暗星盘装饰）
  if (atlas.mastery && atlas.meta && mode === 'main' && masteryNodes.length > 0 && zoom > 0.018) {
    const activeAll = new Set<number>(allocated)
    if (showWs1) for (const id of weaponSet1) activeAll.add(id)
    if (showWs2) for (const id of weaponSet2) activeAll.add(id)

    for (const mn of masteryNodes) {
      if (!mn.icon) continue
      const rect = atlas.meta.mastery[mn.icon]
      if (!rect) continue
      const sx = toSX(mn.x)
      const sy = toSY(mn.y)
      const sz = rect[2] * 3.5 * zoom
      if (sx + sz < 0 || sx - sz > w || sy + sz < 0 || sy - sz > h) continue
      const isLit = Boolean(mn.linkedSkills?.some((id) => activeAll.has(id)))
      if (isMini && !isLit) continue
      ctx.save()
      ctx.globalAlpha = isLit ? 0.72 : 0.14
      ctx.drawImage(atlas.mastery, rect[0], rect[1], rect[2], rect[3], sx - sz / 2, sy - sz / 2, sz, sz)
      ctx.restore()
    }
  }

  // 4. 官方弧形连线层（未点底网 → 武器套 I/II → 已点亮金三层辉光 → 本阶段新增翠绿辉光）
  const dimEdges: Array<[PassiveEdge, PassiveNode, PassiveNode]> = []
  const ws1Edges: Array<[PassiveEdge, PassiveNode, PassiveNode]> = []
  const ws2Edges: Array<[PassiveEdge, PassiveNode, PassiveNode]> = []
  const goldEdges: Array<[PassiveEdge, PassiveNode, PassiveNode]> = []
  const newEdges: Array<[PassiveEdge, PassiveNode, PassiveNode]> = []

  const margin = 180
  for (const edge of tree.edges) {
    const a = edge[0]
    const b = edge[1]
    if (!visibleSet.has(a) || !visibleSet.has(b)) continue
    const na = tree.nodes[a]
    const nb = tree.nodes[b]
    if (!na || !nb) continue
    const ax = toSX(na.x)
    const ay = toSY(na.y)
    const bx = toSX(nb.x)
    const by = toSY(nb.y)
    if (
      Math.max(ax, bx) < -margin ||
      Math.min(ax, bx) > w + margin ||
      Math.max(ay, by) < -margin ||
      Math.min(ay, by) > h + margin
    ) {
      continue
    }
    const aAlloc = allocated.has(a)
    const bAlloc = allocated.has(b)
    if (aAlloc && bAlloc) {
      if (newlyAdded.has(a) || newlyAdded.has(b)) newEdges.push([edge, na, nb])
      else goldEdges.push([edge, na, nb])
    } else if (
      showWs1 &&
      (weaponSet1.has(a) || aAlloc) &&
      (weaponSet1.has(b) || bAlloc) &&
      (weaponSet1.has(a) || weaponSet1.has(b))
    ) {
      ws1Edges.push([edge, na, nb])
    } else if (
      showWs2 &&
      (weaponSet2.has(a) || aAlloc) &&
      (weaponSet2.has(b) || bAlloc) &&
      (weaponSet2.has(a) || weaponSet2.has(b))
    ) {
      ws2Edges.push([edge, na, nb])
    } else {
      dimEdges.push([edge, na, nb])
    }
  }

  const strokeBatch = (
    list: Array<[PassiveEdge, PassiveNode, PassiveNode]>,
    stroke: string,
    lineWidth: number
  ) => {
    if (!list.length) return
    ctx.beginPath()
    ctx.strokeStyle = stroke
    ctx.lineWidth = lineWidth
    ctx.lineCap = 'round'
    for (const [edge, na, nb] of list) {
      appendEdgePath(ctx, edge, na, nb, zoom, panX, panY)
    }
    ctx.stroke()
  }

  // 底网未加点暗青铜轨道线
  strokeBatch(dimEdges, mode === 'ascendancy' ? 'rgba(176, 152, 114, 0.36)' : 'rgba(118, 100, 74, 0.30)', Math.max(0.85, 24 * zoom))

  // 武器套 I（青蓝辉光）与武器套 II（绯红辉光）
  if (ws1Edges.length) {
    strokeBatch(ws1Edges, 'rgba(92, 206, 232, 0.24)', Math.max(4.5, 92 * zoom))
    strokeBatch(ws1Edges, '#6bd7ee', Math.max(1.9, 40 * zoom))
  }
  if (ws2Edges.length) {
    strokeBatch(ws2Edges, 'rgba(236, 120, 102, 0.24)', Math.max(4.5, 92 * zoom))
    strokeBatch(ws2Edges, '#f08370', Math.max(1.9, 40 * zoom))
  }

  // 主已点路线：三层官网金丝辉光（外晕 → 鎏金主体 → 内芯高光）
  if (goldEdges.length) {
    strokeBatch(goldEdges, 'rgba(232, 182, 72, 0.22)', Math.max(5.5, 116 * zoom))
    strokeBatch(goldEdges, '#d9ab4e', Math.max(2.2, 48 * zoom))
    strokeBatch(goldEdges, '#fff1be', Math.max(0.9, 18 * zoom))
  }

  // 本阶段新增路线：翠绿双层辉光
  if (newEdges.length) {
    strokeBatch(newEdges, 'rgba(116, 226, 142, 0.26)', Math.max(6.0, 120 * zoom))
    strokeBatch(newEdges, '#6fe28b', Math.max(2.4, 52 * zoom))
    strokeBatch(newEdges, '#d8ffdf', Math.max(1.0, 18 * zoom))
  }

  // 5. 节点绘制（分层排序，确保高优先级节点与雕花框永远盖在普通节点之上）
  const hasAtlas = Boolean(atlas.meta && atlas.skills && atlas.frame)
  const drawSpritesForUnallocSmall = !isMini && zoom >= 0.042

  const nodePriority = (n: PassiveNode): number => {
    if (n.skill === hoveredSkill) return 90
    if (n.skill === selectedSkill) return 85
    if (n.skill === anointSkill) return 75
    const active = allocated.has(n.skill) || (showWs1 && weaponSet1.has(n.skill)) || (showWs2 && weaponSet2.has(n.skill))
    if (n.kind === 'keystone') return active ? 70 : 35
    if (n.kind === 'asc_notable') return active ? 68 : 34
    if (n.kind === 'notable' || n.kind === 'jewel') return active ? 55 : 22
    if (n.kind === 'class_start' || n.kind === 'asc_start') return 60
    return active ? 40 : 10
  }

  const inViewNodes: PassiveNode[] = []
  for (const n of visibleNodes) {
    const sx = toSX(n.x)
    const sy = toSY(n.y)
    if (sx < -64 || sx > w + 64 || sy < -64 || sy > h + 64) continue
    inViewNodes.push(n)
  }
  inViewNodes.sort((a, b) => nodePriority(a) - nodePriority(b))

  const labelCandidates: Array<{ n: PassiveNode; sx: number; sy: number; r: number }> = []

  for (const n of inViewNodes) {
    // 主树中央职业起点已有 MainCircleActive 华丽石环承载，不画多余圆点（保留可点击命中）
    if (n.kind === 'class_start' && hasAtlas && atlas.mainCircle) continue

    const sx = toSX(n.x)
    const sy = toSY(n.y)
    const isAlloc = allocated.has(n.skill)
    const isNew = newlyAdded.has(n.skill)
    const isWs1 = showWs1 && weaponSet1.has(n.skill)
    const isWs2 = showWs2 && weaponSet2.has(n.skill)
    const isAnoint = anointSkill === n.skill && mode === 'main'
    const isMatch = searchMatches.has(n.skill)
    const isSel = selectedSkill === n.skill
    const isHov = hoveredSkill === n.skill
    const isLit = isAlloc || isWs1 || isWs2 || isAnoint || isMatch || isSel || isHov
    const r = nodeScreenRadius(n.kind, zoom, isMini)

    // 搜索命中 / 选中 / 悬停 / 涂油外圈光晕
    if (isMatch) {
      ctx.beginPath()
      ctx.arc(sx, sy, r + 7, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(255, 224, 122, 0.32)'
      ctx.fill()
      ctx.strokeStyle = '#fff1b3'
      ctx.lineWidth = 2
      ctx.stroke()
    }
    if (isAnoint) {
      const aGlow = ctx.createRadialGradient(sx, sy, r * 0.4, sx, sy, r * 1.9)
      aGlow.addColorStop(0, 'rgba(182, 130, 255, 0.48)')
      aGlow.addColorStop(1, 'rgba(182, 130, 255, 0)')
      ctx.fillStyle = aGlow
      ctx.beginPath()
      ctx.arc(sx, sy, r * 1.9, 0, Math.PI * 2)
      ctx.fill()
    } else if (isLit && (n.kind === 'keystone' || n.kind === 'notable' || n.kind === 'asc_notable')) {
      const gCol = isNew
        ? 'rgba(116, 226, 142, 0.34)'
        : isWs1
          ? 'rgba(105, 212, 236, 0.34)'
          : isWs2
            ? 'rgba(238, 128, 108, 0.34)'
            : 'rgba(246, 200, 96, 0.34)'
      const glow = ctx.createRadialGradient(sx, sy, r * 0.4, sx, sy, r * 1.65)
      glow.addColorStop(0, gCol)
      glow.addColorStop(1, 'rgba(0, 0, 0, 0)')
      ctx.fillStyle = glow
      ctx.beginPath()
      ctx.arc(sx, sy, r * 1.65, 0, Math.PI * 2)
      ctx.fill()
    }

    const useSprite =
      hasAtlas &&
      (n.kind !== 'small' || isLit || drawSpritesForUnallocSmall) &&
      r >= (isMini ? 3.4 : 3.2)

    if (useSprite && atlas.meta && atlas.frame && atlas.skills) {
      const frameKey = pickFrameKey(n.kind, isLit, isAnoint, Boolean(n.isBlighted))
      const frameRect: SpriteRect | undefined = atlas.meta.frames[frameKey]
      const iconRect = lookupSkillRect(atlas.meta, n.icon, n.kind)

      // 1) 绘制圆形裁切的官方节点图标
      if (iconRect && n.kind !== 'jewel' && n.kind !== 'asc_start') {
        const iconSheet = isLit ? atlas.skills : atlas.skillsDisabled || atlas.skills
        const iconRatio = n.kind === 'keystone' ? 0.62 : n.kind === 'asc_notable' ? 0.62 : 0.68
        const ir = r * iconRatio
        ctx.save()
        ctx.beginPath()
        ctx.arc(sx, sy, ir, 0, Math.PI * 2)
        ctx.clip()
        ctx.drawImage(iconSheet, iconRect[0], iconRect[1], iconRect[2], iconRect[3], sx - ir, sy - ir, ir * 2, ir * 2)
        ctx.restore()
      }

      // 2) 叠绘官方金属雕花边框
      if (frameRect) {
        const aspect = frameRect[3] / Math.max(1, frameRect[2])
        const fw = r * 2.08
        const fh = fw * aspect
        ctx.drawImage(atlas.frame, frameRect[0], frameRect[1], frameRect[2], frameRect[3], sx - fw / 2, sy - fh / 2, fw, fh)
      }

      // 3) 阶段新增 / 武器套 I·II 语义细色环，保留官方雕花的同时保持状态一目了然
      if (isNew || isWs1 || isWs2) {
        ctx.beginPath()
        ctx.arc(sx, sy, r * 1.04, 0, Math.PI * 2)
        ctx.strokeStyle = isNew ? '#7be694' : isWs1 ? '#69d4ec' : '#ee826e'
        ctx.lineWidth = isMini ? 1.4 : 2
        ctx.stroke()
      }
    } else {
      // 超远景未点小点快速路径（60fps 零压力）或测试环境矢量回退
      let fill = '#262018'
      let stroke = 'rgba(148, 128, 98, 0.44)'
      let sw = 0.9
      if (isNew) {
        fill = '#21482b'
        stroke = '#7be694'
        sw = 1.6
      } else if (isAnoint) {
        fill = '#382354'
        stroke = '#cca3ff'
        sw = 1.8
      } else if (isAlloc) {
        fill = n.kind === 'keystone' ? '#634614' : n.kind === 'jewel' ? '#1c404e' : '#533d17'
        stroke = '#f5d27b'
        sw = 1.5
      } else if (isWs1) {
        fill = '#183e46'
        stroke = '#69d4ec'
        sw = 1.4
      } else if (isWs2) {
        fill = '#4a211c'
        stroke = '#ee826e'
        sw = 1.4
      }
      ctx.beginPath()
      if (n.kind === 'keystone') {
        ctx.moveTo(sx, sy - r * 1.15)
        ctx.lineTo(sx + r * 1.15, sy)
        ctx.lineTo(sx, sy + r * 1.15)
        ctx.lineTo(sx - r * 1.15, sy)
        ctx.closePath()
      } else if (n.kind === 'jewel') {
        ctx.rect(sx - r * 0.9, sy - r * 0.9, r * 1.8, r * 1.8)
      } else {
        ctx.arc(sx, sy, r, 0, Math.PI * 2)
      }
      ctx.fillStyle = fill
      ctx.fill()
      ctx.strokeStyle = stroke
      ctx.lineWidth = sw
      ctx.stroke()
    }

    // 悬停/选中高亮外环
    if (isSel || isHov) {
      ctx.beginPath()
      ctx.arc(sx, sy, r + (isSel ? 5.5 : 4), 0, Math.PI * 2)
      ctx.strokeStyle = isSel ? '#ffe69f' : 'rgba(255, 232, 168, 0.78)'
      ctx.lineWidth = isSel ? 2.2 : 1.5
      ctx.stroke()
    }

    // 固定升华大点右上角 1→4 阶金色顺序标号
    if (n.kind === 'asc_notable' && ascOrderMap.has(n.skill)) {
      const ord = ascOrderMap.get(n.skill)!
      const br = isMini ? 7.5 : Math.max(8, Math.min(11, r * 0.42))
      const bx = sx + r * 0.78
      const by = sy - r * 0.74
      ctx.beginPath()
      ctx.arc(bx, by, br, 0, Math.PI * 2)
      ctx.fillStyle = '#281d0a'
      ctx.fill()
      ctx.strokeStyle = '#ffd978'
      ctx.lineWidth = 1.5
      ctx.stroke()
      ctx.fillStyle = '#ffeeb5'
      ctx.font = `700 ${Math.round(br * 1.25)}px var(--font-mono), system-ui, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(String(ord), bx, by + 0.5)
    }

    // 决定是否绘制防重叠名称标签
    const wantLabel = !isMini || (options.showAscLabelsInMini && mode === 'ascendancy' && n.kind === 'asc_notable' && isAlloc)
    if (wantLabel) {
      const important =
        n.kind === 'keystone' ||
        n.kind === 'asc_notable' ||
        isAnoint ||
        isSel ||
        isHov ||
        isMatch ||
        ((n.kind === 'notable' || n.kind === 'jewel') && (isAlloc || isWs1 || isWs2 || zoom > 0.095))
      if (important && (mode === 'ascendancy' || zoom > 0.048 || n.kind === 'keystone' || isAnoint || isSel || isHov || isMatch)) {
        labelCandidates.push({ n, sx, sy, r })
      }
    }
  }

  // 6. 防重叠官方风格名称胶囊标签
  if (labelCandidates.length > 0) {
    ctx.font = isMini
      ? '600 10.5px "Noto Serif SC", system-ui, sans-serif'
      : '600 11.5px "Noto Serif SC", system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    const placed: Array<{ x1: number; y1: number; x2: number; y2: number }> = []

    labelCandidates.sort((a, b) => {
      const score = (n: PassiveNode) =>
        (n.skill === hoveredSkill ? 140 : 0) +
        (n.skill === selectedSkill ? 120 : 0) +
        (n.skill === anointSkill ? 85 : 0) +
        (searchMatches.has(n.skill) ? 70 : 0) +
        (n.kind === 'keystone' ? 50 : n.kind === 'asc_notable' ? 45 : n.kind === 'notable' ? 24 : 10) +
        (allocated.has(n.skill) ? 20 : 0)
      return score(b.n) - score(a.n)
    })

    for (const { n, sx, sy, r } of labelCandidates) {
      const rawName = pickNodeName(n, lang)
      if (!rawName) continue
      const text = anointSkill === n.skill && mode === 'main' ? `✦ ${rawName}` : rawName
      const tw = ctx.measureText(text).width + 12
      const th = isMini ? 16 : 18
      const lx = sx - tw / 2
      const ly = sy + r + 5
      const box = { x1: lx, y1: ly, x2: lx + tw, y2: ly + th }
      const force = n.skill === selectedSkill || n.skill === hoveredSkill
      if (!force && placed.some((p) => !(box.x2 < p.x1 || box.x1 > p.x2 || box.y2 < p.y1 || box.y1 > p.y2))) {
        continue
      }
      placed.push(box)
      const isAn = anointSkill === n.skill && mode === 'main'
      ctx.fillStyle =
        n.skill === selectedSkill || n.skill === hoveredSkill
          ? 'rgba(58, 42, 16, 0.95)'
          : isAn
            ? 'rgba(42, 24, 62, 0.92)'
            : 'rgba(16, 13, 9, 0.88)'
      ctx.strokeStyle = isAn
        ? 'rgba(196, 152, 255, 0.72)'
        : allocated.has(n.skill)
          ? 'rgba(222, 184, 102, 0.62)'
          : 'rgba(130, 114, 90, 0.36)'
      ctx.lineWidth = 0.9
      ctx.beginPath()
      ctx.roundRect(lx, ly, tw, th, 3)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = isAn
        ? '#e8ccff'
        : newlyAdded.has(n.skill)
          ? '#9cf2ae'
          : allocated.has(n.skill)
            ? '#ffe8a8'
            : '#cfc3aa'
      ctx.fillText(text, sx, ly + (isMini ? 2 : 2.5))
    }
  }

  ctx.restore()
}

/** 用官方 skills.webp 雪碧图直接渲染 18–26px 真实节点图标（供基石/大点/涂油胶囊与悬浮窗复用） */
function PassiveSpriteThumb({
  atlas,
  node,
  size = 18
}: {
  atlas: PassiveAtlasBundle
  node: PassiveNode
  size?: number
}): JSX.Element | null {
  const rect = lookupSkillRect(atlas.meta, node.icon, node.kind)
  const src = fxAssetSrc('passive-tree/skills.webp')
  if (!rect || !atlas.meta || !src) return null
  const [rx, ry, rw] = rect
  const [sw, sh] = atlas.meta.skillsSize
  const scale = size / Math.max(1, rw)
  return (
    <span
      className="bd-pt-sprite-thumb"
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        backgroundImage: `url("${src}")`,
        backgroundSize: `${sw * scale}px ${sh * scale}px`,
        backgroundPosition: `${-rx * scale}px ${-ry * scale}px`
      }}
    />
  )
}

export interface PassiveTreeBlueprintCardProps {
  tree: PassiveTreeData
  stage: BuildStage
  stages: BuildStage[]
  classCode?: string | null
  ascendancyLabel: string
  lang: DisplayLang
  onSelectStage?: (key: BuildStageKey) => void
}

/** 第 1 层：嵌入 Build 详情页（技能 → 装备 → 天赋）的官网级双画布天赋卡 */
export function PassiveTreeBlueprintCard({
  tree,
  stage,
  stages,
  classCode = null,
  ascendancyLabel,
  lang,
  onSelectStage
}: PassiveTreeBlueprintCardProps): JSX.Element {
  const tr = useT()
  const miniMainRef = useRef<HTMLCanvasElement | null>(null)
  const miniAscRef = useRef<HTMLCanvasElement | null>(null)
  const [modalOpen, setModalOpen] = useState(() => {
    const p = new URLSearchParams(window.location.search).get('bmodal')
    return p === 'main' || p === 'ascendancy'
  })
  const [modalInitialMode, setModalInitialMode] = useState<'main' | 'ascendancy'>(() =>
    new URLSearchParams(window.location.search).get('bmodal') === 'ascendancy' ? 'ascendancy' : 'main'
  )
  const [modalInitialSkill, setModalInitialSkill] = useState<number | null>(null)
  const [inspectedSkill, setInspectedSkill] = useState<number | null>(null)

  const meta = stage.passiveMeta
  const ascendancyId = meta?.ascendancyId ?? null
  const { atlas, tick } = usePassiveAtlas(ascendancyId)
  const hasTree = Object.keys(tree.nodes).length > 0 && stage.passiveNodes.length > 0

  const prevStage = useMemo(() => {
    const idx = stages.findIndex((s) => s.stageKey === stage.stageKey)
    return idx > 0 ? stages[idx - 1] : null
  }, [stages, stage.stageKey])

  const allocatedSet = useMemo(() => new Set(stage.passiveNodes), [stage.passiveNodes])
  const ascAllocatedSet = useMemo(() => new Set(stage.ascendancyNodes), [stage.ascendancyNodes])
  const prevSet = useMemo(() => new Set(prevStage?.passiveNodes ?? []), [prevStage])
  const newlyAddedSet = useMemo(() => {
    if (!prevStage) return new Set<number>()
    return new Set(stage.passiveNodes.filter((id) => !prevSet.has(id)))
  }, [stage.passiveNodes, prevSet, prevStage])

  const ws1Set = useMemo(() => new Set(meta?.weaponSet1 ?? []), [meta])
  const ws2Set = useMemo(() => new Set(meta?.weaponSet2 ?? []), [meta])

  const anointNode = meta?.anointSkill != null ? tree.nodes[meta.anointSkill] ?? null : null
  const keystoneNodes = useMemo(
    () =>
      stage.passiveNodes
        .map((id) => tree.nodes[id])
        .filter((n): n is PassiveNode => Boolean(n && n.kind === 'keystone')),
    [stage.passiveNodes, tree.nodes]
  )
  const coreNotableNodes = useMemo(() => {
    const ids = meta?.coreNotables?.length
      ? meta.coreNotables
      : stage.passiveNodes.filter((id) => tree.nodes[id]?.kind === 'notable')
    return ids.map((id) => tree.nodes[id]).filter((n): n is PassiveNode => Boolean(n))
  }, [meta, stage.passiveNodes, tree.nodes])

  const ascNotableNodes = useMemo(() => {
    const fromIds = stage.ascendancyNodes
      .map((id) => tree.nodes[id])
      .filter((n): n is PassiveNode => Boolean(n && n.kind === 'asc_notable'))
    if (fromIds.length > 0) {
      const orderIdx = new Map(stage.ascendancyOrder.map((name, i) => [name.toLowerCase(), i]))
      const matched = orderIdx.size > 0 ? fromIds.filter((n) => orderIdx.has(n.name.en.toLowerCase())) : fromIds
      const list = matched.length > 0 ? matched : fromIds
      return [...list].sort(
        (a, b) => (orderIdx.get(a.name.en.toLowerCase()) ?? 99) - (orderIdx.get(b.name.en.toLowerCase()) ?? 99)
      )
    }
    return []
  }, [stage.ascendancyNodes, stage.ascendancyOrder, tree.nodes])

  const ascOrderMap = useMemo(() => {
    const orderIdx = new Map(stage.ascendancyOrder.map((name, i) => [name.toLowerCase(), i]))
    const m = new Map<number, number>()
    for (const id of stage.ascendancyNodes) {
      const n = tree.nodes[id]
      if (!n || n.kind !== 'asc_notable') continue
      const ord = orderIdx.get(n.name.en.toLowerCase())
      if (ord !== undefined) m.set(n.skill, ord + 1)
    }
    return m
  }, [stage.ascendancyNodes, stage.ascendancyOrder, tree.nodes])

  const ws1Notables = useMemo(
    () => (meta?.weaponSet1 ?? []).map((id) => tree.nodes[id]).filter((n): n is PassiveNode => Boolean(n && n.kind === 'notable')),
    [meta, tree.nodes]
  )
  const ws2Notables = useMemo(
    () => (meta?.weaponSet2 ?? []).map((id) => tree.nodes[id]).filter((n): n is PassiveNode => Boolean(n && n.kind === 'notable')),
    [meta, tree.nodes]
  )

  // 绘制左栏：完整官网星盘主树预览（带中央固定升华油画圆盘 + 真实弧形亮金路径）
  useEffect(() => {
    const canvas = miniMainRef.current
    if (!canvas || !hasTree) return
    const draw = () => {
      const spec: TreeRenderSpec = {
        tree,
        atlas,
        allocated: allocatedSet,
        newlyAdded: newlyAddedSet,
        weaponSet1: ws1Set,
        weaponSet2: ws2Set,
        showWs1: true,
        showWs2: true,
        anointSkill: meta?.anointSkill ?? null,
        ascOrderMap,
        classCode,
        ascendancyId,
        ascendancyLabel,
        mode: 'main',
        focusOnly: false,
        searchMatches: new Set(),
        selectedSkill: inspectedSkill,
        hoveredSkill: null,
        medallionHovered: false,
        lang
      }
      const { visibleNodes } = buildVisibility(spec)
      const allocNodes = visibleNodes.filter((n) => allocatedSet.has(n.skill) || ws1Set.has(n.skill) || ws2Set.has(n.skill))
      const bounds = computeBounds(allocNodes, visibleNodes, { includeOrigin: true, padRatio: 0.12, minPad: 520 })
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      if (w <= 0 || h <= 0) return
      const zoom = Math.min(w / Math.max(1, bounds.maxX - bounds.minX), h / Math.max(1, bounds.maxY - bounds.minY)) * 0.96
      const cx = (bounds.minX + bounds.maxX) / 2
      const cy = (bounds.minY + bounds.maxY) / 2
      renderOfficialTreeCanvas(canvas, spec, { panX: w / 2 - cx * zoom, panY: h / 2 - cy * zoom, zoom }, { isMini: true })
    }
    draw()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(draw)
    ro.observe(canvas)
    return () => ro.disconnect()
  }, [tree, atlas, tick, hasTree, allocatedSet, newlyAddedSet, ws1Set, ws2Set, meta, ascOrderMap, classCode, ascendancyId, ascendancyLabel, inspectedSkill, lang])

  // 绘制右栏：当前固定升华官方油画圆盘 + 1→4 阶标号
  useEffect(() => {
    const canvas = miniAscRef.current
    if (!canvas || !hasTree || !ascendancyId) return
    const draw = () => {
      const spec: TreeRenderSpec = {
        tree,
        atlas,
        allocated: ascAllocatedSet,
        newlyAdded: new Set(),
        weaponSet1: new Set(),
        weaponSet2: new Set(),
        showWs1: false,
        showWs2: false,
        anointSkill: null,
        ascOrderMap,
        classCode,
        ascendancyId,
        ascendancyLabel,
        mode: 'ascendancy',
        focusOnly: false,
        searchMatches: new Set(),
        selectedSkill: inspectedSkill,
        hoveredSkill: null,
        medallionHovered: false,
        lang
      }
      const { visibleNodes } = buildVisibility(spec)
      const wheel = computeAscWheelCircle(visibleNodes)
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      if (w <= 0 || h <= 0 || !wheel) return
      const zoom = Math.min(w / (wheel.radius * 2.38), h / (wheel.radius * 2.38))
      renderOfficialTreeCanvas(
        canvas,
        spec,
        { panX: w / 2 - wheel.cx * zoom, panY: h / 2 - wheel.cy * zoom, zoom },
        { isMini: true, showAscLabelsInMini: true }
      )
    }
    draw()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(draw)
    ro.observe(canvas)
    return () => ro.disconnect()
  }, [tree, atlas, tick, hasTree, ascAllocatedSet, ascOrderMap, classCode, ascendancyId, ascendancyLabel, inspectedSkill, lang])

  const inspectedNode = inspectedSkill != null ? tree.nodes[inspectedSkill] ?? null : null
  const mainPts = Math.max(0, stage.passiveNodes.length - 1)
  const ascPts = Math.max(0, stage.ascendancyNodes.length - 1)

  const openModal = (mode: 'main' | 'ascendancy' = 'main', focusSkill: number | null = null) => {
    setModalInitialMode(mode)
    setModalInitialSkill(focusSkill)
    setModalOpen(true)
  }

  return (
    <div className="bd-section bd-passive-card">
      <div className="bd-section-head-row">
        <div className="bd-passive-head-left">
          <h3 className="bd-section-title">{tr('builds.passive.title')}</h3>
          {hasTree && (
            <span className="bd-passive-pts">
              {t('builds.passive.points', lang, { n: mainPts })} · {t('builds.passive.ascPoints', lang, { n: ascPts })}
            </span>
          )}
        </div>
        {hasTree && (
          <div className="bd-passive-head-actions">
            {ascendancyId && (
              <button type="button" className="btn" onClick={() => openModal('ascendancy')}>
                {tr('builds.passive.ascTree')}
              </button>
            )}
            <button type="button" className="btn btn-primary" onClick={() => openModal('main')}>
              {tr('builds.passive.openFull')} ↗
            </button>
          </div>
        )}
      </div>

      {/* 官网级双画布预览：左为主树星盘（中央植入固定升华油画），右为固定升华圆盘 */}
      {hasTree && (
        <div className={`bd-passive-canvas-grid${ascendancyId ? '' : ' is-single'}`}>
          <button
            type="button"
            className="bd-passive-mini-wrap bd-passive-mini-wrap--main"
            onClick={() => openModal('main')}
            aria-label={tr('builds.passive.openFull')}
          >
            <canvas ref={miniMainRef} className="bd-passive-mini-canvas" />
            <div className="bd-passive-mini-legend">
              <span className="bd-legend-item"><i className="bd-dot bd-dot--gold" />{t('builds.passive.points', lang, { n: mainPts })}</span>
              {newlyAddedSet.size > 0 && (
                <span className="bd-legend-item"><i className="bd-dot bd-dot--new" />+{newlyAddedSet.size} {tr('builds.passive.newInStage')}</span>
              )}
              {ws1Set.size > 0 && (
                <span className="bd-legend-item"><i className="bd-dot bd-dot--ws1" />{tr('builds.passive.ws1')}</span>
              )}
              {ws2Set.size > 0 && (
                <span className="bd-legend-item"><i className="bd-dot bd-dot--ws2" />{tr('builds.passive.ws2')}</span>
              )}
              {anointNode && (
                <span className="bd-legend-item"><i className="bd-dot bd-dot--anoint" />{pickNodeName(anointNode, lang)}</span>
              )}
            </div>
            <span className="bd-passive-mini-cta">{tr('builds.passive.openFull')} ↗</span>
          </button>

          {ascendancyId && (
            <button
              type="button"
              className="bd-passive-mini-wrap bd-passive-mini-wrap--asc"
              onClick={() => openModal('ascendancy')}
              aria-label={tr('builds.passive.ascTree')}
            >
              <canvas ref={miniAscRef} className="bd-passive-mini-canvas" />
              <div className="bd-passive-mini-legend">
                <span className="bd-legend-item">
                  <i className="bd-dot bd-dot--gold" />
                  {ascendancyLabel} · {t('builds.passive.ascPoints', lang, { n: ascPts })}
                </span>
              </div>
              <span className="bd-passive-mini-cta">{tr('builds.passive.ascTree')} ↗</span>
            </button>
          )}
        </div>
      )}

      {/* 升华 1→4 阶顺序 + 推荐项链涂油 */}
      <div className="bd-passive-summary-row">
        <div className="bd-passive-subblock">
          <div className="bd-passive-sublabel">{ascendancyLabel} · {tr('builds.section.ascendancy')}</div>
          <ol className="bd-asc-pills">
            {ascNotableNodes.length > 0
              ? ascNotableNodes.map((n, i) => (
                  <li key={n.skill}>
                    <button
                      type="button"
                      className={`bd-node-chip bd-node-chip--asc${inspectedSkill === n.skill ? ' is-active' : ''}`}
                      onClick={() => setInspectedSkill(inspectedSkill === n.skill ? null : n.skill)}
                    >
                      <span className="bd-asc-num">{i + 1}</span>
                      <PassiveSpriteThumb atlas={atlas} node={n} size={18} />
                      <span>{pickNodeName(n, lang)}</span>
                    </button>
                  </li>
                ))
              : stage.ascendancyOrder.map((name, i) => (
                  <li key={i} className="bd-node-chip">
                    <span className="bd-asc-num">{i + 1}</span>
                    <span>{name}</span>
                  </li>
                ))}
          </ol>
        </div>

        {anointNode && (
          <div className="bd-passive-subblock bd-anoint-box">
            <div className="bd-passive-sublabel">{tr('builds.passive.anoint')}</div>
            <button
              type="button"
              className={`bd-anoint-head${inspectedSkill === anointNode.skill ? ' is-active' : ''}`}
              onClick={() => setInspectedSkill(inspectedSkill === anointNode.skill ? null : anointNode.skill)}
            >
              <span className="bd-anoint-title-group">
                <PassiveSpriteThumb atlas={atlas} node={anointNode} size={22} />
                <span className="bd-anoint-name">{pickNodeName(anointNode, lang)}</span>
              </span>
              {anointNode.recipe && (
                <span className="bd-anoint-emotions">
                  {anointNode.recipe.map((code, idx) => (
                    <span key={idx} className="bd-emotion-chip">{formatAnointEmotion(code, lang)}</span>
                  ))}
                </span>
              )}
            </button>
            {pickNodeStats(anointNode, lang).length > 0 && (
              <div className="bd-anoint-stat">{pickNodeStats(anointNode, lang)[0]}</div>
            )}
          </div>
        )}
      </div>

      {/* 关键基石 + 核心大点（带真实官方小图标）+ 武器套装 + 珠宝建议 */}
      <div className="bd-passive-tags-grid">
        {keystoneNodes.length > 0 && (
          <div className="bd-passive-subblock">
            <div className="bd-passive-sublabel">{tr('builds.passive.keystones')}</div>
            <div className="bd-passive-chip-row">
              {keystoneNodes.map((n) => (
                <button
                  key={n.skill}
                  type="button"
                  className={`bd-node-chip bd-node-chip--ks${inspectedSkill === n.skill ? ' is-active' : ''}`}
                  onClick={() => setInspectedSkill(inspectedSkill === n.skill ? null : n.skill)}
                >
                  <PassiveSpriteThumb atlas={atlas} node={n} size={18} />
                  <span>{pickNodeName(n, lang)}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {coreNotableNodes.length > 0 && (
          <div className="bd-passive-subblock">
            <div className="bd-passive-sublabel">{tr('builds.passive.coreNotables')}</div>
            <div className="bd-passive-chip-row">
              {coreNotableNodes.map((n) => (
                <button
                  key={n.skill}
                  type="button"
                  className={`bd-node-chip${inspectedSkill === n.skill ? ' is-active' : ''}`}
                  onClick={() => setInspectedSkill(inspectedSkill === n.skill ? null : n.skill)}
                >
                  <PassiveSpriteThumb atlas={atlas} node={n} size={16} />
                  <span>{pickNodeName(n, lang)}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {(ws1Notables.length > 0 || ws2Notables.length > 0) && (
          <div className="bd-passive-subblock">
            <div className="bd-passive-sublabel">{tr('builds.passive.weaponSets')}</div>
            <div className="bd-passive-chip-row">
              {ws1Notables.map((n) => (
                <button
                  key={`ws1-${n.skill}`}
                  type="button"
                  className="bd-node-chip bd-node-chip--ws1"
                  onClick={() => setInspectedSkill(inspectedSkill === n.skill ? null : n.skill)}
                >
                  <PassiveSpriteThumb atlas={atlas} node={n} size={16} />
                  <span>{tr('builds.passive.ws1')} · {pickNodeName(n, lang)}</span>
                </button>
              ))}
              {ws2Notables.map((n) => (
                <button
                  key={`ws2-${n.skill}`}
                  type="button"
                  className="bd-node-chip bd-node-chip--ws2"
                  onClick={() => setInspectedSkill(inspectedSkill === n.skill ? null : n.skill)}
                >
                  <PassiveSpriteThumb atlas={atlas} node={n} size={16} />
                  <span>{tr('builds.passive.ws2')} · {pickNodeName(n, lang)}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {meta?.jewelNotes && meta.jewelNotes.length > 0 && (
          <div className="bd-passive-subblock">
            <div className="bd-passive-sublabel">{tr('builds.passive.jewels')}</div>
            <ul className="bd-jewel-list">
              {meta.jewelNotes.map((jn, idx) => (
                <li key={idx}>{lang === 'cn' ? jn.cn : lang === 'tw' ? jn.tw : jn.en}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* 点击任一节点在速览卡内直接展开官方风格词条栏 */}
      {inspectedNode && (
        <div className="bd-node-inspect-bar">
          <div className="bd-node-inspect-head">
            <PassiveSpriteThumb atlas={atlas} node={inspectedNode} size={22} />
            <span className="bd-node-inspect-kind">{nodeKindLabel(inspectedNode.kind, lang)}</span>
            <strong>{pickNodeName(inspectedNode, lang)}</strong>
            <span className="bd-node-inspect-en">{inspectedNode.name.en}</span>
            <div className="bd-node-inspect-actions">
              <button
                type="button"
                className="btn"
                onClick={() => openModal(inspectedNode.ascendancyId ? 'ascendancy' : 'main', inspectedNode.skill)}
              >
                {tr('builds.passive.openFull')} ↗
              </button>
              <button type="button" className="btn" onClick={() => setInspectedSkill(null)}>
                ✕
              </button>
            </div>
          </div>
          <ul className="bd-node-inspect-stats">
            {pickNodeStats(inspectedNode, lang).map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
          {inspectedNode.recipe && (
            <div className="bd-node-inspect-recipe">
              <span>{tr('builds.passive.anoint')}:</span>
              {inspectedNode.recipe.map((code, i) => (
                <span key={i} className="bd-emotion-chip">{formatAnointEmotion(code, lang)}</span>
              ))}
            </div>
          )}
        </div>
      )}

      {modalOpen && hasTree && (
        <PassiveTreeModal
          tree={tree}
          stages={stages}
          activeStage={stage}
          classCode={classCode}
          ascendancyLabel={ascendancyLabel}
          initialMode={modalInitialMode}
          initialSkill={modalInitialSkill}
          lang={lang}
          onSelectStage={onSelectStage}
          onClose={() => setModalOpen(false)}
        />
      )}
    </div>
  )
}

interface PassiveTreeModalProps {
  tree: PassiveTreeData
  stages: BuildStage[]
  activeStage: BuildStage
  classCode?: string | null
  ascendancyLabel: string
  initialMode: 'main' | 'ascendancy'
  initialSkill: number | null
  lang: DisplayLang
  onSelectStage?: (key: BuildStageKey) => void
  onClose: () => void
}

/** 第 2 层：全屏官网级交互式天赋星图（完整暗态星图 + 固定升华圆盘联动 + 悬停官方风 Tooltip） */
export function PassiveTreeModal({
  tree,
  stages,
  activeStage,
  classCode = null,
  ascendancyLabel,
  initialMode,
  initialSkill,
  lang,
  onSelectStage,
  onClose
}: PassiveTreeModalProps): JSX.Element {
  const tr = useT()
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [stageKey, setStageKey] = useState<BuildStageKey>(activeStage.stageKey)
  const [mode, setMode] = useState<'main' | 'ascendancy'>(initialMode)
  // 默认完整官网星图（不再默认黑底空树），仍保留「仅看已点」聚焦切换
  const [focusOnly, setFocusOnly] = useState(false)
  const [showWs1, setShowWs1] = useState(true)
  const [showWs2, setShowWs2] = useState(true)
  const [search, setSearch] = useState('')
  const [selectedSkill, setSelectedSkill] = useState<number | null>(initialSkill)
  const [hovered, setHovered] = useState<{ skill: number; sx: number; sy: number } | null>(null)
  const [medallionHovered, setMedallionHovered] = useState(false)
  const [showSummary, setShowSummary] = useState(false)
  const [camera, setCamera] = useState({ panX: 0, panY: 0, zoom: 0.055 })

  const dragRef = useRef<{ active: boolean; moved: boolean; startX: number; startY: number; panX: number; panY: number }>({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    panX: 0,
    panY: 0
  })

  const stage = useMemo(
    () => stages.find((s) => s.stageKey === stageKey) ?? activeStage,
    [stages, stageKey, activeStage]
  )
  const prevStage = useMemo(() => {
    const idx = stages.findIndex((s) => s.stageKey === stage.stageKey)
    return idx > 0 ? stages[idx - 1] : null
  }, [stages, stage.stageKey])

  const ascendancyId = stage.passiveMeta?.ascendancyId ?? null
  const { atlas, tick } = usePassiveAtlas(ascendancyId)

  const allocatedSet = useMemo(
    () => new Set(mode === 'ascendancy' ? stage.ascendancyNodes : stage.passiveNodes),
    [mode, stage]
  )
  const newlyAddedSet = useMemo(() => {
    if (!prevStage) return new Set<number>()
    const prev = new Set(mode === 'ascendancy' ? prevStage.ascendancyNodes : prevStage.passiveNodes)
    const cur = mode === 'ascendancy' ? stage.ascendancyNodes : stage.passiveNodes
    return new Set(cur.filter((id) => !prev.has(id)))
  }, [mode, stage, prevStage])

  const ws1Set = useMemo(() => new Set(mode === 'main' ? stage.passiveMeta?.weaponSet1 ?? [] : []), [mode, stage])
  const ws2Set = useMemo(() => new Set(mode === 'main' ? stage.passiveMeta?.weaponSet2 ?? [] : []), [mode, stage])

  const ascOrderMap = useMemo(() => {
    const orderIdx = new Map(stage.ascendancyOrder.map((name, i) => [name.toLowerCase(), i]))
    const m = new Map<number, number>()
    for (const id of stage.ascendancyNodes) {
      const n = tree.nodes[id]
      if (!n || n.kind !== 'asc_notable') continue
      const ord = orderIdx.get(n.name.en.toLowerCase())
      if (ord !== undefined) m.set(n.skill, ord + 1)
    }
    return m
  }, [stage.ascendancyNodes, stage.ascendancyOrder, tree.nodes])

  const searchMatches = useMemo(() => {
    const q = normalizeForMatch(search.trim())
    if (!q) return new Set<number>()
    const out = new Set<number>()
    for (const n of Object.values(tree.nodes)) {
      if (n.kind === 'mastery') continue
      if (mode === 'ascendancy' && !matchesAscendancy(n, ascendancyId)) continue
      if (mode === 'main' && n.ascendancyId) continue
      if (n.searchKey.includes(q)) out.add(n.skill)
    }
    return out
  }, [search, tree.nodes, mode, ascendancyId])

  const spec: TreeRenderSpec = useMemo(
    () => ({
      tree,
      atlas,
      allocated: allocatedSet,
      newlyAdded: newlyAddedSet,
      weaponSet1: ws1Set,
      weaponSet2: ws2Set,
      showWs1,
      showWs2,
      anointSkill: stage.passiveMeta?.anointSkill ?? null,
      ascOrderMap,
      classCode,
      ascendancyId,
      ascendancyLabel,
      mode,
      focusOnly,
      searchMatches,
      selectedSkill,
      hoveredSkill: hovered?.skill ?? null,
      medallionHovered,
      lang
    }),
    [
      tree,
      atlas,
      allocatedSet,
      newlyAddedSet,
      ws1Set,
      ws2Set,
      showWs1,
      showWs2,
      stage,
      ascOrderMap,
      classCode,
      ascendancyId,
      ascendancyLabel,
      mode,
      focusOnly,
      searchMatches,
      selectedSkill,
      hovered,
      medallionHovered,
      lang
    ]
  )

  const fitCamera = useCallback(
    (focusTarget?: PassiveNode | null) => {
      const canvas = canvasRef.current
      if (!canvas) return
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      if (w <= 0 || h <= 0) return
      if (focusTarget) {
        const z = mode === 'ascendancy' ? 0.2 : 0.16
        setCamera({ panX: w / 2 - focusTarget.x * z, panY: h / 2 - focusTarget.y * z, zoom: z })
        return
      }
      const { visibleNodes } = buildVisibility(spec)
      if (mode === 'ascendancy') {
        const wheel = computeAscWheelCircle(visibleNodes)
        if (wheel) {
          const z = Math.max(0.03, Math.min(0.28, Math.min(w, h) / (wheel.radius * 2.55)))
          setCamera({ panX: w / 2 - wheel.cx * z, panY: h / 2 - wheel.cy * z, zoom: z })
          return
        }
      }
      const activeNodes = visibleNodes.filter(
        (n) => allocatedSet.has(n.skill) || (showWs1 && ws1Set.has(n.skill)) || (showWs2 && ws2Set.has(n.skill))
      )
      const bounds = computeBounds(activeNodes, visibleNodes, { includeOrigin: true, padRatio: 0.15, minPad: 560 })
      const z = Math.max(
        0.02,
        Math.min(0.22, Math.min(w / Math.max(1, bounds.maxX - bounds.minX), h / Math.max(1, bounds.maxY - bounds.minY)) * 0.9)
      )
      const cx = (bounds.minX + bounds.maxX) / 2
      const cy = (bounds.minY + bounds.maxY) / 2
      setCamera({ panX: w / 2 - cx * z, panY: h / 2 - cy * z, zoom: z })
    },
    [spec, allocatedSet, ws1Set, ws2Set, showWs1, showWs2, mode]
  )

  // 初始打开与切换主树/升华模式时自动精准框选
  useEffect(() => {
    const target = initialSkill != null && mode === initialMode ? tree.nodes[initialSkill] ?? null : null
    const id = window.requestAnimationFrame(() => fitCamera(target))
    return () => window.cancelAnimationFrame(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode])

  // 搜索命中时自动聚焦到第一个匹配节点
  useEffect(() => {
    if (searchMatches.size > 0) {
      const firstId = searchMatches.values().next().value as number
      const node = tree.nodes[firstId]
      if (node) fitCamera(node)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search])

  // Esc 关闭弹层
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // 渲染 Canvas（响应缩放、拖拽、悬停、图集就绪）
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const draw = () => renderOfficialTreeCanvas(canvas, spec, camera)
    draw()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(draw)
    ro.observe(canvas)
    return () => ro.disconnect()
  }, [spec, camera, tick])

  const hitTestNode = useCallback(
    (localX: number, localY: number): PassiveNode | null => {
      const wx = (localX - camera.panX) / camera.zoom
      const wy = (localY - camera.panY) / camera.zoom
      const { visibleNodes } = buildVisibility(spec)
      let best: PassiveNode | null = null
      let bestDist = Infinity
      for (const n of visibleNodes) {
        if (n.kind === 'class_start') continue
        const hitR = Math.max(nodeWorldRadius(n.kind) * 1.18, 22 / camera.zoom)
        const d = Math.hypot(n.x - wx, n.y - wy)
        if (d <= hitR && d < bestDist) {
          bestDist = d
          best = n
        }
      }
      return best
    },
    [camera, spec]
  )

  const isInsideCenterMedallion = useCallback(
    (localX: number, localY: number): boolean => {
      if (mode !== 'main' || !ascendancyId) return false
      const wx = (localX - camera.panX) / camera.zoom
      const wy = (localY - camera.panY) / camera.zoom
      return Math.hypot(wx, wy) <= MAIN_MEDALLION_WORLD_RADIUS
    },
    [mode, ascendancyId, camera]
  )

  const handleWheel = (ev: WheelEvent<HTMLCanvasElement>): void => {
    ev.preventDefault()
    const rect = ev.currentTarget.getBoundingClientRect()
    const mx = ev.clientX - rect.left
    const my = ev.clientY - rect.top
    const factor = ev.deltaY < 0 ? 1.18 : 1 / 1.18
    setCamera((c) => {
      const nextZoom = Math.max(0.016, Math.min(0.42, c.zoom * factor))
      const wx = (mx - c.panX) / c.zoom
      const wy = (my - c.panY) / c.zoom
      return { zoom: nextZoom, panX: mx - wx * nextZoom, panY: my - wy * nextZoom }
    })
  }

  const zoomBy = (factor: number): void => {
    const canvas = canvasRef.current
    if (!canvas) return
    const cx = canvas.clientWidth / 2
    const cy = canvas.clientHeight / 2
    setCamera((c) => {
      const nextZoom = Math.max(0.016, Math.min(0.42, c.zoom * factor))
      const wx = (cx - c.panX) / c.zoom
      const wy = (cy - c.panY) / c.zoom
      return { zoom: nextZoom, panX: cx - wx * nextZoom, panY: cy - wy * nextZoom }
    })
  }

  const handlePointerDown = (ev: PointerEvent<HTMLCanvasElement>): void => {
    ev.currentTarget.setPointerCapture(ev.pointerId)
    dragRef.current = {
      active: true,
      moved: false,
      startX: ev.clientX,
      startY: ev.clientY,
      panX: camera.panX,
      panY: camera.panY
    }
  }

  const handlePointerMove = (ev: PointerEvent<HTMLCanvasElement>): void => {
    const rect = ev.currentTarget.getBoundingClientRect()
    const lx = ev.clientX - rect.left
    const ly = ev.clientY - rect.top
    if (dragRef.current.active) {
      const dx = ev.clientX - dragRef.current.startX
      const dy = ev.clientY - dragRef.current.startY
      if (Math.hypot(dx, dy) > 4) {
        dragRef.current.moved = true
        setHovered(null)
      }
      setCamera((c) => ({ ...c, panX: dragRef.current.panX + dx, panY: dragRef.current.panY + dy }))
      return
    }
    const hit = hitTestNode(lx, ly)
    if (hit) {
      setHovered({ skill: hit.skill, sx: lx, sy: ly })
      setMedallionHovered(false)
    } else {
      setHovered(null)
      setMedallionHovered(isInsideCenterMedallion(lx, ly))
    }
  }

  const handlePointerUp = (ev: PointerEvent<HTMLCanvasElement>): void => {
    const wasMoved = dragRef.current.moved
    dragRef.current.active = false
    if (wasMoved) return
    const rect = ev.currentTarget.getBoundingClientRect()
    const lx = ev.clientX - rect.left
    const ly = ev.clientY - rect.top
    const hit = hitTestNode(lx, ly)
    if (hit) {
      setSelectedSkill(hit.skill)
      return
    }
    if (isInsideCenterMedallion(lx, ly)) {
      setSelectedSkill(null)
      setHovered(null)
      setMode('ascendancy')
      return
    }
    setSelectedSkill(null)
  }

  const selectedNode = selectedSkill != null ? tree.nodes[selectedSkill] ?? null : null
  const hoveredNode = hovered != null ? tree.nodes[hovered.skill] ?? null : null

  const summaryLines = useMemo(
    () => summarizePassiveStats(tree, [...stage.passiveNodes, ...stage.ascendancyNodes], lang),
    [tree, stage.passiveNodes, stage.ascendancyNodes, lang]
  )

  const mainPts = Math.max(0, stage.passiveNodes.length - 1)
  const ascPts = Math.max(0, stage.ascendancyNodes.length - 1)
  const hasWs = ws1Set.size > 0 || ws2Set.size > 0

  // 悬浮窗防边缘裁切定位
  const tooltipStyle = useMemo(() => {
    if (!hovered || !canvasRef.current) return undefined
    const cw = canvasRef.current.clientWidth
    const ch = canvasRef.current.clientHeight
    const tipW = 300
    const left = hovered.sx + 20 + tipW > cw ? Math.max(12, hovered.sx - tipW - 18) : hovered.sx + 20
    const top = Math.max(12, Math.min(ch - 180, hovered.sy - 20))
    return { left, top }
  }, [hovered])

  return (
    <div
      className="bd-tree-modal-mask"
      role="dialog"
      aria-modal="true"
      aria-label={tr('builds.passive.openFull')}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="bd-tree-modal">
        {/* 顶部精简官网风 HUD（已固定升华，零冗余职业/升华下拉框） */}
        <header className="bd-tree-modal-bar">
          <div className="bd-tree-bar-group">
            {ascendancyId && (
              <img
                className="bd-tree-bar-medallion"
                src={fxAssetSrc(`passive-tree/asc-${ascendancyId}.webp`)}
                alt=""
                width={28}
                height={28}
              />
            )}
            <div className="bd-tree-bar-id">
              <strong className="bd-tree-modal-title">{ascendancyLabel}</strong>
              <span className="bd-tree-bar-pts">
                {t('builds.passive.points', lang, { n: mainPts })} · {t('builds.passive.ascPoints', lang, { n: ascPts })}
              </span>
            </div>

            {stages.length > 1 && (
              <div className="seg" role="tablist" aria-label="stage switch">
                {stages.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    role="tab"
                    aria-selected={stage.stageKey === st.stageKey}
                    className={`seg-btn${stage.stageKey === st.stageKey ? ' active' : ''}`}
                    onClick={() => {
                      setStageKey(st.stageKey)
                      onSelectStage?.(st.stageKey)
                    }}
                  >
                    {tr(`builds.stage.${st.stageKey}`)}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="bd-tree-bar-group">
            <div className="seg" role="group" aria-label="tree mode">
              <button
                type="button"
                className={`seg-btn${mode === 'main' ? ' active' : ''}`}
                onClick={() => setMode('main')}
              >
                {tr('builds.passive.mainTree')}
              </button>
              {ascendancyId && (
                <button
                  type="button"
                  className={`seg-btn${mode === 'ascendancy' ? ' active' : ''}`}
                  onClick={() => setMode('ascendancy')}
                >
                  {tr('builds.passive.ascTree')}
                </button>
              )}
            </div>

            {mode === 'main' && (
              <button
                type="button"
                className={`btn${focusOnly ? ' btn-primary' : ''}`}
                onClick={() => setFocusOnly((v) => !v)}
              >
                {focusOnly ? tr('builds.passive.focusMode') : tr('builds.passive.fullTree')}
              </button>
            )}

            {mode === 'main' && hasWs && (
              <div className="bd-ws-toggles">
                {ws1Set.size > 0 && (
                  <button
                    type="button"
                    className={`chip bd-ws-chip bd-ws-chip--1${showWs1 ? ' active' : ''}`}
                    onClick={() => setShowWs1((v) => !v)}
                  >
                    {tr('builds.passive.ws1')}
                  </button>
                )}
                {ws2Set.size > 0 && (
                  <button
                    type="button"
                    className={`chip bd-ws-chip bd-ws-chip--2${showWs2 ? ' active' : ''}`}
                    onClick={() => setShowWs2((v) => !v)}
                  >
                    {tr('builds.passive.ws2')}
                  </button>
                )}
              </div>
            )}

            <button type="button" className="btn" onClick={() => fitCamera(null)}>
              {tr('builds.passive.resetView')}
            </button>
            <button
              type="button"
              className={`btn${showSummary ? ' btn-primary' : ''}`}
              onClick={() => setShowSummary((v) => !v)}
            >
              {tr('builds.passive.statsSummary')}
            </button>
          </div>

          <div className="bd-tree-bar-group">
            <div className="bd-tree-search-wrap">
              <input
                type="search"
                className="input bd-tree-search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={tr('builds.passive.search')}
                aria-label={tr('builds.passive.search')}
              />
              {search.trim() && (
                <span className="bd-tree-match-badge">
                  {t('builds.passive.matched', lang, { n: searchMatches.size })}
                </span>
              )}
            </div>
            <button type="button" className="btn" onClick={onClose}>
              {tr('builds.passive.close')}
            </button>
          </div>
        </header>

        {/* 画布主舞台 */}
        <div className="bd-tree-stage">
          <canvas
            ref={canvasRef}
            className={`bd-tree-canvas${hovered || medallionHovered ? ' is-pointer' : ''}`}
            onWheel={handleWheel}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={() => {
              setHovered(null)
              setMedallionHovered(false)
            }}
          />

          {/* 右下角缩放控件 + 固定升华圆盘一键直达按钮 */}
          <div className="bd-tree-corner-ctl">
            {ascendancyId && (
              <button
                type="button"
                className="bd-tree-asc-fab"
                onClick={() => setMode((m) => (m === 'main' ? 'ascendancy' : 'main'))}
                title={mode === 'main' ? tr('builds.passive.ascTree') : tr('builds.passive.mainTree')}
              >
                <img src={fxAssetSrc(`passive-tree/asc-${ascendancyId}.webp`)} alt="" width={36} height={36} />
                <span>{mode === 'main' ? tr('builds.passive.ascTree') : tr('builds.passive.mainTree')}</span>
              </button>
            )}
            <div className="bd-tree-zoom-btns">
              <button type="button" className="btn" onClick={() => zoomBy(1.28)} aria-label="Zoom in">
                +
              </button>
              <button type="button" className="btn" onClick={() => zoomBy(1 / 1.28)} aria-label="Zoom out">
                −
              </button>
            </div>
          </div>

          {/* 底部图例与操作提示 */}
          <div className="bd-tree-hint-bar">
            <span>{tr('builds.passive.tapHint')}</span>
            {mode === 'main' && ascendancyId && <span className="bd-tree-hint-sep">·</span>}
            {mode === 'main' && ascendancyId && <span>{tr('builds.passive.clickMedallion')}</span>}
            {newlyAddedSet.size > 0 && (
              <span className="bd-legend-item">
                <i className="bd-dot bd-dot--new" />+{newlyAddedSet.size} {tr('builds.passive.newInStage')}
              </span>
            )}
          </div>

          {/* 官网风鼠标悬停节点 Tooltip（暗黑鎏金框 + 真实图标 + 三语词条 + 涂油配方） */}
          {hoveredNode && tooltipStyle && (
            <div className="bd-pt-tooltip" style={tooltipStyle} role="tooltip">
              <div className={`bd-pt-tt-head bd-pt-tt-head--${hoveredNode.kind}`}>
                <PassiveSpriteThumb atlas={atlas} node={hoveredNode} size={24} />
                <div className="bd-pt-tt-titles">
                  <div className="bd-pt-tt-name">{pickNodeName(hoveredNode, lang)}</div>
                  <div className="bd-pt-tt-sub">
                    <span>{nodeKindLabel(hoveredNode.kind, lang)}</span>
                    {hoveredNode.name.en !== pickNodeName(hoveredNode, lang) && (
                      <span>· {hoveredNode.name.en}</span>
                    )}
                  </div>
                </div>
                {ascOrderMap.has(hoveredNode.skill) && (
                  <span className="bd-asc-num">{ascOrderMap.get(hoveredNode.skill)}</span>
                )}
              </div>
              <div className="bd-pt-tt-body">
                {pickNodeStats(hoveredNode, lang).map((line, i) => (
                  <div key={i} className="bd-pt-tt-stat">{line}</div>
                ))}
                {hoveredNode.recipe && (
                  <div className="bd-pt-tt-recipe">
                    <span>{tr('builds.passive.anoint')}:</span>
                    {hoveredNode.recipe.map((code, i) => (
                      <span key={i} className="bd-emotion-chip">{formatAnointEmotion(code, lang)}</span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 左下角固定点击选中节点详情卡 */}
          {selectedNode && (
            <div className="bd-tree-float-inspector">
              <div className="bd-node-inspect-head">
                <PassiveSpriteThumb atlas={atlas} node={selectedNode} size={24} />
                <span className="bd-node-inspect-kind">{nodeKindLabel(selectedNode.kind, lang)}</span>
                <strong>{pickNodeName(selectedNode, lang)}</strong>
                <span className="bd-node-inspect-en">{selectedNode.name.en}</span>
                <button type="button" className="btn" onClick={() => setSelectedSkill(null)}>
                  ✕
                </button>
              </div>
              <ul className="bd-node-inspect-stats">
                {pickNodeStats(selectedNode, lang).map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
              {selectedNode.recipe && (
                <div className="bd-node-inspect-recipe">
                  <span>{tr('builds.passive.anoint')}:</span>
                  {selectedNode.recipe.map((code, i) => (
                    <span key={i} className="bd-emotion-chip">{formatAnointEmotion(code, lang)}</span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 右侧已点属性汇总抽屉 */}
          {showSummary && (
            <aside className="bd-tree-summary-drawer">
              <div className="bd-tree-summary-head">
                <strong>{tr('builds.passive.statsSummary')}</strong>
                <span>{t('builds.passive.points', lang, { n: mainPts + ascPts })}</span>
              </div>
              <ul className="bd-tree-summary-list">
                {summaryLines.map((line, idx) => (
                  <li key={idx}>{line}</li>
                ))}
              </ul>
            </aside>
          )}
        </div>
      </div>
    </div>
  )
}
