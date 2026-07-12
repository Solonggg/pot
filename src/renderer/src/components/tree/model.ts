/**
 * 技能树纯逻辑层：邻接组装 + 连线路径几何 + 加点算法（最短路径 / 断链清理 / 可达集）。
 * 全部无 React 依赖，照搬 p2db 树渲染器 setInOut / drawLines / shortestPath /
 * removeBrokenHashes / isClickable / isPassable 的逻辑，改写为不可变 TS 版本。
 * author: wangjie
 */
import type { TreeNode, TreePayload } from '@shared/trees'

/**
 * 连线几何原语（canvas 纹理连线用）：直线或圆弧。圆弧用 SVG 端点参数（r + sweep，largeArc 恒 0），
 * 由 geom.tessellateArc 细分为折线点串。edgeOrbit≠0 与同组同轨两类弧统一为此原语。
 */
export type EdgeGeom =
  | { arc: false; ax: number; ay: number; bx: number; by: number }
  | { arc: true; ax: number; ay: number; bx: number; by: number; r: number; sweep: 0 | 1 }

/** 预处理模型：无向邻接 + 职业/升华起点索引 + 连线几何缓存。 */
export interface TreeModel {
  payload: TreePayload
  /** 无向邻接（out ∪ 反向 out，去重）。 */
  inOut: Map<string, string[]>
  /** 职业索引 → 起点节点 id（classStartIndex 可为数组，一节点服务多职业）。 */
  classStart: Map<number, string>
  /** 升华 id（如 'Monk3'）→ 升华起点节点 id。 */
  ascStart: Map<string, string>
  /** 连线：sortedPairKey → 几何原语（直线 / 圆弧）。 */
  edgeGeom: Map<string, EdgeGeom>
  /** 连线端点对（用于判定连线三态）：key → [a,b]。 */
  edgePair: Map<string, [string, string]>
}

/** 连线去重键：小 id 在前。 */
export function connectKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`
}

/**
 * 节点可点击：有 skill、非升华起点、非职业起点、非专精（root 无 skill 亦不可点）。
 * 官网 mastery 不可点/不可 hover（renderer-spec §4/§8）——排除后连带 hover/点击/最短路径终点天然失效。
 */
export function isClickable(n: TreeNode | undefined): boolean {
  if (!n) return false
  return (
    !!n.skill &&
    n.kind !== 'ascendancyStart' &&
    n.kind !== 'mastery' &&
    n.classStartIndex === undefined
  )
}

/** 节点可通行（可作路径中转）：等同可点击（mastery 已在 isClickable 排除，保留语义显式）。 */
export function isPassable(n: TreeNode | undefined): boolean {
  if (!n) return false
  return isClickable(n) && n.kind !== 'mastery'
}

/**
 * 连线绘制跳过规则（renderer-spec §3.1，按数据单向 out 方向 from→to）：
 *  - from 为职业起点（classStart）→ 跳过（起点视觉由中心圆盘承担，不画放射线）；
 *  - to 为职业起点 / 升华起点 / 污秽（blighted）节点 → 跳过；
 *  - 任一端为多选项（mco）或隐藏连线（hideConn）节点 → 跳过。
 * 仅影响绘制几何（edgeGeom），不影响 inOut 邻接拓扑（加点算法仍从起点邻接出发）。
 */
export function shouldSkipEdge(from: TreeNode, to: TreeNode): boolean {
  if (from.kind === 'classStart') return true
  if (to.kind === 'classStart' || to.kind === 'ascendancyStart') return true
  if (to.blighted) return true
  if (from.mco || to.mco) return true
  if (from.hideConn || to.hideConn) return true
  return false
}

/**
 * 连线几何（照搬 p2db drawLines 的分支）：
 *  - 同组同轨 → 沿轨道弧线，扫掠方向由 orbitIndex 差决定；
 *  - edge.orbit≠0 且 orbitRadii[abs] 存在 → 弧线，方向由 orbit 正负；
 *  - 否则直线。
 * 跨升华边界 / 端点为专精 / 缺坐标的连线跳过（返回 null）。
 */
function buildEdgeGeom(
  a: TreeNode,
  b: TreeNode,
  edgeOrbit: number,
  payload: TreePayload
): EdgeGeom | null {
  if (a.ascendancy !== b.ascendancy) return null
  if (b.kind === 'mastery' || a.kind === 'mastery') return null
  const { orbitRadii, skillsPerOrbit } = payload.constants
  if (a.group === b.group && a.orbit === b.orbit) {
    const r = orbitRadii[a.orbit]
    const count = skillsPerOrbit[a.orbit]
    if (r && count) {
      const diff = (a.orbitIndex - b.orbitIndex + count) % count
      const sweep: 0 | 1 = count / 2 < diff ? 1 : 0
      return { arc: true, ax: a.x, ay: a.y, bx: b.x, by: b.y, r, sweep }
    }
  }
  if (edgeOrbit !== 0) {
    const r = orbitRadii[Math.abs(edgeOrbit)]
    if (r) {
      const sweep: 0 | 1 = edgeOrbit > 0 ? 0 : 1
      return { arc: true, ax: a.x, ay: a.y, bx: b.x, by: b.y, r, sweep }
    }
  }
  return { arc: false, ax: a.x, ay: a.y, bx: b.x, by: b.y }
}

/** 组装模型（一次性，随 payload 记忆化）。 */
export function buildModel(payload: TreePayload): TreeModel {
  const inOut = new Map<string, string[]>()
  const add = (from: string, to: string): void => {
    let arr = inOut.get(from)
    if (!arr) inOut.set(from, (arr = []))
    if (!arr.includes(to)) arr.push(to)
  }
  const edgeGeom = new Map<string, EdgeGeom>()
  const edgePair = new Map<string, [string, string]>()

  for (const [id, node] of Object.entries(payload.nodes)) {
    for (const e of node.out) {
      const tid = e.id
      const to = payload.nodes[tid]
      if (!to) continue
      // 拓扑：inOut 无条件双向登记（加点算法依赖完整邻接，不受绘制跳过影响）。
      add(id, tid)
      add(tid, id)
      const key = connectKey(id, tid)
      // 绘制几何：已由反向边登记则不重算；命中跳过规则的有向边不产生几何。
      if (edgeGeom.has(key)) continue
      if (shouldSkipEdge(node, to)) continue
      const g = buildEdgeGeom(node, to, e.orbit, payload)
      if (g) {
        edgeGeom.set(key, g)
        edgePair.set(key, [id, tid])
      }
    }
  }

  const classStart = new Map<number, string>()
  const ascStart = new Map<string, string>()
  for (const [id, node] of Object.entries(payload.nodes)) {
    if (node.classStartIndex !== undefined) {
      const idxs = Array.isArray(node.classStartIndex) ? node.classStartIndex : [node.classStartIndex]
      for (const ci of idxs) classStart.set(ci, id)
    }
    if (node.kind === 'ascendancyStart' && node.ascendancy) ascStart.set(node.ascendancy, id)
  }

  return { payload, inOut, classStart, ascStart, edgeGeom, edgePair }
}

/**
 * 基础常驻节点（不可取消，恒亮）：
 *  - passive：当前职业起点 + 当前升华起点（若选了升华）；
 *  - atlas：root 的全部直接邻居（异界树以 root 出发的初始可达点为基座）。
 */
export function baseHashes(
  model: TreeModel,
  opts: { tree: 'passive' | 'atlas'; classIndex?: number; ascId?: string }
): Set<string> {
  const set = new Set<string>()
  if (opts.tree === 'atlas') {
    const root = model.payload.nodes['root']
    if (root) for (const e of root.out) set.add(e.id)
    return set
  }
  if (opts.classIndex !== undefined) {
    const s = model.classStart.get(opts.classIndex)
    if (s) set.add(s)
  }
  if (opts.ascId) {
    const s = model.ascStart.get(opts.ascId)
    if (s) set.add(s)
  }
  return set
}

/** 两集合是否相交。 */
function intersects(a: string[], b: Set<string>): boolean {
  for (const x of a) if (b.has(x)) return true
  return false
}

/**
 * 最短路径（BFS，照搬 p2db shortestPath）：从 target 向外走，直到触及已分配前沿，
 * 返回需新加点的节点序列（含 target，含直至与已分配相邻的中转点）。无路返回空数组。
 * 复杂度 O(V+E)：每节点/每边至多访问一次；本树 V≈5153、E≈1.1万，单次点击亚毫秒级。
 */
export function shortestPath(model: TreeModel, target: string, allocated: Set<string>): string[] {
  const nodes = model.payload.nodes
  const visited = new Set<string>()
  const queue: string[][] = [[target]]
  while (queue.length) {
    const path = queue.shift() as string[]
    const last = path[path.length - 1]
    const node = nodes[last]
    if (!isClickable(node)) continue
    visited.add(last)
    const nbs = model.inOut.get(last) ?? []
    if (intersects(nbs, allocated)) return path
    for (const nb of nbs) {
      if (visited.has(nb)) continue
      visited.add(nb)
      const nbNode = nodes[nb]
      if (!isPassable(nbNode)) continue
      // 禁止从非升华节点跨入升华节点（升华只能经其起点进入）。
      if (!node.ascendancy && nbNode.ascendancy) continue
      queue.push([...path, nb])
    }
  }
  return []
}

/**
 * 取消某节点后清断链（照搬 removeBrokenHashes）：从 base 出发在「已选集合」内洪泛，
 * 仅保留仍与 base 连通的已选节点。
 */
export function removeBrokenHashes(model: TreeModel, base: Set<string>, selected: Set<string>): Set<string> {
  const keep = new Set<string>()
  const stack = [...base]
  while (stack.length) {
    const n = stack.pop() as string
    for (const t of model.inOut.get(n) ?? []) {
      if (selected.has(t) && !keep.has(t)) {
        keep.add(t)
        stack.push(t)
      }
    }
  }
  return keep
}

/**
 * 可分配集合（已选邻接、可点、未分配的节点）：供「微亮」提示。
 * 专精节点的邻接不外扩（与 p2db getHashesInOut 一致：跳过 mastery 的贡献）。
 */
export function reachableSet(model: TreeModel, allocated: Set<string>): Set<string> {
  const out = new Set<string>()
  const nodes = model.payload.nodes
  for (const id of allocated) {
    if (nodes[id]?.kind === 'mastery') continue
    for (const nb of model.inOut.get(id) ?? []) {
      if (allocated.has(nb)) continue
      if (isClickable(nodes[nb])) out.add(nb)
    }
  }
  return out
}
