/**
 * 技能树 / 异界树 SVG 渲染 + 模拟加点 + 视口交互（受控组件，两视图共用）。
 * 分层：背景平铺 → 连线（暗/亮）→ 图标 → 边框帧 → 分配态叠加（帧/金环/可达微亮/搜索描边）。
 * 静态层（背景/连线/图标/未分配帧）随 payload+可见性记忆化，加点仅重算体量很小的叠加层，
 * 5153 节点一次渲染、点击亚毫秒（BFS O(V+E)）。树画布为游戏观感还原区，允许贴近官网原色。
 * 渲染/交互算法照搬 p2db 树渲染器（setDefs/drawLines/nodeClick/shortestPath/removeBrokenHashes）。
 * author: wangjie
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { TreePayload } from '@shared/trees'
import type { DisplayLang } from '../../lexicon/match'
import { fxAssetSrc } from '../../lib/icon'
import {
  buildModel,
  baseHashes,
  isClickable,
  removeBrokenHashes,
  shortestPath,
  reachableSet
} from './model'
import {
  ALL_FRAME_KEYS,
  frameKey,
  frameDiameter,
  ICON_D,
  RING_D,
  triName,
  triStats,
  matchesQuery,
  type SpriteSheet
} from './frames'

export interface TreeGraphProps {
  payload: TreePayload
  lang: DisplayLang
  tree: 'passive' | 'atlas'
  /** 已选节点 id（受控）。 */
  selected: string[]
  onSelectedChange: (next: string[]) => void
  /** passive：当前职业索引。 */
  classIndex?: number
  /** passive：当前升华 id（如 'Monk3'）；无升华为 undefined。 */
  ascId?: string
  /** 搜索高亮（三语 name/stats 包含即命中）。 */
  query?: string
}

/** 缩放范围（山寨 imageZoomLevels 区间外扩，容纳「看全树」到「贴脸」）。 */
const MIN_K = 0.02
const MAX_K = 0.6
/** 背景平铺瓦片边长（树坐标单位）。 */
const BG_TILE = 900

/** symbol id 安全化（帧键含冒号）。 */
const symId = (key: string): string => 'trf_' + key.replace(/[^a-z0-9]/gi, '_')

interface Viewport {
  k: number
  x: number
  y: number
}

/** 悬浮态：节点 id + 屏幕坐标。 */
interface HoverState {
  id: string
  sx: number
  sy: number
}

export function TreeGraph({
  payload,
  lang,
  tree,
  selected,
  onSelectedChange,
  classIndex,
  ascId,
  query
}: TreeGraphProps): JSX.Element {
  const model = useMemo(() => buildModel(payload), [payload])
  const nodes = payload.nodes

  const [frameSheet, setFrameSheet] = useState<SpriteSheet | null>(null)
  const [bgSheet, setBgSheet] = useState<SpriteSheet | null>(null)

  const frameImg = payload.spriteAssets?.['frame']?.image
  const bgImg = payload.spriteAssets?.['background']?.image

  // 拉取需要的雪碧图 JSON（帧矩形 + 背景尺寸）；失败静默（帧退化为无边框）。
  useEffect(() => {
    let alive = true
    const jobs: Promise<void>[] = []
    const frameJson = payload.spriteAssets?.['frame']?.json
    const bgJson = payload.spriteAssets?.['background']?.json
    if (frameJson) {
      const src = fxAssetSrc(`tree-sprites/${frameJson}`)
      if (src)
        jobs.push(
          fetch(src)
            .then((r) => r.json())
            .then((j: SpriteSheet) => {
              if (alive) setFrameSheet(j)
            })
            .catch(() => {})
        )
    }
    if (bgJson) {
      const src = fxAssetSrc(`tree-sprites/${bgJson}`)
      if (src)
        jobs.push(
          fetch(src)
            .then((r) => r.json())
            .then((j: SpriteSheet) => {
              if (alive) setBgSheet(j)
            })
            .catch(() => {})
        )
    }
    void Promise.all(jobs)
    return () => {
      alive = false
    }
  }, [payload])

  // 基础常驻集合（职业起点 + 升华起点 / atlas root 邻居）。
  const base = useMemo(
    () => baseHashes(model, { tree, classIndex, ascId }),
    [model, tree, classIndex, ascId]
  )

  // 可见性：passive 只显当前升华的升华节点（未选升华则全部隐藏），其余全显；atlas 全显。
  const isVisible = useMemo(() => {
    return (id: string): boolean => {
      const n = nodes[id]
      if (!n) return false
      if (n.kind === 'root') return false
      if (n.ascendancy) return tree === 'passive' && n.ascendancy === ascId
      return true
    }
  }, [nodes, tree, ascId])

  const visibleIds = useMemo(() => Object.keys(nodes).filter(isVisible), [nodes, isVisible])

  const allocated = useMemo(() => {
    const s = new Set(base)
    for (const id of selected) s.add(id)
    return s
  }, [base, selected])
  const reachable = useMemo(() => reachableSet(model, allocated), [model, allocated])
  const hits = useMemo(() => {
    const q = (query ?? '').trim()
    if (!q) return new Set<string>()
    const out = new Set<string>()
    for (const id of visibleIds) if (matchesQuery(nodes[id], q)) out.add(id)
    return out
  }, [query, visibleIds, nodes])

  // ---- 视口 ----
  const wrapRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState({ w: 1000, h: 700 })
  const [vp, setVp] = useState<Viewport>({ k: 0.18, x: 0, y: 0 })
  const vpRef = useRef(vp)
  vpRef.current = vp

  // 容器尺寸测量（首帧 + ResizeObserver）。
  useLayoutEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const measure = (): void => setSize({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  /** 视口居中到某节点（给定缩放）。 */
  const centerOn = (nx: number, ny: number, k: number): void => {
    const el = wrapRef.current
    const w = el?.clientWidth ?? size.w
    const h = el?.clientHeight ?? size.h
    setVp({ k, x: w / 2 - nx * k, y: h / 2 - ny * k })
  }

  // 初始 / 切树 / 切职业：passive 居中职业起点，atlas 居中 root。
  useEffect(() => {
    if (tree === 'atlas') {
      centerOn(0, 0, 0.22)
      return
    }
    const startId = classIndex !== undefined ? model.classStart.get(classIndex) : undefined
    const n = startId ? nodes[startId] : undefined
    if (n) centerOn(n.x, n.y, 0.16)
    else centerOn(0, 0, 0.12)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree, classIndex, model])

  // 切升华：居中升华区。
  useEffect(() => {
    if (tree !== 'passive' || !ascId) return
    const sId = model.ascStart.get(ascId)
    const n = sId ? nodes[sId] : undefined
    if (n) centerOn(n.x, n.y, 0.34)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ascId])

  // 滚轮缩放（以鼠标为中心）；原生监听以便 preventDefault（React onWheel 为被动）。
  useEffect(() => {
    const el = svgRef.current
    if (!el) return
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      const mx = e.clientX - rect.left
      const my = e.clientY - rect.top
      const cur = vpRef.current
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15
      const nk = Math.min(MAX_K, Math.max(MIN_K, cur.k * factor))
      const wx = (mx - cur.x) / cur.k
      const wy = (my - cur.y) / cur.k
      setVp({ k: nk, x: mx - wx * nk, y: my - wy * nk })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // ---- 拖拽平移 + 点击加点（区分：位移超阈值判定为拖拽，否则视作点击）----
  const drag = useRef<{ down: boolean; moved: boolean; px: number; py: number } | null>(null)

  const onPointerDown = (e: React.PointerEvent): void => {
    drag.current = { down: true, moved: false, px: e.clientX, py: e.clientY }
    ;(e.currentTarget as SVGSVGElement).setPointerCapture?.(e.pointerId)
  }
  const onPointerMove = (e: React.PointerEvent): void => {
    const d = drag.current
    if (!d?.down) return
    const dx = e.clientX - d.px
    const dy = e.clientY - d.py
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    d.moved = true
    d.px = e.clientX
    d.py = e.clientY
    setVp((v) => ({ ...v, x: v.x + dx, y: v.y + dy }))
  }
  const onPointerUp = (e: React.PointerEvent): void => {
    const d = drag.current
    drag.current = null
    if (!d || d.moved) return
    const id = (e.target as Element)?.getAttribute?.('data-node-id')
    if (id) handleNodeClick(id)
  }

  /** 点击节点：已选→取消并清断链；未选→最短路径补齐。base 节点不可切换。 */
  const handleNodeClick = (id: string): void => {
    const node = nodes[id]
    if (!isClickable(node)) return
    if (tree === 'passive' && node.ascendancy && node.ascendancy !== ascId) return
    if (base.has(id)) return
    const sel = new Set(selected)
    if (sel.has(id)) {
      sel.delete(id)
      const kept = removeBrokenHashes(model, base, sel)
      onSelectedChange([...kept])
      return
    }
    const path = shortestPath(model, id, allocated)
    if (!path.length) return
    for (const p of path) if (!base.has(p)) sel.add(p)
    onSelectedChange([...sel])
  }

  // ---- 悬浮 tooltip ----
  const [hover, setHover] = useState<HoverState | null>(null)
  const onMouseMove = (e: React.MouseEvent): void => {
    if (drag.current?.moved) {
      if (hover) setHover(null)
      return
    }
    const id = (e.target as Element)?.getAttribute?.('data-node-id')
    if (id && nodes[id]) setHover({ id, sx: e.clientX, sy: e.clientY })
    else if (hover) setHover(null)
  }

  // ---- 静态层（背景/连线/图标/未分配帧），随 payload+可见性记忆化 ----
  const frameSrc = frameImg ? fxAssetSrc(`tree-sprites/${frameImg}`) : undefined
  const bgSrc = bgImg ? fxAssetSrc(`tree-sprites/${bgImg}`) : undefined

  const connections = useMemo(() => {
    const els: JSX.Element[] = []
    for (const [key, d] of model.edgePath) {
      const pair = model.edgePair.get(key)
      if (!pair) continue
      if (!isVisible(pair[0]) || !isVisible(pair[1])) continue
      els.push(<path key={key} d={d} className="tconn" />)
    }
    return els
  }, [model, isVisible])

  const icons = useMemo(() => {
    const els: JSX.Element[] = []
    for (const id of visibleIds) {
      const n = nodes[id]
      const d = ICON_D[n.kind] || 46
      if (n.icon) {
        const src = fxAssetSrc(`tree-icons/${n.icon}`)
        els.push(
          <image
            key={id}
            data-node-id={id}
            className="tnode-icon"
            href={src}
            x={n.x - d / 2}
            y={n.y - d / 2}
            width={d}
            height={d}
          />
        )
      } else {
        // 无图标节点仍需命中区（透明圆）。
        els.push(
          <circle key={id} data-node-id={id} className="tnode-hit" cx={n.x} cy={n.y} r={d / 2} />
        )
      }
    }
    return els
  }, [visibleIds, nodes])

  const baseFrames = useMemo(() => {
    if (!frameSheet) return null
    const els: JSX.Element[] = []
    for (const id of visibleIds) {
      const n = nodes[id]
      const key = frameKey(n, 'un')
      if (!key || !frameSheet.frames[key]) continue
      const d = frameDiameter(n)
      els.push(
        <use
          key={id}
          href={`#${symId(key)}`}
          x={n.x - d / 2}
          y={n.y - d / 2}
          width={d}
          height={d}
        />
      )
    }
    return els
  }, [visibleIds, nodes, frameSheet])

  // ---- 叠加层（加点态，体量小）----
  const allocEdges = useMemo(() => {
    const els: JSX.Element[] = []
    for (const [key, d] of model.edgePath) {
      const pair = model.edgePair.get(key)
      if (!pair) continue
      if (allocated.has(pair[0]) && allocated.has(pair[1])) {
        els.push(<path key={key} d={d} className="tconn-on" />)
      }
    }
    return els
  }, [model, allocated])

  const allocFrames = useMemo(() => {
    const els: JSX.Element[] = []
    const emit = (id: string, state: 'alloc' | 'can'): void => {
      const n = nodes[id]
      const key = frameKey(n, state)
      if (key && frameSheet?.frames[key]) {
        const d = frameDiameter(n)
        els.push(
          <use
            key={`${state}-${id}`}
            href={`#${symId(key)}`}
            x={n.x - d / 2}
            y={n.y - d / 2}
            width={d}
            height={d}
          />
        )
      } else {
        // 无帧类（normal/mastery）用金环 / 微亮环。
        const r = (RING_D[n.kind] || RING_D.normal) / 2
        els.push(
          <circle
            key={`${state}-${id}`}
            className={state === 'alloc' ? 'tring-on' : 'tring-can'}
            cx={n.x}
            cy={n.y}
            r={r}
          />
        )
      }
    }
    for (const id of reachable) if (isVisible(id)) emit(id, 'can')
    for (const id of allocated) if (isVisible(id)) emit(id, 'alloc')
    return els
  }, [allocated, reachable, nodes, frameSheet, isVisible])

  const searchRings = useMemo(() => {
    if (!hits.size) return null
    const els: JSX.Element[] = []
    for (const id of hits) {
      const n = nodes[id]
      const r = (ICON_D[n.kind] || 46) / 2 + 14
      els.push(<circle key={id} className="tsearch" cx={n.x} cy={n.y} r={r} />)
    }
    return els
  }, [hits, nodes])

  const bgW = payload.max_x - payload.min_x
  const bgH = payload.max_y - payload.min_y

  const hoverNode = hover ? nodes[hover.id] : null

  return (
    <div className="tree-graph" ref={wrapRef}>
      <svg
        ref={svgRef}
        className="tree-svg"
        width="100%"
        height="100%"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onMouseMove={onMouseMove}
        onMouseLeave={() => setHover(null)}
      >
        <defs>
          {bgSrc && bgSheet && (
            <pattern id="treeBg" patternUnits="userSpaceOnUse" width={BG_TILE} height={BG_TILE}>
              <image href={bgSrc} x={0} y={0} width={BG_TILE} height={BG_TILE} />
            </pattern>
          )}
          {frameSheet &&
            frameSrc &&
            ALL_FRAME_KEYS.map((key) => {
              const f = frameSheet.frames[key]
              if (!f) return null
              const { x, y, w, h } = f.frame
              return (
                <symbol key={key} id={symId(key)} viewBox={`${x} ${y} ${w} ${h}`}>
                  <image
                    href={frameSrc}
                    x={0}
                    y={0}
                    width={frameSheet.meta.size.w}
                    height={frameSheet.meta.size.h}
                  />
                </symbol>
              )
            })}
        </defs>
        <g transform={`translate(${vp.x} ${vp.y}) scale(${vp.k})`}>
          {bgSrc && bgSheet && (
            <rect
              className="tree-bg"
              x={payload.min_x}
              y={payload.min_y}
              width={bgW}
              height={bgH}
              fill="url(#treeBg)"
            />
          )}
          <g className="tree-conn-layer">{connections}</g>
          <g className="tree-conn-on-layer">{allocEdges}</g>
          <g className="tree-search-layer">{searchRings}</g>
          <g className="tree-frame-layer">{baseFrames}</g>
          <g className="tree-alloc-layer">{allocFrames}</g>
          <g className="tree-icon-layer">{icons}</g>
        </g>
      </svg>

      {hoverNode && (
        <div
          className="tree-tip"
          style={{
            left: Math.min(hover!.sx + 16, (wrapRef.current?.clientWidth ?? 9999) - 20),
            top: hover!.sy + 14
          }}
        >
          <div className="tree-tip-name">{triName(hoverNode.name, lang) || hoverNode.id || ''}</div>
          {triStats(hoverNode.stats, lang).map((line, i) => (
            <div key={i} className="tree-tip-stat">
              {line}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
