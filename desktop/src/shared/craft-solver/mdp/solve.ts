/**
 * 全枚举状态图 MDP —— 阶段④:求解(方法论 §9)。
 *
 * 1. 从起点 BFS 枚举【全部可达抽象状态】+ 每状态的合法动作及其概率转移(§3 无损:抽象+去重,不剪枝);
 * 2. 求解:乐观策略迭代(OPI)+ 精确认证。
 *    为什么不用纯 Value Iteration:真实 poe2db 权重下 T1 目标单次命中率 ~1e-3,
 *    「洗-删中目标-重洗」重试环让迭代收敛率 r≈0.999+,几万轮也到不了不动点
 *    (实测 V≈迭代数线性爬升,截断即产出假值假策略)。
 *    为什么不用纯策略迭代(PI):固定 π 精确解 (I-P_π)V=c 虽有限步收敛,但真实通货价下
 *    策略要几十轮才稳定,每轮都全价付一次精确评估(大 SCC 块秒级~十秒级,实测 6T1 全程 112s)。
 *    OPI:中间轮只做廉价近似评估(CSR 上自环折叠 GS + Aitken 几何外推)引导贪心;
 *    策略/近似 V 稳定后做认证 —— 精确策略评估 + 再贪心,π 对精确 V_π 贪心不动即全局最优。
 *    认证用的是与纯 PI 完全相同的最优性判据,中间近似只是抄近路,结果仍是无损精确解。
 * 3. 输出每状态的 V(最小期望成本)与最优动作 π。converged=false 时 V/π 不可信,solvable 必为 false。
 *
 * 内存表示(无损):状态用 packState 打包成数字 id;全图动作/转移存全局扁平 CSR
 * (gActStart/gActCost/gTransStart/gProbs/gNexts 五条 TypedArray),求解热循环零对象跳转;
 * Node 暴露 subarray 视图与局部偏移保持 plan/explain API;签名字符串仅在建图后一次性生成。
 * 算法语义与签名版完全一致。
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
  /** cost 在建图时算一次(与迭代无关),避免求解每轮×每动作重复调 costOf(UI 传入的组合计价不便宜) */
  actions: { action: MdpAction; cost: number }[]
  /** CSR 偏移(节点内局部),长度 actions.length+1;第 i 个动作的转移是 [transStart[i], transStart[i+1]) */
  transStart: Int32Array
  /** 转移概率(与 nexts 同索引;全局缓冲的 subarray 视图) */
  probs: Float64Array
  /** 后继状态 id(与 probs 同索引;全局缓冲的 subarray 视图) */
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

const DIVERGE = 1e9 // 远超 SOLVE_CAP:GS 迭代中 V 涨破即视为 improper 环(策略无泄漏)→ ∞

/** gsAitken sweep 回调的输出(复用对象免分配) */
interface SweepOut { rel: number; norm: number }

/**
 * 自环折叠 GS 的外层驱动 + Aitken Δ² 几何外推。
 * 重试环让 GS 收敛率 ≈ 1-逃逸概率(真实权重下 0.999+),纯扫描到容差要上万遍;
 * 增量近似单主模态几何衰减,相邻两窗 ρ 估计稳定后按几何级数和一步外推 Δ·ρ/(1-ρ),
 * 把上万遍压到几十遍。外推只改迭代初值不改不动点,后续 GS 继续校正,解仍精确(容差意义下)。
 * sweep(d, out):就地做一遍 GS,把各分量增量写入 d(非有限跳变写 0),
 * out.rel=最大相对变化 / out.norm=增量 L1 范数(sweep 内顺带累计,免二次扫描);
 * extrap(d, f):把 d·f 应用到解向量(调用方自行钳制负值/DIVERGE);
 * save/restore:解向量快照/回滚——ρ 高估时外推会冲过不动点(过冲量×(1-ρ) 反映为下一遍
 * 增量不降反升),检测到即回滚该次外推并冷却,只损失一遍扫描。
 * 返回是否达到容差(false = 打满 maxSweeps 截断,解仅近似)。
 */
/** gsAitken 行为统计(累计;调用方按需清零,MDP_DEBUG 诊断用) */
export const gsStats = { sweeps: 0, extraps: 0, reverts: 0 }

function gsAitken(m: number, tol: number, maxSweeps: number, sweep: (d: Float64Array, out: SweepOut) => void, extrap: (d: Float64Array, f: number) => void, save: () => void, restore: () => void): boolean {
  const W = 8 // ρ 估计窗口:逐遍比值噪声大(多模态残余),W 遍 L1 范数比开 W 次方根做几何平均
  const d = new Float64Array(m)
  const swp: SweepOut = { rel: 0, norm: 0 }
  let windowBase = -1 // 本窗口起点范数(-1 = 窗口重启)
  let sinceBase = 0
  let prevRho = -1
  let pendingNorm = -1 // ≥0:上一遍做了外推,本遍增量范数须不升,否则判定过冲回滚
  let cooldown = 0
  for (let it = 0; it < maxSweeps; it++) {
    swp.rel = 0
    swp.norm = 0
    sweep(d, swp)
    gsStats.sweeps++
    const rel = swp.rel
    const norm = swp.norm // L1(比 ∞ 范数平滑,ρ 估计更稳)
    if (pendingNorm >= 0) {
      const over = norm > pendingNorm
      pendingNorm = -1
      if (over) { gsStats.reverts++; restore(); cooldown = 2 * W; windowBase = -1; prevRho = -1; continue }
    }
    if (rel < tol) return true
    if (norm === 0) { windowBase = -1; prevRho = -1; continue } // 仅 ∞ 分量在变,几何外推不适用
    if (cooldown > 0) { cooldown--; continue }
    if (windowBase < 0) { windowBase = norm; sinceBase = 0; continue }
    if (++sinceBase < W) continue
    const rho = Math.pow(norm / windowBase, 1 / W)
    windowBase = norm
    sinceBase = 0
    // 两窗 ρ 估计一致才外推(窗口按 1-ρ 缩放:f=ρ/(1-ρ) 对 1-ρ 敏感);高估过冲另有回滚防护兜底
    if (prevRho > 0 && rho > 0.5 && rho < 0.999999 && Math.abs(rho - prevRho) < 0.5 * (1 - rho)) {
      gsStats.extraps++
      save()
      extrap(d, rho / (1 - rho))
      pendingNorm = norm
      windowBase = -1
      prevRho = -1
      continue
    }
    prevRho = rho
  }
  return false
}

/**
 * 动作的操作次数:普通动作 1;预知(lock)变体 = 期望预知轮数(每轮发丝+品质也是操作)。
 * lockTries 由 transition 在建图时回填,建图后可读。
 */
export const unitCostOf = (a: MdpAction): number => (a.lock ? Math.max(1, a.lockTries ?? 1) : 1)

/**
 * 枚举可达状态图 + 乐观策略迭代求解(§9)。
 * 默认成本 = 期望操作次数(unitCostOf);传 costOf(通货价) = 期望成本。
 * costOf 返回非有限值(如缺价通货)的动作不入图。
 */
export function solveMdp(input: CraftRouteInput, opts: { costOf?: (a: MdpAction) => number; maxIter?: number; homogenisingOk?: boolean; disabled?: string[] } = {}): MdpSolution {
  const costOf = opts.costOf ?? unitCostOf
  const maxPi = Math.min(opts.maxIter ?? 300, 1000) // OPI 轮数上限(近似轮廉价,认证通过即停)
  const lowThr = lowThreshold(input.targets, input.pools) // §7A 填充分层阈值(削切安全档)
  // 遗骨档 min_mod_level（[0]=仅 Preserved / [0,40]=含 Ancient）：按物品类目派生，供 desecrate 动作档位维度
  const boneFloors = bonesForBase(input.state.baseCode).map((v) => v.floor)
  const ctx: MdpContext = { targets: input.targets, pools: input.pools, itemLevel: input.state.itemLevel, homogenisingOk: opts.homogenisingOk, lowThr, aggCache: new Map() }
  const start = toAbstract(input.state, input.targets, lowThr)
  const startSig = abstractSignature(start)
  // 禁用通货/预兆:动作的成本清单(mdpCostItems 为唯一事实来源)命中任一禁用英文名 → 整体剔除
  const disabledSet = new Set(opts.disabled ?? [])

  // 1. BFS 枚举可达状态图。状态数字化:packState 打包 → id;签名延迟到建图后生成(不进热路径)。
  // 动作/转移直接写入全局扁平 CSR:gActStart(状态→动作区间)/gActCost/gTransStart(动作→转移区间)/gProbs/gNexts
  const internMap = new Map<number, number>() // packed → id
  const statesArr: AbstractState[] = []
  const intern = (st: AbstractState): number => {
    const key = packState(st)
    const hit = internMap.get(key)
    if (hit != null) return hit
    const id = statesArr.length
    internMap.set(key, id)
    statesArr.push(st)
    return id
  }
  const startId = intern(start)

  let gProbs = new Float64Array(1 << 16)
  let gNexts = new Int32Array(1 << 16)
  let gT = 0 // 转移写入游标
  const growTrans = (need: number): void => {
    if (need <= gProbs.length) return
    let cap = gProbs.length
    while (cap < need) cap *= 2
    const np = new Float64Array(cap); np.set(gProbs); gProbs = np
    const nn = new Int32Array(cap); nn.set(gNexts); gNexts = nn
  }
  const gActCostArr: number[] = []
  const gTransStartArr: number[] = [0]
  const gActStartArr: number[] = [0]
  const actsOf: { action: MdpAction; cost: number }[][] = []

  let qHead = 0
  let transitions = 0
  let created = 0
  // 每动作复用的暂存(避免 89 万次小数组分配):后继 id + 概率,填入时按 nx 插入排序(分支数均值 ~8)
  let scrNx = new Int32Array(64)
  let scrP = new Float64Array(64)
  const tBuild = Date.now()
  const STATE_CAP = 200000 // §6 规模保护:超限说明抽象不足(不应触发)
  let truncated = false
  while (qHead < statesArr.length) {
    if (statesArr.length > STATE_CAP) { truncated = true; break }
    const id = qHead++
    const s = statesArr[id]
    created++
    if (isGoal(s)) { actsOf[id] = []; gActStartArr.push(gActCostArr.length); continue }
    ctx.rawCache = new Map() // 原始分布缓存仅本状态有效(lock 变体复用非 lock 的原始分布)
    ctx.chaosAddCache = new Map() // 混沌加词分布缓存,同上单状态生命周期
    const entries: { action: MdpAction; cost: number }[] = []
    const entryAct: number[] = [] // entries 下标 → 全局动作下标(支配替换时覆写全局成本/分片)
    // 支配剪除(无损):同一状态下转移分布完全相同的动作变体,只保留成本最低者——
    // 分布相同、成本更高的变体(如缩池不生效的高阶崇高、tags 缺失时的同化)在任何策略下都不会最优。
    // 数字哈希只按排序后继集合分桶,桶内对 (后继,概率) 精确比对(概率相对容差 1e-11,对齐旧 12 位签名),不靠哈希赌碰撞。
    const buckets = new Map<number, number[]>()
    for (const action of enumerateActions(s, ctx.targets, ctx.pools, ctx.homogenisingOk, boneFloors)) {
      const raw = transition(s, action, ctx).filter((t) => t.prob > 1e-12)
      if (!raw.length) continue
      // 禁用剔除(在支配去重之前):lockTries 已由 transition 回填,mdpCostItems 拿到准确期望轮数
      if (disabledSet.size && mdpCostItems(action, ctx.targets, ctx.pools, input.state.baseCode).some((it) => disabledSet.has(it.currency))) continue
      const cost = costOf(action)
      if (!Number.isFinite(cost)) continue
      const L = raw.length
      if (L > scrNx.length) { scrNx = new Int32Array(L * 2); scrP = new Float64Array(L * 2) }
      for (let k = 0; k < L; k++) { // 规范序(按 nx 插入排序):比对与覆写都按同序
        const nx = intern(raw[k].next)
        const p = raw[k].prob
        let j = k
        while (j > 0 && scrNx[j - 1] > nx) { scrNx[j] = scrNx[j - 1]; scrP[j] = scrP[j - 1]; j-- }
        scrNx[j] = nx
        scrP[j] = p
      }
      let h = Math.imul(L, 2654435761)
      for (let k = 0; k < L; k++) h = Math.imul(h ^ scrNx[k], 2654435761)
      let dup = -1
      const bucket = buckets.get(h)
      if (bucket) {
        outer: for (const cand of bucket) {
          const t0 = gTransStartArr[entryAct[cand]]
          if (gTransStartArr[entryAct[cand] + 1] - t0 !== L) continue
          for (let k = 0; k < L; k++) {
            if (gNexts[t0 + k] !== scrNx[k]) continue outer
            const a = gProbs[t0 + k]
            const b = scrP[k]
            if (a !== b && Math.abs(a - b) > 1e-11 * Math.max(Math.abs(a), Math.abs(b))) continue outer
          }
          dup = cand
          break
        }
      }
      if (dup >= 0) {
        // 分布相同,更便宜则替换动作及其全局分片(分布等价,直接覆写同长分片)
        if (cost < entries[dup].cost) {
          entries[dup] = { action, cost }
          gActCostArr[entryAct[dup]] = cost
          const t0 = gTransStartArr[entryAct[dup]]
          for (let k = 0; k < L; k++) { gNexts[t0 + k] = scrNx[k]; gProbs[t0 + k] = scrP[k] }
        }
        continue
      }
      growTrans(gT + L)
      for (let k = 0; k < L; k++) { gNexts[gT + k] = scrNx[k]; gProbs[gT + k] = scrP[k] }
      gT += L
      let b = buckets.get(h)
      if (!b) { b = []; buckets.set(h, b) }
      b.push(entries.length)
      entryAct.push(gActCostArr.length)
      gActCostArr.push(cost)
      gTransStartArr.push(gT)
      entries.push({ action, cost })
      transitions += L
    }
    actsOf[id] = entries
    gActStartArr.push(gActCostArr.length)
  }
  const total = statesArr.length
  const processed = gActStartArr.length - 1 // 截断时 < total,未处理状态无动作区间
  const nActs = gActCostArr.length
  const gActStart = new Int32Array(total + 1)
  for (let i = 0; i <= total; i++) gActStart[i] = i <= processed ? gActStartArr[i] : nActs
  const gActCost = Float64Array.from(gActCostArr)
  const gTransStart = Int32Array.from(gTransStartArr)
  // 节点视图(plan/explain 消费):transStart 为节点内局部偏移,probs/nexts 为全局缓冲 subarray
  const nodes: Node[] = []
  for (let id = 0; id < processed; id++) {
    const entries = actsOf[id]
    const a0 = gActStart[id]
    const t0 = gTransStart[a0]
    const t1 = gTransStart[gActStart[id + 1]]
    const ts = new Int32Array(entries.length + 1)
    for (let j = 1; j <= entries.length; j++) ts[j] = gTransStart[a0 + j] - t0
    nodes[id] = { state: statesArr[id], actions: entries, transStart: ts, probs: gProbs.subarray(t0, t1), nexts: gNexts.subarray(t0, t1) }
  }
  if (typeof process !== 'undefined' && process.env?.MDP_DEBUG) console.log(`[mdp] build states=${total} transitions=${transitions} actions=${nActs} buildMs=${Date.now() - tBuild}`)

  // 签名/索引(公共 API):建图后一次生成,BFS 热路径零字符串
  const sigs: string[] = new Array(total)
  const idOf = new Map<string, number>()
  for (let id = 0; id < total; id++) {
    const sg = abstractSignature(statesArr[id])
    sigs[id] = sg
    idOf.set(sg, id)
  }

  // 2. 初值:goal=0;「反向不可达 goal」的状态 = ∞(死状态,期望成本无穷,提前钉死)
  const SOLVE_CAP = 1e7
  const value = new Float64Array(total)
  const revAdj: (number[] | undefined)[] = new Array(total)
  for (let id = 0; id < processed; id++) {
    for (let k = gTransStart[gActStart[id]]; k < gTransStart[gActStart[id + 1]]; k++) {
      const to = gNexts[k]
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
  for (let id = 0; id < total; id++) {
    const n = nodes[id]
    value[id] = n && isGoal(n.state) ? 0 : !n || n.actions.length === 0 || !canReachGoal[id] ? Infinity : 0
  }

  // 3. 乐观策略迭代
  const live: number[] = []
  for (let id = 0; id < nodes.length; id++) { const n = nodes[id]; if (n && n.actions.length > 0 && canReachGoal[id]) live.push(id) }
  const liveIdx = new Int32Array(total).fill(-1)
  for (let i = 0; i < live.length; i++) liveIdx[live[i]] = i
  // GS 扫描序:按已命中目标数降序(近 goal 层先算)。V 沿"命中数递增"方向回传,好序让类 DAG
  // 部分一遍扫描即完成回代(BFS id 序正相反,每遍只推进一层);只影响收敛速度,不影响不动点
  const sweepOrder = Int32Array.from(
    live.map((_, i) => i).sort((a, b) => {
      const ha = nodes[live[a]]!.state.targetHits.filter((h) => h !== 'miss').length
      const hb = nodes[live[b]]!.state.targetHits.filter((h) => h !== 'miss').length
      return hb - ha
    })
  )
  const policy = new Int32Array(total).fill(-1)
  /** 动作 Q 值(自环闭式折叠;a=全局动作下标):Q = (c + Σ_{s'≠s} p·V(s')) / (1 - p_self) */
  const qAt = (id: number, a: number, cost: number): number => {
    let selfP = 0
    let q = cost
    for (let k = gTransStart[a]; k < gTransStart[a + 1]; k++) {
      const nx = gNexts[k]
      if (nx === id) selfP += gProbs[k]
      else q += gProbs[k] * value[nx]
    }
    if (selfP >= 1 - 1e-12) return Infinity // 纯自环,无进展
    return q / (1 - selfP)
  }
  const qOf = (id: number, actIdx: number, cost: number): number => qAt(id, gActStart[id] + actIdx, cost)
  /**
   * 贪心脏集:后继 V 有变化的状态才需要重算 argmin(Q 只依赖后继 V 与常量成本,输入不变则
   * 决策不变,跳过是无损的)。每次评估(近似/精确)后用快照差分经 revAdj 标脏,greedy 消费后清零。
   */
  const dirty = new Uint8Array(live.length).fill(1)
  const markDirtySince = (snap: Float64Array): void => {
    let changed = 0
    for (let i = 0; i < live.length; i++) if (snap[i] !== value[live[i]]) changed++
    if (changed * 20 > live.length) { dirty.fill(1); return } // 大面积变化:逐边标脏比全量贪心还贵
    for (let i = 0; i < live.length; i++) {
      if (snap[i] === value[live[i]]) continue
      for (const from of revAdj[live[i]] ?? []) { const li = liveIdx[from]; if (li >= 0) dirty[li] = 1 }
    }
  }
  /**
   * 当前 value 下每个 live 状态的贪心动作下标(无有限动作 = -1)。
   * 粘性:大量变体动作 Q 值并列(如缩池不生效的高阶变体),浮点噪声会让 argmin 每轮翻转 → 策略永不稳定;
   * 仅当新动作显著优于当前动作(相对差 > 1e-6)才切换,并列保持原选择。
   * 传 prev 时按脏集增量:干净状态直接沿用 prev(结果与全量完全一致)。
   */
  const greedy = (prev?: Int32Array | null): Int32Array => {
    const choice = new Int32Array(live.length).fill(-1)
    for (let i = 0; i < live.length; i++) {
      if (prev && !dirty[i]) { choice[i] = prev[i]; continue }
      const id = live[i]
      const a0 = gActStart[id]
      const a1 = gActStart[id + 1]
      let best = Infinity
      let bestJ = -1
      for (let a = a0; a < a1; a++) {
        const q = qAt(id, a, gActCost[a])
        if (q < best) { best = q; bestJ = a - a0 }
      }
      const keep = prev ? prev[i] : -1
      if (keep >= 0 && keep < a1 - a0) {
        const qKeep = qAt(id, a0 + keep, gActCost[a0 + keep])
        if (Number.isFinite(qKeep) && qKeep <= best * (1 + 1e-6) + 1e-12) { choice[i] = keep; continue }
      }
      choice[i] = bestJ
    }
    if (prev) dirty.fill(0)
    return choice
  }
  /** 最近一次评估的最大 SCC 块规模(MDP_DEBUG 诊断用) */
  let lastMaxComp = 0
  /**
   * 跨认证轮的块解缓存:行只由(成员, 成员策略)决定,块外输入只有更早块的解——三者都没变,
   * 方程组逐字相同,解必然相同。尾部认证轮的策略切换局部化,大部分块可整块复用(无损)。
   * 只缓存精确解(截断的 GS 解不入缓存,避免反复复用近似解导致永不收敛)。
   */
  interface BlockEntry { members: Int32Array; choices: Int32Array; rowBs: Float64Array; extIdx: Int32Array; extVals: Float64Array; vals: Float64Array }
  const blockCache = new Map<number, BlockEntry>()

  /**
   * 精确策略评估:固定 π 解 (I-P_π)V = c。
   * 结构加速:π 图先 Tarjan SCC 缩点,按弹出序(sink 块先出,行只引用本块或更早块)逐块求解——
   * 状态图按命中目标数分层近似 DAG,重试环(洗-删-重洗)只是局部小 SCC。分级求解:
   * 无环单点直接回代 O(边);≤64 小块最小度稀疏消元(GTH 式);65~768 中块稠密 GTH 消元
   * (fill-in 后本就趋稠密,稠密数组比 Map 行快数量级);>768 特大块 GS+Aitken(截断不发证书)。
   * 多节点块前置跨轮块缓存(blockCache):方程组逐字相同直接复用解。
   * 行结构全扁平(rowB/rowStart/rowEnd/rowIdx/rowC,自环建行时闭式预折叠),每轮零 Map 哈希;
   * improper 环(1-p_kk→0,策略在环里无泄漏)→ V=∞,由 ∞ 算术沿依赖自然级联。
   */
  const evaluate = (choice: Int32Array): boolean => {
    const m = live.length
    gsStats.sweeps = 0
    gsStats.extraps = 0
    gsStats.reverts = 0
    let solvedExactly = true // 特大块 GS 打满截断 → false;主循环只在 true 时接受收敛(无损证书)
    // 行构建:V_i = b_i + Σ_{j∈live,j≠i} c_ij·V_j;非 live 后继并入 b(goal=0/死态=∞)。
    // 纯自环 improper → b=∞ 空行;无动作 → hasRow=0(V=∞)
    const rowB = new Float64Array(m)
    const rowStart = new Int32Array(m + 1)
    const rowEnd = new Int32Array(m)
    const hasRow = new Uint8Array(m)
    for (let i = 0; i < m; i++) {
      const j = choice[i]
      let cnt = 0
      if (j >= 0) {
        const id = live[i]
        const a = gActStart[id] + j
        for (let k = gTransStart[a]; k < gTransStart[a + 1]; k++) {
          const nx = gNexts[k]
          if (nx !== id && liveIdx[nx] >= 0) cnt++
        }
      }
      rowStart[i + 1] = rowStart[i] + cnt
    }
    const rowIdx = new Int32Array(rowStart[m])
    const rowC = new Float64Array(rowStart[m])
    for (let i = 0; i < m; i++) {
      rowEnd[i] = rowStart[i]
      const j = choice[i]
      if (j < 0) { rowB[i] = Infinity; continue }
      hasRow[i] = 1
      const id = live[i]
      const a = gActStart[id] + j
      let selfP = 0
      let b = gActCost[a]
      let w = rowStart[i]
      for (let k = gTransStart[a]; k < gTransStart[a + 1]; k++) {
        const nx = gNexts[k]
        const p = gProbs[k]
        if (nx === id) { selfP += p; continue }
        const li = liveIdx[nx]
        if (li >= 0) { rowIdx[w] = li; rowC[w] = p; w++ }
        else b += p * value[nx]
      }
      if (selfP >= 1 - 1e-12) { rowB[i] = Infinity; continue } // improper 纯自环 → 空行
      const f = 1 / (1 - selfP)
      rowB[i] = b * f
      for (let t = rowStart[i]; t < w; t++) rowC[t] *= f
      rowEnd[i] = w
    }
    // 迭代式 Tarjan(万级节点,递归会爆栈);comps 弹出序即依赖序:每块只引用本块或更早弹出的块
    const idx = new Int32Array(m).fill(-1)
    const low = new Int32Array(m)
    const onStk = new Uint8Array(m)
    const stk: number[] = []
    const comps: number[][] = []
    let counter = 0
    const dfsV: number[] = []
    const dfsE: number[] = []
    for (let s0 = 0; s0 < m; s0++) {
      if (idx[s0] !== -1) continue
      idx[s0] = low[s0] = counter++
      stk.push(s0)
      onStk[s0] = 1
      dfsV.push(s0)
      dfsE.push(rowStart[s0])
      while (dfsV.length) {
        const v = dfsV[dfsV.length - 1]
        const e = dfsE[dfsE.length - 1]
        if (e < rowEnd[v]) {
          dfsE[dfsE.length - 1] = e + 1
          const w = rowIdx[e]
          if (idx[w] === -1) {
            idx[w] = low[w] = counter++
            stk.push(w)
            onStk[w] = 1
            dfsV.push(w)
            dfsE.push(rowStart[w])
          } else if (onStk[w]) { if (idx[w] < low[v]) low[v] = idx[w] }
        } else {
          dfsV.pop()
          dfsE.pop()
          if (dfsV.length) { const p = dfsV[dfsV.length - 1]; if (low[v] < low[p]) low[p] = low[v] }
          if (low[v] === idx[v]) {
            const comp: number[] = []
            while (true) { const w = stk.pop()!; onStk[w] = 0; comp.push(w); if (w === v) break }
            comps.push(comp)
          }
        }
      }
    }
    // 逐块求解(comps 已按依赖序):跨块引用的 V 均已解出,直接并入常数项
    lastMaxComp = comps.reduce((a, c) => Math.max(a, c.length), 0)
    const out = new Float64Array(m).fill(Infinity)
    const posOf = new Int32Array(m).fill(-1) // 块内位置/成员标记(跨块复用,用后复位)
    for (const comp of comps) {
      if (comp.length === 1) {
        const k = comp[0]
        if (!hasRow[k]) continue // V=∞
        let v = rowB[k]
        for (let t = rowStart[k]; t < rowEnd[k]; t++) v += rowC[t] * out[rowIdx[t]]
        out[k] = v
        continue
      }
      // —— 块缓存:键=成员集哈希;命中条件=成员/成员策略/rowB/块外输入逐项相等(精确比对,不赌哈希) ——
      const members = Int32Array.from(comp).sort()
      let bkey = Math.imul(comp.length, 2654435761)
      for (let i = 0; i < members.length; i++) bkey = Math.imul(bkey ^ members[i], 2654435761)
      for (const k of comp) posOf[k] = 1
      const extIdx: number[] = []
      for (let mi = 0; mi < members.length; mi++) {
        const k = members[mi]
        for (let t = rowStart[k]; t < rowEnd[k]; t++) { const j = rowIdx[t]; if (posOf[j] === -1) extIdx.push(j) }
      }
      for (const k of comp) posOf[k] = -1
      const cached = blockCache.get(bkey)
      if (cached && cached.members.length === members.length && cached.extIdx.length === extIdx.length) {
        let hit = true
        for (let i = 0; i < members.length; i++) {
          const k = members[i]
          if (cached.members[i] !== k || cached.choices[i] !== choice[k] || cached.rowBs[i] !== rowB[k]) { hit = false; break }
        }
        if (hit) for (let i = 0; i < extIdx.length; i++) if (cached.extIdx[i] !== extIdx[i] || cached.extVals[i] !== out[extIdx[i]]) { hit = false; break }
        if (hit) {
          for (let i = 0; i < members.length; i++) out[members[i]] = cached.vals[i]
          continue
        }
      }
      const storeBlock = (): void => {
        const n = members.length
        const choices = new Int32Array(n)
        const rowBs = new Float64Array(n)
        const vals = new Float64Array(n)
        for (let i = 0; i < n; i++) { const k = members[i]; choices[i] = choice[k]; rowBs[i] = rowB[k]; vals[i] = out[k] }
        const eIdx = Int32Array.from(extIdx)
        const eVals = new Float64Array(eIdx.length)
        for (let i = 0; i < eIdx.length; i++) eVals[i] = out[eIdx[i]]
        blockCache.set(bkey, { members, choices, rowBs, extIdx: eIdx, extVals: eVals, vals })
      }
      if (comp.length > 64 && comp.length <= 768) {
        // 中型块:稠密 GTH 式消元(无主元前向消元+回代)。"混沌洗"行几十个分支,稀疏消元
        // fill-in 后本就趋稠密,Map 行的哈希开销是数量级瓶颈(实测中型块 Map 消元单轮 4s+);
        // 直接按稠密 Float64Array 做,n≤768 时 n³/2 乘加 ≤2×10⁸,几十毫秒,且是精确解无收敛问题。
        // M-矩阵无主元消元数值稳定(全程加正量);improper(1-自耦合<1e-12)→ b=∞,∞ 沿引用行级联(a>0 才折,无 0·∞)。
        const ids = comp.filter((k) => hasRow[k])
        const n = ids.length
        for (let i = 0; i < n; i++) posOf[ids[i]] = i
        const C = new Float64Array(n * n) // 系数(正):V_i = b_i + Σ C[i][j]·V_j
        const b = new Float64Array(n)
        for (let i = 0; i < n; i++) {
          const k = ids[i]
          let bi = rowB[k]
          for (let t = rowStart[k]; t < rowEnd[k]; t++) {
            const j = rowIdx[t]
            const pj = posOf[j]
            if (pj >= 0) C[i * n + pj] += rowC[t]
            else bi += rowC[t] * out[j]
          }
          b[i] = bi
        }
        for (let k = 0; k < n; k++) {
          const kn = k * n
          const selfC = C[kn + k]
          if (1 - selfC < 1e-12) {
            b[k] = Infinity
            for (let j = k + 1; j < n; j++) C[kn + j] = 0
          } else {
            const f = 1 / (1 - selfC)
            b[k] *= f
            for (let j = k + 1; j < n; j++) C[kn + j] *= f
          }
          C[kn + k] = 0
          for (let i = k + 1; i < n; i++) {
            const a = C[i * n + k]
            if (a === 0) continue
            C[i * n + k] = 0
            b[i] += a * b[k]
            if (b[k] !== Infinity) for (let j = k + 1; j < n; j++) C[i * n + j] += a * C[kn + j]
          }
        }
        for (let k = n - 1; k >= 0; k--) {
          let v = b[k]
          const kn = k * n
          for (let j = k + 1; j < n; j++) { const c = C[kn + j]; if (c !== 0) v += c * b[j] } // c=0 必须跳过:0·∞=NaN
          b[k] = v
        }
        for (let i = 0; i < n; i++) out[ids[i]] = b[i]
        for (let i = 0; i < n; i++) posOf[ids[i]] = -1
        storeBlock()
        continue
      }
      if (comp.length > 768) {
        // 特大块(典型仅 1 个,~2000+ 节点):稠密消元 n³ 不可行,自环已预折叠的
        // Gauss-Seidel + Aitken 外推(gsAitken)。块矩阵为子随机 M-矩阵,GS 任意初值收敛,
        // 初值取上一轮全局 V(PI 相邻轮 V 变化小)。improper 环(无泄漏)V 无界增长,
        // 超发散阈值置 ∞ 传播。收敛容差 1e-10,远超显示精度。
        const ids = comp.filter((k) => hasRow[k])
        const n = ids.length
        for (let i = 0; i < n; i++) posOf[ids[i]] = i
        const v = new Float64Array(n)
        for (let i = 0; i < n; i++) { const pv = value[live[ids[i]]]; v[i] = Number.isFinite(pv) ? pv : 0 }
        const bs = new Float64Array(n)
        const rIdx: Int32Array[] = new Array(n)
        const rC: Float64Array[] = new Array(n)
        for (let i = 0; i < n; i++) {
          const k = ids[i]
          let b = rowB[k]
          const js: number[] = []
          const cs: number[] = []
          for (let t = rowStart[k]; t < rowEnd[k]; t++) {
            const j = rowIdx[t]
            const pj = posOf[j]
            if (pj >= 0) { js.push(pj); cs.push(rowC[t]) }
            else b += rowC[t] * out[j]
          }
          bs[i] = b
          rIdx[i] = Int32Array.from(js)
          rC[i] = Float64Array.from(cs)
        }
        const vBak = new Float64Array(n)
        // 300 遍上限:中间认证轮不必收敛到底(截断只影响本轮引导,不影响最终证书——
        // 主循环只在 solvedExactly 时判收敛);尾轮热启动实测几十~几百遍即达容差
        const ok = gsAitken(n, 1e-10, 300, (d, swp) => {
          let maxd = 0
          let nrm = 0
          for (let i = 0; i < n; i++) {
            let s = bs[i]
            const ri = rIdx[i]
            const rc = rC[i]
            for (let t = 0; t < ri.length; t++) s += rc[t] * v[ri[t]]
            if (s > DIVERGE) s = Infinity
            const old = v[i]
            if (s === old) { d[i] = 0; continue }
            if (Number.isFinite(s) && Number.isFinite(old)) {
              const dd = Math.abs(s - old) / Math.max(1, Math.abs(old))
              if (dd > maxd) maxd = dd
              d[i] = s - old
              nrm += Math.abs(s - old)
            } else { maxd = 1; d[i] = 0 }
            v[i] = s
          }
          swp.rel = maxd
          swp.norm = nrm
        }, (d, f) => {
          for (let i = 0; i < n; i++) {
            if (d[i] === 0 || !Number.isFinite(v[i])) continue
            let nv = v[i] + d[i] * f
            if (nv < 0) nv = 0
            v[i] = nv > DIVERGE ? Infinity : nv
          }
        }, () => { vBak.set(v) }, () => { v.set(vBak) })
        if (!ok) solvedExactly = false
        for (let i = 0; i < n; i++) out[ids[i]] = v[i]
        for (let i = 0; i < n; i++) posOf[ids[i]] = -1
        if (ok) storeBlock()
        continue
      }
      // 小环块:块外引用并入 b(∞ 传播),最小度稀疏消元(GTH 式;fill-in 需要哈希行,块小无碍)
      interface Row { coef: Map<number, number>; b: number }
      for (const k of comp) posOf[k] = 1
      const localRows = new Map<number, Row>()
      for (const k of comp) {
        if (!hasRow[k]) continue
        const coef = new Map<number, number>()
        let b = rowB[k]
        for (let t = rowStart[k]; t < rowEnd[k]; t++) {
          const j = rowIdx[t]
          if (posOf[j] !== -1) coef.set(j, rowC[t])
          else b += rowC[t] * out[j]
        }
        localRows.set(k, { coef, b })
      }
      for (const k of comp) posOf[k] = -1
      const refs = new Map<number, Set<number>>()
      for (const [i, r] of localRows) for (const j of r.coef.keys()) if (j !== i) { let s = refs.get(j); if (!s) { s = new Set(); refs.set(j, s) } s.add(i) }
      const alive = new Set(localRows.keys())
      const order: number[] = []
      // 最小度主元按度分桶取(O(1) 摊还):逐步线性扫描选主元是 O(n²),扫描本身就成瓶颈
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
          // improper 环(消元 fill-in 产生的自环无泄漏):V=∞,经 b 的 ∞ 算术级联到引用行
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
      storeBlock()
    }
    for (let i = 0; i < m; i++) {
      value[live[i]] = hasRow[i] && Number.isFinite(out[i]) ? Math.max(0, out[i]) : Infinity
    }
    return solvedExactly
  }

  /**
   * 近似策略评估(乐观 PI 的廉价轮):固定 π 直接在全局 CSR 上自环折叠 GS + Aitken 外推,
   * 从当前 value 热启动,只扫策略边(每遍 O(策略转移数),毫秒级)。
   * 只为引导贪心,不追求精确;最优性由主循环的认证(精确评估 + 再贪心)背书。
   */
  const approxEvaluate = (choice: Int32Array): void => {
    const m = live.length
    const vBak = new Float64Array(m)
    // 容差 1e-4/上限 40:引导轮不需要收敛到底(实测收紧到 1e-8 反而每轮打满上限,
    // 总耗时 ×4),粗解让贪心更频繁地更新策略;残余微调交给认证轮的精确评估
    gsAitken(m, 1e-4, 24, (d, swp) => {
      let maxRel = 0
      let nrm = 0
      for (let oi = 0; oi < m; oi++) {
        const i = sweepOrder[oi]
        const id = live[i]
        const j = choice[i]
        let s: number
        if (j < 0) s = Infinity
        else {
          const a = gActStart[id] + j
          let selfP = 0
          s = gActCost[a]
          for (let k = gTransStart[a]; k < gTransStart[a + 1]; k++) {
            const nx = gNexts[k]
            if (nx === id) selfP += gProbs[k]
            else s += gProbs[k] * value[nx]
          }
          s = selfP >= 1 - 1e-12 ? Infinity : s / (1 - selfP)
          if (s > DIVERGE) s = Infinity
        }
        const old = value[id]
        if (s === old) { d[i] = 0; continue }
        if (Number.isFinite(s) && Number.isFinite(old)) {
          const r = Math.abs(s - old) / Math.max(1, Math.abs(old))
          if (r > maxRel) maxRel = r
          d[i] = s - old
          nrm += Math.abs(s - old)
        } else { maxRel = 1; d[i] = 0 }
        value[id] = s
      }
      swp.rel = maxRel
      swp.norm = nrm
    }, (d, f) => {
      for (let i = 0; i < m; i++) {
        const id = live[i]
        if (d[i] === 0 || !Number.isFinite(value[id])) continue
        let nv = value[id] + d[i] * f
        if (nv < 0) nv = 0
        value[id] = nv > DIVERGE ? Infinity : nv
      }
    }, () => { for (let i = 0; i < m; i++) vBak[i] = value[live[i]] }, () => { for (let i = 0; i < m; i++) value[live[i]] = vBak[i] })
  }

  // 乐观 PI 主循环:贪心 → 近似评估(廉价);策略稳定或近似 V 不动 → 认证:精确评估 + 再贪心。
  // 收敛判据(与纯 PI 相同,无损):
  //  a) π 对精确 V_π 贪心不动 = 严格全局最优;
  //  b) 相邻两次【精确】评估的 V 相对变化 < 1e-6 = 数值不动点。真实通货价下大量动作 Q 值
  //     差距微小(如 0.01E 的增幅石变体),V 收敛后策略仍能趋零收益地微调十几轮——V 不动即停,
  //     期望成本已达显示精度千万倍以上。
  // 认证失败(贪心仍能改进)则以精确 V 为初值继续,退化为纯 PI 轮,进展由策略改进定理保证。
  let converged = false
  let prev: Int32Array | null = null
  let lastExactV: Float64Array | null = null
  const liveV = (): Float64Array => { const s = new Float64Array(live.length); for (let i = 0; i < live.length; i++) s[i] = value[live[i]]; return s }
  /** 快照 a → 当前 value 的最大相对变化(∞↔有限翻转记为 ∞) */
  const maxRelSince = (a: Float64Array): number => {
    let maxRel = 0
    for (let i = 0; i < live.length; i++) {
      const x = a[i]
      const y = value[live[i]]
      if (x === y) continue
      if (!Number.isFinite(x) || !Number.isFinite(y)) return Infinity
      const r = Math.abs(y - x) / Math.max(1, Math.abs(x))
      if (r > maxRel) maxRel = r
    }
    return maxRel
  }
  const debug = typeof process !== 'undefined' && !!process.env?.MDP_DEBUG // 收敛诊断(node 测试环境专用;浏览器渲染进程无 process)
  // 每轮:贪心 → 近似评估(廉价)。近似 V 单轮进展 < 1e-3(收益耗尽,残余是近似容差分辨不了的
  // 微调)或连续 15 轮未认证(兜底防近似侧震荡不收口)→ 认证。认证失败(贪心仍能改进)回到
  // 廉价轮消化策略级联——精确评估后的大批切换先用近似值迭代吸收,避免每次切换都全价精确评估。
  let sinceCert = 0
  for (let iter = 0; iter < maxPi; iter++) {
    const choice = greedy(prev)
    prev = choice
    const before = liveV()
    const tApprox = Date.now()
    approxEvaluate(choice)
    const moved = maxRelSince(before)
    markDirtySince(before)
    if (debug) console.log(`[mdp] pi=${iter} approx Vstart=${value[startId].toFixed(1)} ms=${Date.now() - tApprox} moved=${moved.toExponential(1)}`)
    if (moved >= 1e-2 && ++sinceCert < 15) continue
    sinceCert = 0
    // 认证轮:精确评估当前策略,收敛判据 a/b(特大块截断的评估只用于引导,不参与判收敛)
    const beforeExact = liveV()
    const tEval = Date.now()
    const isExact = evaluate(choice)
    markDirtySince(beforeExact)
    const bDelta = lastExactV ? maxRelSince(lastExactV) : Infinity
    if (isExact && bDelta < 1e-6) { converged = true; break }
    lastExactV = isExact ? liveV() : null
    const check = greedy(choice)
    let nSwitch = 0
    for (let i = 0; i < check.length; i++) if (check[i] !== choice[i]) nSwitch++
    if (debug) console.log(`[mdp] pi=${iter} exact=${isExact ? 1 : 0} Vstart=${value[startId].toFixed(1)} evalMs=${Date.now() - tEval} maxComp=${lastMaxComp} gs=${gsStats.sweeps}/${gsStats.extraps}/${gsStats.reverts} bDelta=${Number.isFinite(bDelta) ? bDelta.toExponential(1) : 'inf'} nSwitch=${nSwitch}`)
    if (isExact && nSwitch === 0) { converged = true; break }
    prev = check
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
