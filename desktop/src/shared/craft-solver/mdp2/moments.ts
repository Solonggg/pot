/**
 * 做装求解内核 T1 —— 固定策略下的成本分布。
 *
 * 均值与方差用线性方程精确解：第二矩满足 M2(s) = c(s)² + 2c(s)·Σp·V(s') + Σp·M2(s')，
 * 而 Σp·V(s') = V(s) − c(s)，右端即 c(s)·(2V(s) − c(s))，用 linear.ts 的同一个矩阵再解一次。
 * 分位数不用正态近似：真实分布强右偏（实测正态 P50 偏高 17.5%、P10 偏低 37%），
 * 改用固定种子 rollout 直接抽样，照搬 mdp/simulate.ts 的规则（同样 4000 次、同样走到无出边为止）。
 * 输出里 exact 是解析解、sampled 是抽样值，两者不混用。
 * 第二矩解与 rollout（每 50 次）写成生成器，同步版是 runSync 包装。
 * author: wangjie
 */
import { isSolvable } from './plan'
import { progress, runSync, type Task } from './runner'
import type { PolicyContext } from './explain'
import type { MdpSolveResult } from './solve'

/** rollout 每这么多次抽样让出一次 */
const ROLLOUT_CHUNK = 50

/** 抽样分位（rollout 口径） */
export interface MdpSampled {
  mean: number
  p10: number
  p50: number
  p90: number
}

/** 线性系统精确解的一二阶矩 */
export interface MdpExact {
  mean: number
  variance: number
  sd: number
}

/** 一条分布：解析均值方差 + 抽样分位 */
export interface MdpDist {
  exact: MdpExact
  sampled: MdpSampled
}

export interface MdpMoments {
  /** 成本分布（口径同 costOf） */
  cost: MdpDist
  /** 操作次数分布 */
  ops: MdpDist
  /** 抽样次数与抽样总步数 */
  runs: number
  steps: number
  /** 前 20 次抽样的逐次成本（跨版本对拍用） */
  head: number[]
}

export interface MdpSimStats {
  runs: number
  /** 抽样总步数 */
  steps: number
  cost: MdpSampled
  ops: MdpSampled
  /** 前 20 次抽样的逐次成本（跨版本对拍用） */
  head: number[]
}

function exactOf(mean: number, m2: number): MdpExact {
  if (!Number.isFinite(mean) || !Number.isFinite(m2)) return { mean, variance: Infinity, sd: Infinity }
  const variance = Math.max(0, m2 - mean * mean)
  return { mean, variance, sd: Math.sqrt(variance) }
}

/** 解 M2 = c·(2V − c) + P·M2 */
function* secondMoment(ctx: PolicyContext, mean: Float64Array, c: Float64Array): Task<Float64Array> {
  const n = ctx.csr.n
  const rhs = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const ci = c[i]
    rhs[i] = Number.isFinite(ci) && Number.isFinite(mean[i]) ? ci * (2 * mean[i] - ci) : Infinity
  }
  return (yield* ctx.ev.solveTask(ctx.csr, rhs)).value
}

/**
 * 起点成本与操作次数的分布：均值方差取线性系统精确解，分位数取 sim 的抽样值。
 * 不可解返回 null。
 */
export function costMoments(res: MdpSolveResult, ctx: PolicyContext, sim: MdpSimStats): MdpMoments | null {
  return runSync(costMomentsTask(res, ctx, sim))
}

export function* costMomentsTask(res: MdpSolveResult, ctx: PolicyContext, sim: MdpSimStats): Task<MdpMoments | null> {
  if (!isSolvable(res)) return null
  const s = res.startId
  const m2Cost = yield* secondMoment(ctx, res.value, ctx.cost)
  const vOps = (yield* ctx.ev.solveTask(ctx.csr, ctx.ops)).value
  const m2Ops = yield* secondMoment(ctx, vOps, ctx.ops)
  return {
    cost: { exact: exactOf(res.value[s], m2Cost[s]), sampled: sim.cost },
    ops: { exact: exactOf(vOps[s], m2Ops[s]), sampled: sim.ops },
    runs: sim.runs,
    steps: sim.steps,
    head: sim.head,
  }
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

function spread(xs: Float64Array): MdpSampled {
  const s = Float64Array.from(xs).sort()
  const at = (q: number): number => s[Math.floor(q * (s.length - 1))]
  let sum = 0
  for (let i = 0; i < s.length; i++) sum += s[i]
  return { mean: sum / s.length, p10: at(0.1), p50: at(0.5), p90: at(0.9) }
}

/** 从起点沿固定策略抽样到完成，重复 runs 次（默认 4000，同旧 simulate.ts）。不可解返回 null */
export function rollout(res: MdpSolveResult, ctx: PolicyContext, opts: { runs?: number; seed?: number } = {}): MdpSimStats | null {
  return runSync(rolloutTask(res, ctx, opts))
}

export function* rolloutTask(res: MdpSolveResult, ctx: PolicyContext, opts: { runs?: number; seed?: number } = {}): Task<MdpSimStats | null> {
  if (!isSolvable(res)) return null
  const runs = opts.runs ?? 4000
  const rand = rng(opts.seed ?? 1)
  const { rowStart, col, prob } = ctx.csr
  const costs = new Float64Array(runs)
  const opsArr = new Float64Array(runs)
  let steps = 0
  for (let r = 0; r < runs; r++) {
    if (r > 0 && (r % ROLLOUT_CHUNK) === 0) yield progress('rollout', r, runs)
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
  const head: number[] = []
  for (let r = 0; r < Math.min(20, runs); r++) head.push(costs[r])
  return { runs, steps, cost: spread(costs), ops: spread(opsArr), head }
}
