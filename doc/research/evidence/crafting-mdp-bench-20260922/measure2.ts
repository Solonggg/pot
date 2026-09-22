/**
 * 旧 MDP 求解器结构测量（四项）：
 *  1. 转移模板去重率；2. 大块稀疏直接解 vs Gauss-Seidel；3. 动作消除潜力上限；4. 策略转移规模。
 * 复用 bench.ts 的输入组装，只求解一次；每阶段结束立刻落盘，避免后续阶段失败丢结果。
 * 运行：bench-out/run.sh measure2 bench-out/measure2.cjs
 * author: wangjie
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import initSqlJs from 'sql.js'
import { loadGameData } from './desktop/src/shared/gamedb/load'
import { solveMdp, type MdpSolution } from './desktop/src/shared/craft-solver/mdp/solve'
import { mdpCostItems } from './desktop/src/shared/craft-solver/mdp/cost'
import { packState } from './desktop/src/shared/craft-solver/mdp/state'
import type { CraftItemState, CraftRoutePools, SolEssence, SolMod, TargetAffixSpec } from './desktop/src/shared/craft-solver'

const ROOT = __dirname.endsWith('bench-out') ? resolve(__dirname, '..') : __dirname
const OUT = resolve(ROOT, 'bench-out')
mkdirSync(OUT, { recursive: true })

const START = performance.now()
const DEADLINE_MS = 258_000 // run.sh 看门狗 300s，留余量
const elapsed = (): number => performance.now() - START
const leftMs = (): number => DEADLINE_MS - elapsed()

const MB = (n: number): string => (n / 1024 / 1024).toFixed(1)
const memStr = (): string => { const m = process.memoryUsage(); return `heapUsed=${MB(m.heapUsed)} ab=${MB(m.arrayBuffers)} rss=${MB(m.rss)}` }

const lines: string[] = []
const say = (s: string): void => { console.log(s); lines.push(s) }
const out: Record<string, unknown> = {}
const flush = (): void => {
  writeFileSync(resolve(OUT, 'measure2.json'), JSON.stringify(out, (_k, v) => (v === Infinity ? 'Infinity' : Number.isNaN(v) ? 'NaN' : v), 2))
  writeFileSync(resolve(OUT, 'measure2.txt'), lines.join('\n') + '\n')
}

// —— 与 bench.ts 相同的价格表 ——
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

const pct = (sorted: number[], p: number): number => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]

/** 分支对 (差向量, 概率) 的全局编号计数器 */
let bCount = 0

async function main(): Promise<void> {
  // ——————————————— 输入组装（与 bench.ts 一致） ———————————————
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

  const tSolve0 = performance.now()
  const sol: MdpSolution = solveMdp(
    { state: blankState, targets, pools },
    { costOf: (a) => mdpCostItems(a, targets, pools, 'Warstaff').reduce((s, it) => s + it.count * realPriceFor(it.currency), 0), homogenisingOk: true },
  )
  const solveMs = performance.now() - tSolve0
  const nodes = sol.nodes
  const total = nodes.length
  const value = sol.value
  const policy = sol.policy
  let nActs = 0
  for (let id = 0; id < total; id++) nActs += nodes[id].actions.length
  say(`[m2] solveMs=${solveMs.toFixed(0)} states=${total} actions=${nActs} transitions=${sol.transitions} converged=${sol.converged} V0=${value[sol.startId].toFixed(4)} ${memStr()}`)
  out.meta = { solveMs: +solveMs.toFixed(0), states: total, actions: nActs, transitions: sol.transitions, converged: sol.converged, V0: value[sol.startId], targets: targets.length }
  flush()

  // ═════════════ 4. 策略转移规模 ═════════════
  {
    const t0 = performance.now()
    let statesWithPolicy = 0, policyTrans = 0, policySelf = 0
    for (let id = 0; id < total; id++) {
      const p = policy[id]
      if (p < 0) continue
      statesWithPolicy++
      const n = nodes[id]
      for (let k = n.transStart[p]; k < n.transStart[p + 1]; k++) { policyTrans++; if (n.nexts[k] === id) policySelf++ }
    }
    // 起点沿 π 可达子图
    const seen = new Uint8Array(total)
    const q: number[] = [sol.startId]
    seen[sol.startId] = 1
    let reachTrans = 0, reachSelf = 0
    for (let h = 0; h < q.length; h++) {
      const id = q[h]
      const p = policy[id]
      if (p < 0) continue
      const n = nodes[id]
      for (let k = n.transStart[p]; k < n.transStart[p + 1]; k++) {
        const nx = n.nexts[k]
        reachTrans++
        if (nx === id) reachSelf++
        if (!seen[nx]) { seen[nx] = 1; q.push(nx) }
      }
    }
    const bytesAll = policyTrans * 12 + (statesWithPolicy + 1) * 4
    const bytesReach = reachTrans * 12 + (q.length + 1) * 4
    const r = {
      statesTotal: total, statesWithPolicy, policyTransitions: policyTrans, policySelfLoops: policySelf,
      selfLoopRatio: +(policySelf / policyTrans).toFixed(6),
      transitionsTotal: sol.transitions, policyShareOfAllTransitions: +(policyTrans / sol.transitions).toFixed(6),
      reachStates: q.length, reachTransitions: reachTrans, reachSelfLoops: reachSelf,
      bytesPolicyOnly: { nexts: policyTrans * 4, probs: policyTrans * 8, rowOffsets: (statesWithPolicy + 1) * 4, totalBytes: bytesAll, totalMB: +MB(bytesAll) },
      bytesPolicyReachOnly: { totalBytes: bytesReach, totalMB: +MB(bytesReach) },
      fullCsrBytes: sol.transitions * 12, fullCsrMB: +MB(sol.transitions * 12),
      ratioVsFullCsr: +(bytesAll / (sol.transitions * 12)).toFixed(6),
      ms: +(performance.now() - t0).toFixed(0),
    }
    out.task4_policyTransitions = r
    say(`[m2][4] ${JSON.stringify(r)}`)
    flush()
  }

  // ═════════════ 3. 动作消除潜力上限 ═════════════
  {
    const t0 = performance.now()
    const Ms = [0, 1e-9, 0.01, 0.05, 0.2, 1.0]
    const cutFolded = Ms.map(() => ({ acts: 0, trans: 0 }))
    const cutRaw = Ms.map(() => ({ acts: 0, trans: 0 }))
    let allActs = 0, allTrans = 0, infQ = 0, zeroV = 0
    const kindCut: Record<string, { acts: number; cut0: number; cut5: number }> = {}
    for (let id = 0; id < total; id++) {
      const n = nodes[id]
      const na = n.actions.length
      if (na === 0) continue
      const V = value[id]
      if (V === 0) zeroV++
      for (let j = 0; j < na; j++) {
        const t0i = n.transStart[j], t1i = n.transStart[j + 1]
        const nb = t1i - t0i
        allActs++
        allTrans += nb
        let selfP = 0, acc = 0
        for (let k = t0i; k < t1i; k++) {
          const nx = n.nexts[k]
          if (nx === id) selfP += n.probs[k]
          else acc += n.probs[k] * value[nx]
        }
        const c = n.actions[j].cost
        const qRaw = c + acc + selfP * V
        const qFold = selfP >= 1 - 1e-12 ? Infinity : (c + acc) / (1 - selfP)
        if (!Number.isFinite(qFold)) infQ++
        const kind = n.actions[j].action.kind
        let kc = kindCut[kind]
        if (!kc) { kc = { acts: 0, cut0: 0, cut5: 0 }; kindCut[kind] = kc }
        kc.acts++
        for (let mi = 0; mi < Ms.length; mi++) {
          const thr = V * (1 + Ms[mi])
          if (qFold > thr) { cutFolded[mi].acts++; cutFolded[mi].trans += nb; if (mi === 0) kc.cut0++; if (mi === 3) kc.cut5++ }
          if (qRaw > thr) { cutRaw[mi].acts++; cutRaw[mi].trans += nb }
        }
      }
    }
    const rows = Ms.map((m, i) => ({
      m,
      folded: { prunedActions: cutFolded[i].acts, actionRatio: +(cutFolded[i].acts / allActs).toFixed(6), prunedTransitions: cutFolded[i].trans, transitionRatio: +(cutFolded[i].trans / allTrans).toFixed(6) },
      raw: { prunedActions: cutRaw[i].acts, actionRatio: +(cutRaw[i].acts / allActs).toFixed(6), prunedTransitions: cutRaw[i].trans, transitionRatio: +(cutRaw[i].trans / allTrans).toFixed(6) },
    }))
    const r = {
      note: 'folded = 与求解器 qAt 一致的自环折叠 Q=(c+Σ_{s\'≠s}p·V)/(1-p_self)；raw = 题面字面式 Q=c+Σp·V（含自环项）',
      totalActions: allActs, totalTransitions: allTrans, infiniteQActions: infQ, statesWithZeroV: zeroV,
      rows, byKind: kindCut, ms: +(performance.now() - t0).toFixed(0),
    }
    out.task3_actionElimination = r
    say(`[m2][3] ${JSON.stringify(r)}`)
    flush()
  }

  // ═════════════ 2. 大块稀疏直接解 ═════════════
  {
    const t0 = performance.now()
    // 策略图 Tarjan（迭代）
    const idx = new Int32Array(total).fill(-1)
    const low = new Int32Array(total)
    const onStk = new Uint8Array(total)
    const stk: number[] = []
    const comps: number[][] = []
    let counter = 0
    const dfsV: number[] = [], dfsE: number[] = []
    const edgeStart = (id: number): number => { const p = policy[id]; return p < 0 ? 0 : nodes[id].transStart[p] }
    const edgeEnd = (id: number): number => { const p = policy[id]; return p < 0 ? 0 : nodes[id].transStart[p + 1] }
    for (let s0 = 0; s0 < total; s0++) {
      if (idx[s0] !== -1) continue
      idx[s0] = low[s0] = counter++; stk.push(s0); onStk[s0] = 1; dfsV.push(s0); dfsE.push(edgeStart(s0))
      while (dfsV.length) {
        const v = dfsV[dfsV.length - 1]
        const e = dfsE[dfsE.length - 1]
        if (e < edgeEnd(v)) {
          dfsE[dfsE.length - 1] = e + 1
          const w = nodes[v].nexts[e]
          if (idx[w] === -1) { idx[w] = low[w] = counter++; stk.push(w); onStk[w] = 1; dfsV.push(w); dfsE.push(edgeStart(w)) }
          else if (onStk[w]) { if (idx[w] < low[v]) low[v] = idx[w] }
        } else {
          dfsV.pop(); dfsE.pop()
          if (dfsV.length) { const p = dfsV[dfsV.length - 1]; if (low[v] < low[p]) low[p] = low[v] }
          if (low[v] === idx[v]) { const comp: number[] = []; while (true) { const w = stk.pop()!; onStk[w] = 0; comp.push(w); if (w === v) break } comps.push(comp) }
        }
      }
    }
    const big = comps.filter((c) => c.length >= 768).sort((a, b) => b.length - a.length)
    const tarjanMs = performance.now() - t0
    say(`[m2][2] tarjanMs=${tarjanMs.toFixed(0)} comps=${comps.length} blocks>=768=${big.length} sizes=${big.map((c) => c.length).join(',')}`)

    const posBuf = new Int32Array(total).fill(-1)
    const blocks: Record<string, unknown>[] = []
    // 为大块预留：每块 LU 上限 60s、fill 上限 200 万；全局给 task1 留 75s
    for (let bi = 0; bi < big.length; bi++) {
      const members = big[bi]
      const n = members.length
      if (leftMs() < 78_000) { blocks.push({ index: bi, n, status: '未完成', reason: `全局时间预算不足（剩余 ${(leftMs() / 1000).toFixed(0)}s，需为任务1 预留）` }); continue }
      for (let i = 0; i < n; i++) posBuf[members[i]] = i
      // —— 建行：自环预折叠，块外后继的 V 并入右端 ——
      const ridx: number[][] = new Array(n)
      const rval: number[][] = new Array(n)
      const b = new Float64Array(n)
      let nnz0 = 0
      let improper = 0
      for (let i = 0; i < n; i++) {
        const sid = members[i]
        const node = nodes[sid]
        const p = policy[sid]
        const acc = new Map<number, number>()
        let selfP = 0
        let bi2 = node.actions[p].cost
        for (let k = node.transStart[p]; k < node.transStart[p + 1]; k++) {
          const nx = node.nexts[k]
          const pr = node.probs[k]
          if (nx === sid) { selfP += pr; continue }
          const lj = posBuf[nx]
          if (lj >= 0) acc.set(lj, (acc.get(lj) ?? 0) + pr)
          else bi2 += pr * value[nx]
        }
        const ii: number[] = [], vv: number[] = []
        if (selfP >= 1 - 1e-12) { improper++; b[i] = Infinity }
        else {
          const f = 1 / (1 - selfP)
          b[i] = bi2 * f
          for (const [j, c] of acc) { ii.push(j); vv.push(c * f) }
        }
        ridx[i] = ii; rval[i] = vv
        nnz0 += ii.length + 1
      }
      // —— 对照：自环已折叠的 Gauss-Seidel（冷启动 x=0，相对残差 1e-9，上限 5000 遍） ——
      const cs = new Int32Array(n + 1)
      for (let i = 0; i < n; i++) cs[i + 1] = cs[i] + ridx[i].length
      const cIdx = new Int32Array(cs[n]), cVal = new Float64Array(cs[n])
      for (let i = 0; i < n; i++) { let w = cs[i]; for (let t = 0; t < ridx[i].length; t++) { cIdx[w] = ridx[i][t]; cVal[w] = rval[i][t]; w++ } }
      const tGs0 = performance.now()
      const x = new Float64Array(n)
      let sweeps = 0, gsRel = Infinity, gsOk = false
      for (; sweeps < 5000; sweeps++) {
        for (let i = 0; i < n; i++) { let s = b[i]; for (let t = cs[i]; t < cs[i + 1]; t++) s += cVal[t] * x[cIdx[t]]; x[i] = s }
        let maxR = 0, maxX = 0
        for (let i = 0; i < n; i++) { let s = b[i]; for (let t = cs[i]; t < cs[i + 1]; t++) s += cVal[t] * x[cIdx[t]]; const r = Math.abs(s - x[i]); if (r > maxR) maxR = r; const ax = Math.abs(x[i]); if (ax > maxX) maxX = ax }
        gsRel = maxR / Math.max(1, maxX)
        if (gsRel < 1e-9) { gsOk = true; sweeps++; break }
        if (performance.now() - tGs0 > 30_000) break
      }
      const gsMs = performance.now() - tGs0
      let gsErr = 0
      for (let i = 0; i < n; i++) { const v = value[members[i]]; const e = Math.abs(x[i] - v) / Math.max(1, Math.abs(v)); if (e > gsErr) gsErr = e }

      // —— 稀疏 LU（最小度分桶 + 稠密累加器 SPA，GTH 式无主元消元） ——
      const tLu0 = performance.now()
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
      let uNnz = 0, lNnz = 0, peakWork = 0
      let abort = ''
      for (let step = 0; step < n; step++) {
        if ((step & 31) === 0) {
          if (performance.now() - tLu0 > 60_000) { abort = 'time>60s'; break }
          if (leftMs() < 76_000) { abort = 'globalTimeBudget'; break }
        }
        let k = -1
        while (k < 0) { const bk = buckets.get(minDeg); if (bk && bk.size) k = bk.values().next().value as number; else minDeg++ }
        buckets.get(minDeg)!.delete(k)
        degOf[k] = -1
        alive[k] = 0
        // 归一化主元行（去掉自耦合）
        const ki = ridx[k], kv = rval[k]
        let selfC = 0, wp = 0
        for (let t = 0; t < ki.length; t++) { if (ki[t] === k) { selfC += kv[t] } else { ki[wp] = ki[t]; kv[wp] = kv[t]; wp++ } }
        ki.length = wp; kv.length = wp
        if (1 - selfC < 1e-12) { b[k] = Infinity; ki.length = 0; kv.length = 0 }
        else { const f = 1 / (1 - selfC); b[k] *= f; for (let t = 0; t < ki.length; t++) kv[t] *= f }
        uNnz += ki.length + 1
        order.push(k)
        const rs = refs[k]
        refs[k] = null
        if (rs) {
          for (const r of rs) {
            if (!alive[r] || r === k) continue
            const ri = ridx[r], rv = rval[r]
            let a = 0
            for (let t = 0; t < ri.length; t++) {
              const j = ri[t]
              if (j === k) { a += rv[t]; continue }
              if (!mark[j]) { mark[j] = 1; w[j] = 0; list.push(j) }
              w[j] += rv[t]
            }
            if (a !== 0) {
              lNnz++
              b[r] += a * b[k]
              for (let t = 0; t < ki.length; t++) {
                const j = ki[t]
                if (!mark[j]) { mark[j] = 1; w[j] = 0; list.push(j); let s = refs[j]; if (!s) { s = new Set(); refs[j] = s } s.add(r) }
                w[j] += a * kv[t]
              }
            }
            ri.length = 0; rv.length = 0
            for (let t = 0; t < list.length; t++) { const j = list[t]; mark[j] = 0; const v = w[j]; if (v !== 0) { ri.push(j); rv.push(v) } }
            list.length = 0
            setDeg(r, ri.length)
          }
        }
        const work = uNnz + lNnz
        if (work > peakWork) peakWork = work
        if (work > 2_000_000) { abort = 'fill>2M'; break }
      }
      const facMs = performance.now() - tLu0
      let luErr = -1, subMs = -1, luVsGs = -1
      if (!abort) {
        const tSub = performance.now()
        const xs = new Float64Array(n)
        for (let oi = order.length - 1; oi >= 0; oi--) {
          const k = order[oi]
          let v = b[k]
          const ki2 = ridx[k], kv2 = rval[k]
          for (let t = 0; t < ki2.length; t++) { const c = kv2[t]; if (c !== 0) v += c * xs[ki2[t]] }
          xs[k] = v
        }
        subMs = performance.now() - tSub
        luErr = 0
        luVsGs = 0
        for (let i = 0; i < n; i++) {
          const v = value[members[i]]
          const e = Math.abs(xs[i] - v) / Math.max(1, Math.abs(v))
          if (e > luErr) luErr = e
          const g = Math.abs(xs[i] - x[i]) / Math.max(1, Math.abs(xs[i]))
          if (g > luVsGs) luVsGs = g
        }
      }
      for (let i = 0; i < n; i++) posBuf[members[i]] = -1
      const rec = {
        index: bi, n, improperRows: improper,
        nnzOriginal: nnz0, nnzPerRow: +(nnz0 / n).toFixed(2), denseNnz: n * n,
        lu: abort
          ? { status: '中止', reason: abort, nnzLplusU: uNnz + lNnz, factorMs: +facMs.toFixed(0), pivotsDone: order.length }
          : { status: 'ok', nnzU: uNnz, nnzL: lNnz, nnzLplusU: uNnz + lNnz, fillFactor: +((uNnz + lNnz) / nnz0).toFixed(2), densityVsDense: +((uNnz + lNnz) / (n * n)).toFixed(4), factorMs: +facMs.toFixed(1), backSubMs: +subMs.toFixed(1), totalMs: +(facMs + subMs).toFixed(1), maxRelErrVsSolveMdp: luErr, maxRelDiffVsGs: luVsGs },
        gs: { sweeps, converged: gsOk, finalRelResidual: gsRel, ms: +gsMs.toFixed(1), maxRelErrVsSolveMdp: gsErr },
      }
      blocks.push(rec)
      say(`[m2][2] block#${bi} n=${n} nnz0=${nnz0} ${abort ? `LU 中止(${abort}) after ${order.length} pivots ${facMs.toFixed(0)}ms nnz=${uNnz + lNnz}` : `LU fill=${((uNnz + lNnz) / nnz0).toFixed(2)}x nnz=${uNnz + lNnz} fac=${facMs.toFixed(0)}ms sub=${subMs.toFixed(1)}ms err=${luErr.toExponential(2)} luVsGs=${luVsGs.toExponential(2)}`} | GS sweeps=${sweeps} ok=${gsOk} ${gsMs.toFixed(0)}ms rel=${gsRel.toExponential(2)} err=${gsErr.toExponential(2)} | ${memStr()}`)
      out.task2_bigBlocks = { tarjanMs: +tarjanMs.toFixed(0), sccCount: comps.length, blocksGE768: big.length, blockSizes: big.map((c) => c.length), blocks }
      flush()
    }
    out.task2_bigBlocks = { tarjanMs: +tarjanMs.toFixed(0), sccCount: comps.length, blocksGE768: big.length, blockSizes: big.map((c) => c.length), nodesInBigBlocks: big.reduce((a, c) => a + c.length, 0), blocks, ms: +(performance.now() - t0).toFixed(0) }
    flush()
  }

  // ═════════════ 1. 转移模板去重率 ═════════════
  {
    const t0 = performance.now()
    const T = targets.length
    const NF = 7 + T + 4
    const fields = new Int32Array(total * NF)
    let decodeBad = 0
    for (let id = 0; id < total; id++) {
      const s = nodes[id].state
      let acc = packState(s)
      const f = id * NF
      for (let t = 3; t >= 0; t--) { fields[f + 7 + T + t] = acc % 8; acc = Math.floor(acc / 8) }
      for (let t = T - 1; t >= 0; t--) { fields[f + 7 + t] = acc % 3; acc = Math.floor(acc / 3) }
      fields[f + 6] = acc % 2; acc = Math.floor(acc / 2)
      fields[f + 5] = acc % 2; acc = Math.floor(acc / 2)
      fields[f + 4] = acc % 2; acc = Math.floor(acc / 2)
      fields[f + 3] = acc % 2; acc = Math.floor(acc / 2)
      fields[f + 2] = acc % 4; acc = Math.floor(acc / 4)
      fields[f + 1] = acc % 2; acc = Math.floor(acc / 2)
      fields[f + 0] = acc
      // 自检：解码结果必须与 AbstractState 字段逐项一致
      const rn = s.rarity === 'normal' ? 0 : s.rarity === 'magic' ? 1 : 2
      const hit = s.targetHits.map((h) => (h === 'miss' ? 0 : h === 'hit' ? 1 : 2))
      if (fields[f] !== rn || fields[f + 1] !== (s.corrupted ? 1 : 0) || fields[f + 2] !== s.craftedCount
        || fields[f + 3] !== (s.astridUsed ? 1 : 0) || fields[f + 4] !== (s.serleUsed ? 1 : 0)
        || fields[f + 5] !== (s.desecratedUsed ? 1 : 0) || fields[f + 6] !== (s.fractureUsed ? 1 : 0)
        || fields[f + 7 + T] !== s.prefixFillLow || fields[f + 8 + T] !== s.prefixFillHigh
        || fields[f + 9 + T] !== s.suffixFillLow || fields[f + 10 + T] !== s.suffixFillHigh
        || hit.some((h, t) => fields[f + 7 + t] !== h)) decodeBad++
    }
    const radixProduct = 5 * 3 * 7 * 3 * 3 * 3 * 3 * Math.pow(10, T) * 15 * 15 * 15 * 15
    say(`[m2][1] decode self-check bad=${decodeBad}/${total} diffRadixProduct=${radixProduct.toExponential(3)} safe=${radixProduct < Number.MAX_SAFE_INTEGER}`)

    const diffCode = (fs: number, ft: number): number => {
      let a = fields[ft] - fields[fs] + 2
      a = a * 3 + (fields[ft + 1] - fields[fs + 1]) + 1
      a = a * 7 + (fields[ft + 2] - fields[fs + 2]) + 3
      a = a * 3 + (fields[ft + 3] - fields[fs + 3]) + 1
      a = a * 3 + (fields[ft + 4] - fields[fs + 4]) + 1
      a = a * 3 + (fields[ft + 5] - fields[fs + 5]) + 1
      a = a * 3 + (fields[ft + 6] - fields[fs + 6]) + 1
      for (let t = 0; t < T; t++) { const xx = fields[fs + 7 + t], yy = fields[ft + 7 + t]; a = a * 10 + (xx === yy ? 0 : 1 + xx * 3 + yy) }
      for (let t = 0; t < 4; t++) a = a * 15 + (fields[ft + 7 + T + t] - fields[fs + 7 + T + t]) + 7
      return a
    }
    const round12 = (p: number): number => {
      if (p === 0) return 0
      const e = Math.floor(Math.log10(Math.abs(p)))
      const f = Math.pow(10, 11 - e)
      return Math.round(p * f) / f
    }
    const tIdx = new Map<string, number>()
    targets.forEach((t, i) => tIdx.set(t.targetId, i))
    const actCodeOf = (a: import('./desktop/src/shared/craft-solver/mdp/actions').MdpAction): string =>
      `${a.kind}|${a.gen ?? ''}|${a.minFloor ?? ''}|${a.greater ? 1 : 0}|${a.homogenising ? 1 : 0}|${a.removal ?? ''}|${a.annulCount ?? ''}|${a.lock ? 1 : 0}|${a.echoes ? 1 : 0}|${a.targetId != null ? tIdx.get(a.targetId) ?? -2 : -1}`

    const probId = new Map<number, number>()
    const dcId = new Map<number, number>()
    const branchId = new Map<number, Map<number, number>>()
    const templates = new Map<string, number>()
    const templCount: number[] = []
    const templBranches: number[] = []
    const templKind: string[] = []
    const probVecs = new Map<string, number>()
    const diffLists = new Map<string, number>()
    let maxBranch = 0
    for (let id = 0; id < total; id++) { const n = nodes[id]; for (let j = 0; j < n.actions.length; j++) { const d = n.transStart[j + 1] - n.transStart[j]; if (d > maxBranch) maxBranch = d } }
    const sdc = new Float64Array(maxBranch)
    const spv = new Float64Array(maxBranch)
    const sbi = new Int32Array(maxBranch)
    const spi = new Int32Array(maxBranch)
    const sdi = new Int32Array(maxBranch)
    let templBranchTotal = 0
    const kindStat: Record<string, { actions: number; transitions: number; templates: number; branches: number }> = {}

    for (let id = 0; id < total; id++) {
      const n = nodes[id]
      const na = n.actions.length
      if (na === 0) continue
      const fs = id * NF
      for (let j = 0; j < na; j++) {
        const a0 = n.transStart[j], a1 = n.transStart[j + 1]
        const L = a1 - a0
        // 插入排序成规范序（按 差向量, 概率）
        for (let k = 0; k < L; k++) {
          const dc = diffCode(fs, n.nexts[a0 + k] * NF)
          const pv = round12(n.probs[a0 + k])
          let q = k
          while (q > 0 && (sdc[q - 1] > dc || (sdc[q - 1] === dc && spv[q - 1] > pv))) { sdc[q] = sdc[q - 1]; spv[q] = spv[q - 1]; q-- }
          sdc[q] = dc; spv[q] = pv
        }
        for (let k = 0; k < L; k++) {
          const dc = sdc[k]
          let di = dcId.get(dc)
          if (di == null) { di = dcId.size; dcId.set(dc, di) }
          sdi[k] = di
          const pv = spv[k]
          let pi = probId.get(pv)
          if (pi == null) { pi = probId.size; probId.set(pv, pi) }
          spi[k] = pi
          let bm = branchId.get(dc)
          if (!bm) { bm = new Map(); branchId.set(dc, bm) }
          let bid = bm.get(pi)
          if (bid == null) { bid = bCount++; bm.set(pi, bid) }
          sbi[k] = bid
        }
        const act = n.actions[j].action
        const ac = actCodeOf(act)
        let key = ac
        for (let k = 0; k < L; k++) key += ',' + sbi[k]
        let tid = templates.get(key)
        if (tid == null) {
          tid = templCount.length
          templates.set(key, tid)
          templCount.push(0)
          templBranches.push(L)
          templKind.push(act.kind)
          templBranchTotal += L
        }
        templCount[tid]++
        let pk = ''
        for (let k = 0; k < L; k++) pk += ',' + spi[k]
        if (!probVecs.has(pk)) probVecs.set(pk, probVecs.size)
        let dk = ''
        for (let k = 0; k < L; k++) dk += ',' + sdi[k]
        if (!diffLists.has(dk)) diffLists.set(dk, diffLists.size)
        let ks = kindStat[act.kind]
        if (!ks) { ks = { actions: 0, transitions: 0, templates: 0, branches: 0 }; kindStat[act.kind] = ks }
        ks.actions++
        ks.transitions += L
      }
    }
    for (let i = 0; i < templCount.length; i++) { const ks = kindStat[templKind[i]]; ks.templates++; ks.branches += templBranches[i] }
    const sortedCounts = templCount.slice().sort((a, b) => a - b)
    const csrBytes = sol.transitions * 12
    const perActionBytes = nActs * 8
    const tbl8 = templBranchTotal * 8
    const tbl12 = templBranchTotal * 12
    const dictBytes = dcId.size * 8
    const r = {
      distinctTemplates: templates.size,
      distinctProbVectors: probVecs.size,
      distinctDiffVectorLists: diffLists.size,
      distinctDiffVectors: dcId.size,
      distinctProbs: probId.size,
      distinctBranchPairs: bCount,
      totalActions: nActs, totalTransitions: sol.transitions,
      dedupRatioActionsPerTemplate: +(nActs / templates.size).toFixed(2),
      templateBranchTotal: templBranchTotal,
      occurrence: { p50: pct(sortedCounts, 0.5), p90: pct(sortedCounts, 0.9), p99: pct(sortedCounts, 0.99), max: sortedCounts[sortedCounts.length - 1], mean: +(nActs / templates.size).toFixed(2), singletonTemplates: sortedCounts.filter((c) => c === 1).length },
      bytes: {
        currentCsrBytes: csrBytes, currentCsrMB: +MB(csrBytes),
        perActionIndexBytes: perActionBytes,
        templateTableBytes8: tbl8, templateTableBytes12: tbl12, diffDictBytes: dictBytes,
        total8: perActionBytes + tbl8 + dictBytes, total8MB: +MB(perActionBytes + tbl8 + dictBytes), ratio8: +((perActionBytes + tbl8 + dictBytes) / csrBytes).toFixed(4),
        total12: perActionBytes + tbl12 + dictBytes, total12MB: +MB(perActionBytes + tbl12 + dictBytes), ratio12: +((perActionBytes + tbl12 + dictBytes) / csrBytes).toFixed(4),
      },
      byKind: kindStat,
      decodeSelfCheckBad: decodeBad,
      ms: +(performance.now() - t0).toFixed(0),
    }
    out.task1_transitionTemplates = r
    say(`[m2][1] ${JSON.stringify(r)}`)
    flush()
  }

  say(`[m2] done totalMs=${elapsed().toFixed(0)} ${memStr()}`)
  flush()
}

main().catch((e) => { console.error(e); try { out.error = String(e && (e as Error).stack || e); flush() } catch { /* ignore */ } process.exit(1) })
