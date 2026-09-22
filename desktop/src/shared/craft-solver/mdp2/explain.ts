/**
 * 做装求解内核 T1 —— 过程详解（阶段聚合）。
 *
 * 期望到访次数 μ 改用 linear.ts 的转置解 (I − Pᵀ)μ = e_start，不再自写 Gauss-Seidel。
 * 阶段划分、gains/losses 之外的全部输出（阶段排序、每轮通货、结果分布、链接、账单）
 * 沿用 mdp/explain.ts 的规则，形状不变。恒等式 Σ_s μ(s)·cost(π(s)) = V(start) 仍是自校验。
 * 物化、转置解与阶段聚合都写成生成器，同步版是 runSync 包装。
 * author: wangjie
 */
import { decodeAction } from './graph'
import { PolicyEvaluator, type PolicyCsr } from './linear'
import { progress, runSync, type Task } from './runner'
import { decodeState, F_HIT0 } from './states'
import { isSolvable } from './plan'
import type { MdpSolveResult } from './solve'
import type { MdpAction, MdpActionKind } from '../mdp/actions'
import type { MdpCostItem, StructuredEffect } from '../mdp/behaviors/types'
import { REGISTRY } from '../mdp/behaviors/registry'

/** 阶段间链接：to = 目标阶段下标，-1 = 完成 */
export interface ExplainLink {
  to: number
  prob: number
}

export interface ExplainStage {
  kind: MdpActionKind
  gen: 'prefix' | 'suffix' | null
  /** 每轮平均通货组合（到访加权） */
  costItems: MdpCostItem[]
  effect: StructuredEffect
  /** 期望轮数（该阶段动作的期望执行次数 Σμ） */
  uses: number
  /** 期望花费（costOf 口径） */
  cost: number
  /** 到访加权平均已命中目标数（阶段排序依据） */
  meanHits: number
  /** 与 targets 同序：该阶段执行时各目标已命中的概率（状态占用口径） */
  targetHitRates: number[]
  /** 与 targets 同序：每次使用该阶段动作时各目标从未命中变为命中的概率 */
  targetGainRates: number[]
  /** 与 targets 同序：每次使用该阶段动作时各目标从命中变为未命中的概率 */
  targetLossRates: number[]
  outcome: { forward: number; stay: number; lateral: number; backward: number }
  forwardTo: ExplainLink[]
  lateralTo: ExplainLink[]
  backwardTo: ExplainLink[]
}

export interface MdpExplain {
  stages: ExplainStage[]
  expectedTotal: number
  /** Σ阶段期望花费（≈expectedTotal，恒等式自校验） */
  costSum: number
  /** 期望通货账单，按数量降序 */
  bill: MdpCostItem[]
}

/** 固定策略下的转移与逐状态代价，explain / moments / rollout 共用一份 */
export interface PolicyContext {
  csr: PolicyCsr
  /** 每状态执行策略动作的成本（goal=0，死端=∞） */
  cost: Float64Array
  /** 每状态执行策略动作的操作次数（预知变体 = 期望预知轮数） */
  ops: Float64Array
  ev: PolicyEvaluator
}

/** 物化与聚合类循环每这么多状态让出一次 */
const SCAN_CHUNK = 4096

/** 把当前策略的转移物化成 CSR，并给出成本与操作次数向量 */
export function policyContext(res: MdpSolveResult, ev: PolicyEvaluator = new PolicyEvaluator()): PolicyContext {
  return runSync(policyContextTask(res, ev))
}

export function* policyContextTask(res: MdpSolveResult, ev: PolicyEvaluator = new PolicyEvaluator()): Task<PolicyContext> {
  const g = res.graph
  const n = g.stateCount
  const tpls = g.templates
  const rowStart = new Int32Array(n + 1)
  const cost = new Float64Array(n)
  const ops = new Float64Array(n)
  let need = 0
  for (let i = 0; i < n; i++) {
    if (i > 0 && (i % SCAN_CHUNK) === 0) yield progress('policyCtx', i, n * 2)
    const j = res.policy[i]
    if (j >= 0) need += tpls.count(g.actTplAt(g.actStart[i] + j))
  }
  const col = new Int32Array(need)
  const prob = new Float64Array(need)
  const fields = new Int32Array(g.layout.fieldCount)
  const T = g.layout.targetCount
  let w = 0
  for (let i = 0; i < n; i++) {
    if (i > 0 && (i % SCAN_CHUNK) === 0) yield progress('policyCtx', n + i, n * 2)
    rowStart[i] = w
    const j = res.policy[i]
    if (j < 0) {
      decodeState(g.layout, g.packed[i], fields)
      let goal = true
      for (let k = 0; k < T; k++) if (fields[F_HIT0 + k] === 0) { goal = false; break }
      cost[i] = goal ? 0 : Infinity
      ops[i] = goal ? 0 : Infinity
      continue
    }
    const a = g.actStart[i] + j
    cost[i] = g.actCostAt(a)
    ops[i] = Math.max(1, g.actLockTriesAt(a))
    const t = g.actTplAt(a)
    const b0 = tpls.start(t)
    const cnt = tpls.count(t)
    const p0 = g.packed[i]
    for (let k = 0; k < cnt; k++) {
      col[w] = g.states.find(p0 + g.diffDeltaOf[tpls.diffAt(b0 + k)])
      prob[w] = tpls.probAt(b0 + k)
      w++
    }
  }
  rowStart[n] = w
  return { csr: { n, rowStart, col, prob }, cost, ops, ev }
}

interface StageAgg {
  key: string
  kind: MdpActionKind
  gen: 'prefix' | 'suffix' | null
  firstSeen: number
  uses: number
  cost: number
  hitsW: number
  hitRatesW: number[]
  gainW: number[]
  lossW: number[]
  stayW: number
  billW: Map<string, number>
  links: Map<string, { f: number; l: number; b: number }>
  repMu: number
  repEffect: StructuredEffect
}

const effectOf = (a: MdpAction): StructuredEffect => REGISTRY[a.kind].effect(a)

/**
 * 最优策略 → 阶段聚合过程详解。不可解返回 null。
 * costItemsOf 依赖 targets/pools/baseCode，由调用方闭包传入。
 */
export function extractExplain(
  res: MdpSolveResult,
  costItemsOf: (a: MdpAction) => MdpCostItem[],
  ctx: PolicyContext = policyContext(res),
): MdpExplain | null {
  return runSync(extractExplainTask(res, costItemsOf, ctx))
}

export function* extractExplainTask(
  res: MdpSolveResult,
  costItemsOf: (a: MdpAction) => MdpCostItem[],
  ctx: PolicyContext,
): Task<MdpExplain | null> {
  if (!isSolvable(res)) return null
  const g = res.graph
  const n = g.stateCount
  const T = g.layout.targetCount
  const { rowStart, col, prob } = ctx.csr

  // 1. 期望到访次数 μ：转置系统，只有起点可达的状态为正
  const mu = (yield* ctx.ev.solveTransposedTask(ctx.csr, res.startId)).value

  // 2. 策略可达子图的局部序（起点=0，沿策略出边发现）：阶段并列时按这个序 tie-break，
  //    与旧 explain.ts 一致，不依赖全图 id
  const localOf = new Int32Array(n).fill(-1)
  const discovered = new Int32Array(n)
  localOf[res.startId] = 0
  discovered[0] = res.startId
  let nLocal = 1
  for (let q = 0; q < nLocal; q++) {
    const i = discovered[q]
    for (let e = rowStart[i]; e < rowStart[i + 1]; e++) {
      const nx = col[e]
      if (nx >= 0 && localOf[nx] < 0) { localOf[nx] = nLocal; discovered[nLocal++] = nx }
    }
  }

  // 3. 每个有质量的状态定阶段 key（goal / 死端为 null）
  const fields = new Int32Array(g.layout.fieldCount)
  const hitsAt = new Int32Array(n).fill(-1)
  const maskAt = new Int32Array(n)
  const keyOf: (string | null)[] = new Array(n).fill(null)
  const actionOf: (MdpAction | null)[] = new Array(n).fill(null)
  const itemsOf: (MdpCostItem[] | null)[] = new Array(n).fill(null)
  const live: number[] = []
  for (let q = 0; q < nLocal; q++) {
    if (q > 0 && (q % SCAN_CHUNK) === 0) yield progress('explain', q, nLocal)
    const i = discovered[q]
    const w = mu[i]
    if (!(w > 0) || !Number.isFinite(w)) continue
    decodeState(g.layout, g.packed[i], fields)
    let h = 0
    let mask = 0
    for (let k = 0; k < T; k++) if (fields[F_HIT0 + k] !== 0) { h++; mask |= 1 << k }
    hitsAt[i] = h
    maskAt[i] = mask
    const j = res.policy[i]
    if (j < 0) continue
    const action = decodeAction(g, g.actStart[i] + j)
    const items = costItemsOf(action)
    actionOf[i] = action
    itemsOf[i] = items
    keyOf[i] = `${action.kind}|${action.gen ?? ''}|${items.map((it) => it.currency).sort().join('+')}`
    live.push(i)
  }
  // 链接目标可能是尚未定过命中数的状态（μ>0 必定已定，这里兜底解码），顺带补上命中位图
  const hitsFor = (id: number): number => {
    if (hitsAt[id] >= 0) return hitsAt[id]
    decodeState(g.layout, g.packed[id], fields)
    let h = 0
    let mask = 0
    for (let k = 0; k < T; k++) if (fields[F_HIT0 + k] !== 0) { h++; mask |= 1 << k }
    hitsAt[id] = h
    maskAt[id] = mask
    return h
  }

  // 4. 按 μ 加权聚合
  const aggs = new Map<string, StageAgg>()
  let scanned = 0
  for (const i of live) {
    if (++scanned % SCAN_CHUNK === 0) yield progress('explain', scanned, live.length)
    const key = keyOf[i]!
    const action = actionOf[i]!
    const w = mu[i]
    let agg = aggs.get(key)
    if (!agg) {
      agg = {
        key, kind: action.kind, gen: action.gen ?? null, firstSeen: localOf[i],
        uses: 0, cost: 0, hitsW: 0, hitRatesW: new Array(T).fill(0),
        gainW: new Array(T).fill(0), lossW: new Array(T).fill(0), stayW: 0,
        billW: new Map(), links: new Map(), repMu: -1, repEffect: effectOf(action),
      }
      aggs.set(key, agg)
    }
    agg.uses += w
    agg.cost += w * ctx.cost[i]
    const h = hitsAt[i]
    agg.hitsW += w * h
    const mask = maskAt[i]
    for (let k = 0; k < T; k++) if (mask & (1 << k)) agg.hitRatesW[k] += w
    for (const it of itemsOf[i]!) agg.billW.set(it.currency, (agg.billW.get(it.currency) ?? 0) + w * it.count)
    if (w > agg.repMu) {
      agg.repMu = w
      agg.repEffect = effectOf(action)
    }
    for (let e = rowStart[i]; e < rowStart[i + 1]; e++) {
      const nx = col[e]
      const wp = w * prob[e]
      // 目标位 0→1 / 1→0 的转移累计（与 stay/lateral 的归类无关，必须先记）
      if (nx >= 0 && nx !== i) {
        hitsFor(nx)
        const gained = maskAt[nx] & ~mask
        const lost = mask & ~maskAt[nx]
        if (gained | lost) {
          for (let k = 0; k < T; k++) {
            const bit = 1 << k
            if (gained & bit) agg.gainW[k] += wp
            else if (lost & bit) agg.lossW[k] += wp
          }
        }
      }
      if (nx === i) { agg.stayW += wp; continue }
      const destKey = nx >= 0 ? keyOf[nx] : null
      if (destKey === key) { agg.stayW += wp; continue }
      const dk = destKey ?? 'goal'
      let link = agg.links.get(dk)
      if (!link) { link = { f: 0, l: 0, b: 0 }; agg.links.set(dk, link) }
      const dh = nx >= 0 ? hitsFor(nx) : h + 1
      if (destKey === null || dh > h) link.f += wp
      else if (dh < h) link.b += wp
      else link.l += wp
    }
  }

  // 5. 排序（平均命中数升序，同层按策略可达子图的发现序）与链接落位
  const ordered = [...aggs.values()].sort((a, b) => a.hitsW / a.uses - b.hitsW / b.uses || a.firstSeen - b.firstSeen)
  const idxOfKey = new Map<string, number>()
  ordered.forEach((a, i) => idxOfKey.set(a.key, i))
  const bill = new Map<string, number>()
  const stages: ExplainStage[] = ordered.map((a) => {
    for (const [cur, cnt] of a.billW) bill.set(cur, (bill.get(cur) ?? 0) + cnt)
    const linkList = (pick: (l: { f: number; l: number; b: number }) => number): ExplainLink[] =>
      [...a.links.entries()]
        .map(([k, l]) => ({ to: k === 'goal' ? -1 : idxOfKey.get(k)!, prob: pick(l) / a.uses }))
        .filter((x) => x.prob > 1e-9)
        .sort((x, y) => y.prob - x.prob)
    const forwardTo = linkList((l) => l.f)
    const lateralTo = linkList((l) => l.l)
    const backwardTo = linkList((l) => l.b)
    const sum = (list: ExplainLink[]): number => list.reduce((s, x) => s + x.prob, 0)
    return {
      kind: a.kind,
      gen: a.gen,
      costItems: [...a.billW.entries()].map(([currency, cnt]) => ({ currency, count: cnt / a.uses })).sort((x, y) => y.count - x.count),
      effect: a.repEffect,
      uses: a.uses,
      cost: a.cost,
      meanHits: a.hitsW / a.uses,
      targetHitRates: a.hitRatesW.map((x) => x / a.uses),
      targetGainRates: a.gainW.map((x) => x / a.uses),
      targetLossRates: a.lossW.map((x) => x / a.uses),
      outcome: { forward: sum(forwardTo), stay: a.stayW / a.uses, lateral: sum(lateralTo), backward: sum(backwardTo) },
      forwardTo, lateralTo, backwardTo,
    }
  })
  return {
    stages,
    expectedTotal: res.value[res.startId],
    costSum: stages.reduce((s, st) => s + st.cost, 0),
    bill: [...bill.entries()].map(([currency, count]) => ({ currency, count })).sort((x, y) => y.count - x.count),
  }
}
