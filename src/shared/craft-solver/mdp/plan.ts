/**
 * 全枚举状态图 MDP —— 阶段⑤:策略 → 操作手册(方法论 §9.2)。
 * 从最优策略 π 沿主线展开:每步取 π 动作、前进到「命中更多目标」的后继,
 * 记录每步的期望剩余次数(V)与前进概率。顺序是 MDP 输出、不是输入(§1.3)。
 * 承接现有 UI 的 cs2-manual 呈现(起点底材 + 每步做法 + 失败重试)。
 * author: wangjie
 */
import type { MdpSolution } from './solve'
import type { MdpAction } from './actions'

export interface MdpPlanStep {
  order: number
  action: MdpAction
  /** 从这一步起到完成的期望操作次数(= V(当前状态)) */
  expectedTriesHere: number
  /** 该动作「前进」(命中新目标)的概率;<1 表示会有失败重试 */
  forwardProb: number
}

export interface MdpPlan {
  solvable: boolean
  /** 起点到完成的最小期望操作总次数(= V(start)) */
  expectedTotal: number
  steps: MdpPlanStep[]
}

/** 从解沿最优策略展开主线手册 */
export function extractPlan(sol: MdpSolution): MdpPlan {
  const expectedTotal = sol.value.get(sol.startSig) ?? Infinity
  if (!sol.solvable) return { solvable: false, expectedTotal, steps: [] }

  const hitCount = (sig: string): number => {
    const n = sol.nodes.get(sig)
    return n ? n.state.targetHits.filter((h) => h !== 'miss').length : 0
  }

  const steps: MdpPlanStep[] = []
  const visited = new Set<string>()
  let sig = sol.startSig
  let order = 1
  while (true) {
    const node = sol.nodes.get(sig)
    if (!node || node.actions.length === 0) break // 到达 goal
    if (visited.has(sig)) break // 防环(理论上主线不回头)
    visited.add(sig)
    const action = sol.policy.get(sig)
    if (!action) break
    const entry = node.actions.find((a) => a.action === action)
    if (!entry) break

    const cur = hitCount(sig)
    const forward = entry.trans.filter((t) => hitCount(t.nextSig) > cur)
    const forwardProb = forward.reduce((a, t) => a + t.prob, 0)
    steps.push({ order: order++, action, expectedTriesHere: sol.value.get(sig) ?? Infinity, forwardProb })

    // 前进后继:命中数增且 V 最小(最优前进方向)
    const nextT = [...forward].sort((a, b) => (sol.value.get(a.nextSig) ?? Infinity) - (sol.value.get(b.nextSig) ?? Infinity))[0]
    if (!nextT) break // 无前进分支(非最优策略不该出现)
    sig = nextT.nextSig
  }
  return { solvable: true, expectedTotal, steps }
}
