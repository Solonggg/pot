/**
 * 技能树 / 异界树渲染 + 模拟加点 + 视口交互（受控组件，两视图共用）。
 * 单 <canvas> 底层照 renderer-spec 复刻官网观感：背景 → 中心（职业立绘/MainCircle）→ mastery 特效
 * → 矢量连线（基础灰/可加点脉冲/已加点金-白+蓝紫）→ 节点（图集原生像素）→ 搜索脉冲 → hover 最短路径预览。
 * 命中测试用最近节点（pickNode），tooltip 走官方化 DOM 层（黑底三段头牌 + 蓝紫词缀）。
 * 加点算法照搬 p2db（shortestPath / removeBrokenHashes / reachableSet），5153 节点点击亚毫秒。
 * 搜索脉冲 / 可加点线脉冲 / hover 路径动画由 rAF 连续帧驱动（仅激活时运转）。 author: wangjie
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { TreePayload } from '@shared/trees'
import type { DisplayLang } from '../../lexicon/match'
import {
  buildModel,
  baseHashes,
  isClickable,
  removeBrokenHashes,
  shortestPath,
  reachableSet
} from './model'
import {
  triName,
  triStats,
  matchesQuery,
  tooltipPlaqueType,
  classArtKey,
  ascArtIndex,
  classHighlightAngle,
  type SpriteSheet
} from './frames'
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
  selected: string[]
  onSelectedChange: (next: string[]) => void
  classIndex?: number
  ascId?: string
  query?: string
}

/**
 * 缩放离散档（renderer-spec §2：官网 zoomLevels [0.1246,0.2109,0.2972,0.3835,0.5]）。
 * 增补一档 0.06「总览」便于桌面端看全树（官网无，pot 增强，见 feat 假设列表）。滚轮按档步进。
 */
const ZOOM_LEVELS = [0.06, 0.1246, 0.2109, 0.2972, 0.3835, 0.5]
const MIN_K = ZOOM_LEVELS[0]
const MAX_K = ZOOM_LEVELS[ZOOM_LEVELS.length - 1]

/** 需加载的官网图集 JSON（帧矩形）清单。 */
const SHEET_ASSETS = ['frame', 'skills', 'skills-disabled', 'group-background', 'mastery-effect-active'] as const

/** 就近档：给定 k 取最接近的档索引。 */
function nearestZoomIndex(k: number): number {
  let bi = 0
  let bd = Infinity
  for (let i = 0; i < ZOOM_LEVELS.length; i++) {
    const d = Math.abs(ZOOM_LEVELS[i] - k)
    if (d < bd) {
      bd = d
      bi = i
    }
  }
  return bi
}

interface HoverState {
  id: string
  sx: number
  sy: number
}

/**
 * 树 tooltip 容器内收敛定位（模式照搬 poe-tooltip/usePopupPosition：测实宽高 → 翻转 → 夹紧）。
 * 与 usePopupPosition 差异：树 tip 宽度 min-content 可变、且相对 .tree-graph 容器 absolute（非视口 fixed），
 * 故不直接复用——先按默认位（光标右下偏移）渲染，useLayoutEffect 测得真实 offsetWidth/Height 后：
 * 右缘放不下翻到光标左侧、仍溢出贴右缘内收；下缘放不下翻到光标上方、仍溢出夹紧容器内。
 */
function useTreeTipPos(
  hover: HoverState | null,
  wrapRef: React.RefObject<HTMLDivElement>,
  recalcKey: unknown
): { ref: React.RefObject<HTMLDivElement>; pos: { left: number; top: number } } {
  const GAP = 18
  const MARGIN = 8
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 })
  useLayoutEffect(() => {
    if (!hover) return
    const el = ref.current
    const wrap = wrapRef.current
    if (!el || !wrap) return
    const cw = wrap.clientWidth
    const ch = wrap.clientHeight
    // 绝对定位 + width auto 在靠右缘时会被容器右边界压缩（shrink-to-fit），
    // 先临时归零 left 量取自然宽高再定位（useLayoutEffect 在绘制前跑完，无闪烁）。
    el.style.left = '0px'
    el.style.top = '0px'
    const nw = el.offsetWidth
    const nh = el.offsetHeight
    // 水平：优先光标右侧；放不下翻左；仍溢出贴右缘内收。
    let left = hover.sx + GAP
    if (left + nw + MARGIN > cw) left = hover.sx - GAP - nw
    if (left < MARGIN) left = Math.max(MARGIN, cw - nw - MARGIN)
    // 垂直：优先光标下方；放不下翻上；仍溢出夹紧容器内。
    let top = hover.sy + GAP
    if (top + nh + MARGIN > ch) top = hover.sy - GAP - nh
    if (top < MARGIN) top = Math.max(MARGIN, Math.min(ch - nh - MARGIN, top))
    // 归零量取后立即写回最终位（保险；随后 setPos 触发的重渲染会以相同值再写一次）。
    el.style.left = left + 'px'
    el.style.top = top + 'px'
    setPos({ left, top })
  }, [hover, wrapRef, recalcKey])
  return { ref, pos }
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

  // 当前职业底图资产键（passive）。
  const classBgAsset = useMemo<string | undefined>(() => {
    if (tree !== 'passive' || classIndex === undefined) return undefined
    const slug = classBgSlug(payload.classes[classIndex]?.name?.en)
    const asset = `background-${slug}`
    return payload.spriteAssets?.[asset] ? asset : undefined
  }, [tree, classIndex, payload])

  // ---- 图集 JSON（帧矩形）加载（含当前职业立绘图集）----
  const [sheets, setSheets] = useState<Record<string, SpriteSheet>>({})
  useEffect(() => {
    let alive = true
    const acc: Record<string, SpriteSheet> = {}
    const names = [...SHEET_ASSETS, ...(classBgAsset ? [classBgAsset] : [])]
    const jobs = names.map((name) => {
      const json = payload.spriteAssets?.[name]?.json
      if (!json) return Promise.resolve()
      const src = fxAssetSrc(`tree-sprites/${json}`)
      if (!src) return Promise.resolve()
      return fetch(src)
        .then((r) => r.json())
        .then((j: SpriteSheet) => {
          acc[name] = j
        })
        .catch(() => {})
    })
    void Promise.all(jobs).then(() => {
      if (alive) setSheets(acc)
    })
    return () => {
      alive = false
    }
  }, [payload, classBgAsset])

  const masteryTokens = useMemo<string[]>(() => {
    const sheet = sheets['mastery-effect-active']
    if (!sheet) return []
    const out: string[] = []
    for (const k of Object.keys(sheet.frames)) {
      const m = k.split('/').pop()
      if (m) out.push(m.replace('Pattern.png', '').replace('Mastery', ''))
    }
    return out
  }, [sheets])

  // ---- 加点算法状态 ----
  const base = useMemo(
    () => baseHashes(model, { tree, classIndex, ascId }),
    [model, tree, classIndex, ascId]
  )
  const allocated = useMemo(() => {
    const s = new Set(base)
    for (const id of selected) s.add(id)
    return s
  }, [base, selected])
  // 可见性（renderer-spec 实现要点）：
  //  - root 恒隐；atlas 只隐 root（mastery 作节点保留旧行为）；
  //  - passive：mastery（改由特效层单独绘制）与 mco（isMultipleChoiceOption，官网 skipPath）不作节点；
  //    升华节点仅当前升华可见；unlock 隐藏路径——ascendancy 存在须 ===ascId，nodes 存在须全部已分配。
  const isVisible = useMemo(() => {
    return (id: string): boolean => {
      const n = nodes[id]
      if (!n || n.kind === 'root') return false
      if (tree !== 'passive') return true
      if (n.kind === 'mastery' || n.mco) return false
      if (n.ascendancy && n.ascendancy !== ascId) return false
      if (n.unlock) {
        if (n.unlock.ascendancy && n.unlock.ascendancy !== ascId) return false
        if (n.unlock.nodes && !n.unlock.nodes.every((p) => allocated.has(p))) return false
      }
      return true
    }
  }, [nodes, tree, ascId, allocated])
  const visibleIds = useMemo(() => Object.keys(nodes).filter(isVisible), [nodes, isVisible])
  // mastery 特效独立遍历列表（当前树全部 mastery 节点 id；atlas 亦含，无 masteryEffect/token 命中则不绘制）。
  const masteryIds = useMemo(
    () => Object.keys(nodes).filter((id) => nodes[id].kind === 'mastery'),
    [nodes]
  )
  const reachable = useMemo(() => reachableSet(model, allocated), [model, allocated])
  const hits = useMemo(() => {
    const q = (query ?? '').trim()
    if (!q) return new Set<string>()
    const out = new Set<string>()
    for (const id of visibleIds) if (matchesQuery(nodes[id], q)) out.add(id)
    return out
  }, [query, visibleIds, nodes])

  // 中心图像场景字段（passive）。
  const centerFields = useMemo(() => {
    if (tree !== 'passive' || classIndex === undefined) return {}
    const cls = payload.classes[classIndex]
    const en = cls?.name?.en
    return {
      showCenter: true,
      classArtAsset: classBgAsset,
      classArtFrame: classArtKey(en, ascArtIndex(ascId)) ?? undefined,
      classArtOffsetX: cls?.artOffsetX,
      classArtOffsetY: cls?.artOffsetY,
      classAngle: classHighlightAngle(en)
    }
  }, [tree, classIndex, ascId, payload, classBgAsset])

  // 当前升华条目（renderer-spec §6.2）：供平移锚点 / flavour 文本。
  const curAsc = useMemo(() => {
    if (tree !== 'passive' || classIndex === undefined || !ascId) return undefined
    return payload.classes[classIndex]?.ascendancies?.find((a) => a.id === ascId)
  }, [tree, classIndex, ascId, payload])

  // 升华子树世界平移（renderer-spec §6.2 实现要点）：把升华起点平移到 (-offsetX,-offsetY)，
  // 整棵升华随之搬进中心圆盘。offset 缺省（旧库）→ dx=dy=0 回退原位。
  const ascShift = useMemo(() => {
    if (!ascId) return undefined
    const ids = new Set<string>()
    for (const [id, n] of Object.entries(nodes)) if (n.ascendancy === ascId) ids.add(id)
    if (!ids.size) return undefined
    let dx = 0
    let dy = 0
    const startId = model.ascStart.get(ascId)
    const start = startId ? nodes[startId] : undefined
    if (curAsc?.offsetX != null && curAsc.offsetY != null && start) {
      dx = -curAsc.offsetX - start.x
      dy = -curAsc.offsetY - start.y
    }
    return { ids, dx, dy }
  }, [ascId, nodes, model, curAsc])

  // 升华 flavour 文本场景字段。
  const ascFlavour = useMemo(() => {
    const f = curAsc?.flavour
    if (!f?.text) return undefined
    return { text: f.text, colour: f.colour, rect: f.rect }
  }, [curAsc])

  // ---- 视口 ----
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ w: 1000, h: 700 })
  const [vp, setVp] = useState<Viewport>({ k: 0.2109, x: 0, y: 0 })
  const vpRef = useRef(vp)
  vpRef.current = vp
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1

  // ---- 悬浮 tooltip + hover 最短路径预览 ----
  const [hover, setHover] = useState<HoverState | null>(null)
  const hoverPath = useMemo<string[] | undefined>(() => {
    if (!hover) return undefined
    const n = nodes[hover.id]
    if (!n || allocated.has(hover.id) || !isClickable(n)) return undefined
    if (tree === 'passive' && n.ascendancy && n.ascendancy !== ascId) return undefined
    const path = shortestPath(model, hover.id, allocated)
    return path.length ? path : undefined
  }, [hover, nodes, allocated, model, tree, ascId])

  // ---- canvas 重绘调度（rAF 一次性 + 连续动画）----
  const sceneRef = useRef<{ vp: Viewport; size: { w: number; h: number }; scene: CanvasScene } | null>(
    null
  )
  const storeRef = useRef<ImageStore | null>(null)

  const renderCanvas = useCallback(
    (t: number): void => {
      const cv = canvasRef.current
      const s = sceneRef.current
      const store = storeRef.current
      if (!cv || !s || !store) return
      const ctx = cv.getContext('2d')
      if (!ctx) return
      drawTreeCanvas(ctx, dpr, s.vp, s.size, s.scene, store, t)
    },
    [dpr]
  )
  const renderRef = useRef(renderCanvas)
  renderRef.current = renderCanvas
  const schedulerRef = useRef<DrawScheduler | null>(null)
  if (!schedulerRef.current)
    schedulerRef.current = createDrawScheduler(() => renderRef.current(performance.now()))
  const scheduleDraw = useCallback((): void => schedulerRef.current?.schedule(), [])

  if (!storeRef.current) storeRef.current = createImageStore(() => scheduleDraw())

  // 连续动画：搜索命中或 hover 路径激活时逐帧重绘（脉冲动画）；否则静止（一次性 scheduleDraw）。
  const animating = hits.size > 0 || !!hoverPath
  const animRef = useRef<number | null>(null)
  useEffect(() => {
    if (!animating) return
    let alive = true
    const loop = (): void => {
      if (!alive) return
      renderRef.current(performance.now())
      animRef.current = requestAnimationFrame(loop)
    }
    animRef.current = requestAnimationFrame(loop)
    return () => {
      alive = false
      if (animRef.current != null) cancelAnimationFrame(animRef.current)
      animRef.current = null
    }
  }, [animating])

  // 每次相关输入变化：刷新 sceneRef 并安排一次重绘。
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
        masteryIds,
        ascShift,
        ascFlavour,
        hoverPath,
        ...centerFields,
        skillsSheet: sheets['skills'],
        disabledSheet: sheets['skills-disabled'],
        groupBgSheet: sheets['group-background'],
        frameSheet: sheets['frame'],
        masterySheet: sheets['mastery-effect-active'],
        classArtSheet: classBgAsset ? sheets[classBgAsset] : undefined,
        masteryTokens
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
    masteryIds,
    ascShift,
    ascFlavour,
    hoverPath,
    centerFields,
    classBgAsset,
    sheets,
    masteryTokens,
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

  useEffect(() => () => schedulerRef.current?.cancel(), [])

  useLayoutEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const measure = (): void => setSize({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const centerOn = (nx: number, ny: number, k: number): void => {
    const el = wrapRef.current
    const w = el?.clientWidth ?? size.w
    const h = el?.clientHeight ?? size.h
    setVp({ k, x: w / 2 - nx * k, y: h / 2 - ny * k })
  }

  // 初始 / 切树 / 切职业：passive 居中职业起点，atlas 居中 root。
  useEffect(() => {
    if (tree === 'atlas') {
      centerOn(0, 0, 0.2109)
      return
    }
    const startId = classIndex !== undefined ? model.classStart.get(classIndex) : undefined
    const n = startId ? nodes[startId] : undefined
    if (n) centerOn(n.x, n.y, 0.2109)
    else centerOn(0, 0, 0.1246)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree, classIndex, model])

  // 切升华：居中到升华子树平移后的位置。offset 存在 → 居中 (-offsetX,-offsetY)（中心圆盘内）；
  // 缺省 → 回退居中升华起点原坐标（renderer-spec §6.2 实现要点）。
  useEffect(() => {
    if (tree !== 'passive' || !ascId) return
    if (curAsc?.offsetX != null && curAsc.offsetY != null) {
      centerOn(-curAsc.offsetX, -curAsc.offsetY, 0.3835)
      return
    }
    const sId = model.ascStart.get(ascId)
    const n = sId ? nodes[sId] : undefined
    if (n) centerOn(n.x, n.y, 0.3835)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ascId])

  // 滚轮缩放：按离散档步进（renderer-spec §2），以鼠标为中心。
  useEffect(() => {
    const el = canvasRef.current
    if (!el) return
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      const rect = el.getBoundingClientRect()
      const mx = e.clientX - rect.left
      const my = e.clientY - rect.top
      const cur = vpRef.current
      const idx = nearestZoomIndex(cur.k)
      const nextIdx = e.deltaY < 0 ? Math.min(ZOOM_LEVELS.length - 1, idx + 1) : Math.max(0, idx - 1)
      const nk = Math.min(MAX_K, Math.max(MIN_K, ZOOM_LEVELS[nextIdx]))
      if (nk === cur.k) return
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
    const id = pickNode(e.clientX - rect.left, e.clientY - rect.top, vpRef.current, {
      payload,
      visibleIds,
      ascShift
    })
    if (id) handleNodeClick(id)
  }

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

  const onMouseMove = (e: React.MouseEvent): void => {
    if (drag.current?.moved) {
      if (hover) setHover(null)
      return
    }
    const rect = canvasRef.current?.getBoundingClientRect()
    if (!rect) return
    const lx = e.clientX - rect.left
    const ly = e.clientY - rect.top
    const id = pickNode(lx, ly, vpRef.current, { payload, visibleIds, ascShift })
    if (id && nodes[id]) setHover({ id, sx: lx, sy: ly })
    else if (hover) setHover(null)
  }

  const hoverNode = hover ? nodes[hover.id] : null
  const plaque = hoverNode ? tooltipPlaqueType(hoverNode) : 'normal'
  const tipName = hoverNode ? triName(hoverNode.name, lang) || hoverNode.id || '' : ''
  const tipStats = hoverNode ? triStats(hoverNode.stats, lang) : []
  // tooltip 容器内收敛定位（recalcKey=悬浮节点 id：内容变则重量）。
  const tip = useTreeTipPos(hover, wrapRef, hover?.id)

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
      {hoverNode && (tipName || tipStats.length > 0) && (
        <div
          ref={tip.ref}
          className={`skill-popup skill-popup--${plaque}`}
          style={{ left: tip.pos.left, top: tip.pos.top }}
        >
          {tipName && (
            <div className="skill-popup__header">
              <div className="skill-popup__header-line">{tipName}</div>
            </div>
          )}
          {tipStats.length > 0 && (
            <div className="skill-popup__content">
              {tipStats.map((line, i) => (
                <div key={i} className="skill-popup__mod">
                  {line}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
