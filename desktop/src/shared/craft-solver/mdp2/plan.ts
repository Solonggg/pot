/**
 * 做装求解内核 T1 —— 方案提取。
 *
 * 语义照搬 mdp/plan.ts：沿最优策略展开主线（优先命中新目标的分支，否则取 V 最小的非自环后继）；
 * Top-N 按起点各动作的 Q 升序、首动作按通货种类去重。动作对象由 decodeAction 从编码还原，
 * 输出结构（MdpPlan / MdpPlanStep）与旧实现完全一致。
 * author: wangjie
 */
import { decodeAction, type MdpGraph } from './graph'
import { decodeState, F_HIT0 } from './states'
import type { MdpSolveResult } from './solve'
import type { MdpAction } from '../mdp/actions'
import type { StructuredEffect } from '../mdp/behaviors/types'
import { REGISTRY } from '../mdp/behaviors/registry'

export interface MdpPlanStep {
  order: number
  action: MdpAction
  /** 从这一步起到完成的期望值（成本 or 次数，取决于 costOf） */
  expectedTriesHere: number
  /** 该动作「前进」（命中新目标）的概率；<1 表示会有失败重试 */
  forwardProb: number
  /** 结构化效果（删/加/占槽），由 behavior.effect 填充 */
  effect: StructuredEffect
}

export interface MdpPlan {
  solvable: boolean
  /** 起点到完成的最小期望总量（成本 or 次数） */
  expectedTotal: number
  steps: MdpPlanStep[]
}

/** 动作的结构化效果（behavior 声明） */
const effectOf = (a: MdpAction): StructuredEffect => REGISTRY[a.kind].effect(a)

/** 起点期望超过这个量级视为不可解（与旧 solve.ts 的 SOLVE_CAP 同口径） */
const SOLVE_CAP = 1e7

/** 求解结果是否可信可解：收敛、未截断、起点期望有限且未超上限 */
export function isSolvable(res: MdpSolveResult): boolean {
  const v = res.value[res.startId]
  return res.converged && !res.graph.truncated && Number.isFinite(v) && v < SOLVE_CAP
}

/** 某状态已命中的目标数（fields 为调用方复用的解码缓冲） */
export function hitsOf(g: MdpGraph, fields: Int32Array, id: number): number {
  decodeState(g.layout, g.packed[id], fields)
  let c = 0
  for (let k = 0; k < g.layout.targetCount; k++) if (fields[F_HIT0 + k] !== 0) c++
  return c
}

interface Branch {
  nx: number
  p: number
}

/** 某 (状态, 动作) 的转移列表（冷路径，按需建对象） */
function branchesOf(g: MdpGraph, stateId: number, actionIdx: number): Branch[] {
  const a = g.actStart[stateId] + actionIdx
  const t = g.actTplAt(a)
  const b0 = g.templates.start(t)
  const n = g.templates.count(t)
  const p0 = g.packed[stateId]
  const out: Branch[] = []
  for (let k = 0; k < n; k++) {
    out.push({ nx: g.states.find(p0 + g.diffDeltaOf[g.templates.diffAt(b0 + k)]), p: g.templates.probAt(b0 + k) })
  }
  return out
}

/** 动作 a 在状态 stateId 下的 Q（自环闭式折叠），与 solve.ts 的改进步同口径 */
function qOf(res: MdpSolveResult, stateId: number, actionIdx: number): number {
  const g = res.graph
  const a = g.actStart[stateId] + actionIdx
  const t = g.actTplAt(a)
  const b0 = g.templates.start(t)
  const n = g.templates.count(t)
  const p0 = g.packed[stateId]
  let selfP = 0
  let q = g.actCostAt(a)
  for (let k = 0; k < n; k++) {
    const nx = g.states.find(p0 + g.diffDeltaOf[g.templates.diffAt(b0 + k)])
    const p = g.templates.probAt(b0 + k)
    if (nx === stateId) selfP += p
    else q += p * (nx < 0 ? Infinity : res.value[nx])
  }
  return selfP >= 1 - 1e-12 ? Infinity : q / (1 - selfP)
}

/**
 * 主线后继：优先命中新目标的分支，否则取 V 最小的非自环后继。
 * 候选全是 ∞ 时仍取第一个候选继续走（与旧 plan.ts 一致；重复状态由 walkPolicy 的 visited 截断）。
 */
function stepForward(res: MdpSolveResult, trans: Branch[], forward: Branch[], id: number): number {
  const cands = forward.length ? forward : trans.filter((t) => t.nx !== id)
  let best = -1
  let bestV = Infinity
  let first = -1
  for (const t of cands) {
    if (t.nx < 0) continue
    if (first < 0) first = t.nx
    if (res.value[t.nx] < bestV) { bestV = res.value[t.nx]; best = t.nx }
  }
  return best >= 0 ? best : first
}

/** 从 fromId 沿最优策略展开主线步骤 */
function walkPolicy(res: MdpSolveResult, fields: Int32Array, fromId: number, startOrder = 1): MdpPlanStep[] {
  const g = res.graph
  const steps: MdpPlanStep[] = []
  const visited = new Set<number>()
  let id = fromId
  let order = startOrder
  while (id >= 0 && !visited.has(id)) {
    if (g.actStart[id] === g.actStart[id + 1]) break
    visited.add(id)
    const j = res.policy[id]
    if (j < 0) break
    const action = decodeAction(g, g.actStart[id] + j)
    const trans = branchesOf(g, id, j)
    const cur = hitsOf(g, fields, id)
    const forward = trans.filter((t) => t.nx >= 0 && hitsOf(g, fields, t.nx) > cur)
    let forwardProb = 0
    for (const t of forward) forwardProb += t.p
    steps.push({ order: order++, action, expectedTriesHere: res.value[id], forwardProb, effect: effectOf(action) })
    id = stepForward(res, trans, forward, id)
  }
  return steps
}

/** 全局最优一条主线手册 */
export function extractPlan(res: MdpSolveResult): MdpPlan {
  return extractPlanFrom(res, res.startId)
}

/** 从同一张已求解状态图里的任意起点（状态 id）提取主线手册 */
export function extractPlanFrom(res: MdpSolveResult, fromId: number): MdpPlan {
  if (fromId < 0 || fromId >= res.graph.stateCount) return { solvable: false, expectedTotal: Infinity, steps: [] }
  const expectedTotal = res.value[fromId]
  if (!isSolvable(res)) return { solvable: false, expectedTotal, steps: [] }
  const fields = new Int32Array(res.graph.layout.fieldCount)
  return { solvable: Number.isFinite(expectedTotal), expectedTotal, steps: walkPolicy(res, fields, fromId) }
}

/** Top-N 多方案：不同起手路线（首动作按通货种类去重），按期望总量升序 */
export function extractTopPlans(res: MdpSolveResult, n = 3): MdpPlan[] {
  if (!isSolvable(res)) return []
  const g = res.graph
  const s0 = res.startId
  const a0 = g.actStart[s0]
  const a1 = g.actStart[s0 + 1]
  const picks: { action: MdpAction; q: number; j: number }[] = []
  for (let a = a0; a < a1; a++) {
    const q = qOf(res, s0, a - a0)
    if (!Number.isFinite(q)) continue
    picks.push({ action: decodeAction(g, a), q, j: a - a0 })
  }
  picks.sort((x, y) => x.q - y.q)
  const fields = new Int32Array(g.layout.fieldCount)
  const cur = hitsOf(g, fields, s0)
  const seen = new Set<string>()
  const out: MdpPlan[] = []
  for (const p of picks) {
    if (seen.has(p.action.kind)) continue
    seen.add(p.action.kind)
    const trans = branchesOf(g, s0, p.j)
    const forward = trans.filter((t) => t.nx >= 0 && hitsOf(g, fields, t.nx) > cur)
    let forwardProb = 0
    for (const t of forward) forwardProb += t.p
    const nextId = stepForward(res, trans, forward, s0)
    const rest = nextId >= 0 ? walkPolicy(res, fields, nextId, 2) : []
    out.push({
      solvable: true,
      expectedTotal: p.q,
      steps: [{ order: 1, action: p.action, expectedTriesHere: p.q, forwardProb, effect: effectOf(p.action) }, ...rest],
    })
    if (out.length >= n) break
  }
  return out
}
