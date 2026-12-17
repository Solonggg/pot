/**
 * 官方 PoE2 1.0 天赋树三层渐进式视图（桌面端）：
 *   1. PassiveTreeBlueprintCard：嵌入 Build 详情页，含自动裁切迷你星图 Canvas、升华 1→4 阶中/繁名称、
 *      推荐项链涂油（3 颗情绪液）、核心基石/大点卡片、武器套装 I/II 分支与珠宝插槽建议；
 *   2. PassiveTreeModal：全屏高分矢量交互 Canvas（60fps 滚轮缩放/拖拽、聚焦路线 vs 完整星图切换、
 *      阶段时间轴新增高亮对比、主树/升华子图切换、树内三语/拼音搜索定位、点击节点查看详情与属性汇总）。
 * author: wangjie
 */
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent, type WheelEvent } from 'react'
import {
  formatAnointEmotion,
  summarizePassiveStats,
  type BuildStage,
  type BuildStageKey,
  type PassiveNode,
  type PassiveTreeData
} from '@shared/builds'
import { normalizeForMatch } from '@shared/modifier/normalize'
import { t, useT } from '../i18n'
import type { DisplayLang } from '../modifier/match'

interface TreeRenderSpec {
  tree: PassiveTreeData
  allocated: Set<number>
  newlyAdded: Set<number>
  weaponSet1: Set<number>
  weaponSet2: Set<number>
  ascendancyId: string | null
  mode: 'main' | 'ascendancy'
  focusOnly: boolean
  searchMatches: Set<number>
  selectedSkill: number | null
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
    small: ['小天赋', '小天賦', 'Small Passive']
  }
  const [cn, tw, en] = map[kind] ?? map.small
  return lang === 'cn' ? cn : lang === 'tw' ? tw : en
}

/** 根据显示模式收集可见节点与 1 跳邻接集合 */
function buildVisibility(spec: TreeRenderSpec): { visibleNodes: PassiveNode[]; focusNodes: Set<number> } {
  const { tree, allocated, weaponSet1, weaponSet2, ascendancyId, mode, focusOnly } = spec
  const allActive = new Set<number>([...allocated, ...weaponSet1, ...weaponSet2])
  const isModeNode = (n: PassiveNode): boolean => {
    if (mode === 'ascendancy') {
      if (!ascendancyId) return Boolean(n.ascendancyId)
      if (ascendancyId === 'Witch3b') return n.ascendancyId === 'Witch3b' || n.ascendancyId === 'Witch3'
      return n.ascendancyId === ascendancyId
    }
    return !n.ascendancyId
  }

  const focusNodes = new Set<number>(allActive)
  if (focusOnly && mode === 'main') {
    for (const [a, b] of tree.edges) {
      if (allActive.has(a) && tree.nodes[b] && isModeNode(tree.nodes[b])) focusNodes.add(b)
      else if (allActive.has(b) && tree.nodes[a] && isModeNode(tree.nodes[a])) focusNodes.add(a)
    }
  }

  const visibleNodes: PassiveNode[] = []
  for (const n of Object.values(tree.nodes)) {
    if (!isModeNode(n)) continue
    if (focusOnly && mode === 'main' && !focusNodes.has(n.skill)) continue
    visibleNodes.push(n)
  }
  return { visibleNodes, focusNodes }
}

function computeBounds(nodes: PassiveNode[], fallbackAll: PassiveNode[]): { minX: number; maxX: number; minY: number; maxY: number } {
  const src = nodes.length > 0 ? nodes : fallbackAll
  if (src.length === 0) return { minX: -1000, maxX: 1000, minY: -1000, maxY: 1000 }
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
  const pad = Math.max(420, Math.max(maxX - minX, maxY - minY) * 0.14)
  return { minX: minX - pad, maxX: maxX + pad, minY: minY - pad, maxY: maxY + pad }
}

/** 渲染矢量天赋星图到指定 Canvas 上（迷你图与全屏图共享同一套高质量渲染） */
function renderTreeCanvas(
  canvas: HTMLCanvasElement,
  spec: TreeRenderSpec,
  camera: { panX: number; panY: number; zoom: number },
  options: { isMini?: boolean } = {}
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

  ctx.save()
  ctx.scale(dpr, dpr)

  // 游戏还原暖黑星盘背景（ui-design.md 游戏画面域）
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.5, 10, w * 0.5, h * 0.5, Math.max(w, h) * 0.72)
  bg.addColorStop(0, '#1d1710')
  bg.addColorStop(1, '#110d09')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, w, h)

  const { tree, allocated, newlyAdded, weaponSet1, weaponSet2, searchMatches, selectedSkill, mode, lang } = spec
  const { visibleNodes } = buildVisibility(spec)
  const visibleSet = new Set<number>(visibleNodes.map((n) => n.skill))
  const toSX = (wx: number) => wx * camera.zoom + camera.panX
  const toSY = (wy: number) => wy * camera.zoom + camera.panY

  // 1. 先绘制底图未点连线，再绘制武器套装线，最后绘制主路径与本阶段新增亮线
  const dimEdges: Array<[PassiveNode, PassiveNode]> = []
  const ws1Edges: Array<[PassiveNode, PassiveNode]> = []
  const ws2Edges: Array<[PassiveNode, PassiveNode]> = []
  const goldEdges: Array<[PassiveNode, PassiveNode]> = []
  const newEdges: Array<[PassiveNode, PassiveNode]> = []

  for (const [a, b] of tree.edges) {
    if (!visibleSet.has(a) || !visibleSet.has(b)) continue
    const na = tree.nodes[a]
    const nb = tree.nodes[b]
    if (!na || !nb) continue
    const aAlloc = allocated.has(a)
    const bAlloc = allocated.has(b)
    if (aAlloc && bAlloc) {
      if (newlyAdded.has(a) || newlyAdded.has(b)) newEdges.push([na, nb])
      else goldEdges.push([na, nb])
    } else if ((weaponSet1.has(a) || aAlloc) && (weaponSet1.has(b) || bAlloc) && (weaponSet1.has(a) || weaponSet1.has(b))) {
      ws1Edges.push([na, nb])
    } else if ((weaponSet2.has(a) || aAlloc) && (weaponSet2.has(b) || bAlloc) && (weaponSet2.has(a) || weaponSet2.has(b))) {
      ws2Edges.push([na, nb])
    } else {
      dimEdges.push([na, nb])
    }
  }

  const drawEdgeBatch = (list: Array<[PassiveNode, PassiveNode]>, stroke: string, lineWidth: number) => {
    if (!list.length) return
    ctx.beginPath()
    ctx.strokeStyle = stroke
    ctx.lineWidth = lineWidth
    ctx.lineCap = 'round'
    for (const [a, b] of list) {
      ctx.moveTo(toSX(a.x), toSY(a.y))
      ctx.lineTo(toSX(b.x), toSY(b.y))
    }
    ctx.stroke()
  }

  drawEdgeBatch(dimEdges, 'rgba(138, 120, 92, 0.24)', Math.max(0.8, 16 * camera.zoom))
  drawEdgeBatch(ws1Edges, 'rgba(105, 206, 224, 0.85)', Math.max(1.8, 34 * camera.zoom))
  drawEdgeBatch(ws2Edges, 'rgba(228, 124, 108, 0.85)', Math.max(1.8, 34 * camera.zoom))
  drawEdgeBatch(goldEdges, '#d8b467', Math.max(2.0, 42 * camera.zoom))
  drawEdgeBatch(newEdges, '#74d689', Math.max(2.3, 46 * camera.zoom))

  // 2. 绘制节点（未点背景点 → 已点普通点 → 大点/珠宝 → 基石/起点/选中点）
  const baseRadius = (kind: PassiveNode['kind']): number => {
    switch (kind) {
      case 'keystone':
        return options.isMini ? 5.2 : Math.max(6, Math.min(18, 130 * camera.zoom))
      case 'class_start':
      case 'asc_start':
        return options.isMini ? 5.5 : Math.max(7, Math.min(20, 150 * camera.zoom))
      case 'notable':
      case 'asc_notable':
        return options.isMini ? 3.8 : Math.max(4.5, Math.min(14, 92 * camera.zoom))
      case 'jewel':
        return options.isMini ? 3.8 : Math.max(4.5, Math.min(13, 88 * camera.zoom))
      default:
        return options.isMini ? 2.1 : Math.max(2.4, Math.min(7.5, 48 * camera.zoom))
    }
  }

  const labelCandidates: Array<{ n: PassiveNode; sx: number; sy: number; r: number }> = []

  for (const n of visibleNodes) {
    const sx = toSX(n.x)
    const sy = toSY(n.y)
    if (sx < -40 || sx > w + 40 || sy < -40 || sy > h + 40) continue

    const isAlloc = allocated.has(n.skill)
    const isNew = newlyAdded.has(n.skill)
    const isWs1 = weaponSet1.has(n.skill)
    const isWs2 = weaponSet2.has(n.skill)
    const isMatch = searchMatches.has(n.skill)
    const isSel = selectedSkill === n.skill
    const r = baseRadius(n.kind)

    let fill = '#2b241b'
    let stroke = 'rgba(154, 136, 106, 0.42)'
    let sw = 1

    if (isNew) {
      fill = '#21442a'
      stroke = '#7be092'
      sw = 1.8
    } else if (isAlloc) {
      fill = n.kind === 'keystone' ? '#5e4314' : n.kind === 'jewel' ? '#1c3e4c' : '#4a3818'
      stroke = '#f5d27b'
      sw = 1.6
    } else if (isWs1) {
      fill = '#183c44'
      stroke = '#69cee0'
      sw = 1.5
    } else if (isWs2) {
      fill = '#47211d'
      stroke = '#e47c6c'
      sw = 1.5
    }

    if (isMatch) {
      ctx.beginPath()
      ctx.arc(sx, sy, r + 5, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(255, 224, 122, 0.28)'
      ctx.fill()
      stroke = '#fff1b3'
      sw = 2.2
    }
    if (isSel) {
      ctx.beginPath()
      ctx.arc(sx, sy, r + 6.5, 0, Math.PI * 2)
      ctx.strokeStyle = '#ffe49c'
      ctx.lineWidth = 2
      ctx.stroke()
    }

    ctx.beginPath()
    if (n.kind === 'keystone') {
      // 基石画菱形徽标，一眼区分
      ctx.moveTo(sx, sy - r * 1.2)
      ctx.lineTo(sx + r * 1.2, sy)
      ctx.lineTo(sx, sy + r * 1.2)
      ctx.lineTo(sx - r * 1.2, sy)
      ctx.closePath()
    } else if (n.kind === 'jewel') {
      // 珠宝孔画圆角菱方
      ctx.rect(sx - r, sy - r, r * 2, r * 2)
    } else {
      ctx.arc(sx, sy, r, 0, Math.PI * 2)
    }
    ctx.fillStyle = fill
    ctx.fill()
    ctx.strokeStyle = stroke
    ctx.lineWidth = sw
    ctx.stroke()

    // 决定是否绘制节点名称标签（非迷你图时，升华图始终显示大点名；主图按缩放或命中/选中显示）
    if (!options.isMini) {
      const important =
        n.kind === 'keystone' ||
        n.kind === 'asc_notable' ||
        n.kind === 'class_start' ||
        n.kind === 'asc_start' ||
        ((n.kind === 'notable' || n.kind === 'jewel') && (isAlloc || isWs1 || isWs2 || isMatch || isSel || camera.zoom > 0.095))
      if (important && (mode === 'ascendancy' || camera.zoom > 0.055 || n.kind === 'keystone' || isSel || isMatch)) {
        labelCandidates.push({ n, sx, sy, r })
      }
    }
  }

  // 3. 绘制防重叠名称标签
  if (labelCandidates.length > 0) {
    ctx.font = '600 11.5px "Noto Serif SC", system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    const placed: Array<{ x1: number; y1: number; x2: number; y2: number }> = []
    // 优先级：选中 > 搜索命中 > 基石 > 已点大点 > 其他
    labelCandidates.sort((a, b) => {
      const score = (n: PassiveNode) =>
        (n.skill === selectedSkill ? 100 : 0) +
        (searchMatches.has(n.skill) ? 60 : 0) +
        (n.kind === 'keystone' ? 40 : n.kind === 'asc_notable' ? 35 : n.kind === 'notable' ? 20 : 10) +
        (allocated.has(n.skill) ? 15 : 0)
      return score(b.n) - score(a.n)
    })

    for (const { n, sx, sy, r } of labelCandidates) {
      const text = pickNodeName(n, lang)
      if (!text) continue
      const tw = ctx.measureText(text).width + 10
      const th = 17
      const lx = sx - tw / 2
      const ly = sy + r + 4
      const box = { x1: lx, y1: ly, x2: lx + tw, y2: ly + th }
      if (n.skill !== selectedSkill && placed.some((p) => !(box.x2 < p.x1 || box.x1 > p.x2 || box.y2 < p.y1 || box.y1 > p.y2))) {
        continue
      }
      placed.push(box)
      ctx.fillStyle = n.skill === selectedSkill ? 'rgba(68, 49, 18, 0.94)' : 'rgba(20, 16, 11, 0.86)'
      ctx.strokeStyle = allocated.has(n.skill) ? 'rgba(216, 180, 103, 0.55)' : 'rgba(130, 116, 94, 0.35)'
      ctx.lineWidth = 0.8
      ctx.beginPath()
      ctx.roundRect(lx, ly, tw, th, 3)
      ctx.fill()
      ctx.stroke()
      ctx.fillStyle = newlyAdded.has(n.skill) ? '#9cf2ae' : allocated.has(n.skill) ? '#ffe8a8' : '#d2c6ad'
      ctx.fillText(text, sx, ly + 2.5)
    }
  }

  ctx.restore()
}

export interface PassiveTreeBlueprintCardProps {
  tree: PassiveTreeData
  stage: BuildStage
  stages: BuildStage[]
  ascendancyLabel: string
  lang: DisplayLang
  onSelectStage?: (key: BuildStageKey) => void
}

/** 第 1 层：嵌入 Build 详情页的天赋速览卡（自动裁切迷你星图 + 升华/涂油/核心大点/武器套装/珠宝） */
export function PassiveTreeBlueprintCard({
  tree,
  stage,
  stages,
  ascendancyLabel,
  lang,
  onSelectStage
}: PassiveTreeBlueprintCardProps): JSX.Element {
  const tr = useT()
  const miniRef = useRef<HTMLCanvasElement | null>(null)
  const [modalOpen, setModalOpen] = useState(false)
  const [modalInitialMode, setModalInitialMode] = useState<'main' | 'ascendancy'>('main')
  const [modalInitialSkill, setModalInitialSkill] = useState<number | null>(null)
  const [inspectedSkill, setInspectedSkill] = useState<number | null>(null)

  const hasTree = Object.keys(tree.nodes).length > 0 && stage.passiveNodes.length > 0
  const meta = stage.passiveMeta

  const prevStage = useMemo(() => {
    const idx = stages.findIndex((s) => s.stageKey === stage.stageKey)
    return idx > 0 ? stages[idx - 1] : null
  }, [stages, stage.stageKey])

  const allocatedSet = useMemo(() => new Set(stage.passiveNodes), [stage.passiveNodes])
  const prevSet = useMemo(() => new Set(prevStage?.passiveNodes ?? []), [prevStage])
  const newlyAddedSet = useMemo(() => {
    if (!prevStage) return new Set<number>()
    return new Set(stage.passiveNodes.filter((id) => !prevSet.has(id)))
  }, [stage.passiveNodes, prevSet, prevStage])

  const ws1Set = useMemo(() => new Set(meta?.weaponSet1 ?? []), [meta])
  const ws2Set = useMemo(() => new Set(meta?.weaponSet2 ?? []), [meta])

  // 解析核心展示节点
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
      // 按 stage.ascendancyOrder 顺序排列
      const orderIdx = new Map(stage.ascendancyOrder.map((name, i) => [name.toLowerCase(), i]))
      return [...fromIds].sort(
        (a, b) => (orderIdx.get(a.name.en.toLowerCase()) ?? 99) - (orderIdx.get(b.name.en.toLowerCase()) ?? 99)
      )
    }
    return []
  }, [stage.ascendancyNodes, stage.ascendancyOrder, tree.nodes])

  const ws1Notables = useMemo(
    () => (meta?.weaponSet1 ?? []).map((id) => tree.nodes[id]).filter((n): n is PassiveNode => Boolean(n && n.kind === 'notable')),
    [meta, tree.nodes]
  )
  const ws2Notables = useMemo(
    () => (meta?.weaponSet2 ?? []).map((id) => tree.nodes[id]).filter((n): n is PassiveNode => Boolean(n && n.kind === 'notable')),
    [meta, tree.nodes]
  )

  // 自动裁切迷你星图绘制
  useEffect(() => {
    const canvas = miniRef.current
    if (!canvas || !hasTree) return
    const draw = () => {
      const spec: TreeRenderSpec = {
        tree,
        allocated: allocatedSet,
        newlyAdded: newlyAddedSet,
        weaponSet1: ws1Set,
        weaponSet2: ws2Set,
        ascendancyId: meta?.ascendancyId ?? null,
        mode: 'main',
        focusOnly: true,
        searchMatches: new Set(),
        selectedSkill: inspectedSkill,
        lang
      }
      const { visibleNodes } = buildVisibility(spec)
      const allocNodes = visibleNodes.filter((n) => allocatedSet.has(n.skill) || ws1Set.has(n.skill) || ws2Set.has(n.skill))
      const bounds = computeBounds(allocNodes, visibleNodes)
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      if (w <= 0 || h <= 0) return
      const zoom = Math.min(w / Math.max(1, bounds.maxX - bounds.minX), h / Math.max(1, bounds.maxY - bounds.minY)) * 0.92
      const cx = (bounds.minX + bounds.maxX) / 2
      const cy = (bounds.minY + bounds.maxY) / 2
      renderTreeCanvas(canvas, spec, { panX: w / 2 - cx * zoom, panY: h / 2 - cy * zoom, zoom }, { isMini: true })
    }
    draw()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(draw)
    ro.observe(canvas)
    return () => ro.disconnect()
  }, [tree, hasTree, allocatedSet, newlyAddedSet, ws1Set, ws2Set, meta, inspectedSkill, lang])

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
            <button type="button" className="btn" onClick={() => openModal('ascendancy')}>
              {tr('builds.passive.ascTree')}
            </button>
            <button type="button" className="btn btn-primary" onClick={() => openModal('main')}>
              {tr('builds.passive.openFull')} ↗
            </button>
          </div>
        )}
      </div>

      {/* 迷你星图预览 + 升华/涂油右栏 */}
      <div className="bd-passive-grid">
        {hasTree && (
          <button
            type="button"
            className="bd-passive-mini-wrap"
            onClick={() => openModal('main')}
            aria-label={tr('builds.passive.openFull')}
          >
            <canvas ref={miniRef} className="bd-passive-mini-canvas" />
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
            </div>
            <span className="bd-passive-mini-cta">{tr('builds.passive.openFull')} ↗</span>
          </button>
        )}

        <div className="bd-passive-side">
          {/* 升华 1→4 阶顺序（中繁名可点看词条） */}
          <div className="bd-passive-subblock">
            <div className="bd-passive-sublabel">{ascendancyLabel} · {tr('builds.section.ascendancy')}</div>
            <ol className="bd-asc-list">
              {ascNotableNodes.length > 0
                ? ascNotableNodes.map((n, i) => (
                    <li key={n.skill}>
                      <button
                        type="button"
                        className={`bd-node-link${inspectedSkill === n.skill ? ' is-active' : ''}`}
                        onClick={() => setInspectedSkill(inspectedSkill === n.skill ? null : n.skill)}
                      >
                        <span className="bd-asc-num">{i + 1}</span>
                        <span>{pickNodeName(n, lang)}</span>
                      </button>
                    </li>
                  ))
                : stage.ascendancyOrder.map((name, i) => (
                    <li key={i}>
                      <span className="bd-asc-num">{i + 1}</span>
                      <span>{name}</span>
                    </li>
                  ))}
            </ol>
          </div>

          {/* 推荐项链涂油 + 3 颗精粹情绪液 */}
          {anointNode && (
            <div className="bd-passive-subblock bd-anoint-box">
              <div className="bd-passive-sublabel">{tr('builds.passive.anoint')}</div>
              <button
                type="button"
                className={`bd-anoint-head${inspectedSkill === anointNode.skill ? ' is-active' : ''}`}
                onClick={() => setInspectedSkill(inspectedSkill === anointNode.skill ? null : anointNode.skill)}
              >
                <span className="bd-anoint-name">{pickNodeName(anointNode, lang)}</span>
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
      </div>

      {/* 关键基石 + 核心大点 + 武器套装 + 珠宝建议 */}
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
                  ◆ {pickNodeName(n, lang)}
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
                  {pickNodeName(n, lang)}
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
                  {tr('builds.passive.ws1')} · {pickNodeName(n, lang)}
                </button>
              ))}
              {ws2Notables.map((n) => (
                <button
                  key={`ws2-${n.skill}`}
                  type="button"
                  className="bd-node-chip bd-node-chip--ws2"
                  onClick={() => setInspectedSkill(inspectedSkill === n.skill ? null : n.skill)}
                >
                  {tr('builds.passive.ws2')} · {pickNodeName(n, lang)}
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

      {/* 点击任一节点在速览卡内直接展开精简词条与涂油配方 */}
      {inspectedNode && (
        <div className="bd-node-inspect-bar">
          <div className="bd-node-inspect-head">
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
  ascendancyLabel: string
  initialMode: 'main' | 'ascendancy'
  initialSkill: number | null
  lang: DisplayLang
  onSelectStage?: (key: BuildStageKey) => void
  onClose: () => void
}

/** 第 2 层：全屏交互式矢量天赋树（缩放/拖拽/聚焦模式/阶段对比/升华子图/搜索定位/属性汇总） */
export function PassiveTreeModal({
  tree,
  stages,
  activeStage,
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
  const [focusOnly, setFocusOnly] = useState(true)
  const [search, setSearch] = useState('')
  const [selectedSkill, setSelectedSkill] = useState<number | null>(initialSkill)
  const [showSummary, setShowSummary] = useState(false)
  const [camera, setCamera] = useState({ panX: 0, panY: 0, zoom: 0.06 })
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

  const searchMatches = useMemo(() => {
    const q = normalizeForMatch(search.trim())
    if (!q) return new Set<number>()
    const out = new Set<number>()
    for (const n of Object.values(tree.nodes)) {
      if (mode === 'ascendancy' && !n.ascendancyId) continue
      if (mode === 'main' && n.ascendancyId) continue
      if (n.searchKey.includes(q)) out.add(n.skill)
    }
    return out
  }, [search, tree.nodes, mode])

  const spec: TreeRenderSpec = useMemo(
    () => ({
      tree,
      allocated: allocatedSet,
      newlyAdded: newlyAddedSet,
      weaponSet1: ws1Set,
      weaponSet2: ws2Set,
      ascendancyId: stage.passiveMeta?.ascendancyId ?? null,
      mode,
      focusOnly,
      searchMatches,
      selectedSkill,
      lang
    }),
    [tree, allocatedSet, newlyAddedSet, ws1Set, ws2Set, stage, mode, focusOnly, searchMatches, selectedSkill, lang]
  )

  const fitCamera = useCallback(
    (focusTarget?: PassiveNode | null) => {
      const canvas = canvasRef.current
      if (!canvas) return
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      if (w <= 0 || h <= 0) return
      if (focusTarget) {
        const z = mode === 'ascendancy' ? 0.18 : 0.14
        setCamera({ panX: w / 2 - focusTarget.x * z, panY: h / 2 - focusTarget.y * z, zoom: z })
        return
      }
      const { visibleNodes } = buildVisibility(spec)
      const activeNodes = visibleNodes.filter((n) => allocatedSet.has(n.skill) || ws1Set.has(n.skill) || ws2Set.has(n.skill))
      const bounds = computeBounds(activeNodes, visibleNodes)
      const zoom = Math.min(w / Math.max(1, bounds.maxX - bounds.minX), h / Math.max(1, bounds.maxY - bounds.minY)) * 0.88
      const cx = (bounds.minX + bounds.maxX) / 2
      const cy = (bounds.minY + bounds.maxY) / 2
      setCamera({ panX: w / 2 - cx * zoom, panY: h / 2 - cy * zoom, zoom: Math.max(0.02, Math.min(0.45, zoom)) })
    },
    [spec, allocatedSet, ws1Set, ws2Set, mode]
  )

  // 初次打开或切换主树/升华图时自动居中适配
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const target = initialSkill != null && tree.nodes[initialSkill] ? tree.nodes[initialSkill] : null
      fitCamera(target && Boolean(target.ascendancyId) === (mode === 'ascendancy') ? target : null)
    })
    return () => cancelAnimationFrame(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode])

  // 搜索命中时自动聚焦首个匹配节点
  useEffect(() => {
    if (searchMatches.size === 0) return
    const firstId = [...searchMatches][0]
    const n = tree.nodes[firstId]
    if (n) {
      setSelectedSkill(firstId)
      fitCamera(n)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search])

  // Esc 关闭模态
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // 重绘 Canvas
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    renderTreeCanvas(canvas, spec, camera)
  }, [spec, camera])

  const handleWheel = (ev: WheelEvent<HTMLCanvasElement>) => {
    ev.preventDefault()
    const rect = ev.currentTarget.getBoundingClientRect()
    const mx = ev.clientX - rect.left
    const my = ev.clientY - rect.top
    const factor = ev.deltaY < 0 ? 1.16 : 1 / 1.16
    setCamera((c) => {
      const nextZoom = Math.max(0.018, Math.min(0.55, c.zoom * factor))
      const wx = (mx - c.panX) / c.zoom
      const wy = (my - c.panY) / c.zoom
      return { zoom: nextZoom, panX: mx - wx * nextZoom, panY: my - wy * nextZoom }
    })
  }

  const handlePointerDown = (ev: PointerEvent<HTMLCanvasElement>) => {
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

  const handlePointerMove = (ev: PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return
    const dx = ev.clientX - dragRef.current.startX
    const dy = ev.clientY - dragRef.current.startY
    if (Math.hypot(dx, dy) > 4) dragRef.current.moved = true
    setCamera((c) => ({ ...c, panX: dragRef.current.panX + dx, panY: dragRef.current.panY + dy }))
  }

  const handlePointerUp = (ev: PointerEvent<HTMLCanvasElement>) => {
    const wasDrag = dragRef.current.moved
    dragRef.current.active = false
    if (wasDrag) return
    const rect = ev.currentTarget.getBoundingClientRect()
    const mx = ev.clientX - rect.left
    const my = ev.clientY - rect.top
    const { visibleNodes } = buildVisibility(spec)
    let best: PassiveNode | null = null
    let bestDist = 20
    for (const n of visibleNodes) {
      const sx = n.x * camera.zoom + camera.panX
      const sy = n.y * camera.zoom + camera.panY
      const d = Math.hypot(sx - mx, sy - my)
      if (d < bestDist) {
        bestDist = d
        best = n
      }
    }
    setSelectedSkill(best ? best.skill : null)
  }

  const selectedNode = selectedSkill != null ? tree.nodes[selectedSkill] ?? null : null
  const statLines = useMemo(
    () => (showSummary ? summarizePassiveStats(tree, [...stage.passiveNodes, ...stage.ascendancyNodes], lang) : []),
    [showSummary, tree, stage, lang]
  )

  return (
    <div className="bd-tree-modal-backdrop" role="dialog" aria-modal="true" aria-label={tr('builds.passive.title')}>
      <div className="bd-tree-modal">
        {/* 顶部工具条 */}
        <header className="bd-tree-toolbar">
          <div className="bd-tree-toolbar-left">
            <div className="seg" role="tablist">
              {stages.map((st) => (
                <button
                  key={st.stageKey}
                  type="button"
                  className={st.stageKey === stage.stageKey ? 'is-active' : ''}
                  onClick={() => {
                    setStageKey(st.stageKey)
                    onSelectStage?.(st.stageKey)
                  }}
                >
                  {tr(`builds.stage.${st.stageKey}`)}
                </button>
              ))}
            </div>

            <div className="seg">
              <button type="button" className={mode === 'main' ? 'is-active' : ''} onClick={() => setMode('main')}>
                {tr('builds.passive.mainTree')} ({Math.max(0, stage.passiveNodes.length - 1)})
              </button>
              <button type="button" className={mode === 'ascendancy' ? 'is-active' : ''} onClick={() => setMode('ascendancy')}>
                {ascendancyLabel} ({Math.max(0, stage.ascendancyNodes.length - 1)})
              </button>
            </div>

            {mode === 'main' && (
              <div className="seg">
                <button type="button" className={focusOnly ? 'is-active' : ''} onClick={() => setFocusOnly(true)}>
                  {tr('builds.passive.focusMode')}
                </button>
                <button type="button" className={!focusOnly ? 'is-active' : ''} onClick={() => setFocusOnly(false)}>
                  {tr('builds.passive.fullTree')}
                </button>
              </div>
            )}
          </div>

          <div className="bd-tree-toolbar-right">
            <input
              type="search"
              className="input bd-tree-search"
              value={search}
              onChange={(ev) => setSearch(ev.target.value)}
              placeholder={tr('builds.passive.search')}
            />
            {search.trim() && (
              <span className="bd-count-pill">{t('builds.passive.matched', lang, { n: searchMatches.size })}</span>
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
            <button type="button" className="btn" onClick={onClose}>
              {tr('builds.passive.close')} ✕
            </button>
          </div>
        </header>

        {/* 中央交互星图 + 悬浮信息卡片 */}
        <div className="bd-tree-stage">
          <canvas
            ref={canvasRef}
            className="bd-tree-canvas"
            onWheel={handleWheel}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
          />

          <div className="bd-tree-hint">{tr('builds.passive.tapHint')}</div>

          {selectedNode && (
            <aside className="bd-tree-inspector">
              <div className="bd-node-inspect-head">
                <span className="bd-node-inspect-kind">{nodeKindLabel(selectedNode.kind, lang)}</span>
                <button type="button" className="btn" onClick={() => setSelectedSkill(null)}>✕</button>
              </div>
              <div className="bd-tree-inspector-title">{pickNodeName(selectedNode, lang)}</div>
              <div className="bd-node-inspect-en">{selectedNode.name.en} · #{selectedNode.skill}</div>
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
            </aside>
          )}

          {showSummary && (
            <aside className="bd-tree-summary-drawer">
              <div className="bd-node-inspect-head">
                <strong>{tr('builds.passive.statsSummary')}</strong>
                <button type="button" className="btn" onClick={() => setShowSummary(false)}>✕</button>
              </div>
              <ul className="bd-tree-summary-list">
                {statLines.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </aside>
          )}
        </div>
      </div>
    </div>
  )
}
