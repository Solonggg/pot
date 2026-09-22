/**
 * 做装求解内核 T1 —— 精确策略迭代。
 *
 * 每轮三步：把当前策略的转移物化成一块复用的 CSR → 用 linear.ts 精确解 V = c + P V →
 * 遍历全部 (状态, 动作) 的模板分支算 Q 取最小改进策略。策略不再变化或相邻两轮 V 不动即收敛。
 * 全程 TypedArray，改进步按状态把「差向量 → 后继 id / 后继 V」记进小缓存，
 * 同一状态的多个动作共用同一条差向量时只查一次状态表。
 * 物化/评估/改进都写成生成器（4096、SCC 块、512 个状态一让），同步版是 runSync 包装。
 * author: wangjie
 */
import { buildGraph, buildGraphTask, type MdpGraph } from './graph'
import { PolicyEvaluator, type PolicyCsr } from './linear'
import { progress, runSync, type Task } from './runner'
import { decodeDiff, decodeState, F_HIT0, type StateLayout } from './states'
import type { MdpAction } from '../mdp/actions'
import type { CraftRouteInput } from '../types'

/** 物化与扫描类循环每这么多状态让出一次 */
const SCAN_CHUNK = 4096
/** 改进步与初始策略每这么多状态让出一次 */
const IMPROVE_CHUNK = 512

/** 并列判定：新动作相对当前动作的改进不到这个比例就保持原动作，避免浮点噪声让策略反复翻转 */
const TIE_REL = 1e-9
/** 相邻两轮 V 的最大相对变化低于此值即视为不动点 */
const V_TOL = 1e-9
/** 策略迭代轮数上限 */
const MAX_ROUNDS = 200
/** V 涨破这个量级视为 improper 环（策略到不了目标），直接记 ∞ */
const DIVERGE = 1e9

export interface SolveOptions {
  costOf?: (a: MdpAction) => number
  homogenisingOk?: boolean
  disabled?: string[]
  /** 热启动策略（与状态图同长，动作为 actStart 区间内的下标，-1 = 无动作） */
  initPolicy?: Int32Array
  /** 动作级禁用掩码（与动作数同长，1 = 不可选；候选打法共用一张图时用它代替重新建图） */
  actionMask?: Uint8Array
}

export interface RoundStat {
  materializeMs: number
  evaluateMs: number
  improveMs: number
  /** 本轮改进切换动作的状态数 */
  switches: number
  /** 本轮评估得到的起点 V */
  v0: number
  /** 本轮 V 相对上一轮的最大相对变化 */
  vRel: number
  blocks: number
  maxBlock: number
  bicgstabIters: number
  fallbacks: number
  /** 本轮被钳成 0 的显著负 V 个数（超过 −1e-6·max(1,|V|) 才计） */
  negativeClamps: number
}

export interface SolveStats {
  buildMs: number
  totalMs: number
  materializeMs: number
  evaluateMs: number
  improveMs: number
  /** 策略转移条数（最后一轮） */
  nnz: number
  rounds: RoundStat[]
  bytes: Record<string, number>
}

export interface MdpSolveResult {
  graph: MdpGraph
  value: Float64Array
  /** 每状态的最优动作在 actStart 区间内的下标；goal 与无可行动作的状态为 -1 */
  policy: Int32Array
  startId: number
  converged: boolean
  rounds: number
  stats: SolveStats
}

/** 目标位全部非 miss 即 goal（字段值 0 = miss） */
function* markGoals(layout: StateLayout, packed: Float64Array, n: number): Task<Uint8Array> {
  const flags = new Uint8Array(n)
  const f = new Int32Array(layout.fieldCount)
  const T = layout.targetCount
  for (let i = 0; i < n; i++) {
    if (i > 0 && (i % SCAN_CHUNK) === 0) yield progress('goals', i, n)
    decodeState(layout, packed[i], f)
    let ok = 1
    for (let k = 0; k < T; k++) if (f[F_HIT0 + k] === 0) { ok = 0; break }
    flags[i] = ok
  }
  return flags
}

/** 差向量是否让某个目标位从 miss 变成命中（初始策略打分用） */
function markDiffGain(layout: StateLayout, g: MdpGraph): Uint8Array {
  const gain = new Uint8Array(g.diffCount)
  const d = new Int32Array(layout.fieldCount)
  const T = layout.targetCount
  for (let i = 0; i < g.diffCount; i++) {
    decodeDiff(layout, g.diffCodeOf[i], d)
    for (let k = 0; k < T; k++) if (d[F_HIT0 + k] > 0) { gain[i] = 1; break }
  }
  return gain
}

export function solve(input: CraftRouteInput, opts: SolveOptions = {}): MdpSolveResult {
  const g = buildGraph(input, { costOf: opts.costOf, homogenisingOk: opts.homogenisingOk, disabled: opts.disabled })
  return solveGraph(g, opts)
}

export function* solveTask(input: CraftRouteInput, opts: SolveOptions = {}): Task<MdpSolveResult> {
  const g = yield* buildGraphTask(input, { costOf: opts.costOf, homogenisingOk: opts.homogenisingOk, disabled: opts.disabled })
  return yield* solveGraphTask(g, opts)
}

/** 在已建好的状态图上做策略迭代（候选打法共用同一张图，只换 actionMask 与热启动策略） */
export function solveGraph(g: MdpGraph, opts: SolveOptions = {}): MdpSolveResult {
  return runSync(solveGraphTask(g, opts))
}

export function* solveGraphTask(g: MdpGraph, opts: SolveOptions = {}): Task<MdpSolveResult> {
  const tAll = performance.now()
  const n = g.stateCount
  const mask = opts.actionMask
  if (mask && mask.length !== g.actionCount) throw new Error(`mdp2: actionMask 长度 ${mask.length} 与动作数 ${g.actionCount} 不符`)
  const layout = g.layout
  const tpls = g.templates
  const states = g.states
  const actStart = g.actStart
  const packed = g.packed
  const deltaOf = g.diffDeltaOf

  const isGoalFlag = yield* markGoals(layout, packed, n)

  const policy = new Int32Array(n).fill(-1)
  const value = new Float64Array(n)
  const initPolicy = opts.initPolicy
  if (initPolicy) {
    if (initPolicy.length !== n) throw new Error(`mdp2: initPolicy 长度 ${initPolicy.length} 与状态数 ${n} 不符`)
    for (let i = 0; i < n; i++) {
      const j = initPolicy[i]
      if (j < -1 || j >= actStart[i + 1] - actStart[i]) {
        throw new Error(`mdp2: initPolicy[${i}]=${j} 越界（该状态动作数 ${actStart[i + 1] - actStart[i]}）`)
      }
      if (j >= 0 && mask && mask[actStart[i] + j]) {
        throw new Error(`mdp2: initPolicy[${i}]=${j} 选中了被掩码的动作`)
      }
    }
    policy.set(initPolicy)
  } else {
    // 初始策略：单步命中剩余目标的概率最大，成本只做并列时的次序。
    // 比「命中概率/成本」少 4 轮（6T1 实测 28→24 轮、CPU −6%），且第 0 轮起点 V 就有限，
    // 不像比值版前 7 轮策略到不了目标只能记 ∞；V0 与首步逐位不变
    const diffGain = markDiffGain(layout, g)
    for (let i = 0; i < n; i++) {
      if (i > 0 && (i % IMPROVE_CHUNK) === 0) yield progress('init', i, n)
      const a0 = actStart[i]
      const a1 = actStart[i + 1]
      let bestJ = -1
      let bestScore = -1
      let bestCost = Infinity
      for (let a = a0; a < a1; a++) {
        if (mask && mask[a]) continue
        const t = g.actTplAt(a)
        const b0 = tpls.start(t)
        const cnt = tpls.count(t)
        let hit = 0
        for (let k = 0; k < cnt; k++) if (diffGain[tpls.diffAt(b0 + k)] !== 0) hit += tpls.probAt(b0 + k)
        const c = g.actCostAt(a)
        if (hit > bestScore || (hit === bestScore && c < bestCost)) { bestScore = hit; bestCost = c; bestJ = a - a0 }
      }
      policy[i] = bestJ
    }
  }

  // —— 策略转移 CSR（跨轮复用同一块缓冲） ——
  const rowStart = new Int32Array(n + 1)
  const cost = new Float64Array(n)
  let nnzCap = 0
  let col = new Int32Array(0)
  let prob = new Float64Array(0)
  const csr: PolicyCsr = { n, rowStart, col, prob }

  function* materialize(): Task<number> {
    // 先数一遍定出转移条数，按实际大小分配（策略越走越省，缓冲只涨不缩）
    let need = 0
    for (let i = 0; i < n; i++) {
      if (i > 0 && (i % SCAN_CHUNK) === 0) yield progress('materialize', i, n * 2)
      const j = policy[i]
      if (j >= 0) need += tpls.count(g.actTplAt(actStart[i] + j))
    }
    if (need > nnzCap) {
      nnzCap = need
      col = new Int32Array(need)
      prob = new Float64Array(need)
      csr.col = col
      csr.prob = prob
    }
    let w = 0
    for (let i = 0; i < n; i++) {
      if (i > 0 && (i % SCAN_CHUNK) === 0) yield progress('materialize', n + i, n * 2)
      rowStart[i] = w
      const j = policy[i]
      if (j < 0) { cost[i] = isGoalFlag[i] !== 0 ? 0 : Infinity; continue }
      const a = actStart[i] + j
      cost[i] = g.actCostAt(a)
      const t = g.actTplAt(a)
      const b0 = tpls.start(t)
      const cnt = tpls.count(t)
      const p0 = packed[i]
      for (let k = 0; k < cnt; k++) {
        col[w] = states.find(p0 + deltaOf[tpls.diffAt(b0 + k)])
        prob[w] = tpls.probAt(b0 + k)
        w++
      }
    }
    rowStart[n] = w
    return w
  }

  // —— 改进步：每状态把差向量解析结果缓存一次，多个动作共用同一差向量时不重复查表 ——
  const diffNext = new Int32Array(g.diffCount)
  const diffVal = new Float64Array(g.diffCount)
  const diffStamp = new Int32Array(g.diffCount).fill(-1)
  let stamp = 0

  /** 动作 a 在状态 i（packed=p0）下的 Q，自环闭式折叠 */
  const qAt = (i: number, p0: number, a: number): number => {
    const t = g.actTplAt(a)
    const b0 = tpls.start(t)
    const cnt = tpls.count(t)
    let selfP = 0
    let q = g.actCostAt(a)
    for (let k = 0; k < cnt; k++) {
      const b = b0 + k
      const d = tpls.diffAt(b)
      if (diffStamp[d] !== stamp) {
        diffStamp[d] = stamp
        const nx = states.find(p0 + deltaOf[d])
        diffNext[d] = nx
        diffVal[d] = nx < 0 ? Infinity : value[nx]
      }
      const p = tpls.probAt(b)
      if (diffNext[d] === i) selfP += p
      else q += p * diffVal[d]
    }
    return selfP >= 1 - 1e-12 ? Infinity : q / (1 - selfP)
  }

  function* improve(): Task<number> {
    let switches = 0
    for (let i = 0; i < n; i++) {
      if (i > 0 && (i % IMPROVE_CHUNK) === 0) yield progress('improve', i, n)
      const a0 = actStart[i]
      const a1 = actStart[i + 1]
      if (a0 === a1) continue
      const p0 = packed[i]
      const cur = policy[i]
      const keep = cur >= 0 && (!mask || mask[a0 + cur] === 0) ? cur : -1
      stamp++
      // 先算当前动作，用它的 Q 当上界：Q ≥ 成本，成本已经不低于上界的动作直接跳过，不必展开分支
      const qKeep = keep >= 0 ? qAt(i, p0, a0 + keep) : Infinity
      let best = qKeep
      let bestJ = keep
      for (let a = a0; a < a1; a++) {
        const j = a - a0
        if (j === keep || (mask && mask[a]) || g.actCostAt(a) >= best) continue
        const qa = qAt(i, p0, a)
        if (qa < best) { best = qa; bestJ = j }
      }
      if (!Number.isFinite(best)) bestJ = -1 // 全部动作 Q=∞：本状态无可行动作
      else if (keep >= 0 && Number.isFinite(qKeep) && qKeep <= best * (1 + TIE_REL) + 1e-12) bestJ = keep
      if (bestJ !== cur) { policy[i] = bestJ; switches++ }
    }
    return switches
  }

  /** 两个 V 的最大相对变化；有限与无穷互换记为 ∞ */
  const maxRel = (a: Float64Array, b: Float64Array): number => {
    let m = 0
    for (let i = 0; i < n; i++) {
      const x = a[i]
      const y = b[i]
      if (x === y) continue
      if (!Number.isFinite(x) || !Number.isFinite(y)) return Infinity
      const r = Math.abs(y - x) / Math.max(1, Math.abs(x))
      if (r > m) m = r
    }
    return m
  }

  const ev = new PolicyEvaluator()
  const debug = typeof process !== 'undefined' && !!process.env?.MDP_DEBUG
  const rounds: RoundStat[] = []
  let materializeMs = 0
  let evaluateMs = 0
  let improveMs = 0
  let converged = false
  let nnz = 0

  for (let r = 0; r < MAX_ROUNDS; r++) {
    const t1 = performance.now()
    nnz = yield* materialize()
    const t2 = performance.now()
    const res = yield* ev.solveTask(csr, cost)
    const t3 = performance.now()
    // 数值护栏：期望成本不可能为负，涨破 DIVERGE 的当作到不了目标的 ∞
    let negativeClamps = 0
    for (let i = 0; i < n; i++) {
      const v = res.value[i]
      if (v < -1e-6 * Math.max(1, Math.abs(v))) negativeClamps++
      res.value[i] = !Number.isFinite(v) || v > DIVERGE ? Infinity : v > 0 ? v : 0
    }
    if (negativeClamps && debug) console.warn(`[mdp2] pi=${r} 把 ${negativeClamps} 个显著负 V 钳成 0（线性解精度不足）`)
    const vRel = r === 0 ? Infinity : maxRel(value, res.value)
    value.set(res.value)
    let switches = 0
    let t4 = t3
    if (vRel < V_TOL) converged = true
    else {
      switches = yield* improve()
      t4 = performance.now()
      if (switches === 0) converged = true
    }
    materializeMs += t2 - t1
    evaluateMs += t3 - t2
    improveMs += t4 - t3
    rounds.push({
      materializeMs: t2 - t1,
      evaluateMs: t3 - t2,
      improveMs: t4 - t3,
      switches,
      v0: value[g.startId],
      vRel,
      blocks: res.stats.blocks,
      maxBlock: res.stats.maxBlock,
      bicgstabIters: res.stats.bicgstabIters,
      fallbacks: res.stats.fallbacks,
      negativeClamps,
    })
    if (debug) {
      console.log(`[mdp2] pi=${r} V0=${value[g.startId].toFixed(4)} matMs=${(t2 - t1).toFixed(0)} evalMs=${(t3 - t2).toFixed(0)} impMs=${(t4 - t3).toFixed(0)} switches=${switches} vRel=${Number.isFinite(vRel) ? vRel.toExponential(2) : 'inf'} blocks=${res.stats.blocks} maxBlock=${res.stats.maxBlock} iters=${res.stats.bicgstabIters} fb=${res.stats.fallbacks} negClamp=${negativeClamps}`)
    }
    if (converged) break
  }

  const bytes: Record<string, number> = {
    graphCore: g.stats.bytes.graphCore,
    csr: rowStart.byteLength + col.byteLength + prob.byteLength + cost.byteLength,
    valuePolicy: value.byteLength + policy.byteLength,
    diffScratch: diffNext.byteLength + diffVal.byteLength + diffStamp.byteLength + isGoalFlag.byteLength,
  }
  bytes.total = bytes.graphCore + bytes.csr + bytes.valuePolicy + bytes.diffScratch

  return {
    graph: g,
    value,
    policy,
    startId: g.startId,
    converged,
    rounds: rounds.length,
    stats: {
      buildMs: g.stats.buildMs,
      totalMs: performance.now() - tAll,
      materializeMs,
      evaluateMs,
      improveMs,
      nnz,
      rounds,
      bytes,
    },
  }
}
