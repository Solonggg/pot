/**
 * 全枚举状态图 MDP —— 阶段⑤ + 多方案:策略 → 操作手册 + Top-N 对比(方法论 §9.2 / §1)。
 * walkPolicy 从任意状态沿最优策略 π 展开主线;extractPlan 给全局最优一条,
 * extractTopPlans 给「不同首动作起手」的多条方案、按期望成本(或次数)升序对比(用户诉求:枚举方案对比成本)。
 * 顺序是 MDP 输出、不是输入(§1.3)。
 * author: wangjie
 */
import type { MdpSolution } from './solve'
import type { MdpAction } from './actions'

export interface MdpPlanStep {
  order: number
  action: MdpAction
  /** 从这一步起到完成的期望值(成本 or 次数,取决于 solveMdp 的 costOf) */
  expectedTriesHere: number
  /** 该动作「前进」(命中新目标)的概率;<1 表示会有失败重试 */
  forwardProb: number
}

export interface MdpPlan {
  solvable: boolean
  /** 起点到完成的最小期望总量(成本 or 次数) */
  expectedTotal: number
  steps: MdpPlanStep[]
}

const hitCount = (sol: MdpSolution, sig: string): number => {
  const n = sol.nodes.get(sig)
  return n ? n.state.targetHits.filter((h) => h !== 'miss').length : 0
}

/** 从 fromSig 沿最优策略展开主线步骤(前进到命中更多目标的后继) */
function walkPolicy(sol: MdpSolution, fromSig: string, startOrder = 1): MdpPlanStep[] {
  const steps: MdpPlanStep[] = []
  const visited = new Set<string>()
  let sig = fromSig
  let order = startOrder
  while (true) {
    const node = sol.nodes.get(sig)
    if (!node || node.actions.length === 0) break
    if (visited.has(sig)) break
    visited.add(sig)
    const action = sol.policy.get(sig)
    if (!action) break
    const entry = node.actions.find((a) => a.action === action)
    if (!entry) break
    const cur = hitCount(sol, sig)
    const forward = entry.trans.filter((t) => hitCount(sol, t.nextSig) > cur)
    const forwardProb = forward.reduce((a, t) => a + t.prob, 0)
    steps.push({ order: order++, action, expectedTriesHere: sol.value.get(sig) ?? Infinity, forwardProb })
    // 主线后继:优先命中新目标的分支;非前进步(点金铺底/分裂/湮灭)无前进分支,沿 V 最小的非自环后继继续
    const byV = (a: { nextSig: string }, b: { nextSig: string }): number => (sol.value.get(a.nextSig) ?? Infinity) - (sol.value.get(b.nextSig) ?? Infinity)
    const candidates = forward.length ? forward : entry.trans.filter((t) => t.nextSig !== sig)
    const nextT = [...candidates].sort(byV)[0]
    if (!nextT) break
    sig = nextT.nextSig
  }
  return steps
}

/** 全局最优一条主线手册 */
export function extractPlan(sol: MdpSolution): MdpPlan {
  return extractPlanFrom(sol, sol.startSig)
}

/** 从同一个已求解状态图里的任意起点提取主线手册 */
export function extractPlanFrom(sol: MdpSolution, fromSig: string): MdpPlan {
  const expectedTotal = sol.value.get(fromSig) ?? Infinity
  if (!sol.solvable) return { solvable: false, expectedTotal, steps: [] }
  return { solvable: Number.isFinite(expectedTotal), expectedTotal, steps: walkPolicy(sol, fromSig) }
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
  return picks.map(({ action, q }) => {
    const entry = sol.nodes.get(sol.startSig)?.actions.find((a) => a.action === action)
    const cur = hitCount(sol, sol.startSig)
    const forward = (entry?.trans ?? []).filter((t) => hitCount(sol, t.nextSig) > cur)
    const forwardProb = forward.reduce((a, t) => a + t.prob, 0)
    const cands = forward.length ? forward : (entry?.trans ?? []).filter((t) => t.nextSig !== sol.startSig)
    const nextSig = [...cands].sort((a, b) => (sol.value.get(a.nextSig) ?? Infinity) - (sol.value.get(b.nextSig) ?? Infinity))[0]?.nextSig
    const rest = nextSig ? walkPolicy(sol, nextSig, 2) : []
    return { solvable: true, expectedTotal: q, steps: [{ order: 1, action, expectedTriesHere: q, forwardProb }, ...rest] }
  })
}
