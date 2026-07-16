/**
 * 全枚举状态图 MDP —— 过程详解(阶段聚合):最优策略诱导子图 → 期望到访次数 μ → 玩家可读阶段序列。
 *
 * 为什么不用 walkPolicy 主线:真实价格下"前进"概率常 <5%(2026-07 实测 6T1 点金前进 2%),
 * 沿"命中数增加且 V 最小"走的是最幸运分支,98% 的概率质量(洗词循环)完全不可见。
 * 本模块呈现全部概率质量:μ 满足 μ = e_start + P_π^T μ(吸收链前向占用),
 * SCC 缩点按拓扑序逐块解 —— 单点自环闭式折叠,多点环块 Gauss-Seidel
 * (可解图上最优策略块必有泄漏,GS 收敛;与 solve.ts 策略评估同思路、方向转置)。
 *
 * 阶段 = (动作种类|定向侧|通货组合) 聚合,按到访加权平均命中数排序;
 * 期望花费恒等式 Σ_s μ(s)·cost(π(s)) = V(start) 是输出的自校验。
 * 输出纯可序列化数据(worker 回传;action 引用不出线程)。
 * author: wangjie
 */
import type { MdpSolution } from './solve'
import type { MdpAction, MdpActionKind } from './actions'
import type { MdpCostItem, StructuredEffect } from './behaviors/types'
import { REGISTRY } from './behaviors/registry'

/** 阶段间链接:to = 目标阶段下标,-1 = 完成(全部命中) */
export interface ExplainLink {
  to: number
  prob: number
}

export interface ExplainStage {
  kind: MdpActionKind
  /** 定向侧(动作 gen 维度),无定向为 null */
  gen: 'prefix' | 'suffix' | null
  /** 每轮平均通货组合(到访加权;预知/揭示的期望轮数已折入 count) */
  costItems: MdpCostItem[]
  /** 结构化效果(代表动作 = 到访权重最大的状态所选动作) */
  effect: StructuredEffect
  /** 期望轮数(该阶段动作的期望执行次数 Σμ) */
  uses: number
  /** 期望花费(costOf 口径:有价=崇高石,无价=操作次数) */
  cost: number
  /** 到访加权平均已命中目标数(阶段排序依据) */
  meanHits: number
  /** 与 targets 同序:该阶段执行时各目标已命中的概率(到访加权) */
  targetHitRates: number[]
  /** 每轮结果分布(stay 含自环与同阶段侧移) */
  outcome: { forward: number; stay: number; lateral: number; backward: number }
  forwardTo: ExplainLink[]
  lateralTo: ExplainLink[]
  backwardTo: ExplainLink[]
}

export interface MdpExplain {
  /** 已按进度(平均命中数)排序 */
  stages: ExplainStage[]
  /** 起点期望总量 V(start),与 MdpPlan.expectedTotal 同口径 */
  expectedTotal: number
  /** Σ阶段期望花费(≈expectedTotal,恒等式自校验) */
  costSum: number
  /** 期望通货账单:全程各通货期望总消耗,按数量降序 */
  bill: MdpCostItem[]
}

interface Edge {
  nx: number
  p: number
}

/** 最优策略诱导子图上解期望到访次数 μ(局部编号;0 号恒为起点) */
function solveVisits(edges: Edge[][]): Float64Array {
  const n = edges.length
  // 迭代式 Tarjan(与 solve.ts 同法):comps 弹出序 = 逆拓扑,逆序遍历即源→汇
  const idx = new Int32Array(n).fill(-1)
  const low = new Int32Array(n)
  const onStk = new Uint8Array(n)
  const stk: number[] = []
  const comps: number[][] = []
  const compOf = new Int32Array(n).fill(-1)
  let counter = 0
  for (let s0 = 0; s0 < n; s0++) {
    if (idx[s0] !== -1) continue
    const dfs: { v: number; ei: number }[] = []
    const push = (v: number): void => {
      idx[v] = low[v] = counter++
      stk.push(v)
      onStk[v] = 1
      dfs.push({ v, ei: 0 })
    }
    push(s0)
    while (dfs.length) {
      const top = dfs[dfs.length - 1]
      if (top.ei < edges[top.v].length) {
        const w = edges[top.v][top.ei++].nx
        if (w === top.v) continue // 自环由块求解闭式折叠
        if (idx[w] === -1) push(w)
        else if (onStk[w]) low[top.v] = Math.min(low[top.v], idx[w])
      } else {
        dfs.pop()
        if (dfs.length) low[dfs[dfs.length - 1].v] = Math.min(low[dfs[dfs.length - 1].v], low[top.v])
        if (low[top.v] === idx[top.v]) {
          const comp: number[] = []
          while (true) {
            const w = stk.pop()!
            onStk[w] = 0
            comp.push(w)
            compOf[w] = comps.length
            if (w === top.v) break
          }
          comps.push(comp)
        }
      }
    }
  }

  const mu = new Float64Array(n)
  const inflow = new Float64Array(n)
  inflow[0] = 1
  for (let ci = comps.length - 1; ci >= 0; ci--) {
    const comp = comps[ci]
    if (comp.length === 1) {
      const k = comp[0]
      let selfP = 0
      for (const e of edges[k]) if (e.nx === k) selfP += e.p
      mu[k] = inflow[k] / Math.max(1e-12, 1 - selfP)
    } else {
      // 块内 GS:μ_i = (inflow_i + Σ_{j∈块,j≠i} p_{j→i}·μ_j) / (1 - p_{i→i})
      const pos = new Map<number, number>()
      comp.forEach((k, i) => pos.set(k, i))
      const m = comp.length
      const selfP = new Float64Array(m)
      const rowIdx: number[][] = Array.from({ length: m }, () => [])
      const rowP: number[][] = Array.from({ length: m }, () => [])
      for (const j of comp) {
        const jl = pos.get(j)!
        for (const e of edges[j]) {
          const ti = pos.get(e.nx)
          if (ti == null) continue
          if (e.nx === j) selfP[jl] += e.p
          else {
            rowIdx[ti].push(jl)
            rowP[ti].push(e.p)
          }
        }
      }
      const v = new Float64Array(m)
      for (let it = 0; it < 200000; it++) {
        let maxd = 0
        for (let i = 0; i < m; i++) {
          let s = inflow[comp[i]]
          const ri = rowIdx[i]
          const rp = rowP[i]
          for (let t = 0; t < ri.length; t++) s += rp[t] * v[ri[t]]
          s /= Math.max(1e-12, 1 - selfP[i])
          const d = Math.abs(s - v[i]) / Math.max(1, Math.abs(s))
          if (d > maxd) maxd = d
          v[i] = s
        }
        if (maxd < 1e-13) break
      }
      comp.forEach((k, i) => {
        mu[k] = v[i]
      })
    }
    // 块外分发:本块 μ 已定,沿出边把质量推给拓扑序更靠后的块
    for (const k of comp) for (const e of edges[k]) if (compOf[e.nx] !== ci) inflow[e.nx] += mu[k] * e.p
  }
  return mu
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
  stayW: number
  billW: Map<string, number>
  /** 目标阶段 key(或 'goal')→ {前进/侧移/回退} 到访加权质量 */
  links: Map<string, { f: number; l: number; b: number }>
  repMu: number
  repEffect: StructuredEffect
}

/** 动作的结构化效果(behavior 声明,与 plan.ts 同法) */
const effectOf = (a: MdpAction): StructuredEffect => REGISTRY[a.kind].effect(a)

/**
 * 最优策略 → 阶段聚合过程详解。不可解返回 null。
 * costItemsOf 依赖 targets/pools/baseCode,由调用方(worker/测试)闭包传入,
 * 持有 action 引用,必须与 solveMdp 同线程执行。
 */
export function extractExplain(sol: MdpSolution, costItemsOf: (a: MdpAction) => MdpCostItem[]): MdpExplain | null {
  if (!sol.solvable) return null
  const hitsOf = (id: number): number => sol.nodes[id].state.targetHits.filter((h) => h !== 'miss').length

  // 1. 最优策略可达子图(局部编号,起点=0);goal 无出边
  const localOf = new Map<number, number>()
  const ids: number[] = []
  const intern = (id: number): number => {
    const hit = localOf.get(id)
    if (hit != null) return hit
    const li = ids.length
    localOf.set(id, li)
    ids.push(id)
    return li
  }
  intern(sol.startId)
  const edges: Edge[][] = []
  const entryOf: ({ action: MdpAction; cost: number } | null)[] = []
  for (let li = 0; li < ids.length; li++) {
    const id = ids[li]
    const node = sol.nodes[id]
    const actIdx = sol.policy[id]
    if (!node || node.actions.length === 0 || actIdx < 0) {
      edges[li] = []
      entryOf[li] = null
      continue
    }
    const entry = node.actions[actIdx]
    entryOf[li] = entry
    const out: Edge[] = []
    for (let k = node.transStart[actIdx]; k < node.transStart[actIdx + 1]; k++) out.push({ nx: intern(node.nexts[k]), p: node.probs[k] })
    edges[li] = out
  }

  // 2. 期望到访 μ
  const mu = solveVisits(edges)

  // 3. 阶段聚合:每状态先定 key,再按 μ 加权累计
  const nTargets = sol.nodes[sol.startId].state.targetHits.length
  const keyOf: (string | null)[] = new Array(ids.length).fill(null)
  const itemsOf: MdpCostItem[][] = new Array(ids.length)
  for (let li = 0; li < ids.length; li++) {
    const entry = entryOf[li]
    if (!entry) continue
    const items = costItemsOf(entry.action)
    itemsOf[li] = items
    keyOf[li] = `${entry.action.kind}|${entry.action.gen ?? ''}|${items.map((it) => it.currency).sort().join('+')}`
  }

  const aggs = new Map<string, StageAgg>()
  for (let li = 0; li < ids.length; li++) {
    const key = keyOf[li]
    const entry = entryOf[li]
    if (key == null || !entry) continue
    const w = mu[li]
    if (!(w > 0) || !Number.isFinite(w)) continue
    let agg = aggs.get(key)
    if (!agg) {
      agg = {
        key, kind: entry.action.kind, gen: entry.action.gen ?? null, firstSeen: li,
        uses: 0, cost: 0, hitsW: 0, hitRatesW: new Array(nTargets).fill(0), stayW: 0,
        billW: new Map(), links: new Map(), repMu: -1, repEffect: effectOf(entry.action),
      }
      aggs.set(key, agg)
    }
    agg.uses += w
    agg.cost += w * entry.cost
    const state = sol.nodes[ids[li]].state
    const h = hitsOf(ids[li])
    agg.hitsW += w * h
    state.targetHits.forEach((th, i) => {
      if (th !== 'miss') agg!.hitRatesW[i] += w
    })
    for (const it of itemsOf[li]) agg.billW.set(it.currency, (agg.billW.get(it.currency) ?? 0) + w * it.count)
    if (w > agg.repMu) {
      agg.repMu = w
      agg.repEffect = effectOf(entry.action)
    }
    for (const e of edges[li]) {
      const wp = w * e.p
      if (e.nx === li) {
        agg.stayW += wp
        continue
      }
      const destKey = keyOf[e.nx]
      if (destKey === key) {
        agg.stayW += wp
        continue
      }
      const dk = destKey ?? 'goal'
      let link = agg.links.get(dk)
      if (!link) {
        link = { f: 0, l: 0, b: 0 }
        agg.links.set(dk, link)
      }
      const dh = hitsOf(ids[e.nx])
      if (destKey === null || dh > h) link.f += wp
      else if (dh < h) link.b += wp
      else link.l += wp
    }
  }

  // 4. 排序(平均命中数升序,同层按发现序)与链接落位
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
      outcome: { forward: sum(forwardTo), stay: a.stayW / a.uses, lateral: sum(lateralTo), backward: sum(backwardTo) },
      forwardTo, lateralTo, backwardTo,
    }
  })
  const costSum = stages.reduce((s, st) => s + st.cost, 0)
  return {
    stages,
    expectedTotal: sol.value[sol.startId],
    costSum,
    bill: [...bill.entries()].map(([currency, count]) => ({ currency, count })).sort((x, y) => y.count - x.count),
  }
}
