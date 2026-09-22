/**
 * mdp2 策略迭代基准：bench.ts 同输入（Warstaff 6 条 T1 + REAL_PRICES），跑新内核 solve，
 * 记录 V0、沿最优策略前 4 步动作文案、轮数、CPU 分段、建图/物化/评估/改进耗时、
 * heapUsed+arrayBuffers 峰值。
 * 运行：node --expose-gc bench-out/bench2-solve.cjs
 * author: wangjie
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import initSqlJs from 'sql.js'
import { loadGameData } from './desktop/src/shared/gamedb/load'
import { mdpCostItems } from './desktop/src/shared/craft-solver/mdp/cost'
import { solve } from './desktop/src/shared/craft-solver/mdp2/solve'
import { decodeAction, readTransitions } from './desktop/src/shared/craft-solver/mdp2/graph'
import { decodeState, F_HIT0 } from './desktop/src/shared/craft-solver/mdp2/states'
import type { CraftItemState, CraftRoutePools, SolEssence, SolMod, TargetAffixSpec } from './desktop/src/shared/craft-solver'

const ROOT = __dirname.endsWith('bench-out') ? resolve(__dirname, '..') : __dirname
const OUT = resolve(ROOT, 'bench-out')
mkdirSync(OUT, { recursive: true })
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
  const cpu0 = process.cpuUsage()
  const log: string[] = []
  const say = (s: string): void => { console.log(s); log.push(s) }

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

  gc()
  const base = live()
  say(`[b2s] before solve heapUsed+ab=${MB(base)}MB`)

  // 峰值采样：劫持 [mdp2] 调试行（建图结束一次、每轮一次）
  // MEM_GC=1：采样前强制 gc，量的是真实驻留（会拖慢 CPU，单独跑一次用）
  const gcSample = !!process.env.MEM_GC
  let peak = base
  const samples: { line: string; liveBytes: number; rss: number }[] = []
  const origLog = console.log
  console.log = (...args: unknown[]) => {
    const line = args.map(String).join(' ')
    if (line.startsWith('[mdp2]')) {
      if (gcSample) gc()
      const l = live()
      if (l > peak) peak = l
      samples.push({ line, liveBytes: l, rss: process.memoryUsage().rss })
      origLog(`${line} | live=${MB(l)}MB`)
    } else origLog(...args)
  }

  const cpuS0 = process.cpuUsage()
  const tS0 = performance.now()
  const sol = solve(
    { state: blankState, targets, pools },
    { costOf: (a) => mdpCostItems(a, targets, pools, 'Warstaff').reduce((s, it) => s + it.count * realPriceFor(it.currency), 0), homogenisingOk: true },
  )
  const wallMs = performance.now() - tS0
  const cpuS = process.cpuUsage(cpuS0)
  console.log = origLog
  const after = live()
  if (after > peak) peak = after

  const V0 = sol.value[sol.startId]
  const REF = 40680.7976
  say(`[b2s] states=${sol.graph.stateCount} actions=${sol.graph.actionCount} nnz=${sol.stats.nnz} converged=${sol.converged} rounds=${sol.rounds}`)
  say(`[b2s] V0=${V0.toFixed(4)} 参考=${REF} 相对差=${(Math.abs(V0 - REF) / REF).toExponential(3)}（验收线 1e-5）`)
  say(`[b2s] wallMs=${wallMs.toFixed(0)} cpuUserMs=${(cpuS.user / 1000).toFixed(0)} cpuSysMs=${(cpuS.system / 1000).toFixed(0)}`)
  say(`[b2s] 分段 buildMs=${sol.stats.buildMs} 物化=${sol.stats.materializeMs.toFixed(0)} 评估=${sol.stats.evaluateMs.toFixed(0)} 改进=${sol.stats.improveMs.toFixed(0)} 其它=${(wallMs - sol.stats.buildMs - sol.stats.materializeMs - sol.stats.evaluateMs - sol.stats.improveMs).toFixed(0)}`)
  say(`[b2s] 内存 heapUsed+ab 基线=${MB(base)}MB 峰值=${MB(peak)}MB 增量=${MB(peak - base)}MB 结束=${MB(after)}MB（验收线 60MB）`)
  say(`[b2s] 图字节 ${JSON.stringify(sol.stats.bytes)}`)

  // —— 沿最优策略走 4 步（plan.ts 的主线规则：优先命中新目标的分支，否则取 V 最小的非自环后继） ——
  const g = sol.graph
  const layout = g.layout
  const fld = new Int32Array(layout.fieldCount)
  const hitCount = (id: number): number => {
    decodeState(layout, g.packed[id], fld)
    let c = 0
    for (let k = 0; k < layout.targetCount; k++) if (fld[F_HIT0 + k] !== 0) c++
    return c
  }
  const outNext = new Int32Array(512)
  const outProb = new Float64Array(512)
  const steps: { label: string; v: number; forwardProb: number }[] = []
  {
    let id = sol.startId
    const seen = new Set<number>()
    for (let s = 0; s < 4; s++) {
      const j = sol.policy[id]
      if (j < 0 || seen.has(id)) break
      seen.add(id)
      const cnt = readTransitions(g, id, j, outNext, outProb)
      const cur = hitCount(id)
      let forwardProb = 0
      let nextId = -1
      let bestV = Infinity
      for (let k = 0; k < cnt; k++) if (hitCount(outNext[k]) > cur) forwardProb += outProb[k]
      for (let k = 0; k < cnt; k++) {
        const nx = outNext[k]
        if (forwardProb > 0 ? hitCount(nx) <= cur : nx === id) continue
        if (sol.value[nx] < bestV) { bestV = sol.value[nx]; nextId = nx }
      }
      steps.push({ label: decodeAction(g, g.actStart[id] + j).label, v: sol.value[id], forwardProb })
      if (nextId < 0) break
      id = nextId
    }
  }
  const firstSteps = steps.map((s) => s.label).join(' > ')
  say(`[b2s] 首步序列 ${firstSteps}`)
  say(`[b2s] 参考序列 点金石 > 分裂石 > 崇高石 > 遗骨亵渎·古老`)
  say(`[b2s] 步详情 ${JSON.stringify(steps.map((s) => ({ label: s.label, V: +s.v.toFixed(2), forwardProb: +s.forwardProb.toFixed(6) })))}`)

  for (const r of sol.stats.rounds) {
    say(`[b2s] round mat=${r.materializeMs.toFixed(0)} eval=${r.evaluateMs.toFixed(0)} imp=${r.improveMs.toFixed(0)} switches=${r.switches} V0=${r.v0.toFixed(4)} vRel=${Number.isFinite(r.vRel) ? r.vRel.toExponential(2) : 'inf'} blocks=${r.blocks} maxBlock=${r.maxBlock} iters=${r.bicgstabIters} fb=${r.fallbacks}`)
  }
  const cpuAll = process.cpuUsage(cpu0)
  say(`[b2s] 全程 cpuUserMs=${(cpuAll.user / 1000).toFixed(0)} cpuSysMs=${(cpuAll.system / 1000).toFixed(0)}`)
  writeFileSync(resolve(OUT, 'bench2-solve.json'), JSON.stringify({
    V0, ref: REF, relDiff: Math.abs(V0 - REF) / REF, converged: sol.converged, rounds: sol.rounds,
    wallMs, cpuUserMs: cpuS.user / 1000, cpuSysMs: cpuS.system / 1000,
    buildMs: sol.stats.buildMs, materializeMs: sol.stats.materializeMs, evaluateMs: sol.stats.evaluateMs, improveMs: sol.stats.improveMs,
    nnz: sol.stats.nnz, bytes: sol.stats.bytes,
    memBaseBytes: base, memPeakBytes: peak, memAfterBytes: after,
    firstSteps: steps, roundStats: sol.stats.rounds, samples,
  }, null, 2))
  writeFileSync(resolve(OUT, 'bench2-solve-log.txt'), log.join('\n') + '\n')
}
main().catch((e) => { console.error(e); process.exit(1) })
