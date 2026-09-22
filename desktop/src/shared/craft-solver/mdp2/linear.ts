/**
 * 固定策略评估器：按 SCC 缩点逐块解 V = c + P V，以及转置系统 (I − Pᵀ) v = e_start。
 * 单点块闭式回代；多点块自环预折叠后用 ILU(0) 预条件 BiCGSTAB，不收敛或崩溃时退回最小度稀疏 LU。
 * 工作向量按最大块一次分配后跨块复用，块内计算不新建对象。
 * 全部长循环都有生成器版（Tarjan、块规模统计、转置、逐块求解），同步版是它的 runSync 包装。
 * author: wangjie
 */
import { progress, runSync, type Task } from './runner'

/** Tarjan 每走这么多步让出一次 */
const TARJAN_CHUNK = 16384
/** 块规模统计 / 转置每处理这么多行或边让出一次 */
const SCAN_CHUNK = 8192
/** 逐块求解累计这么多状态让出一次（单个大块自成一片，算完即让出） */
const BLOCK_CHUNK = 4096

/** 策略转移 CSR：n 个状态，rowStart 长 n+1；goal 状态无出边 */
export interface PolicyCsr {
  n: number
  rowStart: Int32Array
  col: Int32Array
  prob: Float64Array
}

export interface EvalStats {
  /** SCC 块数 */
  blocks: number
  /** 最大块的状态数 */
  maxBlock: number
  /** 所有多点块的 BiCGSTAB 迭代数合计 */
  bicgstabIters: number
  /** 单块 BiCGSTAB 迭代数的最大值 */
  maxBicgstabIters: number
  /** 退回稀疏 LU 的块数 */
  fallbacks: number
  /** 本次评估耗时（毫秒） */
  ms: number
}

export interface EvalResult {
  value: Float64Array
  stats: EvalStats
}

/** BiCGSTAB 相对残差阈值 */
const REL_TOL = 1e-12
/** BiCGSTAB 迭代上限，超过即退回稀疏 LU */
const MAX_ITERS = 200
/**
 * 块内逃逸概率低于此值视为闭块（到不了目标）。
 * 正向值系统里闭块一律 V=∞（零成本闭环也是 ∞，否则策略迭代会把"永远转圈"当成免费解）；
 * 转置系统解的是到访次数，闭块右端全 0 即 0。
 */
const CLOSED_EPS = 1e-12

export class PolicyEvaluator {
  // —— 全状态工作区 ——
  private capN = 0
  private comp = new Int32Array(0)
  private order = new Int32Array(0)
  private blockStart = new Int32Array(0)
  private blockCount = 0
  private pos = new Int32Array(0)
  private tIdx = new Int32Array(0)
  private tLow = new Int32Array(0)
  private tStk = new Int32Array(0)
  private tOnStk = new Uint8Array(0)
  private dfsV = new Int32Array(0)
  private dfsE = new Int32Array(0)
  private blkEscape = new Float64Array(0)
  private unit = new Float64Array(0)
  private trStart = new Int32Array(0)
  private trCol = new Int32Array(0)
  private trProb = new Float64Array(0)
  private trCap = 0
  private maxBlockN = 0
  private maxBlockNnz = 0

  // —— 块工作区 ——
  private capBlockN = 0
  private capBlockNnz = 0
  private bPtr = new Int32Array(0)
  private bCol = new Int32Array(0)
  private bVal = new Float64Array(0)
  private bLu = new Float64Array(0)
  private bDiag = new Int32Array(0)
  private bScat = new Int32Array(0)
  private bRhs = new Float64Array(0)
  private acc = new Float64Array(0)
  private accMark = new Uint8Array(0)
  private touched = new Int32Array(0)
  private vx = new Float64Array(0)
  private vr = new Float64Array(0)
  private vrh = new Float64Array(0)
  private vp = new Float64Array(0)
  private vv = new Float64Array(0)
  private vs = new Float64Array(0)
  private vt = new Float64Array(0)
  private vph = new Float64Array(0)
  private vsh = new Float64Array(0)
  private vtmp = new Float64Array(0)

  /** 本块是否有后继取到 ∞ */
  private extInf = false

  /** 解 V = c + P V；goal 行无出边，c[goal] 传 0 即得 V=0 */
  solve(csr: PolicyCsr, cost: Float64Array): EvalResult {
    return runSync(this.solveTask(csr, cost))
  }

  /** 解 (I − Pᵀ) v = e_start，即起点出发对各状态的期望访问次数 */
  solveTransposed(csr: PolicyCsr, startId: number): EvalResult {
    return runSync(this.solveTransposedTask(csr, startId))
  }

  *solveTask(csr: PolicyCsr, cost: Float64Array): Task<EvalResult> {
    const t0 = performance.now()
    yield* this.prepareTask(csr)
    const value = new Float64Array(csr.n)
    const stats = yield* this.runBlocksTask(csr.rowStart, csr.col, csr.prob, cost, value, false)
    stats.ms = performance.now() - t0
    return { value, stats }
  }

  *solveTransposedTask(csr: PolicyCsr, startId: number): Task<EvalResult> {
    const t0 = performance.now()
    yield* this.prepareTask(csr)
    yield* this.buildTransposeTask(csr)
    const rhs = this.unit
    rhs.fill(0, 0, csr.n)
    rhs[startId] = 1
    const value = new Float64Array(csr.n)
    const stats = yield* this.runBlocksTask(this.trStart, this.trCol, this.trProb, rhs, value, true)
    // 转置矩阵只有过程详解用一次，用完立刻释放（每候选 nnz×12B，留着占驻留）
    this.trStart = new Int32Array(0)
    this.trCol = new Int32Array(0)
    this.trProb = new Float64Array(0)
    this.trCap = 0
    stats.ms = performance.now() - t0
    return { value, stats }
  }

  // ═══════════ 准备：容量、Tarjan、块规模 ═══════════

  private *prepareTask(csr: PolicyCsr): Task<void> {
    this.ensureStateCapacity(csr.n)
    yield* this.tarjan(csr)
    yield* this.measureBlocks(csr)
    this.ensureBlockCapacity(this.maxBlockN, this.maxBlockNnz)
  }

  private ensureStateCapacity(n: number): void {
    if (n <= this.capN) return
    this.capN = n
    this.comp = new Int32Array(n)
    this.order = new Int32Array(n)
    this.blockStart = new Int32Array(n + 1)
    this.pos = new Int32Array(n)
    this.tIdx = new Int32Array(n)
    this.tLow = new Int32Array(n)
    this.tStk = new Int32Array(n)
    this.tOnStk = new Uint8Array(n)
    this.dfsV = new Int32Array(n)
    this.dfsE = new Int32Array(n)
    this.blkEscape = new Float64Array(n)
    this.unit = new Float64Array(n)
  }

  private ensureBlockCapacity(bn: number, bnnz: number): void {
    if (bn > this.capBlockN) {
      this.capBlockN = bn
      this.bPtr = new Int32Array(bn + 1)
      this.bDiag = new Int32Array(bn)
      this.bScat = new Int32Array(bn)
      this.bScat.fill(-1)
      this.bRhs = new Float64Array(bn)
      this.acc = new Float64Array(bn)
      this.accMark = new Uint8Array(bn)
      this.touched = new Int32Array(bn)
      this.vx = new Float64Array(bn)
      this.vr = new Float64Array(bn)
      this.vrh = new Float64Array(bn)
      this.vp = new Float64Array(bn)
      this.vv = new Float64Array(bn)
      this.vs = new Float64Array(bn)
      this.vt = new Float64Array(bn)
      this.vph = new Float64Array(bn)
      this.vsh = new Float64Array(bn)
      this.vtmp = new Float64Array(bn)
    }
    if (bnnz > this.capBlockNnz) {
      this.capBlockNnz = bnnz
      this.bCol = new Int32Array(bnnz)
      this.bVal = new Float64Array(bnnz)
      this.bLu = new Float64Array(bnnz)
    }
  }

  /** 迭代式 Tarjan：块按出栈顺序排进 order，天然是 sink 先的拓扑序 */
  private *tarjan(csr: PolicyCsr): Task<void> {
    const n = csr.n
    const { rowStart, col } = csr
    const { comp, order, blockStart, tIdx, tLow, tStk, tOnStk, dfsV, dfsE } = this
    tIdx.fill(-1, 0, n)
    tOnStk.fill(0, 0, n)
    let counter = 0
    let stkLen = 0
    let ow = 0
    let blocks = 0
    let steps = 0
    blockStart[0] = 0
    for (let root = 0; root < n; root++) {
      if (tIdx[root] !== -1) continue
      let depth = 0
      tIdx[root] = tLow[root] = counter++
      tStk[stkLen++] = root
      tOnStk[root] = 1
      dfsV[depth] = root
      dfsE[depth] = rowStart[root]
      depth++
      while (depth > 0) {
        if (++steps >= TARJAN_CHUNK) { steps = 0; yield progress('tarjan', ow, n) }
        const v = dfsV[depth - 1]
        const e = dfsE[depth - 1]
        if (e < rowStart[v + 1]) {
          dfsE[depth - 1] = e + 1
          const w = col[e]
          if (tIdx[w] === -1) {
            tIdx[w] = tLow[w] = counter++
            tStk[stkLen++] = w
            tOnStk[w] = 1
            dfsV[depth] = w
            dfsE[depth] = rowStart[w]
            depth++
          } else if (tOnStk[w] !== 0 && tIdx[w] < tLow[v]) tLow[v] = tIdx[w]
        } else {
          depth--
          if (depth > 0) {
            const parent = dfsV[depth - 1]
            if (tLow[v] < tLow[parent]) tLow[parent] = tLow[v]
          }
          if (tLow[v] === tIdx[v]) {
            for (;;) {
              const w = tStk[--stkLen]
              tOnStk[w] = 0
              comp[w] = blocks
              order[ow++] = w
              if (w === v) break
            }
            blocks++
            blockStart[blocks] = ow
          }
        }
      }
    }
    this.blockCount = blocks
  }

  /** 每块的最大逃逸概率与块内原始边数，顺带定出块工作区容量 */
  private *measureBlocks(csr: PolicyCsr): Task<void> {
    const n = csr.n
    const { rowStart, col, prob } = csr
    const { comp, blockStart, blkEscape } = this
    const blocks = this.blockCount
    blkEscape.fill(0, 0, blocks)
    // 复用 pos 当作块内边数计数器
    const edgeCnt = this.pos
    edgeCnt.fill(0, 0, blocks)
    for (let i = 0; i < n; i++) {
      if (i > 0 && (i % SCAN_CHUNK) === 0) yield progress('blocks', i, n)
      const ci = comp[i]
      let inside = 0
      let cnt = 0
      for (let e = rowStart[i]; e < rowStart[i + 1]; e++) {
        if (comp[col[e]] === ci) { inside += prob[e]; cnt++ }
      }
      edgeCnt[ci] += cnt
      const esc = 1 - inside
      if (esc > blkEscape[ci]) blkEscape[ci] = esc
    }
    let maxN = 1
    let maxNnz = 1
    for (let b = 0; b < blocks; b++) {
      const size = blockStart[b + 1] - blockStart[b]
      if (size > maxN) maxN = size
      if (size > 1) {
        const need = edgeCnt[b] + size
        if (need > maxNnz) maxNnz = need
      }
    }
    this.maxBlockN = maxN
    this.maxBlockNnz = maxNnz
    this.pos.fill(-1, 0, n)
  }

  private *buildTransposeTask(csr: PolicyCsr): Task<void> {
    const n = csr.n
    const { rowStart, col, prob } = csr
    const nnz = rowStart[n]
    if (n + 1 > this.trStart.length) this.trStart = new Int32Array(n + 1)
    if (nnz > this.trCap) {
      this.trCap = nnz
      this.trCol = new Int32Array(nnz)
      this.trProb = new Float64Array(nnz)
    }
    const { trStart, trCol, trProb } = this
    trStart.fill(0, 0, n + 1)
    for (let e = 0; e < nnz; e++) trStart[col[e] + 1]++
    for (let i = 0; i < n; i++) trStart[i + 1] += trStart[i]
    // 用 order 当写指针游标（Tarjan 结果此后不再需要 order 的原值之外的东西，故另开 dfsE 复用）
    const cursor = this.dfsE
    for (let i = 0; i <= n - 1; i++) cursor[i] = trStart[i]
    for (let i = 0; i < n; i++) {
      if (i > 0 && (i % SCAN_CHUNK) === 0) yield progress('transpose', i, n)
      for (let e = rowStart[i]; e < rowStart[i + 1]; e++) {
        const w = cursor[col[e]]++
        trCol[w] = i
        trProb[w] = prob[e]
      }
    }
  }

  // ═══════════ 逐块求解 ═══════════

  private *runBlocksTask(
    rowStart: Int32Array,
    col: Int32Array,
    prob: Float64Array,
    rhsBase: Float64Array,
    value: Float64Array,
    reverse: boolean,
  ): Task<EvalStats> {
    const { order, blockStart, pos, blkEscape } = this
    const blocks = this.blockCount
    let iterSum = 0
    let iterMax = 0
    let fallbacks = 0
    let work = 0
    for (let k = 0; k < blocks; k++) {
      if (work >= BLOCK_CHUNK) { work = 0; yield progress('evaluate', k, blocks) }
      const b = reverse ? blocks - 1 - k : k
      const bs = blockStart[b]
      const be = blockStart[b + 1]
      const size = be - bs
      work += size
      const closed = blkEscape[b] < CLOSED_EPS
      if (size === 1) {
        const sid = order[bs]
        let self = 0
        let rhs = rhsBase[sid]
        let inf = false
        for (let e = rowStart[sid]; e < rowStart[sid + 1]; e++) {
          const tgt = col[e]
          const p = prob[e]
          if (tgt === sid) { self += p; continue }
          const vt = value[tgt]
          if (vt === Infinity) { if (p > 0) inf = true } else rhs += p * vt
        }
        if (inf) value[sid] = Infinity
        else if (closed) value[sid] = reverse ? (rhs === 0 ? 0 : Infinity) : Infinity
        else value[sid] = rhs / (1 - self)
        continue
      }
      for (let i = bs; i < be; i++) pos[order[i]] = i - bs
      const nnz = this.extractBlock(rowStart, col, prob, rhsBase, value, bs, size)
      if (this.extInf) {
        for (let i = bs; i < be; i++) value[order[i]] = Infinity
      } else if (closed) {
        let v = Infinity
        if (reverse) {
          // 转置系统解的是到访次数：闭块右端全 0 即不可达，到访次数 0
          let allZero = true
          for (let i = 0; i < size; i++) if (this.bRhs[i] !== 0) { allZero = false; break }
          if (allZero) v = 0
        }
        for (let i = bs; i < be; i++) value[order[i]] = v
      } else {
        const iters = this.bicgstab(size, nnz)
        if (iters >= 0) {
          iterSum += iters
          if (iters > iterMax) iterMax = iters
          for (let i = 0; i < size; i++) value[order[bs + i]] = this.vx[i]
        } else {
          fallbacks++
          const x = this.sparseLu(size)
          for (let i = 0; i < size; i++) value[order[bs + i]] = x[i]
        }
      }
      for (let i = bs; i < be; i++) pos[order[i]] = -1
    }
    return {
      blocks,
      maxBlock: this.maxBlockN,
      bicgstabIters: iterSum,
      maxBicgstabIters: iterMax,
      fallbacks,
      ms: 0,
    }
  }

  /**
   * 抽出一个多点块：块外后继的已知值并入右端，自环预折叠，得到 A = I − C（列号升序、对角显式）。
   * 返回非零元个数。
   */
  private extractBlock(
    rowStart: Int32Array,
    col: Int32Array,
    prob: Float64Array,
    rhsBase: Float64Array,
    value: Float64Array,
    bs: number,
    size: number,
  ): number {
    const { order, pos, bPtr, bCol, bVal, bRhs, acc, accMark, touched } = this
    let w = 0
    let blockInf = false
    for (let li = 0; li < size; li++) {
      const sid = order[bs + li]
      let self = 0
      let rhs = rhsBase[sid]
      let cnt = 0
      for (let e = rowStart[sid]; e < rowStart[sid + 1]; e++) {
        const tgt = col[e]
        const p = prob[e]
        if (tgt === sid) { self += p; continue }
        const lj = pos[tgt]
        if (lj >= 0) {
          if (accMark[lj] === 0) { accMark[lj] = 1; acc[lj] = 0; touched[cnt++] = lj }
          acc[lj] += p
        } else {
          const vt = value[tgt]
          if (vt === Infinity) { if (p > 0) blockInf = true } else rhs += p * vt
        }
      }
      for (let a = 1; a < cnt; a++) {
        const key = touched[a]
        let q = a - 1
        while (q >= 0 && touched[q] > key) { touched[q + 1] = touched[q]; q-- }
        touched[q + 1] = key
      }
      const f = 1 / (1 - self)
      bPtr[li] = w
      bRhs[li] = rhs * f
      let placed = false
      for (let a = 0; a < cnt; a++) {
        const lj = touched[a]
        if (!placed && lj > li) { bCol[w] = li; bVal[w] = 1; w++; placed = true }
        bCol[w] = lj
        bVal[w] = -acc[lj] * f
        w++
        accMark[lj] = 0
      }
      if (!placed) { bCol[w] = li; bVal[w] = 1; w++ }
    }
    bPtr[size] = w
    this.extInf = blockInf
    return w
  }

  // ═══════════ ILU(0) 预条件 BiCGSTAB ═══════════

  /** 按 A 的非零结构做不完全 LU；A 是 M-矩阵，分解正常存在 */
  private ilu0(n: number, nnz: number): boolean {
    const { bPtr, bCol, bVal, bLu, bDiag, bScat } = this
    for (let t = 0; t < nnz; t++) bLu[t] = bVal[t]
    for (let i = 0; i < n; i++) {
      for (let t = bPtr[i]; t < bPtr[i + 1]; t++) bScat[bCol[t]] = t
      for (let t = bPtr[i]; t < bPtr[i + 1]; t++) {
        const k = bCol[t]
        if (k >= i) break
        const dk = bDiag[k]
        const mult = bLu[t] / bLu[dk]
        bLu[t] = mult
        if (mult === 0) continue
        for (let s = dk + 1; s < bPtr[k + 1]; s++) {
          const p = bScat[bCol[s]]
          if (p >= 0) bLu[p] -= mult * bLu[s]
        }
      }
      const dp = bScat[i]
      for (let t = bPtr[i]; t < bPtr[i + 1]; t++) bScat[bCol[t]] = -1
      if (dp < 0 || !Number.isFinite(bLu[dp]) || bLu[dp] === 0) return false
      bDiag[i] = dp
    }
    return true
  }

  /** 解 M z = v（L 单位下三角、U 上三角都压在 bLu 里） */
  private iluApply(n: number, v: Float64Array, z: Float64Array): void {
    const { bPtr, bCol, bLu, bDiag } = this
    for (let i = 0; i < n; i++) {
      let s = v[i]
      for (let t = bPtr[i]; t < bDiag[i]; t++) s -= bLu[t] * z[bCol[t]]
      z[i] = s
    }
    for (let i = n - 1; i >= 0; i--) {
      let s = z[i]
      for (let t = bDiag[i] + 1; t < bPtr[i + 1]; t++) s -= bLu[t] * z[bCol[t]]
      z[i] = s / bLu[bDiag[i]]
    }
  }

  private matvec(n: number, x: Float64Array, y: Float64Array): void {
    const { bPtr, bCol, bVal } = this
    for (let i = 0; i < n; i++) {
      let s = 0
      for (let t = bPtr[i]; t < bPtr[i + 1]; t++) s += bVal[t] * x[bCol[t]]
      y[i] = s
    }
  }

  /** 解结果留在 vx；返回迭代数，-1 表示需要退回稀疏 LU */
  private bicgstab(n: number, nnz: number): number {
    const { bRhs, vx, vr, vrh, vp, vv, vs, vt, vph, vsh, vtmp } = this
    vx.fill(0, 0, n)
    for (let i = 0; i < n; i++) { vr[i] = bRhs[i]; vrh[i] = bRhs[i] }
    if (this.relres(n) < REL_TOL) return 0
    if (!this.ilu0(n, nnz)) return -1
    let rho = 1
    let rhoOld = 1
    let alpha = 1
    let omega = 1
    for (let it = 0; it < MAX_ITERS; it++) {
      rho = 0
      for (let i = 0; i < n; i++) rho += vrh[i] * vr[i]
      if (!Number.isFinite(rho) || rho === 0) return -1
      if (it === 0) { for (let i = 0; i < n; i++) vp[i] = vr[i] }
      else {
        const beta = (rho / rhoOld) * (alpha / omega)
        if (!Number.isFinite(beta)) return -1
        for (let i = 0; i < n; i++) vp[i] = vr[i] + beta * (vp[i] - omega * vv[i])
      }
      this.iluApply(n, vp, vph)
      this.matvec(n, vph, vv)
      let den = 0
      for (let i = 0; i < n; i++) den += vrh[i] * vv[i]
      if (den === 0 || !Number.isFinite(den)) return -1
      alpha = rho / den
      for (let i = 0; i < n; i++) vs[i] = vr[i] - alpha * vv[i]
      this.iluApply(n, vs, vsh)
      this.matvec(n, vsh, vt)
      let ts = 0
      let tt = 0
      for (let i = 0; i < n; i++) { ts += vt[i] * vs[i]; tt += vt[i] * vt[i] }
      omega = tt === 0 ? 0 : ts / tt
      for (let i = 0; i < n; i++) vx[i] += alpha * vph[i] + omega * vsh[i]
      for (let i = 0; i < n; i++) vr[i] = vs[i] - omega * vt[i]
      rhoOld = rho
      if (!Number.isFinite(vx[0])) return -1
      if (this.relres(n) < REL_TOL) {
        // 递推残差会漂移，用真残差复核
        this.matvec(n, vx, vtmp)
        for (let i = 0; i < n; i++) vr[i] = bRhs[i] - vtmp[i]
        if (this.relres(n) < REL_TOL) return it + 1
      }
      if (omega === 0) return -1
    }
    return -1
  }

  /** 相对残差：max|r| / max(1, max|x|) */
  private relres(n: number): number {
    const { vr, vx } = this
    let mr = 0
    let mx = 1
    for (let i = 0; i < n; i++) {
      const a = Math.abs(vr[i])
      if (a > mr) mr = a
      const c = Math.abs(vx[i])
      if (c > mx) mx = c
    }
    return mr / mx
  }

  // ═══════════ 兜底：最小度稀疏 LU（x = b + C x 形式，GTH 式无主元消元） ═══════════

  private sparseLu(n: number): Float64Array {
    const { bPtr, bCol, bVal, bRhs } = this
    const ridx: number[][] = new Array(n)
    const rval: number[][] = new Array(n)
    const b = new Float64Array(n)
    for (let i = 0; i < n; i++) {
      const ji: number[] = []
      const jv: number[] = []
      for (let t = bPtr[i]; t < bPtr[i + 1]; t++) {
        const j = bCol[t]
        if (j === i) continue
        ji.push(j)
        jv.push(-bVal[t])
      }
      ridx[i] = ji
      rval[i] = jv
      b[i] = bRhs[i]
    }
    const refs: (Set<number> | null)[] = new Array(n)
    for (let i = 0; i < n; i++) for (const j of ridx[i]) { let s = refs[j]; if (!s) { s = new Set(); refs[j] = s } s.add(i) }
    const alive = new Uint8Array(n).fill(1)
    const degOf = new Int32Array(n).fill(-1)
    const buckets = new Map<number, Set<number>>()
    let minDeg = 0
    const setDeg = (i: number, d: number): void => {
      const old = degOf[i]
      if (old === d) return
      if (old >= 0) buckets.get(old)!.delete(i)
      degOf[i] = d
      let bk = buckets.get(d)
      if (!bk) { bk = new Set(); buckets.set(d, bk) }
      bk.add(i)
      if (d < minDeg) minDeg = d
    }
    for (let i = 0; i < n; i++) setDeg(i, ridx[i].length)
    const w = new Float64Array(n)
    const mark = new Uint8Array(n)
    const list: number[] = []
    const order: number[] = []
    for (let step = 0; step < n; step++) {
      let k = -1
      while (k < 0) { const bk = buckets.get(minDeg); if (bk && bk.size) k = bk.values().next().value as number; else minDeg++ }
      buckets.get(minDeg)!.delete(k)
      degOf[k] = -1
      alive[k] = 0
      const ki = ridx[k]
      const kv = rval[k]
      let selfC = 0
      let wp = 0
      for (let t = 0; t < ki.length; t++) { if (ki[t] === k) selfC += kv[t]; else { ki[wp] = ki[t]; kv[wp] = kv[t]; wp++ } }
      ki.length = wp
      kv.length = wp
      if (1 - selfC < CLOSED_EPS) { b[k] = Infinity; ki.length = 0; kv.length = 0 }
      else { const f = 1 / (1 - selfC); b[k] *= f; for (let t = 0; t < ki.length; t++) kv[t] *= f }
      order.push(k)
      const rs = refs[k]
      refs[k] = null
      if (rs) {
        for (const rr of rs) {
          if (!alive[rr] || rr === k) continue
          const ri = ridx[rr]
          const rv = rval[rr]
          let a = 0
          for (let t = 0; t < ri.length; t++) {
            const j = ri[t]
            if (j === k) { a += rv[t]; continue }
            if (!mark[j]) { mark[j] = 1; w[j] = 0; list.push(j) }
            w[j] += rv[t]
          }
          if (a !== 0) {
            b[rr] += a * b[k]
            for (let t = 0; t < ki.length; t++) {
              const j = ki[t]
              if (!mark[j]) { mark[j] = 1; w[j] = 0; list.push(j); let s = refs[j]; if (!s) { s = new Set(); refs[j] = s } s.add(rr) }
              w[j] += a * kv[t]
            }
          }
          ri.length = 0
          rv.length = 0
          for (let t = 0; t < list.length; t++) { const j = list[t]; mark[j] = 0; const v = w[j]; if (v !== 0) { ri.push(j); rv.push(v) } }
          list.length = 0
          setDeg(rr, ri.length)
        }
      }
    }
    const xs = new Float64Array(n)
    for (let oi = order.length - 1; oi >= 0; oi--) {
      const k = order[oi]
      let v = b[k]
      const ki = ridx[k]
      const kv = rval[k]
      for (let t = 0; t < ki.length; t++) { const c = kv[t]; if (c !== 0) v += c * xs[ki[t]] }
      xs[k] = v
    }
    return xs
  }
}
