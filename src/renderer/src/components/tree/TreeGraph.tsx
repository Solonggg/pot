/**
 * 技能树 / 异界树渲染 + 模拟加点 + 视口交互（受控组件，两视图共用）。
 * 单 <canvas> 底层还原官网观感：背景平铺 → 群组底图 → 职业底图 → 纹理连线（line.json 三态）
 * → 节点图标（skills / skills-disabled 图集亮/暗态，回退 tree-icons + 灰度）→ 节点框（frame.json 三态）
 * → 搜索圈。命中测试用最近节点（pickNode），tooltip 走 DOM 层。平移/缩放 rAF 节流重绘，加点/搜索变化重绘。
 * 加点算法照搬 p2db（shortestPath / removeBrokenHashes / reachableSet），5153 节点点击亚毫秒。
 * author: wangjie
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { TreePayload, TreeNode } from '@shared/trees'
import type { DisplayLang } from '../../lexicon/match'
import {
  buildModel,
  baseHashes,
  isClickable,
  removeBrokenHashes,
  shortestPath,
  reachableSet
} from './model'
import { triName, triStats, matchesQuery, type SpriteSheet } from './frames'
import { classBgSlug } from './sprites'
import {
  createDrawScheduler,
  createImageStore,
  drawTreeCanvas,
  pickNode,
  type CanvasScene,
  type DrawScheduler,
  type ImageStore,
  type Viewport
} from './canvas'
import { fxAssetSrc } from '../../lib/icon'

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

/** 需加载的官网图集 JSON（帧矩形）清单——canvas 连线/图标/框/群组底图用。 */
const SHEET_ASSETS = ['frame', 'line', 'skills', 'skills-disabled', 'group-background'] as const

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

  // ---- 图集 JSON（帧矩形）加载 ----
  const [sheets, setSheets] = useState<Record<string, SpriteSheet>>({})
  useEffect(() => {
    let alive = true
    const jobs: Promise<void>[] = []
    const acc: Record<string, SpriteSheet> = {}
    for (const name of SHEET_ASSETS) {
      const json = payload.spriteAssets?.[name]?.json
      if (!json) continue
      const src = fxAssetSrc(`tree-sprites/${json}`)
      if (!src) continue
      jobs.push(
        fetch(src)
          .then((r) => r.json())
          .then((j: SpriteSheet) => {
            acc[name] = j
          })
          .catch(() => {})
      )
    }
    void Promise.all(jobs).then(() => {
      if (alive) setSheets(acc)
    })
    return () => {
      alive = false
    }
  }, [payload])

  // ---- 加点算法状态 ----
  const base = useMemo(
    () => baseHashes(model, { tree, classIndex, ascId }),
    [model, tree, classIndex, ascId]
  )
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

  // 职业起点节点 + 职业底图资产键（passive）。
  const classStartNode = useMemo<TreeNode | undefined>(() => {
    if (tree !== 'passive' || classIndex === undefined) return undefined
    const id = model.classStart.get(classIndex)
    return id ? nodes[id] : undefined
  }, [tree, classIndex, model, nodes])
  const classBgAsset = useMemo<string | undefined>(() => {
    if (tree !== 'passive' || classIndex === undefined) return undefined
    const slug = classBgSlug(payload.classes[classIndex]?.name?.en)
    const asset = `background-${slug}`
    return payload.spriteAssets?.[asset] ? asset : undefined
  }, [tree, classIndex, payload])

  // ---- 视口 ----
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ w: 1000, h: 700 })
  const [vp, setVp] = useState<Viewport>({ k: 0.18, x: 0, y: 0 })
  const vpRef = useRef(vp)
  vpRef.current = vp
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1

  // ---- canvas 重绘调度（rAF 节流，createDrawScheduler：cancel 复位守卫，StrictMode 双跑安全）----
  const sceneRef = useRef<{ vp: Viewport; size: { w: number; h: number }; scene: CanvasScene } | null>(
    null
  )
  const storeRef = useRef<ImageStore | null>(null)

  const renderCanvas = useCallback((): void => {
    const cv = canvasRef.current
    const s = sceneRef.current
    const store = storeRef.current
    if (!cv || !s || !store) return
    const ctx = cv.getContext('2d')
    if (!ctx) return
    drawTreeCanvas(ctx, dpr, s.vp, s.size, s.scene, store)
  }, [dpr])

  // 经 ref 转发最新 renderCanvas，调度器实例全生命周期唯一（cancel/schedule 状态自洽）。
  const renderRef = useRef(renderCanvas)
  renderRef.current = renderCanvas
  const schedulerRef = useRef<DrawScheduler | null>(null)
  if (!schedulerRef.current) schedulerRef.current = createDrawScheduler(() => renderRef.current())
  const scheduleDraw = useCallback((): void => schedulerRef.current?.schedule(), [])

  if (!storeRef.current) storeRef.current = createImageStore(() => scheduleDraw())

  // 每次相关输入变化：刷新 sceneRef 并安排重绘。
  useEffect(() => {
    sceneRef.current = {
      vp,
      size,
      scene: {
        payload,
        model,
        tree,
        allocated,
        reachable,
        hits,
        isVisible,
        visibleIds,
        classStartNode,
        classBgAsset,
        lineSheet: sheets['line'],
        skillsSheet: sheets['skills'],
        disabledSheet: sheets['skills-disabled'],
        groupBgSheet: sheets['group-background'],
        frameSheet: sheets['frame']
      }
    }
    scheduleDraw()
  }, [
    vp,
    size,
    payload,
    model,
    tree,
    allocated,
    reachable,
    hits,
    isVisible,
    visibleIds,
    classStartNode,
    classBgAsset,
    sheets,
    scheduleDraw
  ])

  // canvas 像素尺寸（含 dpr）随容器/dpr 变化。
  useEffect(() => {
    const cv = canvasRef.current
    if (!cv) return
    cv.width = Math.max(1, Math.round(size.w * dpr))
    cv.height = Math.max(1, Math.round(size.h * dpr))
    cv.style.width = size.w + 'px'
    cv.style.height = size.h + 'px'
    scheduleDraw()
  }, [size, dpr, scheduleDraw])

  // 卸载/StrictMode 双跑清理：cancel 内部会复位 id，二次挂载后 schedule 仍可正常排帧。
  useEffect(() => () => schedulerRef.current?.cancel(), [])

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

  /** 视口居中到某世界坐标（给定缩放）。 */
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
    const el = canvasRef.current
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

  // ---- 拖拽平移 + 点击加点 ----
  const drag = useRef<{ down: boolean; moved: boolean; px: number; py: number } | null>(null)

  const onPointerDown = (e: React.PointerEvent): void => {
    drag.current = { down: true, moved: false, px: e.clientX, py: e.clientY }
    ;(e.currentTarget as HTMLCanvasElement).setPointerCapture?.(e.pointerId)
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
    const rect = canvasRef.current?.getBoundingClientRect()
    if (!rect) return
    const id = pickNode(e.clientX - rect.left, e.clientY - rect.top, vpRef.current, { payload, visibleIds })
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
    const rect = canvasRef.current?.getBoundingClientRect()
    if (!rect) return
    const id = pickNode(e.clientX - rect.left, e.clientY - rect.top, vpRef.current, { payload, visibleIds })
    if (id && nodes[id]) setHover({ id, sx: e.clientX, sy: e.clientY })
    else if (hover) setHover(null)
  }

  const hoverNode = hover ? nodes[hover.id] : null

  return (
    <div className="tree-graph" ref={wrapRef}>
      <canvas
        ref={canvasRef}
        className="tree-canvas"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onMouseMove={onMouseMove}
        onMouseLeave={() => setHover(null)}
      />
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
