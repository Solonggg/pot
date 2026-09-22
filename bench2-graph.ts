/**
 * mdp2 模板化建图 vs 旧 solveMdp 建图的全图对拍（6 条 T1 Warstaff，输入与价格表同 bench.ts）。
 * 逐状态逐动作比较：状态集合（按 packed）、每状态动作数、每 (状态,动作) 的 (后继集合, 概率)、成本。
 * 同时记录新建图耗时、内存、模板数、差向量数、各 TypedArray 字节数。
 *
 * 环境变量：GRAPH_MODE=new 只跑新建图（干净的内存口径）；默认 both（新建图 + 旧建图对拍）。
 *           GRAPH_KEY=0 关掉模板键复用。
 * 运行：esbuild 打包后 bench-out/run.sh <日志名> bench-out/bench2-graph.cjs
 * author: wangjie
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import initSqlJs from 'sql.js'
import { loadGameData } from './desktop/src/shared/gamedb/load'
import { solveMdp } from './desktop/src/shared/craft-solver/mdp/solve'
import { mdpCostItems } from './desktop/src/shared/craft-solver/mdp/cost'
import { packState } from './desktop/src/shared/craft-solver/mdp/state'
import { buildGraph, decodeAction, readTransitions } from './desktop/src/shared/craft-solver/mdp2/graph'
import type { CraftItemState, CraftRoutePools, SolEssence, SolMod, TargetAffixSpec } from './desktop/src/shared/craft-solver'

const ROOT = __dirname.endsWith('bench-out') ? resolve(__dirname, '..') : __dirname
const OUT = resolve(ROOT, 'bench-out')
mkdirSync(OUT, { recursive: true })

const MB = (n: number): string => (n / 1024 / 1024).toFixed(2)
const gc = (): void => { if (global.gc) { global.gc(); global.gc() } }
const memStr = (): string => {
  const m = process.memoryUsage()
  return `heapUsed=${MB(m.heapUsed)} ab=${MB(m.arrayBuffers)} rss=${MB(m.rss)}`
}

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
  const log: string[] = []
  const say = (s: string): void => { console.log(s); log.push(s) }
  const out: Record<string, unknown> = {}
  const flush = (): void => {
    writeFileSync(resolve(OUT, 'bench2-graph.json'), JSON.stringify(out, null, 2))
    writeFileSync(resolve(OUT, 'bench2-graph-log.txt'), log.join('\n') + '\n')
  }

  // 1. 与 bench.ts 完全相同的 6T1 Warstaff 输入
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
    baseCode: 'Warstaff', itemLevel: 82, rarity: 'normal', corrupted: false,
    prefix: [], suffix: [], sockets: [], craftedUsed: false, desecratedUsed: false,
  }
  const costOf = (a: Parameters<typeof mdpCostItems>[0]): number =>
    mdpCostItems(a, targets, pools, 'Warstaff').reduce((s, it) => s + it.count * realPriceFor(it.currency), 0)
  const input = { state: blankState, targets, pools }

  const mode = process.env.GRAPH_MODE ?? 'both'
  const keyReuse = process.env.GRAPH_KEY !== '0'

  // 2. 新建图（干净进程口径：建图前后各采一次）
  gc()
  const m0 = process.memoryUsage()
  say(`[b2g] before build ${memStr()} keyReuse=${keyReuse}`)
  const tb = performance.now()
  const keyCacheSize = process.env.GRAPH_KEYCAP ? Number(process.env.GRAPH_KEYCAP) : undefined
  const g = buildGraph(input, { costOf, homogenisingOk: true, keyReuse, keyCacheSize })
  const buildWallMs = performance.now() - tb
  const m1 = process.memoryUsage()
  gc()
  const m2 = process.memoryUsage()
  say(`[b2g] new build wallMs=${buildWallMs.toFixed(0)} ${memStr()}`)
  say(`[b2g] new stats ${JSON.stringify(g.stats)}`)
  out.newGraph = {
    keyReuse,
    buildWallMs: +buildWallMs.toFixed(0),
    stats: g.stats,
    memDeltaAfterBuildMB: { heapUsed: +MB(m1.heapUsed - m0.heapUsed), arrayBuffers: +MB(m1.arrayBuffers - m0.arrayBuffers), sum: +MB(m1.heapUsed - m0.heapUsed + m1.arrayBuffers - m0.arrayBuffers) },
    memDeltaAfterGcMB: { heapUsed: +MB(m2.heapUsed - m0.heapUsed), arrayBuffers: +MB(m2.arrayBuffers - m0.arrayBuffers), sum: +MB(m2.heapUsed - m0.heapUsed + m2.arrayBuffers - m0.arrayBuffers) },
    bytesMB: Object.fromEntries(Object.entries(g.stats.bytes).map(([k, v]) => [k, +MB(v)])),
  }
  flush()
  if (mode === 'new') { say('[b2g] mode=new，跳过旧建图对拍'); flush(); return }

  // 3. 旧建图（maxIter=0：只建图 + 一遍贪心，不跑策略迭代）
  const to = performance.now()
  const sol = solveMdp(input, { costOf, homogenisingOk: true, maxIter: 0 })
  const oldWallMs = performance.now() - to
  say(`[b2g] old solveMdp(maxIter=0) wallMs=${oldWallMs.toFixed(0)} states=${sol.nodes.length} ${memStr()}`)

  // 4. 逐状态逐动作对拍
  const oldIdOf = new Map<number, number>()
  for (let id = 0; id < sol.nodes.length; id++) oldIdOf.set(packState(sol.nodes[id].state), id)
  const cmp = {
    oldStates: sol.nodes.length,
    newStates: g.stateCount,
    stateSetEqual: false,
    statesOnlyInOld: 0,
    statesOnlyInNew: 0,
    actionCountMismatch: 0,
    branchCountMismatch: 0,
    nextSetMismatch: 0,
    maxProbRelDiff: 0,
    probMismatch: 0,
    maxCostRelDiff: 0,
    costMismatch: 0,
    actionFieldMismatch: 0,
    labelMismatch: 0,
    comparedActions: 0,
    comparedBranches: 0,
    samples: [] as string[],
  }
  const newIdOf = new Map<number, number>()
  for (let id = 0; id < g.stateCount; id++) newIdOf.set(g.packed[id], id)
  for (const p of oldIdOf.keys()) if (!newIdOf.has(p)) cmp.statesOnlyInOld++
  for (const p of newIdOf.keys()) if (!oldIdOf.has(p)) cmp.statesOnlyInNew++
  cmp.stateSetEqual = cmp.statesOnlyInOld === 0 && cmp.statesOnlyInNew === 0

  const outNext = new Int32Array(512)
  const outProb = new Float64Array(512)
  const note = (s: string): void => { if (cmp.samples.length < 20) cmp.samples.push(s) }
  for (let nid = 0; nid < g.stateCount; nid++) {
    const packedV = g.packed[nid]
    const oid = oldIdOf.get(packedV)
    if (oid == null) continue
    const node = sol.nodes[oid]
    const na = g.actStart[nid + 1] - g.actStart[nid]
    const oa = node ? node.actions.length : 0
    if (na !== oa) { cmp.actionCountMismatch++; note(`state packed=${packedV} 动作数 old=${oa} new=${na}`); continue }
    for (let j = 0; j < na; j++) {
      cmp.comparedActions++
      const ai = g.actStart[nid] + j
      const n = readTransitions(g, nid, j, outNext, outProb)
      const t0 = node.transStart[j]
      const t1 = node.transStart[j + 1]
      if (n !== t1 - t0) { cmp.branchCountMismatch++; note(`state=${packedV} act=${j} 分支数 old=${t1 - t0} new=${n}`); continue }
      cmp.comparedBranches += n
      // 按后继 packed 建 map 后比对（两边排序口径不同：旧按 id，新按差向量 id）
      const om = new Map<number, number>()
      for (let k = t0; k < t1; k++) om.set(packState(sol.nodes[node.nexts[k]].state), node.probs[k])
      let bad = false
      for (let k = 0; k < n; k++) {
        const np = g.packed[outNext[k]]
        const op = om.get(np)
        if (op == null) { bad = true; break }
        const a = op
        const b = outProb[k]
        if (a !== b) {
          const rel = Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b))
          if (rel > cmp.maxProbRelDiff) cmp.maxProbRelDiff = rel
          if (rel > 1e-11) { cmp.probMismatch++; note(`state=${packedV} act=${j} prob rel=${rel.toExponential(2)} old=${a} new=${b}`) }
        }
      }
      if (bad) { cmp.nextSetMismatch++; note(`state=${packedV} act=${j} 后继集合不一致`); continue }
      const oc = node.actions[j].cost
      const nc = g.actCostAt(ai)
      if (oc !== nc) {
        const rel = Math.abs(oc - nc) / Math.max(1e-300, Math.abs(oc))
        if (rel > cmp.maxCostRelDiff) cmp.maxCostRelDiff = rel
        if (rel > 1e-6) { cmp.costMismatch++; note(`state=${packedV} act=${j} cost old=${oc} new=${nc}`) }
      }
      const oact = node.actions[j].action
      const nact = decodeAction(g, ai)
      if (oact.kind !== nact.kind || oact.gen !== nact.gen || (oact.minFloor ?? 0) !== (nact.minFloor ?? 0)
        || !!oact.greater !== !!nact.greater || !!oact.homogenising !== !!nact.homogenising
        || oact.removal !== nact.removal || (oact.annulCount ?? 0) !== (nact.annulCount ?? 0)
        || !!oact.lock !== !!nact.lock || !!oact.echoes !== !!nact.echoes || oact.targetId !== nact.targetId) {
        cmp.actionFieldMismatch++
        note(`state=${packedV} act=${j} 动作字段 old=${JSON.stringify(oact)} new=${JSON.stringify(nact)}`)
      }
      if (oact.label !== nact.label) { cmp.labelMismatch++; note(`state=${packedV} act=${j} label old=${oact.label} new=${nact.label}`) }
    }
  }
  const ok = cmp.stateSetEqual && cmp.actionCountMismatch === 0 && cmp.branchCountMismatch === 0
    && cmp.nextSetMismatch === 0 && cmp.probMismatch === 0 && cmp.costMismatch === 0
    && cmp.actionFieldMismatch === 0 && cmp.labelMismatch === 0
  out.compare = { ...cmp, ok, oldBuildWallMs: +oldWallMs.toFixed(0), oldBuildMsFromDebug: null }
  say(`[b2g] compare ok=${ok} ${JSON.stringify({ ...cmp, samples: cmp.samples.length })}`)
  if (cmp.samples.length) say(`[b2g] samples\n${cmp.samples.join('\n')}`)
  flush()
}

main().catch((e) => { console.error(e); process.exit(1) })
