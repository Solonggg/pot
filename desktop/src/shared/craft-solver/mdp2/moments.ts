/**
 * 做装求解内核 T1 —— 固定策略下的成本分布。
 *
 * 第二矩满足同一套线性方程：M2(s) = c(s)² + 2c(s)·Σp·V(s') + Σp·M2(s')，
 * 而 Σp·V(s') = V(s) − c(s)，右端即 c(s)·(2V(s) − c(s))，用 linear.ts 的同一个矩阵再解一次。
 * 方差 = M2 − V²，P10/P50/P90 取正态近似（真实分布右偏，只作量级参考，用 rollout 对拍）。
 * rollout 照搬 mdp/simulate.ts 的固定种子抽样，直接跑在策略 CSR 上。
 * author: wangjie
 */
import { isSolvable } from './plan'
import type { PolicyContext } from './explain'
import type { MdpSolveResult } from './solve'

/** 均值与 P10/P50/P90 */
export interface MdpSpread {
  mean: number
  p10: number
  p50: number
  p90: number
}

/** 精确一二阶矩 + 正态近似分位数 */
export interface MdpDist extends MdpSpread {
  variance: number
  sd: number
}

export interface MdpMoments {
  /** 成本分布（口径同 costOf） */
  cost: MdpDist
  /** 操作次数分布 */
  ops: MdpDist
}

export interface MdpSimStats {
  runs: number
  /** 抽样总步数（成本估算参考） */
  steps: number
  cost: MdpSpread
  ops: MdpSpread
}

/** 标准正态 90% 分位点 */
const Z90 = 1.2815515655446004

function distOf(mean: number, m2: number): MdpDist {
  if (!Number.isFinite(mean) || !Number.isFinite(m2)) {
    return { mean, variance: Infinity, sd: Infinity, p10: mean, p50: mean, p90: mean }
  }
  const variance = Math.max(0, m2 - mean * mean)
  const sd = Math.sqrt(variance)
  return { mean, variance, sd, p10: Math.max(0, mean - Z90 * sd), p50: mean, p90: mean + Z90 * sd }
}

/** 解 M2 = c·(2V − c) + P·M2 */
function secondMoment(ctx: PolicyContext, mean: Float64Array, c: Float64Array): Float64Array {
  const n = ctx.csr.n
  const rhs = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const ci = c[i]
    rhs[i] = Number.isFinite(ci) && Number.isFinite(mean[i]) ? ci * (2 * mean[i] - ci) : Infinity
  }
  return ctx.ev.solve(ctx.csr, rhs).value
}

/** 固定策略下起点成本与操作次数的均值、方差与正态近似分位数。不可解返回 null */
export function costMoments(res: MdpSolveResult, ctx: PolicyContext): MdpMoments | null {
  if (!isSolvable(res)) return null
  const s = res.startId
  const m2Cost = secondMoment(ctx, res.value, ctx.cost)
  const vOps = ctx.ev.solve(ctx.csr, ctx.ops).value
  const m2Ops = secondMoment(ctx, vOps, ctx.ops)
  return { cost: distOf(res.value[s], m2Cost[s]), ops: distOf(vOps[s], m2Ops[s]) }
}

/** mulberry32：32 位整数运算，同一种子结果固定 */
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
  let sum = 0
  for (let i = 0; i < s.length; i++) sum += s[i]
  return { mean: sum / s.length, p10: at(0.1), p50: at(0.5), p90: at(0.9) }
}

/** 从起点沿固定策略抽样到完成，重复 runs 次。不可解返回 null */
export function rollout(res: MdpSolveResult, ctx: PolicyContext, opts: { runs?: number; seed?: number } = {}): MdpSimStats | null {
  if (!isSolvable(res)) return null
  const runs = opts.runs ?? 2000
  const rand = rng(opts.seed ?? 1)
  const { rowStart, col, prob } = ctx.csr
  const costs = new Float64Array(runs)
  const opsArr = new Float64Array(runs)
  let steps = 0
  for (let r = 0; r < runs; r++) {
    let id = res.startId
    let c = 0
    let o = 0
    while (rowStart[id] < rowStart[id + 1]) {
      c += ctx.cost[id]
      o += ctx.ops[id]
      steps++
      const end = rowStart[id + 1]
      let k = rowStart[id]
      let u = rand()
      while (k < end - 1 && u >= prob[k]) u -= prob[k++]
      id = col[k]
    }
    costs[r] = c
    opsArr[r] = o
  }
  return { runs, steps, cost: spread(costs), ops: spread(opsArr) }
}
