/**
 * 做装求解内核 T1 —— 候选打法。
 *
 * 规则照搬 mdp/candidates.ts：先求成本最低的方案，再逐级禁用上一候选账单里花费最高的非预兆通货重解，
 * 禁用后无解的通货记为不可替代（最多跳过 2 个），最多 3 个候选，账单相同视为同一打法。
 * 三个候选共用同一张状态图：建图只做一次（缺价的动作仍在建图时剔除），逐级禁用改成动作级掩码，
 * 求解沿用上一候选的策略热启动，被掩码的位置改选剩余动作里 Q 最小者（Q 用上一候选的 V 估）。
 * 掩码、热启动与整段求解写成生成器；solveCandidatesSliced 按节拍分块让出，结果与同步版逐位一致。
 * author: wangjie
 */
import { solveGraphTask } from './solve'
import { buildGraphTask, decodeActionCode, unitCostOf, type MdpGraph } from './graph'
import { PolicyEvaluator } from './linear'
import { progress, runSliced, runSync, setProgressCandidate, type SliceOptions, type Task } from './runner'
import { extractPlan, isSolvable, type MdpPlan } from './plan'
import { extractExplainTask, policyContextTask, type MdpExplain } from './explain'
import { costMomentsTask, rolloutTask, type MdpMoments } from './moments'
import { mdpCostItems, type MdpCostItem } from '../mdp/cost'
import type { MdpAction } from '../mdp/actions'
import type { CraftRouteInput } from '../types'

/** 掩码扫描每这么多动作让出一次 */
const MASK_CHUNK = 8192
/** 热启动每这么多状态让出一次 */
const WARM_CHUNK = 512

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

/**
 * 动作级禁用掩码：成本清单含被禁通货的动作置 1（同一动作编码只判一次）。
 * 建图的支配剪除只留了同分布里最便宜的代表，代表被禁时先在溢出表里找同分布的次便宜成员顶上，
 * 全部成员都被禁才置掩码。成员成本用同一个 costOf 按 (编码, 预知轮数) 重算。
 */
export function maskOf(
  g: MdpGraph,
  blocked: string[],
  itemsOf: (a: MdpAction) => MdpCostItem[],
  costOf: (a: MdpAction) => number,
): Uint8Array {
  return runSync(maskOfTask(g, blocked, itemsOf, costOf))
}

export function* maskOfTask(
  g: MdpGraph,
  blocked: string[],
  itemsOf: (a: MdpAction) => MdpCostItem[],
  costOf: (a: MdpAction) => number,
): Task<Uint8Array> {
  g.restoreSubstitutions()
  const mask = new Uint8Array(g.actionCount)
  if (!blocked.length) return mask
  const set = new Set(blocked)
  const actOf = new Map<number, MdpAction>()
  const actionOf = (code: number): MdpAction => {
    let a = actOf.get(code)
    if (!a) { a = decodeActionCode(code, g.targets); actOf.set(code, a) }
    return a
  }
  const byCode = new Map<number, number>()
  const isBlocked = (code: number): number => {
    let m = byCode.get(code)
    if (m == null) {
      m = itemsOf(actionOf(code)).some((it) => set.has(it.currency)) ? 1 : 0
      byCode.set(code, m)
    }
    return m
  }
  // 非预知成员的成本只跟编码有关，按编码缓存；预知成员每次带上该条目的期望轮数重算
  const flatCost = new Map<number, number>()
  const costOfMember = (code: number, tries: number): number => {
    const a = actionOf(code)
    if (!a.lock) {
      let c = flatCost.get(code)
      if (c == null) { c = costOf(a); flatCost.set(code, c) }
      return c
    }
    a.lockTries = tries
    return costOf(a)
  }
  const dom = g.dominated
  let k = 0
  for (let a = 0; a < g.actionCount; a++) {
    if (a > 0 && (a % MASK_CHUNK) === 0) yield progress('mask', a, g.actionCount)
    while (k < dom.count && dom.owner[k] < a) k++
    if (!isBlocked(g.actCodeAt(a))) continue
    let bestCost = Infinity
    let bestCode = -1
    let bestTries = 0
    for (let t = k; t < dom.count && dom.owner[t] === a; t++) {
      const code = dom.codeAt(t)
      if (isBlocked(code)) continue
      const tries = dom.triesAt(t)
      const c = costOfMember(code, tries)
      if (c < bestCost) { bestCost = c; bestCode = code; bestTries = tries }
    }
    if (bestCode >= 0) g.substitute(a, bestCode, bestCost, bestTries)
    else mask[a] = 1
  }
  return mask
}

/** 用上一候选的 V 估某动作的 Q */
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

/** 上一候选的策略在新掩码下的热启动：动作没被掩码就沿用，否则改选剩余动作里 Q 最小者 */
function* warmPolicy(
  g: MdpGraph,
  prev: { policy: Int32Array; value: Float64Array },
  mask: Uint8Array,
  out: { kept: number; picked: number },
): Task<Int32Array> {
  const n = g.stateCount
  const pol = new Int32Array(n).fill(-1)
  for (let i = 0; i < n; i++) {
    if (i > 0 && (i % WARM_CHUNK) === 0) yield progress('warm', i, n)
    const a0 = g.actStart[i]
    const a1 = g.actStart[i + 1]
    if (a0 === a1) continue
    const j = prev.policy[i]
    if (j >= 0 && mask[a0 + j] === 0) { out.kept++; pol[i] = j; continue }
    out.picked++
    let best = Infinity
    let bestJ = -1
    let cheap = Infinity
    let cheapJ = -1
    for (let a = a0; a < a1; a++) {
      if (mask[a]) continue
      const c = g.actCostAt(a)
      if (c < cheap) { cheap = c; cheapJ = a - a0 }
      const q = qWith(g, prev.value, i, a)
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
  return runSync(solveCandidatesTask(input, opts))
}

/** 分块让出版：按 workMs/restMs 节拍推进，结果与同步版逐位一致 */
export function solveCandidatesSliced(
  input: CraftRouteInput,
  opts: CandidateOptions & SliceOptions = {},
): Promise<{ candidates: MdpCandidate[]; missingPrices: string[] }> {
  return runSliced(solveCandidatesTask(input, opts), opts)
}

export function* solveCandidatesTask(
  input: CraftRouteInput,
  opts: CandidateOptions = {},
): Task<{ candidates: MdpCandidate[]; missingPrices: string[] }> {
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
  // 建图一次：用户禁用与缺价剔除在这里做，逐级禁用后面走掩码
  setProgressCandidate(0)
  const g = yield* buildGraphTask(input, { costOf, homogenisingOk, disabled: opts.disabled })
  let prev: { policy: Int32Array; value: Float64Array } | null = null

  /** 求解一次；不可解或与已有候选相同返回 false */
  function* attempt(without: string[]): Task<boolean> {
    setProgressCandidate(candidates.length)
    const t0 = performance.now()
    const counts = { kept: 0, picked: 0 }
    const mask = yield* maskOfTask(g, without, itemsOf, costOf ?? unitCostOf)
    const initPolicy = prev ? yield* warmPolicy(g, prev, mask, counts) : undefined
    const res = yield* solveGraphTask(g, { actionMask: mask, initPolicy })
    const t1 = performance.now()
    if (!isSolvable(res)) return false
    const ctx = yield* policyContextTask(res, ev)
    const plan = extractPlan(res)
    const t2 = performance.now()
    const explain = yield* extractExplainTask(res, itemsOf, ctx)
    const t3 = performance.now()
    const sim = yield* rolloutTask(res, ctx, { runs: opts.runs, seed: opts.seed })
    const t4 = performance.now()
    const moments = sim ? yield* costMomentsTask(res, ctx, sim) : null
    const t5 = performance.now()
    if (!explain || !moments) return false
    if (candidates.some((c) => sameBill(c.explain, explain))) return false
    const c: MdpCandidate = {
      without,
      expectedCost: explain.expectedTotal,
      rounds: res.rounds,
      converged: res.converged,
      plan, explain, moments,
      stats: {
        buildMs: candidates.length === 0 ? g.stats.buildMs : 0,
        materializeMs: res.stats.materializeMs,
        evaluateMs: res.stats.evaluateMs,
        improveMs: res.stats.improveMs,
        solveMs: t1 - t0,
        planMs: t2 - t1,
        explainMs: t3 - t2,
        rolloutMs: t4 - t3,
        momentsMs: t5 - t4,
        totalMs: t5 - t0,
        warmKept: counts.kept,
        warmPicked: counts.picked,
      },
    }
    candidates.push(c)
    opts.onCandidate?.(c)
    prev = { policy: res.policy, value: res.value }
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

  if (!(yield* attempt([]))) return { candidates, missingPrices: [...missing] }
  let last = candidates[0]
  let queue = mains(last)
  const max = opts.max ?? 3
  while (candidates.length < max && queue.length && required.size < 2) {
    const cur = queue.shift()!
    if (!(yield* attempt([...last.without, cur]))) { required.add(cur); continue }
    last = candidates[candidates.length - 1]
    queue = mains(last)
  }
  return { candidates, missingPrices: [...missing] }
}
