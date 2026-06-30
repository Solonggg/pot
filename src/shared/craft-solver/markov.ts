/**
 * 吸收马尔可夫链：把一条做装步骤链解成「每步期望执行次数」，统一处理失败重试与误删退化。
 * design §6.4 —— 升级 search 的 happy-path `Σ1/p`：
 *  - 状态 = 链上「已完成到第几步」(瞬态 0..k-1)，吸收态 = 全部完成(k)。
 *  - 每步成功(p)前进一步；失败(1-p)按 degradeProb 拆成「退化回更早步 degradeTo」与「原地重试」。
 *  - 无退化链每步期望访问次数恰为 1/p，与旧口径完全一致（向后兼容）。
 *  - 随机删除(湮灭/混沌)可能删中已成型词 → 用退化边表达，期望随之升高，不再系统性偏乐观。
 * author: wangjie
 */

export interface MarkovStep {
  /** 该步成功(前进一步)的概率 p_i ∈ (0,1] */
  successProb: number
  /** 失败时退化到的步索引(必须 < 当前步)；缺省表示失败=原地重试，无退化 */
  degradeTo?: number
  /** 失败中「退化」所占比例 ∈ [0,1]；其余失败为原地重试。缺省 0 */
  degradeProb?: number
}

/** 高斯消元解 A x = b（A 为 n×n，就地修改副本）。仅用于小矩阵(k≤目标数量级)。 */
function solveLinear(A: number[][], b: number[]): number[] {
  const n = b.length
  const m = A.map((row, i) => [...row, b[i]])
  for (let col = 0; col < n; col++) {
    let pivot = col
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r
    ;[m[col], m[pivot]] = [m[pivot], m[col]]
    const d = m[col][col]
    if (Math.abs(d) < 1e-12) continue // 奇异行：保持 0，避免除零（不可达步不应进入有效链）
    for (let c = col; c <= n; c++) m[col][c] /= d
    for (let r = 0; r < n; r++) {
      if (r === col) continue
      const f = m[r][col]
      if (f === 0) continue
      for (let c = col; c <= n; c++) m[r][c] -= f * m[col][c]
    }
  }
  return m.map((row) => row[n])
}

/**
 * 返回每步的期望执行次数 v[i]（从起点出发、到达吸收态前执行动作 i 的期望次数）。
 * 货币期望用量 = Σ v[i] × (步 i 每次执行消耗的通货)。
 */
export function expectedVisits(steps: MarkovStep[]): number[] {
  const k = steps.length
  if (k === 0) return []

  // 瞬态转移子矩阵 Q：Q[i][j] = 从瞬态 i 一步到瞬态 j 的概率（不含到吸收态的转移）。
  const Q: number[][] = Array.from({ length: k }, () => new Array(k).fill(0))
  for (let i = 0; i < k; i++) {
    const p = Math.max(0, Math.min(1, steps[i].successProb))
    const fail = 1 - p
    // 成功：前进到 i+1（若 i+1 < k 为瞬态；i+1 === k 即吸收态，不入 Q）
    if (i + 1 < k) Q[i][i + 1] += p
    // 失败：退化回 degradeTo 与原地重试按 degradeProb 拆分
    const degradeTo = steps[i].degradeTo
    const degradeProb = degradeTo != null && degradeTo < i ? Math.max(0, Math.min(1, steps[i].degradeProb ?? 0)) : 0
    if (degradeProb > 0 && degradeTo != null) Q[i][degradeTo] += fail * degradeProb
    Q[i][i] += fail * (1 - degradeProb)
  }

  // 期望访问次数行向量 v = e0^T (I−Q)^{-1}  ⟺  (I−Q)^T v = e0
  const At: number[][] = Array.from({ length: k }, (_, r) => Array.from({ length: k }, (_, c) => (r === c ? 1 : 0) - Q[c][r]))
  const e0 = new Array(k).fill(0)
  e0[0] = 1
  return solveLinear(At, e0)
}
