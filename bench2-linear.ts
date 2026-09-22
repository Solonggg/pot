/**
 * mdp2/linear 基准：用旧 solveMdp 在 6T1 上的最终 policy 物化全图策略转移 CSR，
 * 跑一次完整评估（V = c + P V）与一次转置解，记录耗时、块规模、迭代数、回退次数、
 * 与旧 value 的最大相对差，以及 heapUsed+arrayBuffers 增量。
 * 运行：node --expose-gc bench-out/bench2-linear.cjs
 * author: wangjie
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import initSqlJs from 'sql.js'
import { loadGameData } from './desktop/src/shared/gamedb/load'
import { solveMdp } from './desktop/src/shared/craft-solver/mdp/solve'
import { mdpCostItems } from './desktop/src/shared/craft-solver/mdp/cost'
import { PolicyEvaluator } from './desktop/src/shared/craft-solver/mdp2/linear'
import type { PolicyCsr } from './desktop/src/shared/craft-solver/mdp2/linear'
import type { CraftItemState, CraftRoutePools, SolEssence, SolMod, TargetAffixSpec } from './desktop/src/shared/craft-solver'

const ROOT = __dirname.endsWith('bench-out') ? resolve(__dirname, '..') : __dirname
const MB = (n: number): string => (n / 1024 / 1024).toFixed(2)
const gc = (): void => { if (global.gc) { global.gc(); global.gc() } }
const live = (): number => { const m = process.memoryUsage(); return m.heapUsed + m.arrayBuffers }

const REAL_PRICES: Record<string, number> = {
  'Orb of Transmutation': 0.01, 'Orb of Augmentation': 0.05, 'Regal Orb': 0.3, 'Orb of Alchemy': 0.2,
  'Exalted Orb': 1, 'Greater Exalted Orb': 15, 'Perfect Exalted Orb': 300,
  'Chaos Orb': 0.5, 'Greater Chaos Orb': 8, 'Perfect Chaos Orb': 120,
  'Orb of Annulment': 3, 'Fracturing Orb': 25, "Hinekora's Lock": 1500,
  "Serle's Triumph": 40, "Astrid's Creativity": 40,
  'Omen of Sinistral Exaltation': 20, 'Omen of Dextral Exaltation': 20, 'Omen of Greater Exaltation': 120,
  'Omen of Homogenising Exaltation': 200, 'Omen of Sinistral Erasure': 10, 'Omen of Dextral Erasure': 10,
  'Omen of Whittling': 60, 'Omen of Sinistral Annulment': 15, 'Omen of Dextral Annulment': 15,
  'Omen of Greater Annulment': 80, 'Omen of Sinistral Coronation': 12, 'Omen of Dextral Coronation': 12,
  'Omen of Homogenising Coronation': 150, 'Omen of Sinistral Alchemy': 8, 'Omen of Dextral Alchemy': 8,
  'Omen of Sinistral Necromancy': 30, 'Omen of Dextral Necromancy': 30, 'Omen of Abyssal Echoes': 90,
  'Omen of Sinistral Crystallisation': 25, 'Omen of Dextral Crystallisation': 25,
  'Omen of the Sovereign': 200, 'Omen of the Liege': 500, 'Omen of the Blackblooded': 300,
}
const realPriceFor = (name: string): number => {
  if (name in REAL_PRICES) return REAL_PRICES[name]
  if (name.includes('Essence')) return 2
  if (/(Jawbone|Rib|Collarbone|Cranium|Vertebrae|Finger)/.test(name)) return 0.5
  return 1
}
type Row = [string, string, number, number, number, string, string | null]

async function main(): Promise<void> {
  const wasmBinary = readFileSync(resolve(ROOT, 'desktop/resources/sql-wasm.wasm'))
  const SQL = await initSqlJs({ wasmBinary })
  const db = new SQL.Database(readFileSync(resolve(ROOT, 'shared/data/game.db')))
  const data = loadGameData(db)
  db.close()
  const cls = data.craft.classes.find((c) => c.code === 'Warstaff')!
  const modRow = (m: typeof cls.prefix[number]): Row => [m.family, m.name, m.tier, m.ilvl, m.weight, m.textEn, m.statId]
  const wsPrefix = cls.prefix.map(modRow)
  const wsSuffix = cls.suffix.map(modRow)
  const toMods = (rows: Row[], gen: 'prefix' | 'suffix'): SolMod[] =>
    rows.map((r) => ({ statId: r[6] ?? r[0], family: r[0], gen, tier: r[2], ilvl: r[3], weight: r[4] }))
  const pools: CraftRoutePools = {
    normal: [...toMods(wsPrefix, 'prefix'), ...toMods(wsSuffix, 'suffix')],
    desecrated: [...toMods(cls.desecrated.prefix.map(modRow), 'prefix'), ...toMods(cls.desecrated.suffix.map(modRow), 'suffix')],
    essence: cls.essence.map((e): SolEssence => ({ statId: e.statId, family: null, gen: e.gen, essenceName: e.essenceName, isPerfect: e.isPerfect, removes: e.removes })),
    socket: [],
  }
  const t1Row = (family: string, gen: 'prefix' | 'suffix', name: string): Row => {
    const row = (gen === 'prefix' ? wsPrefix : wsSuffix).find((r) => r[0] === family && r[1] === name && r[2] === 1)
    if (!row) throw new Error(`missing Warstaff T1 row: ${gen} ${name} ${family}`)
    return row
  }
  const targetFromRow = (row: Row, gen: 'prefix' | 'suffix'): TargetAffixSpec => ({
    targetId: `${gen}|${row[1]}|${row[0]}`, statId: row[6] ?? row[0], family: row[0], gen,
    label: `${row[1]}: ${row[5]}`, tier: { mode: 'exact', tier: 1 }, source: 'any', required: true,
  })
  const targets: TargetAffixSpec[] = [
    targetFromRow(t1Row('PhysicalDamage', 'prefix', 'Flaring'), 'prefix'),
    targetFromRow(t1Row('LocalPhysicalDamagePercent', 'prefix', 'Merciless'), 'prefix'),
    targetFromRow(t1Row('LocalIncreasedPhysicalDamagePercentAndAccuracyRating', 'prefix', "Dictator's"), 'prefix'),
    targetFromRow(t1Row('CriticalStrikeMultiplier', 'suffix', 'of Destruction'), 'suffix'),
    targetFromRow(t1Row('CriticalStrikeChanceIncrease', 'suffix', 'of Unmaking'), 'suffix'),
    targetFromRow(t1Row('IncreaseSocketedGemLevel', 'suffix', 'of War'), 'suffix'),
  ]
  const blankState: CraftItemState = {
    baseCode: 'Warstaff', itemLevel: 82, rarity: 'normal', corrupted: false, prefix: [], suffix: [], sockets: [], craftedUsed: false, desecratedUsed: false,
  }

  const t0 = performance.now()
  const sol = solveMdp(
    { state: blankState, targets, pools },
    { costOf: (a) => mdpCostItems(a, targets, pools, 'Warstaff').reduce((s, it) => s + it.count * realPriceFor(it.currency), 0), homogenisingOk: true },
  )
  console.log(`[bl] solveMdp wall=${(performance.now() - t0).toFixed(0)}ms states=${sol.states} trans=${sol.transitions} V0=${sol.value[sol.startId].toFixed(4)} converged=${sol.converged}`)

  // ——— 物化全图策略转移 CSR ———
  const n = sol.states
  const nodes = sol.nodes
  const policy = sol.policy
  const rowStart = new Int32Array(n + 1)
  for (let i = 0; i < n; i++) {
    const p = policy[i]
    rowStart[i + 1] = rowStart[i] + (p < 0 ? 0 : nodes[i].transStart[p + 1] - nodes[i].transStart[p])
  }
  const nnz = rowStart[n]
  const col = new Int32Array(nnz)
  const prob = new Float64Array(nnz)
  const cost = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const p = policy[i]
    if (p < 0) continue
    const node = nodes[i]
    cost[i] = node.actions[p].cost
    let w = rowStart[i]
    for (let k = node.transStart[p]; k < node.transStart[p + 1]; k++) { col[w] = node.nexts[k]; prob[w] = node.probs[k]; w++ }
  }
  const csr: PolicyCsr = { n, rowStart, col, prob }
  console.log(`[bl] policyCsr states=${n} transitions=${nnz} csrBytes=${MB((n + 1) * 4 + nnz * 12 + n * 8)}MB`)

  const ev = new PolicyEvaluator()
  gc()
  const m0 = live()

  // ——— 正向评估 ———
  const r1 = ev.solve(csr, cost)
  const m1 = live()
  // 第二次：策略迭代里复用同一个 evaluator 的稳态耗时
  const r2 = ev.solve(csr, cost)
  const m2 = live()

  const old = sol.value
  let maxRel = 0
  let maxAt = -1
  let infMismatch = 0
  for (let i = 0; i < n; i++) {
    const a = r2.value[i]
    const b = old[i]
    if (!Number.isFinite(a) || !Number.isFinite(b)) { if (Number.isFinite(a) !== Number.isFinite(b)) infMismatch++; continue }
    const e = Math.abs(a - b) / Math.max(1, Math.abs(b))
    if (e > maxRel) { maxRel = e; maxAt = i }
  }
  // 真残差：解自身是否满足 V = c + P V（同口径比新旧两个解）
  const residual = (val: Float64Array): { rel: number; at: number } => {
    let mr = 0
    let mv = 1
    let at = -1
    for (let i = 0; i < n; i++) {
      const v = val[i]
      if (!Number.isFinite(v)) continue
      let s = v - cost[i]
      let bad = false
      for (let e = rowStart[i]; e < rowStart[i + 1]; e++) { const t = val[col[e]]; if (!Number.isFinite(t)) { bad = true; break } s -= prob[e] * t }
      if (bad) continue
      if (Math.abs(s) > mr) { mr = Math.abs(s); at = i }
      if (v > mv) mv = v
    }
    return { rel: mr / mv, at }
  }
  const resNew = residual(r2.value)
  const resOld = residual(old)
  const maxRes = resNew.rel
  const maxV = 1

  const f = (r: typeof r1): string =>
    `ms=${r.stats.ms.toFixed(1)} blocks=${r.stats.blocks} maxBlock=${r.stats.maxBlock} iters=${r.stats.bicgstabIters} maxIters=${r.stats.maxBicgstabIters} fallbacks=${r.stats.fallbacks}`
  console.log(`[bl] solve#1  ${f(r1)}`)
  console.log(`[bl] solve#2  ${f(r2)}`)
  console.log(`[bl] V0 new=${r2.value[sol.startId].toFixed(4)} old=${old[sol.startId].toFixed(4)} relDiff=${(Math.abs(r2.value[sol.startId] - old[sol.startId]) / old[sol.startId]).toExponential(3)}`)
  console.log(`[bl] 与旧 value 最大相对差=${maxRel.toExponential(3)} at=${maxAt} 无穷不一致=${infMismatch}`)
  console.log(`[bl] 真残差 max|r|/max|V|：新解=${(maxRes / maxV).toExponential(3)} 旧解=${resOld.rel.toExponential(3)}(at=${resOld.at})`)
  if (maxAt >= 0) {
    const rowRes = (val: Float64Array): number => {
      let s = val[maxAt] - cost[maxAt]
      for (let e = rowStart[maxAt]; e < rowStart[maxAt + 1]; e++) s -= prob[e] * val[col[e]]
      return s
    }
    console.log(`[bl] 最大相对差状态 ${maxAt}：new=${r2.value[maxAt]} old=${old[maxAt]} 本行残差 new=${rowRes(r2.value).toExponential(3)} old=${rowRes(old).toExponential(3)}`)
  }

  // ——— 转置解 ———
  const r3 = ev.solveTransposed(csr, sol.startId)
  const m3 = live()
  const r4 = ev.solveTransposed(csr, sol.startId)
  console.log(`[bl] transposed#1 ${f(r3)}`)
  console.log(`[bl] transposed#2 ${f(r4)}`)
  let visitSum = 0
  let goalVisits = 0
  for (let i = 0; i < n; i++) {
    const v = r4.value[i]
    if (!Number.isFinite(v)) continue
    visitSum += v
    if (rowStart[i] === rowStart[i + 1]) goalVisits += v
  }
  console.log(`[bl] 访问次数：start=${r4.value[sol.startId].toFixed(4)} 合计=${visitSum.toFixed(2)} 吸收态合计=${goalVisits.toFixed(6)}（应为 1）`)
  // 恒等式核验：Σ_i v_i·c_i 应等于 V0
  let vc = 0
  for (let i = 0; i < n; i++) { const v = r4.value[i]; if (Number.isFinite(v)) vc += v * cost[i] }
  console.log(`[bl] Σ v·c=${vc.toFixed(4)} V0=${r2.value[sol.startId].toFixed(4)} relDiff=${(Math.abs(vc - r2.value[sol.startId]) / r2.value[sol.startId]).toExponential(3)}`)

  gc()
  const m4 = live()
  console.log(`[bl] 内存 heapUsed+ab：基线=${MB(m0)}MB 一次评估后=${MB(m1)}MB(+${MB(m1 - m0)}MB) 二次=${MB(m2)}MB(+${MB(m2 - m0)}MB) 转置后=${MB(m3)}MB(+${MB(m3 - m0)}MB) gc 后=${MB(m4)}MB(+${MB(m4 - m0)}MB)`)
}
main().catch((e) => { console.error(e); process.exit(1) })
