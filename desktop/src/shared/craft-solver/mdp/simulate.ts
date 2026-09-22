/**
 * 全枚举状态图 MDP —— 按已求出的策略抽样模拟,给出成本与操作次数的分布。
 * 期望值只回答"平均花多少",玩家还关心"运气差时花多少",分位数靠抽样估计。
 * 随机数用固定种子,同一输入每次结果相同。
 * 预知(lock)动作按期望轮数计一步,其内部重试的波动不展开。
 * author: wangjie
 */
import { unitCostOf, type MdpSolution } from './solve'
import type { MdpAction } from './actions'

/** 均值与 P10/P50/P90 */
export interface MdpSpread {
  mean: number
  p10: number
  p50: number
  p90: number
}

export interface MdpSimStats {
  runs: number
  /** 成本分布(口径同 costOf;不传时沿用求解成本) */
  cost: MdpSpread
  /** 操作次数分布(unitCostOf 口径) */
  ops: MdpSpread
}

/** mulberry32:32 位整数运算,不受浮点精度影响 */
function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function spread(xs: Float64Array): MdpSpread {
  const s = Float64Array.from(xs).sort()
  const at = (q: number): number => s[Math.floor(q * (s.length - 1))]
  return { mean: s.reduce((a, b) => a + b, 0) / s.length, p10: at(0.1), p50: at(0.5), p90: at(0.9) }
}

/** 从起点沿最优策略抽样到完成,重复 runs 次。不可解返回 null */
export function simulatePolicy(sol: MdpSolution, opts: { runs?: number; seed?: number; costOf?: (a: MdpAction) => number } = {}): MdpSimStats | null {
  if (!sol.solvable) return null
  const runs = opts.runs ?? 4000
  const rand = rng(opts.seed ?? 1)
  const costs = new Float64Array(runs)
  const ops = new Float64Array(runs)
  // 自带 costOf 时每个动作只计价一次(抽样步数可达上亿)
  const priced = new Map<MdpAction, number>()
  const costOf = opts.costOf
  const stepCost = costOf
    ? (a: MdpAction): number => {
        let v = priced.get(a)
        if (v == null) priced.set(a, (v = costOf(a)))
        return v
      }
    : null
  for (let r = 0; r < runs; r++) {
    let id = sol.startId
    let c = 0
    let o = 0
    while (sol.policy[id] >= 0) {
      const node = sol.nodes[id]
      const ai = sol.policy[id]
      const entry = node.actions[ai]
      c += stepCost ? stepCost(entry.action) : entry.cost
      o += unitCostOf(entry.action)
      const end = node.transStart[ai + 1]
      let k = node.transStart[ai]
      let u = rand()
      while (k < end - 1 && u >= node.probs[k]) u -= node.probs[k++]
      id = node.nexts[k]
    }
    costs[r] = c
    ops[r] = o
  }
  return { runs, cost: spread(costs), ops: spread(ops) }
}
