/**
 * 做装求解内核 T1 —— 候选打法。
 *
 * 规则照搬 mdp/candidates.ts：先求成本最低的方案，再逐级禁用上一候选账单里花费最高的非预兆通货重解，
 * 禁用后无解的通货记为不可替代（最多跳过 2 个），最多 3 个候选，账单相同视为同一打法。
 * 后续候选用上一候选的策略热启动：先按动作编码把旧策略搬到新图，编码已被禁用（或状态是新的）
 * 的位置改选剩余动作里 Q 最小者，Q 用上一候选的 V 估。
 * 上一候选的图在下一次建图前释放，只留 packed→(动作编码, V) 这张小表。
 * author: wangjie
 */
import { solve, type MdpSolveResult } from './solve'
import { type MdpGraph } from './graph'
import { PackedTable } from './states'
import { PolicyEvaluator } from './linear'
import { extractPlan, isSolvable, type MdpPlan } from './plan'
import { extractExplain, policyContext, type MdpExplain } from './explain'
import { costMoments, rollout, type MdpMoments, type MdpSimStats } from './moments'
import { mdpCostItems } from '../mdp/cost'
import type { MdpAction } from '../mdp/actions'
import type { CraftRouteInput } from '../types'

export interface CandidateStats {
  buildMs: number
  materializeMs: number
  evaluateMs: number
  improveMs: number
  solveMs: number
  planMs: number
  explainMs: number
  momentsMs: number
  rolloutMs: number
  totalMs: number
  /** 热启动时沿用上一候选动作的状态数 */
  warmKept: number
  /** 热启动时改选 Q 最小者的状态数 */
  warmPicked: number
}

export interface MdpCandidate {
  /** 在用户禁用之外额外禁用的通货英文名（按禁用先后），首个候选为空 */
  without: string[]
  /** 期望成本（有价=崇高石，无价=操作次数） */
  expectedCost: number
  rounds: number
  converged: boolean
  plan: MdpPlan
  explain: MdpExplain
  moments: MdpMoments
  sim: MdpSimStats
  stats: CandidateStats
}

export interface CandidateOptions {
  prices?: Record<string, number>
  disabled?: string[]
  homogenisingOk?: boolean
  max?: number
  /** rollout 次数与种子（固定种子，同输入结果相同） */
  runs?: number
  seed?: number
  onCandidate?: (c: MdpCandidate) => void
}

/** 上一候选压缩后的热启动信息：packed → (策略动作编码, V) */
interface Warm {
  table: PackedTable
  code: Float64Array
  value: Float64Array
}

function captureWarm(res: MdpSolveResult): Warm {
  const g = res.graph
  const n = g.stateCount
  const table = new PackedTable(Math.max(1024, n * 2))
  const code = new Float64Array(n)
  const value = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const id = table.intern(g.packed[i])
    const j = res.policy[i]
    code[id] = j >= 0 ? g.actCodeAt(g.actStart[i] + j) : -1
    value[id] = res.value[i]
  }
  return { table, code, value }
}

/** 用上一候选的 V 估某动作的 Q；后继在上一候选里不存在时记 ∞ */
function qWith(g: MdpGraph, vPrev: Float64Array, stateId: number, a: number): number {
  const tpls = g.templates
  const t = g.actTplAt(a)
  const b0 = tpls.start(t)
  const cnt = tpls.count(t)
  const p0 = g.packed[stateId]
  let selfP = 0
  let q = g.actCostAt(a)
  for (let k = 0; k < cnt; k++) {
    const nx = g.states.find(p0 + g.diffDeltaOf[tpls.diffAt(b0 + k)])
    const p = tpls.probAt(b0 + k)
    if (nx === stateId) selfP += p
    else q += p * (nx < 0 ? Infinity : vPrev[nx])
  }
  return selfP >= 1 - 1e-12 ? Infinity : q / (1 - selfP)
}

/** 把上一候选的策略映射到新图；返回 initPolicy 与命中统计 */
function warmPolicy(warm: Warm, g: MdpGraph, out: { kept: number; picked: number }): Int32Array {
  const n = g.stateCount
  const pol = new Int32Array(n).fill(-1)
  const vPrev = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const oi = warm.table.find(g.packed[i])
    vPrev[i] = oi >= 0 ? warm.value[oi] : Infinity
  }
  for (let i = 0; i < n; i++) {
    const a0 = g.actStart[i]
    const a1 = g.actStart[i + 1]
    if (a0 === a1) continue
    const oi = warm.table.find(g.packed[i])
    const want = oi >= 0 ? warm.code[oi] : -1
    let j = -1
    if (want >= 0) {
      for (let a = a0; a < a1; a++) if (g.actCodeAt(a) === want) { j = a - a0; break }
    }
    if (j >= 0) { out.kept++; pol[i] = j; continue }
    // 旧动作被禁用或状态是新的：取剩余动作里 Q 最小者，全 ∞ 时取最便宜的
    out.picked++
    let best = Infinity
    let bestJ = -1
    let cheap = Infinity
    let cheapJ = 0
    for (let a = a0; a < a1; a++) {
      const c = g.actCostAt(a)
      if (c < cheap) { cheap = c; cheapJ = a - a0 }
      const q = qWith(g, vPrev, i, a)
      if (q < best) { best = q; bestJ = a - a0 }
    }
    pol[i] = bestJ >= 0 ? bestJ : cheapJ
  }
  return pol
}

/** 两份账单的通货与期望数量一致（相对误差 1e-6）即视为同一打法 */
const sameBill = (a: MdpExplain, b: MdpExplain): boolean =>
  a.bill.length === b.bill.length &&
  a.bill.every((x) => {
    const y = b.bill.find((z) => z.currency === x.currency)
    return !!y && Math.abs(x.count - y.count) <= 1e-6 * Math.max(1, x.count)
  })

/**
 * 依次求出最多 max 个候选，每出一个回调一次。
 * 首个候选不可解时返回空列表；后续某级不可解或与已有候选相同即停止。
 */
export function solveCandidates(
  input: CraftRouteInput,
  opts: CandidateOptions = {},
): { candidates: MdpCandidate[]; missingPrices: string[] } {
  const { prices, homogenisingOk } = opts
  const itemsOf = (a: MdpAction) => mdpCostItems(a, input.targets, input.pools, input.state.baseCode)
  const missing = new Set<string>()
  const costOf = prices
    ? (a: MdpAction): number => itemsOf(a).reduce((s, it) => {
        const p = prices[it.currency]
        if (p == null) { missing.add(it.currency); return Infinity }
        return s + it.count * p
      }, 0)
    : undefined
  const candidates: MdpCandidate[] = []
  const ev = new PolicyEvaluator()
  let warm: Warm | null = null

  /** 求解一次；不可解或与已有候选相同返回 false */
  const attempt = (without: string[]): boolean => {
    const t0 = performance.now()
    const counts = { kept: 0, picked: 0 }
    const prev = warm
    const res = solve(input, {
      costOf,
      homogenisingOk,
      disabled: [...(opts.disabled ?? []), ...without],
      initPolicy: prev ? (g: MdpGraph) => warmPolicy(prev, g, counts) : undefined,
    })
    const t1 = performance.now()
    if (!isSolvable(res)) return false
    const ctx = policyContext(res, ev)
    const plan = extractPlan(res)
    const t2 = performance.now()
    const explain = extractExplain(res, itemsOf, ctx)
    const t3 = performance.now()
    const moments = costMoments(res, ctx)
    const t4 = performance.now()
    const sim = rollout(res, ctx, { runs: opts.runs, seed: opts.seed })
    const t5 = performance.now()
    if (!explain || !moments || !sim) return false
    if (candidates.some((c) => sameBill(c.explain, explain))) return false
    const c: MdpCandidate = {
      without,
      expectedCost: explain.expectedTotal,
      rounds: res.rounds,
      converged: res.converged,
      plan, explain, moments, sim,
      stats: {
        buildMs: res.stats.buildMs,
        materializeMs: res.stats.materializeMs,
        evaluateMs: res.stats.evaluateMs,
        improveMs: res.stats.improveMs,
        solveMs: t1 - t0,
        planMs: t2 - t1,
        explainMs: t3 - t2,
        momentsMs: t4 - t3,
        rolloutMs: t5 - t4,
        totalMs: t5 - t0,
        warmKept: counts.kept,
        warmPicked: counts.picked,
      },
    }
    candidates.push(c)
    opts.onCandidate?.(c)
    // 下一候选只需要 packed →（动作编码, V），图本体到此释放
    warm = captureWarm(res)
    return true
  }

  /** 可换掉的主力通货：账单里除预兆外的通货，按期望花费降序 */
  const required = new Set<string>()
  const mains = (c: MdpCandidate): string[] =>
    c.explain.bill
      .filter((it) => !it.currency.startsWith('Omen of ') && !c.without.includes(it.currency) && !required.has(it.currency))
      .map((it) => ({ currency: it.currency, cost: it.count * (prices?.[it.currency] ?? 1) }))
      .sort((a, b) => b.cost - a.cost)
      .map((x) => x.currency)

  if (!attempt([])) return { candidates, missingPrices: [...missing] }
  let last = candidates[0]
  let queue = mains(last)
  const max = opts.max ?? 3
  while (candidates.length < max && queue.length && required.size < 2) {
    const cur = queue.shift()!
    if (!attempt([...last.without, cur])) { required.add(cur); continue }
    last = candidates[candidates.length - 1]
    queue = mains(last)
  }
  return { candidates, missingPrices: [...missing] }
}
