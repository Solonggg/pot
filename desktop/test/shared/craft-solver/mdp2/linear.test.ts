/**
 * 固定策略评估器：与稠密高斯消元对拍、重试链精度、不可达目标 ∞、转置解与模拟访问频次一致。
 * author: wangjie
 */
import { describe, expect, it } from 'vitest'
import { PolicyEvaluator } from '@shared/craft-solver/mdp2/linear'
import type { PolicyCsr } from '@shared/craft-solver/mdp2/linear'

/** 固定种子 xorshift32，保证测试可重复 */
const makeRng = (seed: number): (() => number) => {
  let s = seed >>> 0
  return () => {
    s ^= s << 13; s >>>= 0
    s ^= s >>> 17
    s ^= s << 5; s >>>= 0
    return s / 4294967296
  }
}

interface RowSpec { to: number[]; p: number[] }

const toCsr = (rows: RowSpec[]): PolicyCsr => {
  const n = rows.length
  const rowStart = new Int32Array(n + 1)
  for (let i = 0; i < n; i++) rowStart[i + 1] = rowStart[i] + rows[i].to.length
  const col = new Int32Array(rowStart[n])
  const prob = new Float64Array(rowStart[n])
  let w = 0
  for (let i = 0; i < n; i++) for (let t = 0; t < rows[i].to.length; t++) { col[w] = rows[i].to[t]; prob[w] = rows[i].p[t]; w++ }
  return { n, rowStart, col, prob }
}

/** 稠密高斯消元解 (I − P) V = c（列主元） */
const denseSolve = (csr: PolicyCsr, c: Float64Array): Float64Array => {
  const n = csr.n
  const a = new Float64Array(n * (n + 1))
  for (let i = 0; i < n; i++) {
    a[i * (n + 1) + i] = 1
    for (let e = csr.rowStart[i]; e < csr.rowStart[i + 1]; e++) a[i * (n + 1) + csr.col[e]] -= csr.prob[e]
    a[i * (n + 1) + n] = c[i]
  }
  for (let k = 0; k < n; k++) {
    let piv = k
    for (let i = k + 1; i < n; i++) if (Math.abs(a[i * (n + 1) + k]) > Math.abs(a[piv * (n + 1) + k])) piv = i
    if (piv !== k) for (let j = k; j <= n; j++) { const tmp = a[k * (n + 1) + j]; a[k * (n + 1) + j] = a[piv * (n + 1) + j]; a[piv * (n + 1) + j] = tmp }
    const d = a[k * (n + 1) + k]
    for (let i = k + 1; i < n; i++) {
      const f = a[i * (n + 1) + k] / d
      if (f === 0) continue
      for (let j = k; j <= n; j++) a[i * (n + 1) + j] -= f * a[k * (n + 1) + j]
    }
  }
  const x = new Float64Array(n)
  for (let i = n - 1; i >= 0; i--) {
    let s = a[i * (n + 1) + n]
    for (let j = i + 1; j < n; j++) s -= a[i * (n + 1) + j] * x[j]
    x[i] = s / a[i * (n + 1) + i]
  }
  return x
}

const relErr = (x: Float64Array, ref: Float64Array): number => {
  let m = 0
  for (let i = 0; i < x.length; i++) {
    const e = Math.abs(x[i] - ref[i]) / Math.max(1, Math.abs(ref[i]))
    if (e > m) m = e
  }
  return m
}

/**
 * 随机子随机链：状态 0..n-2 分成若干层，层内互相跳（造 SCC）、可自环，
 * 每行留一部分概率跳到更高层或最后的 goal（n-1，无出边），保证可达目标。
 */
const randomChain = (n: number, seed: number): { csr: PolicyCsr; cost: Float64Array } => {
  const rnd = makeRng(seed)
  const goal = n - 1
  const layers = 4
  const per = Math.floor((n - 1) / layers)
  const layerOf = (i: number): number => Math.min(layers - 1, Math.floor(i / per))
  const rows: RowSpec[] = []
  for (let i = 0; i < n - 1; i++) {
    const li = layerOf(i)
    const to: number[] = []
    const raw: number[] = []
    const inLayerLo = li * per
    const inLayerHi = Math.min(n - 1, (li + 1) * per)
    const deg = 2 + Math.floor(rnd() * 4)
    for (let d = 0; d < deg; d++) {
      const j = inLayerLo + Math.floor(rnd() * (inLayerHi - inLayerLo))
      to.push(j); raw.push(rnd() + 0.05)
    }
    to.push(i); raw.push(rnd() * 2 + 0.2) // 自环
    const up = li + 1 < layers ? Math.min(n - 2, (li + 1) * per + Math.floor(rnd() * per)) : goal
    to.push(up); raw.push(rnd() * 0.3 + 0.05)
    to.push(goal); raw.push(rnd() * 0.1 + 0.02)
    const sum = raw.reduce((s, v) => s + v, 0)
    rows.push({ to, p: raw.map((v) => v / sum) })
  }
  rows.push({ to: [], p: [] })
  const cost = new Float64Array(n)
  for (let i = 0; i < n - 1; i++) cost[i] = rnd() * 10 + 0.1
  return { csr: toCsr(rows), cost }
}

describe('mdp2/linear：固定策略评估器', () => {
  it('随机子随机矩阵对拍稠密高斯消元（n=50/137/300，含自环与多 SCC）', () => {
    const ev = new PolicyEvaluator()
    for (const [n, seed] of [[50, 12345], [137, 777], [300, 20260922]] as [number, number][]) {
      const { csr, cost } = randomChain(n, seed)
      const { value, stats } = ev.solve(csr, cost)
      const ref = denseSolve(csr, cost)
      expect(stats.blocks).toBeGreaterThan(1)
      expect(stats.maxBlock).toBeGreaterThan(1)
      expect(stats.fallbacks).toBe(0)
      expect(relErr(value, ref)).toBeLessThanOrEqual(1e-10)
    }
  })

  it('r≈0.999 重试链（几何自环 + 回退环）收敛且精度达标', () => {
    // 0..L-1 为推进链：每步 0.999 自环（r≈0.999）、0.0009 前进、0.0001 退回起点；L 为 goal
    const L = 20
    const rows: RowSpec[] = []
    for (let i = 0; i < L; i++) rows.push({ to: [i + 1, i, 0], p: [0.0009, 0.999, 0.0001] })
    rows.push({ to: [], p: [] })
    const csr = toCsr(rows)
    const cost = new Float64Array(L + 1)
    for (let i = 0; i < L; i++) cost[i] = 1
    const { value, stats } = new PolicyEvaluator().solve(csr, cost)
    const ref = denseSolve(csr, cost)
    expect(stats.fallbacks).toBe(0)
    expect(stats.maxBlock).toBe(L)
    expect(stats.maxBicgstabIters).toBeLessThanOrEqual(200)
    expect(value[0]).toBeGreaterThan(1e4)
    expect(Number.isFinite(value[0])).toBe(true)
    expect(relErr(value, ref)).toBeLessThanOrEqual(1e-10)
    // 真残差口径：解自身满足 (I − P) V = c
    let maxRes = 0
    let maxV = 1
    for (let i = 0; i < csr.n; i++) {
      let s = value[i] - cost[i]
      for (let e = csr.rowStart[i]; e < csr.rowStart[i + 1]; e++) s -= csr.prob[e] * value[csr.col[e]]
      if (Math.abs(s) > maxRes) maxRes = Math.abs(s)
      if (value[i] > maxV) maxV = value[i]
    }
    expect(maxRes / maxV).toBeLessThanOrEqual(1e-12)
  })

  it('不可达目标块得到 ∞，并沿依赖传播', () => {
    // 0 → 1；1、2 互相闭环（永不到 goal 3）；4 → 0，应一并 ∞
    const rows: RowSpec[] = [
      { to: [1], p: [1] },
      { to: [2], p: [1] },
      { to: [1], p: [1] },
      { to: [], p: [] },
      { to: [0], p: [1] },
    ]
    const csr = toCsr(rows)
    const cost = Float64Array.from([1, 1, 1, 0, 1])
    const { value, stats } = new PolicyEvaluator().solve(csr, cost)
    expect(value[1]).toBe(Infinity)
    expect(value[2]).toBe(Infinity)
    expect(value[0]).toBe(Infinity)
    expect(value[4]).toBe(Infinity)
    expect(value[3]).toBe(0)
    expect(stats.blocks).toBe(4)

    // 单点自环 p=1 同样是 ∞
    const solo = toCsr([{ to: [0], p: [1] }, { to: [], p: [] }])
    const v2 = new PolicyEvaluator().solve(solo, Float64Array.from([2, 0])).value
    expect(v2[0]).toBe(Infinity)
  })

  it('成本全为 0 的闭环也是 ∞（免费转圈不算解）', () => {
    // 0↔1 互相跳、永远到不了 goal(2)，三个状态成本都是 0
    const ring = toCsr([
      { to: [1], p: [1] },
      { to: [0], p: [1] },
      { to: [], p: [] },
    ])
    const v = new PolicyEvaluator().solve(ring, new Float64Array(3)).value
    expect(v[0]).toBe(Infinity)
    expect(v[1]).toBe(Infinity)
    expect(v[2]).toBe(0)

    // 单点零成本自环同理
    const solo = toCsr([{ to: [0], p: [1] }, { to: [], p: [] }])
    const v2 = new PolicyEvaluator().solve(solo, new Float64Array(2)).value
    expect(v2[0]).toBe(Infinity)
  })

  it('兜底稀疏 LU 与稠密解一致（直接喂折叠后的块）', () => {
    // 取随机链，把最后的 goal 之外的状态当成一个块，手工折叠自环后交给兜底求解
    const { csr, cost } = randomChain(120, 4242)
    const n = csr.n - 1
    const ptr: number[] = []
    const colb: number[] = []
    const val: number[] = []
    const rhs = new Float64Array(n)
    for (let i = 0; i < n; i++) {
      const acc = new Float64Array(n)
      let self = 0
      for (let e = csr.rowStart[i]; e < csr.rowStart[i + 1]; e++) {
        const j = csr.col[e]
        if (j === i) self += csr.prob[e]
        else if (j < n) acc[j] += csr.prob[e]
      }
      const f = 1 / (1 - self)
      rhs[i] = cost[i] * f
      ptr.push(colb.length)
      let placed = false
      for (let j = 0; j < n; j++) {
        if (j === i) { colb.push(i); val.push(1); placed = true; continue }
        if (acc[j] !== 0) { colb.push(j); val.push(-acc[j] * f) }
      }
      expect(placed).toBe(true)
    }
    ptr.push(colb.length)

    const ev = new PolicyEvaluator()
    ev.solve(csr, cost) // 先跑一次把块工作区撑到足够大
    const inner = ev as unknown as {
      ensureBlockCapacity(bn: number, bnnz: number): void
      bPtr: Int32Array; bCol: Int32Array; bVal: Float64Array; bRhs: Float64Array
      sparseLu(n: number): Float64Array
    }
    inner.ensureBlockCapacity(n, colb.length)
    inner.bPtr.set(ptr)
    inner.bCol.set(colb)
    inner.bVal.set(val)
    inner.bRhs.set(rhs)
    const x = inner.sparseLu(n)
    const ref = denseSolve(csr, cost).subarray(0, n)
    expect(relErr(x, ref as Float64Array)).toBeLessThanOrEqual(1e-10)
  })

  it('转置解与沿策略模拟 1e5 步的访问频次在 3% 内一致', () => {
    // 小链：0 起点，1/2 互相跳（SCC），3 goal
    const rows: RowSpec[] = [
      { to: [1, 2], p: [0.6, 0.4] },
      { to: [2, 1, 3], p: [0.45, 0.25, 0.3] },
      { to: [1, 2, 3], p: [0.35, 0.3, 0.35] },
      { to: [], p: [] },
    ]
    const csr = toCsr(rows)
    const { value } = new PolicyEvaluator().solveTransposed(csr, 0)

    const rnd = makeRng(987654321)
    const visits = new Float64Array(4)
    let episodes = 0
    let cur = 0
    for (let step = 0; step < 100_000; step++) {
      visits[cur]++
      if (csr.rowStart[cur] === csr.rowStart[cur + 1]) { episodes++; cur = 0; continue }
      let u = rnd()
      let nx = csr.col[csr.rowStart[cur + 1] - 1]
      for (let e = csr.rowStart[cur]; e < csr.rowStart[cur + 1]; e++) { u -= csr.prob[e]; if (u <= 0) { nx = csr.col[e]; break } }
      cur = nx
    }
    for (let i = 0; i < 4; i++) {
      const sim = visits[i] / episodes
      expect(Math.abs(sim - value[i]) / value[i]).toBeLessThan(0.03)
    }
    // 恒等式：goal 期望访问次数 = 1
    expect(value[3]).toBeCloseTo(1, 12)
  })
})
