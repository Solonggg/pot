/**
 * 旧 MDP 求解器基准脚本：按 warstaff-real.test.ts 同样方式组装 6T1 输入，调用 solveMdp，
 * 记录各阶段耗时/内存、统计状态图结构、按逐步释放引用实测内存分解。
 * 运行：node --expose-gc --max-old-space-size=3072 bench-out/bench.cjs（MDP_DEBUG=1）
 * author: wangjie
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import initSqlJs from 'sql.js'
import { loadGameData } from './desktop/src/shared/gamedb/load'
import { solveMdp, type MdpSolution } from './desktop/src/shared/craft-solver/mdp/solve'
import { mdpCostItems } from './desktop/src/shared/craft-solver/mdp/cost'
import { extractPlan } from './desktop/src/shared/craft-solver/mdp/plan'
import type { CraftItemState, CraftRoutePools, SolEssence, SolMod, TargetAffixSpec } from './desktop/src/shared/craft-solver'

const ROOT = __dirname.endsWith('bench-out') ? resolve(__dirname, '..') : __dirname
const OUT = resolve(ROOT, 'bench-out')
mkdirSync(OUT, { recursive: true })

const MB = (n: number): string => (n / 1024 / 1024).toFixed(1)
const mem = (): Record<string, number> => {
  const m = process.memoryUsage()
  return { rss: m.rss, heapUsed: m.heapUsed, heapTotal: m.heapTotal, external: m.external, arrayBuffers: m.arrayBuffers }
}
const memStr = (m = mem()): string => `rss=${MB(m.rss)} heapUsed=${MB(m.heapUsed)} heapTotal=${MB(m.heapTotal)} external=${MB(m.external)} arrayBuffers=${MB(m.arrayBuffers)}`
const gc = (): void => { if (global.gc) { global.gc(); global.gc() } }

// —— 与 warstaff-real.test.ts 相同的价格表（测试自带的近似真实物价，非本机缓存） ——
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
  const tAll0 = performance.now()
  const cpu0 = process.cpuUsage()
  const log: string[] = []
  const say = (s: string): void => { console.log(s); log.push(s) }

  // 1. 加载 game.db → Warstaff 池/目标（与测试 helper getCraftJson + warstaff-real beforeAll 等价）
  const tLoad0 = performance.now()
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
  const tLoad1 = performance.now()
  say(`[bench] pools normal=${pools.normal.length} desecrated=${pools.desecrated.length} essence=${pools.essence.length} targets=${targets.map((t) => t.targetId).join(',')}`)
  say(`[bench] loadMs=${(tLoad1 - tLoad0).toFixed(0)} ${memStr()}`)

  // 2. 求解：劫持 console.log 捕获 [mdp] 调试行并在每行追加内存快照
  gc()
  const memBeforeSolve = mem()
  say(`[bench] before solve ${memStr(memBeforeSolve)}`)
  const mdpLines: { line: string; t: number; mem: Record<string, number> }[] = []
  const origLog = console.log
  let peakHeap = memBeforeSolve.heapUsed, peakRss = memBeforeSolve.rss
  console.log = (...args: unknown[]) => {
    const line = args.map(String).join(' ')
    if (line.startsWith('[mdp]')) {
      const m = mem()
      if (m.heapUsed > peakHeap) peakHeap = m.heapUsed
      if (m.rss > peakRss) peakRss = m.rss
      mdpLines.push({ line, t: performance.now(), mem: m })
      origLog(`${line} | heapUsed=${MB(m.heapUsed)} rss=${MB(m.rss)} ext=${MB(m.external)}`)
    } else origLog(...args)
  }
  const cpuSolve0 = process.cpuUsage()
  const tSolve0 = performance.now()
  const sol: MdpSolution = solveMdp(
    { state: blankState, targets, pools },
    { costOf: (a) => mdpCostItems(a, targets, pools, 'Warstaff').reduce((s, it) => s + it.count * realPriceFor(it.currency), 0), homogenisingOk: true },
  )
  const tSolve1 = performance.now()
  const cpuSolve1 = process.cpuUsage(cpuSolve0)
  console.log = origLog
  const memAfterSolve = mem()
  if (memAfterSolve.heapUsed > peakHeap) peakHeap = memAfterSolve.heapUsed
  if (memAfterSolve.rss > peakRss) peakRss = memAfterSolve.rss
  const solveMs = tSolve1 - tSolve0
  say(`[bench] solveMs=${solveMs.toFixed(0)} cpuUser=${(cpuSolve1.user / 1000).toFixed(0)}ms cpuSys=${(cpuSolve1.system / 1000).toFixed(0)}ms`)
  say(`[bench] after solve ${memStr(memAfterSolve)} | sampled peak heapUsed=${MB(peakHeap)} rss=${MB(peakRss)}`)
  say(`[bench] result states=${sol.states} transitions=${sol.transitions} converged=${sol.converged} solvable=${sol.solvable} truncated=${sol.truncated} V0=${sol.value[sol.startId].toFixed(2)}`)

  // 3. 阶段分解（从 [mdp] 调试行解析）
  let buildMs = 0, approxMs = 0, exactMs = 0, approxRounds = 0, exactRounds = 0, exactTruncated = 0
  const exactDetail: string[] = []
  for (const { line } of mdpLines) {
    let m: RegExpMatchArray | null
    if ((m = line.match(/buildMs=(\d+)/))) buildMs = +m[1]
    else if ((m = line.match(/approx .* ms=(\d+)/))) { approxMs += +m[1]; approxRounds++ }
    else if ((m = line.match(/exact=(\d) .* evalMs=(\d+) maxComp=(\d+) gs=(\S+)/))) {
      exactMs += +m[2]; exactRounds++; if (m[1] === '0') exactTruncated++
      exactDetail.push(`evalMs=${m[2]} maxComp=${m[3]} gs=${m[4]}`)
    }
  }
  const buildLine = mdpLines.find((l) => l.line.includes('buildMs'))
  const timing = {
    loadGameDbMs: +(tLoad1 - tLoad0).toFixed(0),
    buildMs, approxTotalMs: approxMs, approxRounds, exactTotalMs: exactMs, exactRounds, exactTruncatedRounds: exactTruncated,
    otherInSolveMs: +(solveMs - buildMs - approxMs - exactMs).toFixed(0),
    solveWallMs: +solveMs.toFixed(0), solveCpuUserMs: +(cpuSolve1.user / 1000).toFixed(0), solveCpuSysMs: +(cpuSolve1.system / 1000).toFixed(0),
    exactDetail,
    memAtBuildEnd: buildLine ? buildLine.mem : null,
  }
  say(`[bench] timing ${JSON.stringify(timing)}`)

  // 4. 状态图结构统计
  const tStat0 = performance.now()
  const nodes = sol.nodes
  const total = nodes.length
  const actCounts = new Int32Array(total)
  let nActs = 0
  const branchCounts: number[] = []
  const kindCount: Record<string, number> = {}
  const kindLockCount: Record<string, number> = {}
  let goalStates = 0
  let noActionNonGoal = 0
  for (let id = 0; id < total; id++) {
    const n = nodes[id]
    const na = n.actions.length
    actCounts[id] = na
    nActs += na
    if (n.state.targetHits.every((h) => h !== 'miss')) goalStates++
    else if (na === 0) noActionNonGoal++
    for (let j = 0; j < na; j++) {
      branchCounts.push(n.transStart[j + 1] - n.transStart[j])
      const a = n.actions[j].action
      kindCount[a.kind] = (kindCount[a.kind] ?? 0) + 1
      if (a.lock) kindLockCount[a.kind] = (kindLockCount[a.kind] ?? 0) + 1
    }
  }
  const dist = (arr: ArrayLike<number>): Record<string, number> => {
    const s = Array.from(arr).sort((a, b) => a - b)
    const q = (p: number): number => s[Math.min(s.length - 1, Math.floor(p * s.length))]
    const sum = s.reduce((a, b) => a + b, 0)
    return { n: s.length, min: s[0], p10: q(0.1), p50: q(0.5), p90: q(0.9), p99: q(0.99), max: s[s.length - 1], mean: +(sum / s.length).toFixed(2), sum }
  }
  const actDist = dist(actCounts)
  const branchDist = dist(branchCounts)
  // 每状态动作数直方图（桶：0,1-10,11-20,21-30,31-40,41-50,>50）
  const actHist: Record<string, number> = {}
  for (const c of actCounts) { const k = c === 0 ? '0' : c <= 10 ? '1-10' : c <= 20 ? '11-20' : c <= 30 ? '21-30' : c <= 40 ? '31-40' : c <= 50 ? '41-50' : '>50'; actHist[k] = (actHist[k] ?? 0) + 1 }
  const branchHist: Record<string, number> = {}
  for (const c of branchCounts) { const k = c === 1 ? '1' : c <= 2 ? '2' : c <= 4 ? '3-4' : c <= 8 ? '5-8' : c <= 16 ? '9-16' : c <= 32 ? '17-32' : '>32'; branchHist[k] = (branchHist[k] ?? 0) + 1 }
  let infCount = 0, policyNeg = 0
  for (let id = 0; id < total; id++) { if (sol.value[id] === Infinity) infCount++; if (sol.policy[id] < 0) policyNeg++ }

  // 最优策略下可达子图：从 startId 沿 π 动作转移 BFS
  const reach = new Uint8Array(total)
  const q: number[] = [sol.startId]
  reach[sol.startId] = 1
  let policyEdges = 0, policySelfLoops = 0
  for (let h = 0; h < q.length; h++) {
    const id = q[h]
    const p = sol.policy[id]
    if (p < 0) continue
    const n = nodes[id]
    for (let k = n.transStart[p]; k < n.transStart[p + 1]; k++) {
      const nx = n.nexts[k]
      policyEdges++
      if (nx === id) policySelfLoops++
      if (!reach[nx]) { reach[nx] = 1; q.push(nx) }
    }
  }
  const reachStates = q.length
  let reachAllActs = 0, reachAllTrans = 0, reachGoal = 0, reachInf = 0
  for (const id of q) {
    const n = nodes[id]
    reachAllActs += n.actions.length
    reachAllTrans += n.transStart[n.actions.length]
    if (n.state.targetHits.every((h) => h !== 'miss')) reachGoal++
    if (sol.value[id] === Infinity) reachInf++
  }
  // 策略图 SCC（迭代 Tarjan），分别对：全部有策略的状态、策略可达子图
  const tarjan = (ids: number[]): number[] => {
    const pos = new Int32Array(total).fill(-1)
    ids.forEach((id, i) => { pos[id] = i })
    const m = ids.length
    const idx = new Int32Array(m).fill(-1), low = new Int32Array(m), onStk = new Uint8Array(m)
    const stk: number[] = [], sizes: number[] = []
    let counter = 0
    const dfsV: number[] = [], dfsE: number[] = []
    const edgesOf = (i: number): { s: number; e: number; n: typeof nodes[number] } => {
      const n = nodes[ids[i]]; const p = sol.policy[ids[i]]
      return p < 0 ? { s: 0, e: 0, n } : { s: n.transStart[p], e: n.transStart[p + 1], n }
    }
    for (let s0 = 0; s0 < m; s0++) {
      if (idx[s0] !== -1) continue
      idx[s0] = low[s0] = counter++; stk.push(s0); onStk[s0] = 1; dfsV.push(s0); dfsE.push(edgesOf(s0).s)
      while (dfsV.length) {
        const v = dfsV[dfsV.length - 1]; const e = dfsE[dfsE.length - 1]
        const eo = edgesOf(v)
        if (e < eo.e) {
          dfsE[dfsE.length - 1] = e + 1
          const w = pos[eo.n.nexts[e]]
          if (w < 0) continue
          if (idx[w] === -1) { idx[w] = low[w] = counter++; stk.push(w); onStk[w] = 1; dfsV.push(w); dfsE.push(edgesOf(w).s) }
          else if (onStk[w]) { if (idx[w] < low[v]) low[v] = idx[w] }
        } else {
          dfsV.pop(); dfsE.pop()
          if (dfsV.length) { const p = dfsV[dfsV.length - 1]; if (low[v] < low[p]) low[p] = low[v] }
          if (low[v] === idx[v]) { let c = 0; while (true) { const w = stk.pop()!; onStk[w] = 0; c++; if (w === v) break } sizes.push(c) }
        }
      }
    }
    return sizes
  }
  const sccSummary = (sizes: number[]): Record<string, unknown> => {
    const big = sizes.filter((s) => s > 1).sort((a, b) => b - a)
    const hist: Record<string, number> = {}
    for (const s of sizes) { const k = s === 1 ? '1' : s <= 4 ? '2-4' : s <= 16 ? '5-16' : s <= 64 ? '17-64' : s <= 768 ? '65-768' : '>768'; hist[k] = (hist[k] ?? 0) + 1 }
    return { sccCount: sizes.length, singletons: sizes.length - big.length, nonTrivial: big.length, hist, top10: big.slice(0, 10), nodesInNonTrivial: big.reduce((a, b) => a + b, 0) }
  }
  const allIds = Array.from({ length: total }, (_, i) => i)
  const sccAll = sccSummary(tarjan(allIds))
  const sccReach = sccSummary(tarjan(q))
  const graphStats = {
    states: total, statesCreated: sol.states, goalStates, noActionNonGoal, actions: nActs, transitions: sol.transitions,
    actionsPerState: actDist, actionsPerStateHist: actHist, branchesPerAction: branchDist, branchesPerActionHist: branchHist,
    valueInfStates: infCount, policyNoneStates: policyNeg,
    policyReach: { states: reachStates, goalStates: reachGoal, infStates: reachInf, policyEdges, policySelfLoops, allActionsInReach: reachAllActs, allTransitionsInReach: reachAllTrans },
    policySccAll: sccAll, policySccReach: sccReach,
    actionsByKind: kindCount, lockVariantsByKind: kindLockCount,
    V0: sol.value[sol.startId], startPlansCount: sol.startPlans.length,
  }
  say(`[bench] statMs=${(performance.now() - tStat0).toFixed(0)}`)
  say(`[bench] graphStats ${JSON.stringify(graphStats)}`)
  const plan = extractPlan(sol)
  say(`[bench] plan solvable=${plan.solvable} steps=${plan.steps.length} expectedTotal=${plan.expectedTotal.toFixed(2)} first=${plan.steps.slice(0, 5).map((s) => s.action.label).join(' > ')}`)

  // 5. 内存分解（实测）：逐步释放解对象的各部分引用，gc 后看 heapUsed/arrayBuffers 差值
  const bufBytes = nodes[0].probs.buffer.byteLength + nodes[0].nexts.buffer.byteLength
  const gProbsCap = nodes[0].probs.buffer.byteLength / 8
  const distinctLabels = new Set<string>()
  let labelChars = 0
  for (const n of nodes) for (const e of n.actions) { if (!distinctLabels.has(e.action.label)) { distinctLabels.add(e.action.label); labelChars += e.action.label.length } }
  gc()
  const steps: { step: string; heapUsed: number; arrayBuffers: number; rss: number }[] = []
  const snap = (step: string): void => { gc(); const m = mem(); steps.push({ step, heapUsed: m.heapUsed, arrayBuffers: m.arrayBuffers, rss: m.rss }); say(`[bench] mem-step ${step}: ${memStr(m)}`) }
  snap('retained solution (after gc)')
  ;(sol as unknown as { startPlans: unknown }).startPlans = null
  for (const n of nodes) (n as unknown as { actions: unknown }).actions = null
  snap('drop actions ({action,cost} + MdpAction + label)')
  ;(sol as unknown as { sigs: unknown; idOf: unknown }).sigs = null
  ;(sol as unknown as { sigs: unknown; idOf: unknown }).idOf = null
  snap('drop sigs + idOf')
  for (const n of nodes) (n as unknown as { state: unknown }).state = null
  snap('drop AbstractState objects')
  for (const n of nodes) (n as unknown as { transStart: unknown }).transStart = null
  snap('drop per-node transStart Int32Array')
  for (const n of nodes) { (n as unknown as { probs: unknown; nexts: unknown }).probs = null; (n as unknown as { probs: unknown; nexts: unknown }).nexts = null }
  snap('drop probs/nexts subarray views (gProbs/gNexts buffers freed)')
  ;(sol as unknown as { nodes: unknown }).nodes = null
  snap('drop nodes array')
  ;(sol as unknown as { value: unknown; policy: unknown }).value = null
  ;(sol as unknown as { value: unknown; policy: unknown }).policy = null
  snap('drop value/policy')
  const deltas: Record<string, { heapMB: number; arrayBuffersMB: number }> = {}
  for (let i = 1; i < steps.length; i++) deltas[steps[i].step] = { heapMB: +MB(steps[i - 1].heapUsed - steps[i].heapUsed), arrayBuffersMB: +MB(steps[i - 1].arrayBuffers - steps[i].arrayBuffers) }
  const memory = {
    beforeSolve: memBeforeSolve, afterSolve: memAfterSolve, sampledPeakHeapUsed: peakHeap, sampledPeakRss: peakRss,
    gProbsCapacity: gProbsCap, gProbsUsed: sol.transitions, gProbsBytes: nodes[0]?.probs ? 0 : 0, gBuffersBytes: bufBytes,
    gProbsBytesCap: gProbsCap * 8, gNextsBytesCap: gProbsCap * 4, gProbsBytesUsed: sol.transitions * 8, gNextsBytesUsed: sol.transitions * 4,
    distinctLabels: distinctLabels.size, distinctLabelChars: labelChars,
    releaseSteps: steps, releaseDeltas: deltas,
  }
  say(`[bench] memory ${JSON.stringify(memory)}`)
  const cpuAll = process.cpuUsage(cpu0)
  say(`[bench] total wallMs=${(performance.now() - tAll0).toFixed(0)} cpuUserMs=${(cpuAll.user / 1000).toFixed(0)} cpuSysMs=${(cpuAll.system / 1000).toFixed(0)}`)
  writeFileSync(resolve(OUT, 'bench-result.json'), JSON.stringify({ timing, graphStats, memory, mdpLines: mdpLines.map((l) => ({ line: l.line, tMs: +(l.t - tSolve0).toFixed(0), heapUsed: l.mem.heapUsed, rss: l.mem.rss, external: l.mem.external })), plan: { solvable: plan.solvable, steps: plan.steps.length, expectedTotal: plan.expectedTotal } }, null, 2))
  writeFileSync(resolve(OUT, 'bench-log.txt'), log.join('\n') + '\n')
}

main().catch((e) => { console.error(e); process.exit(1) })
