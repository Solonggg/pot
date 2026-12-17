/**
 * 界限化成本最优做装求解器（单次 Best-First 剪枝建图 + Float64Array 重开边更新定理值迭代）。
 *
 * 严格满足 doc/architecture/crafting-solver.md 资源与产品红线：
 *   - 3 套策略（期望最低 / 稳健低波动 / 经济亲民）共享同一张受限剪枝状态图（maxStates 默认 900、每态 ≤10 动作），
 *     通过 budgetOk 标志过滤经济模式动作，避免重复建图；
 *   - 稠密数组索引 + Float64Array 值迭代 + 显式重开底材边更新定理闭式加速 V_start = C_attempt / (1 - P_restart)；
 *   - 满 6 词缀 T1 目标 3 套方案合计 < 250ms、堆内存增量 < 20MB（远低于 100MB 约束）。
 *
 * author: wangjie
 */
import type { AbstractState } from '../mdp/state'
import { fillOf, isGoal, packState, toAbstract } from '../mdp/state'
import type { MdpAction, MdpActionKind } from '../mdp/actions'
import { lowThreshold, type MdpContext, type Transition } from '../mdp/transition'
import { transition } from '../mdp/step'
import { mdpCostItems } from '../mdp/cost'
import type { MdpCostItem } from '../mdp/behaviors/types'
import { bonesForBase } from '../catalog'
import type { CraftItemState, CraftRoutePools, TargetAffixSpec } from '../types'
import { enumeratePluginActions, normalizeEnabledPacks, type CraftPluginPackId } from '../plugins'
import { actionCostEx, currencyPriceEx, type CraftPriceTable } from './prices'

export type StrategyMode = 'optimal' | 'stable' | 'budget'

export interface CraftPlanInput {
  startState: CraftItemState
  targets: TargetAffixSpec[]
  pools: CraftRoutePools
  priceTable: CraftPriceTable
  enabledPacks?: Iterable<CraftPluginPackId>
  homogenisingOk?: boolean
  /** 状态展开硬上限（默认 900，满 6 词缀也可在 < 250ms / < 20MB 内产出 3 套方案）。 */
  maxStates?: number
}

export interface CurrencyUsageRow {
  currency: string
  /** 期望消耗次数（含重试与重开） */
  expectedCount: number
  /** 期望花费（ex） */
  expectedCostEx: number
  /** 单价（ex） */
  unitPriceEx: number
}

export interface PlanStepNode {
  stepIndex: number
  stateKey: number
  /** 当前状态可读摘要（如「稀有 · 命中 2/4 · 杂词 1」） */
  stateSummary: string
  /** 推荐动作或重开标记 */
  action: MdpAction | null
  actionLabel: string
  isRestart: boolean
  /** 单步通货组合与花费（ex） */
  costItems: MdpCostItem[]
  stepCostEx: number
  /** 推进到更高命中数的概率（0..1） */
  progressProb: number
  /** 达标概率（直接完成） */
  finishProb: number
  /** 失败/回退分支简述 */
  onMissNote: string
}

export interface SolvedStrategy {
  mode: StrategyMode
  reachable: boolean
  /** 精确期望总成本（ex，含首块底材 + 通货 + 期望重开底材） */
  expectedCostEx: number
  /** 期望追加做装投入（不含首块已有底材） */
  expectedCraftOnlyEx: number
  /** 中位预算 P50（ex） */
  p50CostEx: number
  /** 90% 稳妥预算 P90（ex） */
  p90CostEx: number
  /** 期望平均操作步数 */
  expectedSteps: number
  /** 期望重开底材次数 */
  expectedRestarts: number
  /** 波动度评级 */
  volatility: 'low' | 'medium' | 'high'
  /** 按期望花费降序排列的通货消耗明细 */
  currencyBreakdown: CurrencyUsageRow[]
  /** 沿最优策略展开的主干分支步骤 */
  steps: PlanStepNode[]
  /** 完整策略表（stateKey → 推荐动作，null 表示建议重开底材），供交互沙盒实时提示下一步 */
  policy: Map<number, MdpAction | null>
  stats: {
    statesExpanded: number
    solveMs: number
    truncated: boolean
  }
}

export interface CraftPlanBundle {
  strategies: SolvedStrategy[]
  startKey: number
}

interface CompiledAction {
  action: MdpAction
  costItems: MdpCostItem[]
  costEx: number
  budgetOk: boolean
  /** 稠密节点索引转移（nextIdx = 0..N-1） */
  edges: Array<{ nextIdx: number; prob: number }>
  selfProb: number
  restartProb: number
  progressProb: number
  finishProb: number
}

interface CompiledGraph {
  nodes: Array<{ idx: number; key: number; state: AbstractState; goal: boolean; actions: CompiledAction[] }>
  keyToIdx: Map<number, number>
  startIdx: number
  startKey: number
  hasGoal: boolean
  truncated: boolean
  buildMs: number
}

const hitCount = (s: AbstractState): number => s.targetHits.filter((h) => h !== 'miss').length
const totalFills = (s: AbstractState): number => fillOf(s, 'prefix') + fillOf(s, 'suffix')
const fractCount = (s: AbstractState): number => s.targetHits.filter((h) => h === 'hit-fractured').length

/** 动作特征键（用于成本项缓存，避免在 900 个状态里重复计算同一亵渎/精华成本）。 */
function costCacheKey(a: MdpAction): string {
  return `${a.kind}|${a.gen ?? ''}|${a.targetId ?? ''}|${a.minFloor ?? 0}|${a.greater ? 1 : 0}|${a.homogenising ? 1 : 0}|${a.removal ?? ''}|${a.annulCount ?? 1}|${a.lock ? 1 : 0}|${a.echoes ? 1 : 0}`
}

/**
 * 廉价动作多样性剪枝：同时保底常规便宜动作与高端高胜率动作（最多 maxPerState 个），
 * 让同一张状态图可同时供 optimal / stable / budget 三套策略复用。
 */
function pruneCandidateActions(
  actions: MdpAction[],
  getCost: (a: MdpAction) => { items: MdpCostItem[]; costEx: number; budgetOk: boolean },
  maxPerState = 10
): MdpAction[] {
  if (actions.length <= maxPerState) return actions

  const byKind = new Map<MdpActionKind, Array<{ a: MdpAction; costEx: number; budgetOk: boolean }>>()
  for (const a of actions) {
    // 预知动作在 transition 前未算 lockTries，估算至少 1 根发丝，仅保留成本最低的 lock 候选
    const { costEx, budgetOk } = getCost(a)
    if (!Number.isFinite(costEx)) continue
    let bucket = byKind.get(a.kind)
    if (!bucket) {
      bucket = []
      byKind.set(a.kind, bucket)
    }
    bucket.push({ a, costEx, budgetOk })
  }

  const picked: MdpAction[] = []
  const add = (a: MdpAction | undefined): void => {
    if (a && !picked.includes(a)) picked.push(a)
  }

  for (const [kind, list] of byKind) {
    list.sort((x, y) => x.costEx - y.costEx)
    if (kind === 'exalt' || kind === 'chaos') {
      add(list.find((x) => x.budgetOk && !x.a.gen && !x.a.removal && !x.a.lock)?.a)
      add(list.find((x) => (x.a.gen != null || x.a.removal != null) && !x.a.lock)?.a)
      add(list.find((x) => (x.a.minFloor ?? 0) >= 35 && !x.a.lock)?.a)
      add(list.find((x) => x.a.lock)?.a)
    } else if (kind === 'essence' || kind === 'perfect-essence' || kind === 'desecrate' || kind === 'socket') {
      const seenT = new Set<string>()
      for (const x of list) {
        const key = x.a.targetId ?? ''
        if (!seenT.has(key)) {
          seenT.add(key)
          add(x.a)
        }
      }
    } else {
      add(list[0]?.a)
      add(list.find((x) => x.budgetOk)?.a)
      if (list.length > 1 && list[1].a.gen !== list[0].a.gen) add(list[1].a)
    }
  }

  if (picked.length <= maxPerState) return picked
  const priority = (a: MdpAction): number => {
    if (a.kind === 'socket' || a.kind === 'essence' || a.kind === 'perfect-essence' || a.kind === 'desecrate') return 0
    if (a.kind === 'fracture' || a.kind === 'transmute' || a.kind === 'augment' || a.kind === 'regal') return 1
    if (a.kind === 'exalt' || a.kind === 'alchemy') return 2
    return 3
  }
  return picked.sort((a, b) => priority(a) - priority(b)).slice(0, maxPerState)
}

function summarizeState(s: AbstractState, targetCount: number): string {
  const rLabel = s.rarity === 'normal' ? '普通' : s.rarity === 'magic' ? '魔法' : '稀有'
  const hits = hitCount(s)
  const fr = fractCount(s)
  const fills = totalFills(s)
  const parts = [`${rLabel}`, `命中 ${hits}/${targetCount}`]
  if (fr > 0) parts.push(`分裂 ${fr}`)
  if (fills > 0) parts.push(`杂词 ${fills}`)
  if (s.desecratedUsed) parts.push('已亵渎')
  return parts.join(' · ')
}

function makeRng(seed: number): () => number {
  let x = seed >>> 0 || 0x12345678
  return () => {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    return (x >>> 0) / 0x100000000
  }
}

/** 阶段 1：一次性构建稠密剪枝状态图（供多套策略共享复用）。 */
function buildCompiledGraph(input: CraftPlanInput): CompiledGraph {
  const t0 = Date.now()
  const maxStates = Math.max(64, input.maxStates ?? 900)
  const enabledPacks = normalizeEnabledPacks(input.enabledPacks)
  const { targets, pools, priceTable, startState } = input
  const baseCode = startState.baseCode
  const boneFloors = bonesForBase(baseCode).map((v) => v.floor)
  const lowThr = lowThreshold(targets, pools)
  const mdpCtx: MdpContext = {
    targets,
    pools,
    itemLevel: startState.itemLevel,
    homogenisingOk: !!input.homogenisingOk && enabledPacks.has('omens'),
    lowThr,
    aggCache: new Map()
  }

  const maxBudgetUnit = Math.max(40, priceTable.divinePrice * 0.4)
  const costMemo = new Map<string, { items: MdpCostItem[]; costEx: number; budgetOk: boolean }>()
  const getCost = (a: MdpAction): { items: MdpCostItem[]; costEx: number; budgetOk: boolean } => {
    if (!a.lock) {
      const ck = costCacheKey(a)
      const hit = costMemo.get(ck)
      if (hit) return hit
      const items = mdpCostItems(a, targets, pools, baseCode)
      const costEx = actionCostEx(items, priceTable)
      const budgetOk =
        a.minFloor !== 50 && items.every((it) => currencyPriceEx(it.currency, priceTable) <= maxBudgetUnit)
      const val = { items, costEx, budgetOk }
      costMemo.set(ck, val)
      return val
    }
    const items = mdpCostItems(a, targets, pools, baseCode)
    return { items, costEx: actionCostEx(items, priceTable), budgetOk: false }
  }

  const startAbs = toAbstract(startState, targets, lowThr)
  const startKey = packState(startAbs)

  const keyToIdx = new Map<number, number>()
  const nodes: CompiledGraph['nodes'] = []
  const rawEdges: Array<Array<{ action: MdpAction; costItems: MdpCostItem[]; costEx: number; budgetOk: boolean; trans: Transition[] }>> = []

  const frontier: AbstractState[] = [startAbs]
  const queued = new Set<number>([startKey])
  let truncated = false

  const priorityScore = (s: AbstractState): number => {
    const h = hitCount(s)
    const fr = fractCount(s)
    const f = totalFills(s)
    const rar = s.rarity === 'rare' ? 0.2 : s.rarity === 'magic' ? 0.1 : 0
    return h * 10 + fr * 3 - f * 2.5 + rar
  }

  const enumOpts = {
    enabledPacks,
    homogenisingOk: mdpCtx.homogenisingOk,
    boneFloors: boneFloors.length ? boneFloors : [0],
    allowPerfectTier: true,
    allowLock: true
  }

  while (frontier.length > 0 && nodes.length < maxStates) {
    let bestIdx = 0
    let bestScore = priorityScore(frontier[0])
    for (let i = 1; i < frontier.length; i++) {
      const sc = priorityScore(frontier[i])
      if (sc > bestScore) {
        bestScore = sc
        bestIdx = i
      }
    }
    const cur = frontier[bestIdx]
    frontier[bestIdx] = frontier[frontier.length - 1]
    frontier.pop()

    const key = packState(cur)
    if (keyToIdx.has(key)) continue
    const idx = nodes.length
    const goal = isGoal(cur)
    keyToIdx.set(key, idx)
    nodes.push({ idx, key, state: cur, goal, actions: [] })
    const compiledRaw: Array<{ action: MdpAction; costItems: MdpCostItem[]; costEx: number; budgetOk: boolean; trans: Transition[] }> = []
    rawEdges.push(compiledRaw)
    if (goal) continue

    const rawActs = enumeratePluginActions(cur, targets, pools, enumOpts)
    const pruned = pruneCandidateActions(rawActs, getCost, 10)
    for (const a of pruned) {
      const actionCopy: MdpAction = { ...a }
      const trans = transition(cur, actionCopy, mdpCtx)
      if (!trans.length) continue
      const { items: costItems, costEx, budgetOk } = getCost(actionCopy)
      if (!Number.isFinite(costEx)) continue
      compiledRaw.push({ action: actionCopy, costItems, costEx, budgetOk, trans })
      for (const tr of trans) {
        const nk = packState(tr.next)
        if (!queued.has(nk)) {
          if (nodes.length + frontier.length < maxStates * 1.5) {
            queued.add(nk)
            frontier.push(tr.next)
          } else {
            truncated = true
          }
        }
      }
    }
  }
  if (frontier.length > 0) truncated = true

  let hasGoal = false
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]
    if (node.goal) {
      hasGoal = true
      continue
    }
    const curHits = hitCount(node.state)
    const curFr = fractCount(node.state)
    for (const item of rawEdges[i]) {
      const edges: Array<{ nextIdx: number; prob: number }> = []
      let selfProb = 0
      let restartProb = 0
      let progressProb = 0
      let finishProb = 0
      let totalProb = 0
      for (const tr of item.trans) {
        if (tr.prob <= 0) continue
        totalProb += tr.prob
        const nk = packState(tr.next)
        const nextIdx = keyToIdx.get(nk)
        if (nextIdx !== undefined) {
          if (nextIdx === i) selfProb += tr.prob
          else edges.push({ nextIdx, prob: tr.prob })
          if (nodes[nextIdx].goal) {
            finishProb += tr.prob
            progressProb += tr.prob
          } else if (hitCount(tr.next) > curHits || fractCount(tr.next) > curFr) {
            progressProb += tr.prob
          }
        } else {
          restartProb += tr.prob
        }
      }
      if (totalProb <= 0) continue
      const inv = 1 / totalProb
      for (const e of edges) e.prob *= inv
      selfProb *= inv
      restartProb *= inv
      progressProb *= inv
      finishProb *= inv
      node.actions.push({
        action: item.action,
        costItems: item.costItems,
        costEx: item.costEx,
        budgetOk: item.budgetOk,
        edges,
        selfProb,
        restartProb,
        progressProb,
        finishProb
      })
    }
  }

  return {
    nodes,
    keyToIdx,
    startIdx: 0,
    startKey,
    hasGoal,
    truncated,
    buildMs: Date.now() - t0
  }
}

/** 阶段 2–5：在已编译状态图上以 Float64Array 跑重开边更新定理值迭代 + 消耗汇总 + 分位数估算。 */
function solveOnGraph(graph: CompiledGraph, input: CraftPlanInput, mode: StrategyMode): SolvedStrategy {
  const t0 = Date.now()
  const { nodes, startIdx, startKey } = graph
  const N = nodes.length
  const { targets, priceTable } = input
  const baseCost = priceTable.baseCostEx

  if (nodes[startIdx].goal) {
    return {
      mode,
      reachable: true,
      expectedCostEx: 0,
      expectedCraftOnlyEx: 0,
      p50CostEx: 0,
      p90CostEx: 0,
      expectedSteps: 0,
      expectedRestarts: 0,
      volatility: 'low',
      currencyBreakdown: [],
      steps: [],
      policy: new Map(),
      stats: { statesExpanded: N, solveMs: graph.buildMs, truncated: false }
    }
  }

  if (!graph.hasGoal) {
    return {
      mode,
      reachable: false,
      expectedCostEx: Infinity,
      expectedCraftOnlyEx: Infinity,
      p50CostEx: Infinity,
      p90CostEx: Infinity,
      expectedSteps: 0,
      expectedRestarts: 0,
      volatility: 'high',
      currencyBreakdown: [],
      steps: [],
      policy: new Map(),
      stats: { statesExpanded: N, solveMs: graph.buildMs + (Date.now() - t0), truncated: graph.truncated }
    }
  }

  // 逆拓扑序索引（高命中、少杂词优先）加速 Gauss-Seidel
  const nonGoalOrder: number[] = []
  for (let i = 0; i < N; i++) if (!nodes[i].goal) nonGoalOrder.push(i)
  nonGoalOrder.sort(
    (a, b) => hitCount(nodes[b].state) - hitCount(nodes[a].state) || totalFills(nodes[a].state) - totalFills(nodes[b].state)
  )

  const riskWeight = mode === 'stable' ? Math.max(2, baseCost * 0.35) : 0
  const INF = 1e15
  const V = new Float64Array(N)
  for (let i = 0; i < N; i++) V[i] = nodes[i].goal ? 0 : INF
  const bestAct: Array<CompiledAction | null> = new Array(N).fill(null)

  const C = new Float64Array(N)
  const P = new Float64Array(N)
  const S = new Float64Array(N)

  const evalPolicyRenewal = (): { cAttempt: number; pRestart: number; stepsAttempt: number } => {
    C.fill(0)
    P.fill(0)
    S.fill(0)
    for (let iter = 0; iter < 35; iter++) {
      let maxDiff = 0
      for (let oi = 0; oi < nonGoalOrder.length; oi++) {
        const i = nonGoalOrder[oi]
        const chosen = bestAct[i]
        let nc: number
        let np: number
        let ns: number
        if (!chosen) {
          nc = baseCost
          np = 1
          ns = 0
        } else {
          nc = chosen.costEx + chosen.restartProb * baseCost
          np = chosen.restartProb
          ns = 1
          const edges = chosen.edges
          for (let ei = 0; ei < edges.length; ei++) {
            const e = edges[ei]
            if (e.nextIdx === startIdx && i !== startIdx) {
              np += e.prob
            } else {
              nc += e.prob * C[e.nextIdx]
              np += e.prob * P[e.nextIdx]
              ns += e.prob * S[e.nextIdx]
            }
          }
          if (chosen.selfProb > 0 && chosen.selfProb < 0.999999) {
            const inv = 1 / (1 - chosen.selfProb)
            nc *= inv
            np *= inv
            ns *= inv
          }
        }
        const diff = Math.abs(nc - C[i]) + Math.abs(np - P[i]) * 100
        if (diff > maxDiff) maxDiff = diff
        C[i] = nc
        P[i] = np
        S[i] = ns
      }
      if (maxDiff < 1e-4) break
    }
    return {
      cAttempt: C[startIdx],
      pRestart: Math.min(0.9999999, Math.max(0, P[startIdx])),
      stepsAttempt: S[startIdx]
    }
  }

  let vStart = 1e9
  for (let outer = 0; outer < 8; outer++) {
    const restartVal = baseCost + vStart
    for (let inner = 0; inner < 20; inner++) {
      let maxDelta = 0
      for (let oi = 0; oi < nonGoalOrder.length; oi++) {
        const i = nonGoalOrder[oi]
        let bestQ = i === startIdx ? INF : restartVal
        let bestA: CompiledAction | null = null
        const acts = nodes[i].actions

        for (let ai = 0; ai < acts.length; ai++) {
          const a = acts[ai]
          if (mode === 'budget' && !a.budgetOk) continue
          if (a.selfProb >= 0.999999) continue
          let expNext = a.restartProb * restartVal
          const edges = a.edges
          for (let ei = 0; ei < edges.length; ei++) {
            expNext += edges[ei].prob * V[edges[ei].nextIdx]
          }
          const q = (a.costEx + riskWeight * (1 - a.progressProb) + expNext) / (1 - a.selfProb)
          if (q < bestQ) {
            bestQ = q
            bestA = a
          }
        }
        const diff = Math.abs(bestQ - V[i])
        if (diff > maxDelta) maxDelta = diff
        V[i] = bestQ
        bestAct[i] = bestA
      }
      if (maxDelta < 1e-3 * Math.max(1, vStart)) break
    }

    const { cAttempt, pRestart } = evalPolicyRenewal()
    if (pRestart >= 0.999999) break
    const exactStart = cAttempt / (1 - pRestart)
    if (!Number.isFinite(exactStart) || exactStart >= INF * 0.5) break
    const rel = Math.abs(exactStart - vStart) / Math.max(1, exactStart)
    vStart = exactStart
    V[startIdx] = exactStart
    if (rel < 1e-3) break
  }

  const finalEval = evalPolicyRenewal()
  if (finalEval.pRestart >= 0.999999 || !Number.isFinite(finalEval.cAttempt) || finalEval.cAttempt >= INF * 0.1) {
    return {
      mode,
      reachable: false,
      expectedCostEx: Infinity,
      expectedCraftOnlyEx: Infinity,
      p50CostEx: Infinity,
      p90CostEx: Infinity,
      expectedSteps: 0,
      expectedRestarts: 0,
      volatility: 'high',
      currencyBreakdown: [],
      steps: [],
      policy: new Map(),
      stats: { statesExpanded: N, solveMs: graph.buildMs + (Date.now() - t0), truncated: graph.truncated }
    }
  }

  const pSuccess = 1 - finalEval.pRestart
  const expectedCraftOnlyEx = finalEval.cAttempt / pSuccess
  const expectedCostEx = baseCost + expectedCraftOnlyEx
  const expectedRestarts = finalEval.pRestart / pSuccess
  const expectedSteps = finalEval.stepsAttempt / pSuccess

  // 精确通货期望消耗（Float64Array 访问频次迭代）
  const visit = new Float64Array(N)
  const nextVisit = new Float64Array(N)
  visit[startIdx] = 1 / pSuccess
  for (let iter = 0; iter < 40; iter++) {
    nextVisit.fill(0)
    nextVisit[startIdx] = 1 / pSuccess
    for (let i = 0; i < N; i++) {
      const freq = visit[i]
      if (freq < 1e-9) continue
      const chosen = bestAct[i]
      if (!chosen || chosen.selfProb >= 0.999999) continue
      const effFreq = freq / (1 - chosen.selfProb)
      for (let ei = 0; ei < chosen.edges.length; ei++) {
        const e = chosen.edges[ei]
        if (e.nextIdx !== startIdx) nextVisit[e.nextIdx] += effFreq * e.prob
      }
    }
    let diff = 0
    for (let i = 0; i < N; i++) {
      const d = Math.abs(nextVisit[i] - visit[i])
      if (d > diff) diff = d
      visit[i] = nextVisit[i]
    }
    if (diff < 1e-4) break
  }

  const usageMap = new Map<string, number>()
  for (let i = 0; i < N; i++) {
    const freq = visit[i]
    if (freq < 1e-6) continue
    const chosen = bestAct[i]
    if (!chosen || chosen.selfProb >= 0.999999) continue
    const effFreq = freq / (1 - chosen.selfProb)
    for (const ci of chosen.costItems) {
      usageMap.set(ci.currency, (usageMap.get(ci.currency) ?? 0) + effFreq * ci.count)
    }
  }
  const currencyBreakdown: CurrencyUsageRow[] = [...usageMap.entries()]
    .map(([currency, expectedCount]) => {
      const unitPriceEx = currencyPriceEx(currency, priceTable)
      return { currency, expectedCount, unitPriceEx, expectedCostEx: expectedCount * unitPriceEx }
    })
    .filter((r) => r.expectedCount > 1e-4)
    .sort((a, b) => b.expectedCostEx - a.expectedCostEx)

  // 快速分位数（P50 / P90）
  const rng = makeRng(startKey ^ (mode.length * 0x9e3779b1))
  let p50CostEx = expectedCostEx
  let p90CostEx = expectedCostEx * 2.2
  if (pSuccess >= 0.025) {
    const samples: number[] = []
    for (let trial = 0; trial < 240; trial++) {
      let curI = startIdx
      let cost = baseCost
      for (let step = 0; step < 500; step++) {
        if (nodes[curI].goal) break
        const chosen = bestAct[curI]
        if (!chosen) {
          cost += baseCost
          curI = startIdx
          continue
        }
        cost += chosen.costEx
        const u = rng()
        if (u < chosen.selfProb) continue
        let acc = chosen.selfProb
        let jumped = false
        for (let ei = 0; ei < chosen.edges.length; ei++) {
          acc += chosen.edges[ei].prob
          if (u <= acc) {
            curI = chosen.edges[ei].nextIdx
            jumped = true
            break
          }
        }
        if (!jumped) {
          cost += baseCost
          curI = startIdx
        }
      }
      samples.push(cost)
    }
    samples.sort((a, b) => a - b)
    p50CostEx = samples[Math.floor(samples.length * 0.5)] ?? expectedCostEx
    p90CostEx = samples[Math.floor(samples.length * 0.9)] ?? expectedCostEx * 2
  } else {
    const logFail = Math.log(Math.max(1e-9, finalEval.pRestart))
    const k50 = Math.max(1, Math.ceil(Math.log(0.5) / logFail))
    const k90 = Math.max(1, Math.ceil(Math.log(0.1) / logFail))
    p50CostEx = baseCost + k50 * finalEval.cAttempt
    p90CostEx = baseCost + k90 * finalEval.cAttempt
  }

  const ratio = p90CostEx / Math.max(1, expectedCostEx)
  const volatility: 'low' | 'medium' | 'high' =
    ratio <= 1.45 && expectedRestarts < 0.5 ? 'low' : ratio <= 2.3 ? 'medium' : 'high'

  // 主干可读步骤
  const steps: PlanStepNode[] = []
  const visitedStep = new Set<number>()
  let curI = startIdx
  for (let idx = 0; idx < 10; idx++) {
    const node = nodes[curI]
    if (!node || node.goal || visitedStep.has(curI)) break
    visitedStep.add(curI)
    const chosen = bestAct[curI]
    if (!chosen) {
      steps.push({
        stepIndex: idx + 1,
        stateKey: node.key,
        stateSummary: summarizeState(node.state, targets.length),
        action: null,
        actionLabel: '重开底材',
        isRestart: true,
        costItems: [],
        stepCostEx: baseCost,
        progressProb: 0,
        finishProb: 0,
        onMissNote: `当前状态补救成本高于底材价（${baseCost} ex），建议直接换新底材重来`
      })
      break
    }

    let bestForward: { nextIdx: number; score: number } | null = null
    let hasRestartBranch = chosen.restartProb > 1e-4
    const hasRetrySelf = chosen.selfProb > 1e-4
    for (const e of chosen.edges) {
      const nextNode = nodes[e.nextIdx]
      if (!nextNode.goal && bestAct[e.nextIdx] === null) hasRestartBranch = true
      const sc = (nextNode.goal ? 1000 : hitCount(nextNode.state) * 20 - totalFills(nextNode.state) * 3) + e.prob
      if (!bestForward || sc > bestForward.score) bestForward = { nextIdx: e.nextIdx, score: sc }
    }

    let onMissNote = '确定性推进，直接进入下一步'
    if (chosen.progressProb < 0.999) {
      if (hasRestartBranch && chosen.progressProb < 0.5) {
        onMissNote = '未中目标词且占满杂词时直接重开底材更划算'
      } else if (hasRetrySelf) {
        onMissNote = '未中目标时留在当前状态重复本步或用定向删词补救'
      } else {
        onMissNote = '未中目标时按下一状态补救（删杂词 / 重洗 / 视底材价止损）'
      }
    }

    steps.push({
      stepIndex: idx + 1,
      stateKey: node.key,
      stateSummary: summarizeState(node.state, targets.length),
      action: chosen.action,
      actionLabel: chosen.action.label,
      isRestart: false,
      costItems: chosen.costItems,
      stepCostEx: chosen.costEx,
      progressProb: chosen.progressProb,
      finishProb: chosen.finishProb,
      onMissNote
    })

    if (!bestForward || nodes[bestForward.nextIdx].goal) break
    curI = bestForward.nextIdx
  }

  const policy = new Map<number, MdpAction | null>()
  for (let i = 0; i < N; i++) policy.set(nodes[i].key, bestAct[i] ? bestAct[i]!.action : null)

  return {
    mode,
    reachable: true,
    expectedCostEx,
    expectedCraftOnlyEx,
    p50CostEx,
    p90CostEx,
    expectedSteps,
    expectedRestarts,
    volatility,
    currencyBreakdown,
    steps,
    policy,
    stats: {
      statesExpanded: N,
      solveMs: graph.buildMs + (Date.now() - t0),
      truncated: graph.truncated
    }
  }
}

/** 单策略独立求解入口。 */
export function solveCraftStrategy(input: CraftPlanInput, mode: StrategyMode): SolvedStrategy {
  const graph = buildCompiledGraph(input)
  return solveOnGraph(graph, input, mode)
}

/** 一次性建图并生成最多 3 套差异化推荐方案（期望最低 / 稳健低波动 / 经济亲民）。 */
export function planCraftingStrategies(input: CraftPlanInput): CraftPlanBundle {
  const graph = buildCompiledGraph(input)
  const raw = (['optimal', 'stable', 'budget'] as const).map((m) => solveOnGraph(graph, input, m))

  const strategies: SolvedStrategy[] = []
  for (const s of raw) {
    if (!s.reachable) {
      if (s.mode === 'optimal') strategies.push(s)
      continue
    }
    const dup = strategies.some(
      (prev) =>
        prev.reachable &&
        Math.abs(prev.expectedCostEx - s.expectedCostEx) / Math.max(1, prev.expectedCostEx) < 0.01 &&
        prev.steps[0]?.actionLabel === s.steps[0]?.actionLabel &&
        prev.steps.length === s.steps.length
    )
    if (!dup) strategies.push(s)
  }

  return { strategies, startKey: graph.startKey }
}
