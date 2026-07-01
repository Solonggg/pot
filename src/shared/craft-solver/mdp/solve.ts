/**
 * 全枚举状态图 MDP —— 阶段④:价值迭代求解(方法论 §9)。
 *
 * 1. 从起点 BFS 枚举【全部可达抽象状态】+ 每状态的合法动作及其概率转移(§3 无损:抽象+去重,不剪枝);
 * 2. Value Iteration:V(s) = min_a [ cost(a) + Σ P(s'|s,a)·V(s') ],goal 为吸收态 V=0;
 *    cost 暂取每动作 1(= 最小期望操作次数,与现有 expectedTries 同口径;边权=物价×期望量留后续);
 * 3. 输出每状态的 V 与最优动作 π。含环(填充占槽/重试)由 VI 迭代收敛处理。
 * author: wangjie
 */
import { abstractSignature, isGoal, toAbstract, type AbstractState } from './state'
import { enumerateActions, type MdpAction } from './actions'
import { transition } from './step'
import type { MdpContext } from './transition'
import type { CraftRouteInput } from '../types'

interface Node {
  state: AbstractState
  actions: { action: MdpAction; trans: { prob: number; nextSig: string }[] }[]
}

export interface MdpSolution {
  startSig: string
  /** 每状态最小期望操作次数(V);起点 = 整件装备的期望步数 */
  value: Map<string, number>
  /** 每状态最优动作 π */
  policy: Map<string, MdpAction>
  nodes: Map<string, Node>
  states: number
  transitions: number
  /** BFS 是否因超状态上限被截断(§6 规模保护;正常不应触发) */
  truncated: boolean
  /** 起点各首动作的期望成本 Q(升序),供 Top-N 多方案对比 */
  startPlans: { action: MdpAction; q: number }[]
  /** 起点是否可达目标(V 有限且未截断) */
  solvable: boolean
}

/** 枚举可达状态图 + 价值迭代(§9) */
export function solveMdp(input: CraftRouteInput, opts: { costOf?: (a: MdpAction) => number; maxIter?: number; homogenisingOk?: boolean } = {}): MdpSolution {
  const costOf = opts.costOf ?? (() => 1) // 默认每动作 1 = 期望操作次数;传通货价 = 期望成本
  const maxIter = opts.maxIter ?? 5000
  const ctx: MdpContext = { targets: input.targets, pools: input.pools, itemLevel: input.state.itemLevel, homogenisingOk: opts.homogenisingOk }
  const start = toAbstract(input.state, input.targets)
  const startSig = abstractSignature(start)

  // 1. BFS 枚举可达状态图
  const nodes = new Map<string, Node>()
  const seen = new Set([startSig])
  const queue: AbstractState[] = [start]
  let transitions = 0
  const STATE_CAP = 200000 // §6 规模保护:超限说明抽象不足(不应触发)
  let truncated = false
  while (queue.length) {
    if (nodes.size > STATE_CAP) { truncated = true; break }
    const s = queue.shift()!
    const sig = abstractSignature(s)
    if (isGoal(s)) { nodes.set(sig, { state: s, actions: [] }); continue }
    const node: Node = { state: s, actions: [] }
    for (const action of enumerateActions(s, ctx.targets, ctx.pools, ctx.homogenisingOk)) {
      const raw = transition(s, action, ctx).filter((t) => t.prob > 1e-12)
      if (!raw.length) continue
      node.actions.push({ action, trans: raw.map((t) => ({ prob: t.prob, nextSig: abstractSignature(t.next) })) })
      transitions += raw.length
      for (const t of raw) {
        const ns = abstractSignature(t.next)
        if (!seen.has(ns)) { seen.add(ns); queue.push(t.next) }
      }
    }
    nodes.set(sig, node)
  }

  // 2. 价值迭代(cost = 1/动作):从下界 0 单调迭代到最小期望成本不动点。
  //    goal = 0;non-goal 且无合法动作(腐化/死局)= ∞;其余从 0 起、每轮取 min_a[1+Σp·V] 增长。
  //    (若用 ∞ 初始,含填充分支的动作首轮恒为 ∞、delta=0 会提前死锁。)
  const SOLVE_CAP = 1e7
  const value = new Map<string, number>()
  for (const [sig, n] of nodes) value.set(sig, isGoal(n.state) ? 0 : n.actions.length === 0 ? Infinity : 0)
  const policy = new Map<string, MdpAction>()
  for (let iter = 0; iter < maxIter; iter++) {
    let delta = 0
    for (const [sig, n] of nodes) {
      if (n.actions.length === 0) continue // goal / 死状态,V 固定
      let best = Infinity
      let bestA: MdpAction | undefined
      for (const { action, trans } of n.actions) {
        let q = costOf(action)
        for (const t of trans) q += t.prob * (value.get(t.nextSig) ?? Infinity)
        if (q < best) { best = q; bestA = action }
      }
      const old = value.get(sig)!
      value.set(sig, best)
      if (bestA) policy.set(sig, bestA)
      delta = Math.max(delta, Number.isFinite(best) && Number.isFinite(old) ? Math.abs(best - old) : best === old ? 0 : 1e9)
    }
    if (delta < 1e-7) break
  }

  const startV = value.get(startSig) ?? Infinity
  // 状态图里根本没有 goal 状态(某目标无任何动作可命中,如缺 socket 池)→ 直接不可解(避免 V 缓慢发散被误判)
  const reachesGoal = [...nodes.values()].some((n) => isGoal(n.state))
  const startNode = nodes.get(startSig)
  const startPlans = startNode
    ? startNode.actions
        .map(({ action, trans }) => ({ action, q: costOf(action) + trans.reduce((a, t) => a + t.prob * (value.get(t.nextSig) ?? Infinity), 0) }))
        .filter((x) => Number.isFinite(x.q))
        .sort((a, b) => a.q - b.q)
    : []
  return { startSig, value, policy, nodes, states: nodes.size, transitions, truncated, startPlans, solvable: reachesGoal && startV < SOLVE_CAP && !truncated }
}
