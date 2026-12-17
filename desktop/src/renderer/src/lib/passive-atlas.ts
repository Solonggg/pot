/**
 * PoE2 1.0 官方天赋树图集单例加载器 + 静态底图缓存 + 2D 空间索引（桌面端）：
 *   - 核心图集一次 Promise.all 并发加载完后仅触发 1 次通知，杜绝 8 连重绘；
 *   - getTreeIndex(tree)：WeakMap 一次性把 5,435 节点按主树/升华/Mastery 拆表并建 2D 空间网格
 *     （视口渲染与鼠标悬停命中检测从 O(5435) 降至 O(15)）；
 *   - getStaticMainBackdrop(tree, atlas)：把永不变化的 5,000+ 未加点官方星图（暗态节点图标 +
 *     金属雕花框 + 5,180 条弯曲青铜弧线 + 暗淡簇心星纹）一次性离屏烘焙到 2048×2048 Canvas，
 *     后续切换 BD、详情页预览与全屏总览只需 1 次 GPU drawImage (~0.15ms) 即可绘制全树底网。
 * author: wangjie
 */
import { useEffect, useState } from 'react'
import type { PassiveEdge, PassiveNode, PassiveTreeData } from '@shared/builds'
import { fxAssetSrc } from './icon'

export type SpriteRect = [number, number, number, number]

export const STATIC_MAIN_MIN = -13200
export const STATIC_MAIN_SPAN = 26400
export const STATIC_MAIN_PX = 2048
const GRID_CELL = 1600

export interface PassiveAtlasMeta {
  version: string
  skillsSize: [number, number]
  frameSize: [number, number]
  masterySize: [number, number]
  skills: Record<string, SpriteRect>
  frames: Record<string, SpriteRect>
  mastery: Record<string, SpriteRect>
  ascIds: string[]
}

export interface PassiveAtlasBundle {
  meta: PassiveAtlasMeta | null
  skills: HTMLImageElement | null
  skillsDisabled: HTMLImageElement | null
  frame: HTMLImageElement | null
  background: HTMLImageElement | null
  mainCircle: HTMLImageElement | null
  mainCircleActive: HTMLImageElement | null
  mastery: HTMLImageElement | null
  ascImages: Record<string, HTMLImageElement>
  ready: boolean
}

export interface PassiveTreeIndex {
  mainNodes: PassiveNode[]
  masteryNodes: PassiveNode[]
  mainEdges: PassiveEdge[]
  nodesByAsc: Map<string, PassiveNode[]>
  edgesByAsc: Map<string, PassiveEdge[]>
  mainEdgeByNode: Map<number, PassiveEdge[]>
  mainGrid: Map<string, PassiveNode[]>
  masteryGrid: Map<string, PassiveNode[]>
}

const bundle: PassiveAtlasBundle = {
  meta: null,
  skills: null,
  skillsDisabled: null,
  frame: null,
  background: null,
  mainCircle: null,
  mainCircleActive: null,
  mastery: null,
  ascImages: {},
  ready: false
}

let bootStarted = false
const ascLoading = new Set<string>()
const listeners = new Set<() => void>()

function emit(): void {
  for (const fn of listeners) fn()
}

function loadImageAsync(relPath: string): Promise<HTMLImageElement | null> {
  const src = fxAssetSrc(relPath)
  if (!src || typeof Image === 'undefined') return Promise.resolve(null)
  return new Promise((resolve) => {
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

function ensureCoreBoot(): void {
  if (bootStarted || typeof window === 'undefined' || typeof fetch === 'undefined') return
  if (navigator.userAgent.toLowerCase().includes('jsdom')) return
  bootStarted = true

  const metaUrl = fxAssetSrc('passive-tree/atlas-meta.json')
  const metaPromise: Promise<PassiveAtlasMeta | null> = metaUrl
    ? fetch(metaUrl)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
    : Promise.resolve(null)

  void Promise.all([
    metaPromise,
    loadImageAsync('passive-tree/skills.webp'),
    loadImageAsync('passive-tree/skills-disabled.webp'),
    loadImageAsync('passive-tree/frame.webp'),
    loadImageAsync('passive-tree/background.webp'),
    loadImageAsync('passive-tree/main-circle.webp'),
    loadImageAsync('passive-tree/main-circle-active.webp'),
    loadImageAsync('passive-tree/mastery.webp')
  ]).then(([meta, skills, skillsDisabled, frame, background, mainCircle, mainCircleActive, mastery]) => {
    bundle.meta = meta
    bundle.skills = skills
    bundle.skillsDisabled = skillsDisabled
    bundle.frame = frame
    bundle.background = background
    bundle.mainCircle = mainCircle
    bundle.mainCircleActive = mainCircleActive
    bundle.mastery = mastery
    bundle.ready = Boolean(meta && skills && frame)
    // 一次性批量通知，消除 8 连全树重绘
    emit()
  })
}

export function ensureAscImage(ascendancyId: string | null | undefined): void {
  if (!ascendancyId || typeof window === 'undefined') return
  if (navigator.userAgent.toLowerCase().includes('jsdom')) return
  if (bundle.ascImages[ascendancyId] || ascLoading.has(ascendancyId)) return
  ascLoading.add(ascendancyId)
  void loadImageAsync(`passive-tree/asc-${ascendancyId}.webp`).then((img) => {
    if (img) {
      bundle.ascImages[ascendancyId] = img
      emit()
    }
  })
}

/** 查询节点在 skills.webp / skills-disabled.webp 中的官方裁剪框 */
export function lookupSkillRect(
  meta: PassiveAtlasMeta | null,
  iconPath: string | null | undefined,
  kind: string
): SpriteRect | null {
  if (!meta || !iconPath) return null
  if (kind === 'keystone') {
    return (
      meta.skills[`keystoneActive:${iconPath}`] ??
      meta.skills[`notableActive:${iconPath}`] ??
      meta.skills[`normalActive:${iconPath}`] ??
      null
    )
  }
  if (kind === 'notable' || kind === 'asc_notable') {
    return meta.skills[`notableActive:${iconPath}`] ?? meta.skills[`normalActive:${iconPath}`] ?? null
  }
  return meta.skills[`normalActive:${iconPath}`] ?? meta.skills[`notableActive:${iconPath}`] ?? null
}

/** 订阅图集加载状态并按需触发当前升华油画加载 */
export function usePassiveAtlas(ascendancyId?: string | null): { atlas: PassiveAtlasBundle; tick: number } {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    ensureCoreBoot()
    if (ascendancyId) ensureAscImage(ascendancyId)
    const onUpdate = () => setTick((t) => t + 1)
    listeners.add(onUpdate)
    return () => {
      listeners.delete(onUpdate)
    }
  }, [ascendancyId])
  return { atlas: bundle, tick }
}

/** 六大起始点对应的中央 MainCircleActive 旋转角度（弧度，12 点钟 Witch 为 0） */
export const CLASS_START_ANGLE: Record<string, number> = {
  Witch: 0,
  Sorceress: 0,
  Shadow: Math.PI / 3,
  Monk: Math.PI / 3,
  Ranger: (Math.PI * 2) / 3,
  Huntress: (Math.PI * 2) / 3,
  Duelist: Math.PI,
  Mercenary: Math.PI,
  Warrior: (Math.PI * 4) / 3,
  Marauder: (Math.PI * 4) / 3,
  Druid: (Math.PI * 5) / 3,
  Templar: (Math.PI * 5) / 3
}

// ============ 树结构一次性空间索引（WeakMap 缓存） ============

const treeIndexCache = new WeakMap<PassiveTreeData, PassiveTreeIndex>()

function cellKey(cx: number, cy: number): string {
  return `${cx},${cy}`
}

function pushToGrid(grid: Map<string, PassiveNode[]>, n: PassiveNode): void {
  const cx = Math.floor(n.x / GRID_CELL)
  const cy = Math.floor(n.y / GRID_CELL)
  const k = cellKey(cx, cy)
  const arr = grid.get(k)
  if (arr) arr.push(n)
  else grid.set(k, [n])
}

export function getTreeIndex(tree: PassiveTreeData): PassiveTreeIndex {
  const cached = treeIndexCache.get(tree)
  if (cached) return cached

  const mainNodes: PassiveNode[] = []
  const masteryNodes: PassiveNode[] = []
  const nodesByAsc = new Map<string, PassiveNode[]>()
  const mainGrid = new Map<string, PassiveNode[]>()
  const masteryGrid = new Map<string, PassiveNode[]>()

  for (const n of Object.values(tree.nodes)) {
    if (n.ascendancyId) {
      const list = nodesByAsc.get(n.ascendancyId)
      if (list) list.push(n)
      else nodesByAsc.set(n.ascendancyId, [n])
    } else if (n.kind === 'mastery') {
      masteryNodes.push(n)
      pushToGrid(masteryGrid, n)
    } else {
      mainNodes.push(n)
      pushToGrid(mainGrid, n)
    }
  }

  // Abyssal Lich (Witch3b) 共享 Witch3 节点与拓扑边
  const witch3Nodes = nodesByAsc.get('Witch3')
  const witch3bNodes = nodesByAsc.get('Witch3b')
  if (witch3Nodes && witch3bNodes) {
    nodesByAsc.set('Witch3b', [...witch3bNodes, ...witch3Nodes])
  }

  const mainEdges: PassiveEdge[] = []
  const edgesByAsc = new Map<string, PassiveEdge[]>()
  const mainEdgeByNode = new Map<number, PassiveEdge[]>()

  for (const edge of tree.edges) {
    const na = tree.nodes[edge[0]]
    const nb = tree.nodes[edge[1]]
    if (!na || !nb) continue
    if (!na.ascendancyId && !nb.ascendancyId) {
      mainEdges.push(edge)
      let la = mainEdgeByNode.get(edge[0])
      if (!la) { la = []; mainEdgeByNode.set(edge[0], la) }
      la.push(edge)
      let lb = mainEdgeByNode.get(edge[1])
      if (!lb) { lb = []; mainEdgeByNode.set(edge[1], lb) }
      lb.push(edge)
    } else if (na.ascendancyId && nb.ascendancyId) {
      if (na.ascendancyId === nb.ascendancyId) {
        const ascId = na.ascendancyId
        const list = edgesByAsc.get(ascId)
        if (list) list.push(edge)
        else edgesByAsc.set(ascId, [edge])
        if (ascId === 'Witch3') {
          const w3b = edgesByAsc.get('Witch3b')
          if (w3b) w3b.push(edge)
          else edgesByAsc.set('Witch3b', [edge])
        }
      } else if (
        (na.ascendancyId === 'Witch3' || na.ascendancyId === 'Witch3b') &&
        (nb.ascendancyId === 'Witch3' || nb.ascendancyId === 'Witch3b')
      ) {
        const w3b = edgesByAsc.get('Witch3b')
        if (w3b) w3b.push(edge)
        else edgesByAsc.set('Witch3b', [edge])
      }
    }
  }

  const idx: PassiveTreeIndex = {
    mainNodes,
    masteryNodes,
    mainEdges,
    nodesByAsc,
    edgesByAsc,
    mainEdgeByNode,
    mainGrid,
    masteryGrid
  }
  treeIndexCache.set(tree, idx)
  return idx
}

/** O(视口单元格) 查询落入世界矩形内的节点（含 1 格缓冲避免边界截断） */
export function queryGrid(
  grid: Map<string, PassiveNode[]>,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): PassiveNode[] {
  const x0 = Math.floor(minX / GRID_CELL) - 1
  const x1 = Math.floor(maxX / GRID_CELL) + 1
  const y0 = Math.floor(minY / GRID_CELL) - 1
  const y1 = Math.floor(maxY / GRID_CELL) + 1
  const out: PassiveNode[] = []
  for (let gx = x0; gx <= x1; gx++) {
    for (let gy = y0; gy <= y1; gy++) {
      const cell = grid.get(cellKey(gx, gy))
      if (cell) {
        for (let i = 0; i < cell.length; i++) out.push(cell[i])
      }
    }
  }
  return out
}

// ============ 一次性离屏烘焙静态未点星图底板（2048×2048 Canvas） ============

const staticBackdropCache = new WeakMap<PassiveTreeData, HTMLCanvasElement>()

function bakeFrameKey(kind: PassiveNode['kind'], isBlighted: boolean): string {
  if (kind === 'keystone') return 'KeystoneFrameUnallocated'
  if (kind === 'jewel') return 'JewelFrameUnallocated'
  if (kind === 'notable') return isBlighted ? 'BlightedNotableFrameUnallocated' : 'NotableFrameUnallocated'
  return 'PSSkillFrame'
}

function bakeWorldRadius(kind: PassiveNode['kind']): number {
  if (kind === 'keystone') return 144
  if (kind === 'notable' || kind === 'jewel') return 98
  return 64
}

/**
 * 将主树 5,000+ 未点暗态节点、5,180 条弯曲轨道线与暗淡簇心星纹一次性离屏烘焙到 2048×2048 Canvas。
 * 命中缓存后渲染整张未点官方星图仅需 1 次 drawImage（~0.15ms）。
 */
export function getStaticMainBackdrop(tree: PassiveTreeData, atlas: PassiveAtlasBundle): HTMLCanvasElement | null {
  if (!atlas.ready || !atlas.meta || !atlas.frame || !atlas.skills || typeof document === 'undefined') return null
  const hit = staticBackdropCache.get(tree)
  if (hit) return hit

  const canvas = document.createElement('canvas')
  canvas.width = STATIC_MAIN_PX
  canvas.height = STATIC_MAIN_PX
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const scale = STATIC_MAIN_PX / STATIC_MAIN_SPAN
  const toX = (wx: number) => (wx - STATIC_MAIN_MIN) * scale
  const toY = (wy: number) => (wy - STATIC_MAIN_MIN) * scale
  const idx = getTreeIndex(tree)

  // 1. 暗淡 Mastery 簇心星纹
  if (atlas.mastery) {
    ctx.save()
    ctx.globalAlpha = 0.14
    for (const mn of idx.masteryNodes) {
      if (!mn.icon) continue
      const rect = atlas.meta.mastery[mn.icon]
      if (!rect) continue
      const sz = rect[2] * 3.5 * scale
      ctx.drawImage(atlas.mastery, rect[0], rect[1], rect[2], rect[3], toX(mn.x) - sz / 2, toY(mn.y) - sz / 2, sz, sz)
    }
    ctx.restore()
  }

  // 2. 全部未点主树弯曲轨道连线（一次合并 Path stroke）
  ctx.beginPath()
  ctx.strokeStyle = 'rgba(118, 100, 74, 0.32)'
  ctx.lineWidth = Math.max(1.2, 24 * scale)
  ctx.lineCap = 'round'
  for (const edge of idx.mainEdges) {
    const na = tree.nodes[edge[0]]
    const nb = tree.nodes[edge[1]]
    if (!na || !nb) continue
    const x1 = toX(na.x)
    const y1 = toY(na.y)
    if (edge.length === 4) {
      const cx = edge[2]
      const cy = edge[3]
      const r = Math.hypot(na.x - cx, na.y - cy) * scale
      if (r > 0.8 && r < 20000) {
        const a1 = Math.atan2(na.y - cy, na.x - cx)
        const a2 = Math.atan2(nb.y - cy, nb.x - cx)
        let da = a2 - a1
        while (da > Math.PI) da -= Math.PI * 2
        while (da < -Math.PI) da += Math.PI * 2
        ctx.moveTo(x1, y1)
        ctx.arc(toX(cx), toY(cy), r, a1, a2, da < 0)
        continue
      }
    }
    ctx.moveTo(x1, y1)
    ctx.lineTo(toX(nb.x), toY(nb.y))
  }
  ctx.stroke()

  // 3. 全部未点暗态官方节点图标 + 金属雕花框（按小点 → 大点/珠宝 → 基石分层）
  const iconSheet = atlas.skillsDisabled || atlas.skills
  const drawGroup = (kinds: Set<string>) => {
    for (const n of idx.mainNodes) {
      if (!kinds.has(n.kind)) continue
      const sx = toX(n.x)
      const sy = toY(n.y)
      const r = bakeWorldRadius(n.kind) * scale
      const iconRect = lookupSkillRect(atlas.meta, n.icon, n.kind)
      if (iconRect && n.kind !== 'jewel') {
        const ir = r * (n.kind === 'keystone' ? 0.62 : 0.68)
        ctx.save()
        ctx.beginPath()
        ctx.arc(sx, sy, ir, 0, Math.PI * 2)
        ctx.clip()
        ctx.drawImage(iconSheet, iconRect[0], iconRect[1], iconRect[2], iconRect[3], sx - ir, sy - ir, ir * 2, ir * 2)
        ctx.restore()
      }
      const fRect = atlas.meta!.frames[bakeFrameKey(n.kind, Boolean(n.isBlighted))]
      if (fRect) {
        const aspect = fRect[3] / Math.max(1, fRect[2])
        const fw = r * 2.08
        const fh = fw * aspect
        ctx.drawImage(atlas.frame!, fRect[0], fRect[1], fRect[2], fRect[3], sx - fw / 2, sy - fh / 2, fw, fh)
      }
    }
  }
  drawGroup(new Set(['small']))
  drawGroup(new Set(['notable', 'jewel']))
  drawGroup(new Set(['keystone']))

  staticBackdropCache.set(tree, canvas)
  return canvas
}
