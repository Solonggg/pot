/**
 * 全枚举状态图 MDP —— 阶段④:求解(方法论 §9)。
 *
 * 1. 从起点 BFS 枚举【全部可达抽象状态】+ 每状态的合法动作及其概率转移(§3 无损:抽象+去重,不剪枝);
 * 2. 求解:策略迭代(PI) + 稀疏高斯消元的精确策略评估。
 *    为什么不用 Value Iteration:真实 poe2db 权重下 T1 目标单次命中率 ~1e-3,
 *    「洗-删中目标-重洗」重试环的期望成本上万,VI/块迭代的收敛率 r≈0.999+,
 *    几万轮也到不了不动点(实测 V≈迭代数线性爬升,截断即产出假值假策略)。
 *    PI 则有限步收敛:固定贪心策略 π 后 V_π 是线性方程组 (I-P_π)V = c(状态数几百~几千,
 *    每行 2~6 个非零),按最小度序稀疏消元精确解;策略稳定(两轮 argmin 不变)即全局最优。
 *    这是无损精确解,不是近似,不是剪枝。
 * 3. 输出每状态的 V(最小期望成本)与最优动作 π。converged=false 时 V/π 不可信,solvable 必为 false。
 * author: wangjie
 */
import { abstractSignature, isGoal, toAbstract, type AbstractState } from './state'
import { enumerateActions, type MdpAction } from './actions'
import { transition } from './step'
import { lowThreshold, type MdpContext } from './transition'
import type { CraftRouteInput } from '../types'

interface Node {
  state: AbstractState
  /** cost 在建图时算一次(与迭代无关),避免求解每轮×每动作重复调 costOf(UI 传入的组合计价不便宜) */
  actions: { action: MdpAction; cost: number; trans: { prob: number; nextSig: string }[] }[]
}

export interface MdpSolution {
  startSig: string
  /** 每状态最小期望成本(V);起点 = 整件装备的期望总成本 */
  value: Map<string, number>
  /** 每状态最优动作 π */
  policy: Map<string, MdpAction>
  nodes: Map<string, Node>
  states: number
  transitions: number
  /** BFS 是否因超状态上限被截断(§6 规模保护;正常不应触发) */
  truncated: boolean
  /** 策略迭代是否收敛(策略稳定)。未收敛时 V/π 不可信,solvable 必为 false */
  converged: boolean
  /** 起点各首动作的期望成本 Q(升序),供 Top-N 多方案对比 */
  startPlans: { action: MdpAction; q: number }[]
  /** 起点是否可达目标(V 有限且未截断) */
  solvable: boolean
}

/** 枚举可达状态图 + 策略迭代精确求解(§9) */
export function solveMdp(input: CraftRouteInput, opts: { costOf?: (a: MdpAction) => number; maxIter?: number; homogenisingOk?: boolean } = {}): MdpSolution {
  // 默认成本 = 期望操作次数:普通动作 1;预知(lock)变体 = 期望预知轮数(每轮发丝+品质也是操作);
  // 传 costOf(通货价) = 期望成本。lockTries 由 transition 在建图时回填,此处可读。
  const costOf = opts.costOf ?? ((a: MdpAction) => (a.lock ? Math.max(1, a.lockTries ?? 1) : 1))
  const maxPi = Math.min(opts.maxIter ?? 100, 1000) // PI 轮数上限(策略稳定即停,典型 <10 轮)
  const lowThr = lowThreshold(input.targets, input.pools) // §7A 填充分层阈值(削切安全档)
  const ctx: MdpContext = { targets: input.targets, pools: input.pools, itemLevel: input.state.itemLevel, homogenisingOk: opts.homogenisingOk, lowThr, aggCache: new Map() }
  const start = toAbstract(input.state, input.targets, lowThr)
  const startSig = abstractSignature(start)

  // 1. BFS 枚举可达状态图
  const nodes = new Map<string, Node>()
  const seen = new Set([startSig])
  const queue: AbstractState[] = [start]
  let qHead = 0
  let transitions = 0
  const STATE_CAP = 200000 // §6 规模保护:超限说明抽象不足(不应触发)
  let truncated = false
  while (qHead < queue.length) {
    if (nodes.size > STATE_CAP) { truncated = true; break }
    const s = queue[qHead++]
    const sig = abstractSignature(s)
    if (isGoal(s)) { nodes.set(sig, { state: s, actions: [] }); continue }
    const node: Node = { state: s, actions: [] }
    // 支配剪除(无损):同一状态下转移分布完全相同的动作变体,只保留成本最低者——
    // 分布相同、成本更高的变体(如缩池不生效的高阶崇高、tags 缺失时的同化)在任何策略下都不会最优。
    const byTrans = new Map<string, number>()
    for (const action of enumerateActions(s, ctx.targets, ctx.pools, ctx.homogenisingOk)) {
      const raw = transition(s, action, ctx).filter((t) => t.prob > 1e-12)
      if (!raw.length) continue
      const entry = { action, cost: costOf(action), trans: raw.map((t) => ({ prob: t.prob, nextSig: abstractSignature(t.next) })) }
      const key = entry.trans.map((t) => `${t.nextSig}~${t.prob.toPrecision(12)}`).sort().join(';')
      const dupIdx = byTrans.get(key)
      if (dupIdx != null) {
        if (entry.cost < node.actions[dupIdx].cost) node.actions[dupIdx] = entry
        continue
      }
      byTrans.set(key, node.actions.length)
      node.actions.push(entry)
      transitions += raw.length
      for (const t of raw) {
        const ns = abstractSignature(t.next)
        if (!seen.has(ns)) { seen.add(ns); queue.push(t.next) }
      }
    }
    nodes.set(sig, node)
  }

  // 2. 初值:goal=0;「反向不可达 goal」的状态 = ∞(死状态,期望成本无穷,提前钉死)
  const SOLVE_CAP = 1e7
  const value = new Map<string, number>()
  const revAdj = new Map<string, string[]>()
  for (const [sig, n] of nodes) {
    for (const a of n.actions) for (const t of a.trans) {
      const arr = revAdj.get(t.nextSig)
      if (arr) arr.push(sig)
      else revAdj.set(t.nextSig, [sig])
    }
  }
  const canReachGoal = new Set<string>()
  {
    const bq: string[] = []
    for (const [sig, n] of nodes) if (isGoal(n.state)) { canReachGoal.add(sig); bq.push(sig) }
    let h = 0
    while (h < bq.length) {
      for (const from of revAdj.get(bq[h++]) ?? []) if (!canReachGoal.has(from)) { canReachGoal.add(from); bq.push(from) }
    }
  }
  for (const [sig, n] of nodes) value.set(sig, isGoal(n.state) ? 0 : n.actions.length === 0 || !canReachGoal.has(sig) ? Infinity : 0)

  // 3. 策略迭代
  const live = [...nodes.entries()].filter(([sig, n]) => n.actions.length > 0 && canReachGoal.has(sig)).map(([sig]) => sig)
  const liveIdx = new Map(live.map((s, i) => [s, i]))
  const policy = new Map<string, MdpAction>()
  /** 动作 Q 值(自环闭式折叠):Q = (c + Σ_{s'≠s} p·V(s')) / (1 - p_self) */
  const qOf = (sig: string, trans: { prob: number; nextSig: string }[], cost: number): number => {
    let selfP = 0
    let q = cost
    for (const t of trans) {
      if (t.nextSig === sig) selfP += t.prob
      else q += t.prob * (value.get(t.nextSig) ?? Infinity)
    }
    if (selfP >= 1 - 1e-12) return Infinity // 纯自环,无进展
    return q / (1 - selfP)
  }
  /**
   * 当前 value 下每个 live 状态的贪心动作下标(无有限动作 = -1)。
   * 粘性:大量变体动作 Q 值并列(如缩池不生效的高阶变体),浮点噪声会让 argmin 每轮翻转 → 策略永不稳定;
   * 仅当新动作显著优于当前动作(相对差 > 1e-9)才切换,并列保持原选择。
   */
  const greedy = (prev?: Int32Array | null): Int32Array => {
    const choice = new Int32Array(live.length).fill(-1)
    for (let i = 0; i < live.length; i++) {
      const n = nodes.get(live[i])!
      let best = Infinity
      let bestJ = -1
      for (let j = 0; j < n.actions.length; j++) {
        const q = qOf(live[i], n.actions[j].trans, n.actions[j].cost)
        if (q < best) { best = q; bestJ = j }
      }
      const keep = prev ? prev[i] : -1
      if (keep >= 0 && keep < n.actions.length) {
        const qKeep = qOf(live[i], n.actions[keep].trans, n.actions[keep].cost)
        if (Number.isFinite(qKeep) && qKeep <= best * (1 + 1e-9) + 1e-12) { choice[i] = keep; continue }
      }
      choice[i] = bestJ
    }
    return choice
  }

  /**
   * 精确策略评估:固定 π 解 (I-P_π)V = c。
   * 稀疏消元(GTH 式):每轮取当前度最小的行 k,归一自环(1-p_kk),把 V_k 的表达式代入所有引用行;
   * 逆消元序回代。improper 子环(1-p_kk→0,策略在环里无泄漏)→ V=∞ 级联,下轮策略改进自会避开。
   */
  const evaluate = (choice: Int32Array): boolean => {
    const m = live.length
    interface Row { coef: Map<number, number>; b: number }
    const rows: (Row | null)[] = new Array(m).fill(null)
    const dead = new Set<number>()
    for (let i = 0; i < m; i++) {
      const j = choice[i]
      if (j < 0) { dead.add(i); continue }
      const { cost, trans } = nodes.get(live[i])!.actions[j]
      const row: Row = { coef: new Map(), b: cost }
      let ok = true
      for (const t of trans) {
        const li = liveIdx.get(t.nextSig)
        if (li != null) row.coef.set(li, (row.coef.get(li) ?? 0) + t.prob)
        else {
          const v = value.get(t.nextSig) ?? Infinity // 非 live:goal=0 / 死态=∞
          if (!Number.isFinite(v)) { ok = false; break }
          row.b += t.prob * v
        }
      }
      if (ok) rows[i] = row
      else dead.add(i)
    }
    // 反向引用 refs[j] = 引用 V_j 的行集合
    const refs: Set<number>[] = Array.from({ length: m }, () => new Set<number>())
    for (let i = 0; i < m; i++) if (rows[i]) for (const j of rows[i]!.coef.keys()) if (j !== i) refs[j].add(i)
    // ∞ 级联:引用 dead 状态的行也 dead
    {
      const dq = [...dead]
      let h = 0
      while (h < dq.length) {
        const k = dq[h++]
        for (const r of refs[k]) {
          if (!dead.has(r)) { dead.add(r); rows[r] = null; dq.push(r) }
        }
      }
    }
    // 最小度序消元
    const order: number[] = []
    const eliminated = new Set<number>()
    const alive: Set<number> = new Set(Array.from({ length: m }, (_, i) => i).filter((i) => rows[i] && !dead.has(i)))
    while (alive.size) {
      let k = -1
      let deg = Infinity
      for (const i of alive) { const d = rows[i]!.coef.size; if (d < deg) { deg = d; k = i; if (d <= 1) break } }
      const rk = rows[k]!
      const selfP = rk.coef.get(k) ?? 0
      if (1 - selfP < 1e-12) {
        // improper 环:该状态在 π 下无泄漏 → V=∞,级联
        alive.delete(k)
        dead.add(k)
        rows[k] = null
        const dq = [k]
        let h = 0
        while (h < dq.length) {
          for (const r of refs[dq[h++]]) if (alive.has(r)) { alive.delete(r); dead.add(r); rows[r] = null; dq.push(r) }
        }
        continue
      }
      const f = 1 / (1 - selfP)
      rk.coef.delete(k)
      rk.b *= f
      for (const [j, c] of rk.coef) rk.coef.set(j, c * f)
      // 代入引用行
      for (const r of refs[k]) {
        if (!alive.has(r) || r === k) continue
        const rr = rows[r]!
        const a = rr.coef.get(k)
        if (a == null) continue
        rr.coef.delete(k)
        rr.b += a * rk.b
        for (const [j, c] of rk.coef) {
          rr.coef.set(j, (rr.coef.get(j) ?? 0) + a * c)
          if (j !== r) refs[j].add(r)
        }
      }
      refs[k].clear()
      alive.delete(k)
      eliminated.add(k)
      order.push(k)
    }
    // 回代(逆消元序):row_k 的 coef 只引用比 k 晚消元的状态,逆序时均已知
    const out = new Float64Array(m).fill(Infinity)
    for (let oi = order.length - 1; oi >= 0; oi--) {
      const k = order[oi]
      const rk = rows[k]!
      let v = rk.b
      for (const [j, c] of rk.coef) v += c * out[j]
      out[k] = v
    }
    let allFinite = true
    for (let i = 0; i < m; i++) {
      if (dead.has(i)) { value.set(live[i], Infinity); allFinite = false }
      else value.set(live[i], Math.max(0, out[i]))
    }
    return allFinite
  }

  // PI 主循环:贪心 → 精确评估 → 策略稳定即收敛(最优)
  let converged = false
  let prev: Int32Array | null = null
  for (let iter = 0; iter < maxPi; iter++) {
    const choice = greedy(prev)
    if (prev && choice.every((c, i) => c === prev![i])) { converged = true; break }
    evaluate(choice)
    prev = choice
    // 收敛诊断(node 测试环境专用;浏览器渲染进程无 process)
    if (typeof process !== 'undefined' && process.env?.MDP_DEBUG) console.log(`[mdp] pi=${iter} Vstart=${(value.get(startSig) ?? Infinity).toFixed(1)}`)
  }

  const startV = value.get(startSig) ?? Infinity
  // 状态图里根本没有 goal 状态(某目标无任何动作可命中,如缺 socket 池)→ 直接不可解
  const reachesGoal = [...nodes.values()].some((n) => isGoal(n.state))
  const startNode = nodes.get(startSig)
  const startPlans = startNode
    ? startNode.actions
        .map(({ action, cost, trans }) => ({ action, q: qOf(startSig, trans, cost) }))
        .filter((x) => Number.isFinite(x.q))
        .sort((a, b) => a.q - b.q)
    : []
  // 最终 policy = 收敛 value 下的贪心
  {
    const choice = greedy()
    for (let i = 0; i < live.length; i++) if (choice[i] >= 0) policy.set(live[i], nodes.get(live[i])!.actions[choice[i]].action)
  }
  return { startSig, value, policy, nodes, states: nodes.size, transitions, truncated, converged, startPlans, solvable: reachesGoal && startV < SOLVE_CAP && !truncated && converged }
}
