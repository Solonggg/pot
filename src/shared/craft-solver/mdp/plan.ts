/**
 * 全枚举状态图 MDP —— 阶段⑤ + 多方案:策略 → 操作手册 + Top-N 对比(方法论 §9.2 / §1)。
 * walkPolicy 从任意状态沿最优策略 π 展开主线;extractPlan 给全局最优一条,
 * extractTopPlans 给「不同首动作起手」的多条方案、按期望成本(或次数)升序对比(用户诉求:枚举方案对比成本)。
 * 顺序是 MDP 输出、不是输入(§1.3)。
 * 内部全走数字 id(fromSig 经 idOf 转 id 一次),对外 MdpPlan/MdpPlanStep 结构不变。
 * author: wangjie
 */
import type { MdpSolution, Node } from './solve'
import type { MdpAction } from './actions'
import type { StructuredEffect } from './behaviors/types'
import { REGISTRY } from './behaviors/registry'

export interface MdpPlanStep {
  order: number
  action: MdpAction
  /** 从这一步起到完成的期望值(成本 or 次数,取决于 solveMdp 的 costOf) */
  expectedTriesHere: number
  /** 该动作「前进」(命中新目标)的概率;<1 表示会有失败重试 */
  forwardProb: number
  /** 结构化效果(删/加/占槽),由 behavior.effect 填充,供 UI 渲染效果小字 */
  effect: StructuredEffect
}

/** 动作的结构化效果(behavior 声明) */
const effectOf = (a: MdpAction): StructuredEffect => REGISTRY[a.kind].effect(a)

export interface MdpPlan {
  solvable: boolean
  /** 起点到完成的最小期望总量(成本 or 次数) */
  expectedTotal: number
  steps: MdpPlanStep[]
}

const hitCount = (sol: MdpSolution, id: number): number => {
  const n = sol.nodes[id]
  return n ? n.state.targetHits.filter((h) => h !== 'miss').length : 0
}

/** 从 CSR 取某状态第 actIdx 个动作的转移列表 */
const transOf = (node: Node, actIdx: number): { nx: number; prob: number }[] => {
  const out: { nx: number; prob: number }[] = []
  for (let k = node.transStart[actIdx]; k < node.transStart[actIdx + 1]; k++) out.push({ nx: node.nexts[k], prob: node.probs[k] })
  return out
}

/** 从 fromId 沿最优策略展开主线步骤(前进到命中更多目标的后继) */
function walkPolicy(sol: MdpSolution, fromId: number, startOrder = 1): MdpPlanStep[] {
  const steps: MdpPlanStep[] = []
  const visited = new Set<number>()
  let id = fromId
  let order = startOrder
  while (true) {
    const node = sol.nodes[id]
    if (!node || node.actions.length === 0) break
    if (visited.has(id)) break
    visited.add(id)
    const actIdx = sol.policy[id]
    if (actIdx < 0) break
    const action = node.actions[actIdx].action
    const trans = transOf(node, actIdx)
    const cur = hitCount(sol, id)
    const forward = trans.filter((t) => hitCount(sol, t.nx) > cur)
    const forwardProb = forward.reduce((a, t) => a + t.prob, 0)
    steps.push({ order: order++, action, expectedTriesHere: sol.value[id], forwardProb, effect: effectOf(action) })
    // 主线后继:优先命中新目标的分支;非前进步(点金铺底/分裂/湮灭)无前进分支,沿 V 最小的非自环后继继续
    const candidates = forward.length ? forward : trans.filter((t) => t.nx !== id)
    const nextT = [...candidates].sort((a, b) => sol.value[a.nx] - sol.value[b.nx])[0]
    if (!nextT) break
    id = nextT.nx
  }
  return steps
}

/** 全局最优一条主线手册 */
export function extractPlan(sol: MdpSolution): MdpPlan {
  return extractPlanFrom(sol, sol.startSig)
}

/** 从同一个已求解状态图里的任意起点(签名)提取主线手册 */
export function extractPlanFrom(sol: MdpSolution, fromSig: string): MdpPlan {
  const fromId = sol.idOf.get(fromSig)
  if (fromId == null) return { solvable: false, expectedTotal: Infinity, steps: [] }
  const expectedTotal = sol.value[fromId]
  if (!sol.solvable) return { solvable: false, expectedTotal, steps: [] }
  return { solvable: Number.isFinite(expectedTotal), expectedTotal, steps: walkPolicy(sol, fromId) }
}

/** Top-N 多方案:不同起手路线(首动作按通货种类去重,同通货的预兆/变体微调不算不同方案),按期望总量升序 */
export function extractTopPlans(sol: MdpSolution, n = 3): MdpPlan[] {
  if (!sol.solvable) return []
  const seen = new Set<string>()
  const picks: typeof sol.startPlans = []
  for (const p of sol.startPlans) {
    if (seen.has(p.action.kind)) continue
    seen.add(p.action.kind)
    picks.push(p)
    if (picks.length >= n) break
  }
  const startNode = sol.nodes[sol.startId]
  const cur = hitCount(sol, sol.startId)
  return picks.map(({ action, q }) => {
    const actIdx = startNode ? startNode.actions.findIndex((a) => a.action === action) : -1
    const trans = startNode && actIdx >= 0 ? transOf(startNode, actIdx) : []
    const forward = trans.filter((t) => hitCount(sol, t.nx) > cur)
    const forwardProb = forward.reduce((a, t) => a + t.prob, 0)
    const cands = forward.length ? forward : trans.filter((t) => t.nx !== sol.startId)
    const nextId = [...cands].sort((a, b) => sol.value[a.nx] - sol.value[b.nx])[0]?.nx
    const rest = nextId != null ? walkPolicy(sol, nextId, 2) : []
    return { solvable: true, expectedTotal: q, steps: [{ order: 1, action, expectedTriesHere: q, forwardProb, effect: effectOf(action) }, ...rest] }
  })
}
