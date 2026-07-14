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
 *
 * 内存表示(无损):状态用 packState 打包成数字 id(取代 ~50 字符签名),转移按节点 CSR 扁平化
 * (transStart/probs/nexts 三条 TypedArray),避免数百万小对象+重复字符串;算法语义与签名版完全一致。
 * author: wangjie
 */
import { abstractSignature, isGoal, packState, toAbstract, type AbstractState } from './state'
import { enumerateActions, type MdpAction } from './actions'
import { mdpCostItems } from './cost'
import { transition } from './step'
import { lowThreshold, type MdpContext } from './transition'
import { bonesForBase } from '../catalog'
import type { CraftRouteInput } from '../types'

export interface Node {
  state: AbstractState
  /**
   * cost 在建图时算一次(与迭代无关),避免求解每轮×每动作重复调 costOf(UI 传入的组合计价不便宜)。
   * unitCost = 期望操作次数(默认成本),供两阶段 warm-start 的预热阶段使用。
   */
  actions: { action: MdpAction; cost: number; unitCost: number }[]
  /** CSR 偏移,长度 actions.length+1;第 i 个动作的转移是 [transStart[i], transStart[i+1]) */
  transStart: Int32Array
  /** 转移概率(与 nexts 同索引) */
  probs: Float64Array
  /** 后继状态 id(与 probs 同索引) */
  nexts: Int32Array
}

export interface MdpSolution {
  startId: number
  startSig: string
  /** id → 抽象签名(等价状态同签名;供调试/plan 外部引用) */
  sigs: string[]
  /** 签名 → id(plan.ts 用 fromSig 转 id 一次后全走 id) */
  idOf: Map<string, number>
  /** 每状态最小期望成本(V),id 索引;起点 = 整件装备的期望总成本 */
  value: Float64Array
  /** 每状态最优动作下标(node.actions 内),id 索引,-1 = 无 */
  policy: Int32Array
  /** id → 节点 */
  nodes: Node[]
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

const EMPTY_I32 = new Int32Array(0)
const EMPTY_F64 = new Float64Array(0)
const ZERO_START = new Int32Array([0])

/** 枚举可达状态图 + 策略迭代精确求解(§9) */
export function solveMdp(input: CraftRouteInput, opts: { costOf?: (a: MdpAction) => number; maxIter?: number; homogenisingOk?: boolean; disabled?: string[] } = {}): MdpSolution {
  // 默认成本 = 期望操作次数:普通动作 1;预知(lock)变体 = 期望预知轮数(每轮发丝+品质也是操作);
  // 传 costOf(通货价) = 期望成本。lockTries 由 transition 在建图时回填,此处可读。
  const unitCostOf = (a: MdpAction): number => (a.lock ? Math.max(1, a.lockTries ?? 1) : 1)
  const costOf = opts.costOf ?? unitCostOf
  const maxPi = Math.min(opts.maxIter ?? 100, 1000) // PI 轮数上限(策略稳定即停,典型 <10 轮)
  const lowThr = lowThreshold(input.targets, input.pools) // §7A 填充分层阈值(削切安全档)
  // 遗骨档 min_mod_level（[0]=仅 Preserved / [0,40]=含 Ancient）：按物品类目派生，供 desecrate 动作档位维度
  const boneFloors = bonesForBase(input.state.baseCode).map((v) => v.floor)
  const ctx: MdpContext = { targets: input.targets, pools: input.pools, itemLevel: input.state.itemLevel, homogenisingOk: opts.homogenisingOk, lowThr, aggCache: new Map() }
  const start = toAbstract(input.state, input.targets, lowThr)
  const startSig = abstractSignature(start)
  // 禁用通货/预兆:动作的成本清单(mdpCostItems 为唯一事实来源)命中任一禁用英文名 → 整体剔除
  const disabledSet = new Set(opts.disabled ?? [])

  // 1. BFS 枚举可达状态图。状态数字化:packState 打包 → id;statesArr/sigs 按 id 索引
  const internMap = new Map<number, number>() // packed → id
  const idOf = new Map<string, number>() // sig → id(公共 API)
  const statesArr: AbstractState[] = []
  const sigs: string[] = []
  const queue: number[] = []
  const intern = (st: AbstractState): number => {
    const key = packState(st)
    const hit = internMap.get(key)
    if (hit != null) return hit
    const id = statesArr.length
    internMap.set(key, id)
    const sig = abstractSignature(st)
    statesArr.push(st)
    sigs.push(sig)
    idOf.set(sig, id)
    queue.push(id)
    return id
  }
  const startId = intern(start)

  const nodes: Node[] = []
  let qHead = 0
  let transitions = 0
  let created = 0
  const STATE_CAP = 200000 // §6 规模保护:超限说明抽象不足(不应触发)
  let truncated = false
  while (qHead < queue.length) {
    if (statesArr.length > STATE_CAP) { truncated = true; break }
    const id = queue[qHead++]
    const s = statesArr[id]
    if (isGoal(s)) { nodes[id] = { state: s, actions: [], transStart: ZERO_START, probs: EMPTY_F64, nexts: EMPTY_I32 }; created++; continue }
    const actions: { action: MdpAction; cost: number; unitCost: number }[] = []
    const transStart: number[] = [0]
    const probs: number[] = []
    const nexts: number[] = []
    // 支配剪除(无损):同一状态下转移分布完全相同的动作变体,只保留成本最低者——
    // 分布相同、成本更高的变体(如缩池不生效的高阶崇高、tags 缺失时的同化)在任何策略下都不会最优。
    const byTrans = new Map<string, number>()
    for (const action of enumerateActions(s, ctx.targets, ctx.pools, ctx.homogenisingOk, boneFloors)) {
      const raw = transition(s, action, ctx).filter((t) => t.prob > 1e-12)
      if (!raw.length) continue
      // 禁用剔除(在支配去重之前):lockTries 已由 transition 回填,mdpCostItems 拿到准确期望轮数
      if (disabledSet.size && mdpCostItems(action, ctx.targets, ctx.pools, input.state.baseCode).some((it) => disabledSet.has(it.currency))) continue
      const localNexts = raw.map((t) => intern(t.next))
      const localProbs = raw.map((t) => t.prob)
      // 支配去重键改用数字 id(短串,精确去重,不哈希以免碰撞)
      const key = localNexts.map((n, k) => `${n}~${localProbs[k].toPrecision(12)}`).sort().join(';')
      const cost = costOf(action)
      const dupIdx = byTrans.get(key)
      if (dupIdx != null) {
        // 分布相同(键相等含转移条数相同),更便宜则替换动作及其 CSR 分片(分布等价,直接覆写同长分片)
        if (cost < actions[dupIdx].cost) {
          actions[dupIdx] = { action, cost, unitCost: unitCostOf(action) }
          const off = transStart[dupIdx]
          for (let k = 0; k < localNexts.length; k++) { nexts[off + k] = localNexts[k]; probs[off + k] = localProbs[k] }
        }
        continue
      }
      byTrans.set(key, actions.length)
      actions.push({ action, cost, unitCost: unitCostOf(action) })
      for (let k = 0; k < localNexts.length; k++) { nexts.push(localNexts[k]); probs.push(localProbs[k]) }
      transStart.push(nexts.length)
      transitions += raw.length
    }
    nodes[id] = { state: s, actions, transStart: Int32Array.from(transStart), probs: Float64Array.from(probs), nexts: Int32Array.from(nexts) }
    created++
  }
  const total = statesArr.length

  // 2. 初值:goal=0;「反向不可达 goal」的状态 = ∞(死状态,期望成本无穷,提前钉死)
  const SOLVE_CAP = 1e7
  const value = new Float64Array(total)
  const revAdj: (number[] | undefined)[] = new Array(total)
  for (let id = 0; id < nodes.length; id++) {
    const n = nodes[id]
    if (!n) continue
    for (const to of n.nexts) {
      const arr = revAdj[to]
      if (arr) arr.push(id)
      else revAdj[to] = [id]
    }
  }
  const canReachGoal = new Uint8Array(total)
  {
    const bq: number[] = []
    for (let id = 0; id < nodes.length; id++) { const n = nodes[id]; if (n && isGoal(n.state)) { canReachGoal[id] = 1; bq.push(id) } }
    let h = 0
    while (h < bq.length) {
      for (const from of revAdj[bq[h++]] ?? []) if (!canReachGoal[from]) { canReachGoal[from] = 1; bq.push(from) }
    }
  }
  const resetValue = (): void => {
    for (let id = 0; id < total; id++) {
      const n = nodes[id]
      value[id] = n && isGoal(n.state) ? 0 : !n || n.actions.length === 0 || !canReachGoal[id] ? Infinity : 0
    }
  }
  resetValue()

  // 3. 策略迭代
  const live: number[] = []
  for (let id = 0; id < nodes.length; id++) { const n = nodes[id]; if (n && n.actions.length > 0 && canReachGoal[id]) live.push(id) }
  const liveIdx = new Int32Array(total).fill(-1)
  for (let i = 0; i < live.length; i++) liveIdx[live[i]] = i
  const policy = new Int32Array(total).fill(-1)
  /** 动作 Q 值(自环闭式折叠):Q = (c + Σ_{s'≠s} p·V(s')) / (1 - p_self) */
  const qOf = (id: number, actIdx: number, cost: number): number => {
    const n = nodes[id]!
    let selfP = 0
    let q = cost
    for (let k = n.transStart[actIdx]; k < n.transStart[actIdx + 1]; k++) {
      const nx = n.nexts[k]
      if (nx === id) selfP += n.probs[k]
      else q += n.probs[k] * value[nx]
    }
    if (selfP >= 1 - 1e-12) return Infinity // 纯自环,无进展
    return q / (1 - selfP)
  }
  /**
   * 当前 value 下每个 live 状态的贪心动作下标(无有限动作 = -1)。
   * 粘性:大量变体动作 Q 值并列(如缩池不生效的高阶变体),浮点噪声会让 argmin 每轮翻转 → 策略永不稳定;
   * 仅当新动作显著优于当前动作(相对差 > 1e-6)才切换,并列保持原选择。
   */
  // 两阶段 warm-start 的当前阶段:true=预热(单位成本)。greedy/evaluate 据此取 unitCost 或 cost
  let useUnit = false
  /** 最近一次评估的最大 SCC 块规模(MDP_DEBUG 诊断用) */
  let lastMaxComp = 0
  const costSel = (e: { cost: number; unitCost: number }): number => (useUnit ? e.unitCost : e.cost)
  const greedy = (prev?: Int32Array | null): Int32Array => {
    const choice = new Int32Array(live.length).fill(-1)
    for (let i = 0; i < live.length; i++) {
      const id = live[i]
      const n = nodes[id]!
      let best = Infinity
      let bestJ = -1
      for (let j = 0; j < n.actions.length; j++) {
        const q = qOf(id, j, costSel(n.actions[j]))
        if (q < best) { best = q; bestJ = j }
      }
      const keep = prev ? prev[i] : -1
      if (keep >= 0 && keep < n.actions.length) {
        const qKeep = qOf(id, keep, costSel(n.actions[keep]))
        if (Number.isFinite(qKeep) && qKeep <= best * (1 + 1e-6) + 1e-12) { choice[i] = keep; continue }
      }
      choice[i] = bestJ
    }
    return choice
  }

  /**
   * 精确策略评估:固定 π 解 (I-P_π)V = c。
   * 结构加速:π 图先 Tarjan SCC 缩点,按弹出序(sink 块先出,行只引用本块或更早块)逐块求解——
   * 状态图按命中目标数分层近似 DAG,重试环(洗-删-重洗)只是局部小 SCC;
   * 无环单点直接回代 O(边),环块内做最小度稀疏消元(GTH 式,块规模远小于全图)。
   * 此前对 7 万+状态整图消元,真实通货价诱导的"删-补"策略会让 fill-in 爆炸(单轮分钟级)。
   * improper 环(1-p_kk→0,策略在环里无泄漏)→ V=∞,由 ∞ 算术沿依赖自然级联。
   */
  const evaluate = (choice: Int32Array): boolean => {
    const m = live.length
    interface Row { coef: Map<number, number>; b: number }
    const rows: (Row | null)[] = new Array(m).fill(null)
    for (let i = 0; i < m; i++) {
      const j = choice[i]
      if (j < 0) continue // 无动作 → V=∞
      const n = nodes[live[i]]!
      const entry = n.actions[j]
      const row: Row = { coef: new Map(), b: costSel(entry) }
      for (let k = n.transStart[j]; k < n.transStart[j + 1]; k++) {
        const nx = n.nexts[k]
        const li = liveIdx[nx]
        if (li >= 0) row.coef.set(li, (row.coef.get(li) ?? 0) + n.probs[k])
        else row.b += n.probs[k] * value[nx] // 非 live:goal=0 / 死态=∞(∞ 沿 b 传播)
      }
      rows[i] = row
    }
    // 迭代式 Tarjan(7 万+节点,递归会爆栈);comps 弹出序即依赖序:每块只引用本块或更早弹出的块
    const idx = new Int32Array(m).fill(-1)
    const low = new Int32Array(m)
    const onStk = new Uint8Array(m)
    const stk: number[] = []
    const comps: number[][] = []
    let counter = 0
    const emptyIt: Iterator<number> = [][Symbol.iterator]()
    for (let s0 = 0; s0 < m; s0++) {
      if (idx[s0] !== -1) continue
      const dfs: { v: number; it: Iterator<number> }[] = []
      const push = (v: number): void => {
        idx[v] = low[v] = counter++
        stk.push(v)
        onStk[v] = 1
        dfs.push({ v, it: rows[v] ? rows[v]!.coef.keys() : emptyIt })
      }
      push(s0)
      while (dfs.length) {
        const top = dfs[dfs.length - 1]
        const nx = top.it.next()
        if (!nx.done) {
          const w = nx.value
          if (w === top.v) continue // 自环由块求解时闭式折叠
          if (idx[w] === -1) push(w)
          else if (onStk[w]) low[top.v] = Math.min(low[top.v], idx[w])
        } else {
          dfs.pop()
          if (dfs.length) low[dfs[dfs.length - 1].v] = Math.min(low[dfs[dfs.length - 1].v], low[top.v])
          if (low[top.v] === idx[top.v]) {
            const comp: number[] = []
            while (true) { const w = stk.pop()!; onStk[w] = 0; comp.push(w); if (w === top.v) break }
            comps.push(comp)
          }
        }
      }
    }
    // 逐块求解(comps 已按依赖序):跨块引用的 V 均已解出,直接并入常数项
    lastMaxComp = comps.reduce((a, c) => Math.max(a, c.length), 0)
    const out = new Float64Array(m).fill(Infinity)
    for (const comp of comps) {
      if (comp.length === 1) {
        const k = comp[0]
        const r = rows[k]
        if (!r) continue // V=∞
        const selfP = r.coef.get(k) ?? 0
        if (1 - selfP < 1e-12) continue // improper 纯自环 → V=∞
        let v = r.b
        for (const [j, c] of r.coef) if (j !== k) v += c * out[j]
        out[k] = v / (1 - selfP)
        continue
      }
      // 多节点环块:块外引用并入 b(∞ 传播);小块精确消元,大块 GS 迭代(见下)
      const inComp = new Set(comp)
      const localRows = new Map<number, Row>()
      for (const k of comp) {
        const r = rows[k]
        if (!r) continue
        const lr: Row = { coef: new Map(), b: r.b }
        for (const [j, c] of r.coef) {
          if (inComp.has(j)) lr.coef.set(j, c)
          else lr.b += c * out[j]
        }
        localRows.set(k, lr)
      }
      if (comp.length > 512) {
        // 大块:自环折叠 Gauss-Seidel。真实通货价策略偏好"混沌洗"(每行几十个分支),
        // 千级节点块消元 fill-in 立方放大(实测 2300 节点块单轮 40~100s);块矩阵为子随机
        // M-矩阵,GS 任意初值收敛,初值取上一轮全局 V(PI 相邻轮 V 变化小,尾轮几乎零成本)。
        // improper 环(无泄漏)V 无界增长,超发散阈值置 ∞ 传播。收敛容差 1e-10,远超显示精度。
        const ids = comp.filter((k) => localRows.has(k))
        const n = ids.length
        const pos = new Map<number, number>()
        for (let i = 0; i < n; i++) pos.set(ids[i], i)
        const v = new Float64Array(n)
        for (let i = 0; i < n; i++) { const pv = value[live[ids[i]]]; v[i] = Number.isFinite(pv) ? pv : 0 }
        const bs = new Float64Array(n)
        const selfF = new Float64Array(n)
        const rowIdx: Int32Array[] = new Array(n)
        const rowC: Float64Array[] = new Array(n)
        for (let i = 0; i < n; i++) {
          const r = localRows.get(ids[i])!
          const selfP = r.coef.get(ids[i]) ?? 0
          if (1 - selfP < 1e-12) { bs[i] = Infinity; selfF[i] = 1; rowIdx[i] = new Int32Array(0); rowC[i] = new Float64Array(0); continue }
          bs[i] = r.b
          selfF[i] = 1 / (1 - selfP)
          const js: number[] = []
          const cs: number[] = []
          for (const [j, c] of r.coef) if (j !== ids[i]) { js.push(pos.get(j)!); cs.push(c) }
          rowIdx[i] = Int32Array.from(js)
          rowC[i] = Float64Array.from(cs)
        }
        const DIVERGE = 1e9 // 远超 SOLVE_CAP:V 涨破即视为 improper 环 → ∞
        for (let it = 0; it < 100000; it++) {
          let maxd = 0
          for (let i = 0; i < n; i++) {
            let s = bs[i]
            const ri = rowIdx[i]
            const rc = rowC[i]
            for (let t = 0; t < ri.length; t++) s += rc[t] * v[ri[t]]
            s *= selfF[i]
            if (s > DIVERGE) s = Infinity
            const old = v[i]
            if (s !== old) {
              if (Number.isFinite(s) && Number.isFinite(old)) { const d = Math.abs(s - old) / Math.max(1, Math.abs(old)); if (d > maxd) maxd = d }
              else maxd = 1
              v[i] = s
            }
          }
          if (maxd < 1e-10) break
        }
        for (let i = 0; i < n; i++) out[ids[i]] = v[i]
        continue
      }
      const refs = new Map<number, Set<number>>()
      for (const [i, r] of localRows) for (const j of r.coef.keys()) if (j !== i) { let s = refs.get(j); if (!s) { s = new Set(); refs.set(j, s) } s.add(i) }
      const alive = new Set(localRows.keys())
      const order: number[] = []
      // 最小度主元按度分桶取(O(1) 摊还):大块(数万节点)逐步线性扫描选主元是 O(n²),扫描本身就成瓶颈
      const degOf = new Map<number, number>()
      const buckets = new Map<number, Set<number>>()
      let minDeg = 0
      const setDeg = (i: number, d: number): void => {
        const old = degOf.get(i)
        if (old === d) return
        if (old != null) buckets.get(old)!.delete(i)
        degOf.set(i, d)
        let b = buckets.get(d)
        if (!b) { b = new Set(); buckets.set(d, b) }
        b.add(i)
        if (d < minDeg) minDeg = d
      }
      for (const [i, r] of localRows) setDeg(i, r.coef.size)
      while (alive.size) {
        let k = -1
        while (k < 0) {
          const b = buckets.get(minDeg)
          if (b && b.size) k = b.values().next().value!
          else minDeg++
        }
        buckets.get(minDeg)!.delete(k)
        degOf.delete(k)
        const rk = localRows.get(k)!
        const selfP = rk.coef.get(k) ?? 0
        if (1 - selfP < 1e-12) {
          // improper 环:该状态在 π 下无泄漏 → V=∞,经 b 的 ∞ 算术级联到引用行
          rk.b = Infinity
          rk.coef.clear()
        } else {
          const f = 1 / (1 - selfP)
          rk.coef.delete(k)
          rk.b *= f
          for (const [j, c] of rk.coef) rk.coef.set(j, c * f)
        }
        for (const r of refs.get(k) ?? []) {
          if (!alive.has(r) || r === k) continue
          const rr = localRows.get(r)!
          const a = rr.coef.get(k)
          if (a == null) continue
          rr.coef.delete(k)
          rr.b += a * rk.b
          for (const [j, c] of rk.coef) {
            rr.coef.set(j, (rr.coef.get(j) ?? 0) + a * c)
            if (j !== r) { let s = refs.get(j); if (!s) { s = new Set(); refs.set(j, s) } s.add(r) }
          }
          setDeg(r, rr.coef.size)
        }
        refs.delete(k)
        alive.delete(k)
        order.push(k)
      }
      // 回代(逆消元序):coef 只剩比自己晚消元的块内节点,逆序时均已知
      for (let oi = order.length - 1; oi >= 0; oi--) {
        const k = order[oi]
        const rk = localRows.get(k)!
        let v = rk.b
        for (const [j, c] of rk.coef) v += c * out[j]
        out[k] = v
      }
    }
    let allFinite = true
    for (let i = 0; i < m; i++) {
      const v = rows[i] && Number.isFinite(out[i]) ? Math.max(0, out[i]) : Infinity
      if (!Number.isFinite(v)) allFinite = false
      value[live[i]] = v
    }
    return allFinite
  }

  // PI 主循环:贪心 → 精确评估 → 收敛判据二选一:
  //  a) 策略稳定(两轮 argmin 不变) = 严格最优;
  //  b) V 稳定(全状态相对变化 < 1e-6) = 数值不动点。真实通货价下大量动作 Q 值差距微小
  //     (如 0.01E 的增幅石变体),V 收敛后策略仍能逐轮"真实改进"趋零收益地微调十几轮,
  //     每轮精确评估在 7 万+状态图上要数十秒——V 不动即停,期望成本已达显示精度千万倍以上。
  // 两阶段 warm-start(仅传入 costOf 时):真实通货价下从零初值起步,前几轮贪心是"0.01E 洗环"
  //  病态策略,其 π 图含数万状态的巨型 SCC,单轮块内消元 fill-in 爆炸(分钟级,实测 6T1 全程 24 分钟)。
  //  先用单位成本(期望操作次数)PI 到收敛——该策略族环小、单轮亚秒;再以其最优策略为初值
  //  切换真实成本续跑,少数轮微调即收敛,全程不路过病态策略。策略改进定理保证仍为全局最优(无损)。
  let converged = false
  let prev: Int32Array | null = null
  let prevV: number[] | null = null
  useUnit = opts.costOf != null
  /** 当前阶段收敛:预热段 → 切真实成本以预热策略续跑(返回 false 继续);真实段 → 完成 */
  const phaseDone = (): boolean => {
    if (!useUnit) return true
    useUnit = false
    prevV = null
    resetValue()
    if (prev) evaluate(prev)
    return false
  }
  for (let iter = 0; iter < maxPi; iter++) {
    const choice = greedy(prev)
    if (prev && choice.every((c, i) => c === prev![i])) {
      if (phaseDone()) { converged = true; break }
      continue
    }
    const tEval = Date.now()
    evaluate(choice)
    prev = choice
    // 收敛诊断(node 测试环境专用;浏览器渲染进程无 process)
    if (typeof process !== 'undefined' && process.env?.MDP_DEBUG) console.log(`[mdp] pi=${iter}${useUnit ? ' warm' : ''} Vstart=${value[startId].toFixed(1)} evalMs=${Date.now() - tEval} maxComp=${lastMaxComp}`)
    if (prevV) {
      let maxRel = 0
      for (let i = 0; i < live.length; i++) {
        const a = prevV[i]
        const b = value[live[i]]
        if (a === b) continue
        if (!Number.isFinite(a) || !Number.isFinite(b)) { maxRel = Infinity; break }
        const d = Math.abs(b - a) / Math.max(1, Math.abs(a))
        if (d > maxRel) maxRel = d
      }
      if (maxRel < 1e-6) {
        if (phaseDone()) { converged = true; break }
        continue
      }
    }
    prevV = live.map((id) => value[id])
  }

  const startV = value[startId]
  // 状态图里根本没有 goal 状态(某目标无任何动作可命中,如缺 socket 池)→ 直接不可解
  const reachesGoal = nodes.some((n) => n && isGoal(n.state))
  const startNode = nodes[startId]
  const startPlans = startNode
    ? startNode.actions
        .map((e, j) => ({ action: e.action, q: qOf(startId, j, e.cost) }))
        .filter((x) => Number.isFinite(x.q))
        .sort((a, b) => a.q - b.q)
    : []
  // 最终 policy = 收敛 value 下的贪心
  {
    const choice = greedy()
    for (let i = 0; i < live.length; i++) if (choice[i] >= 0) policy[live[i]] = choice[i]
  }
  return { startId, startSig, sigs, idOf, value, policy, nodes, states: created, transitions, truncated, converged, startPlans, solvable: reachesGoal && startV < SOLVE_CAP && !truncated && converged }
}
