/**
 * mdp2 整段基准：bench.ts 同输入（Warstaff 6 条 T1 + REAL_PRICES），跑 solveCandidates（3 候选），
 * 每候选含 plan / explain / moments / rollout。记录每候选 V0、轮数、CPU 分段，三候选合计 CPU，
 * 全程 heapUsed+arrayBuffers 峰值与 RSS 峰值，候选 1 的首步与旧值对照，rollout 与解析解的偏差。
 * 运行：node --expose-gc bench-out/bench2-all.cjs
 * 环境变量 MEM_GC=1：采样前强制 gc，量真实驻留。
 * author: wangjie
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import initSqlJs from 'sql.js'
import { loadGameData } from './desktop/src/shared/gamedb/load'
import { solveCandidates, type MdpCandidate } from './desktop/src/shared/craft-solver/mdp2/candidates'
import { BONE_VARIANTS } from './desktop/src/shared/craft-solver/catalog'
import { MDP_CURRENCY } from './desktop/src/shared/craft-solver/mdp/behaviors/shared'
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
  // 价格表按具体通货名铺平（solveCandidates 只认 prices 字典，缺价的动作会被剔除）
  const prices: Record<string, number> = { ...REAL_PRICES }
  for (const name of BONE_VARIANTS.map((b) => b.name)) prices[name] = realPriceFor(name)
  for (const name of Object.values(MDP_CURRENCY)) prices[name] = realPriceFor(name)
  for (const e of pools.essence) prices[e.essenceName] = realPriceFor(e.essenceName)

  gc()
  const base = live()
  say(`[b2a] before solve heapUsed+ab=${MB(base)}MB`)

  // 峰值采样：劫持 [mdp2] 调试行（建图结束一次、每轮一次）
  const gcSample = !!process.env.MEM_GC
  let peak = base
  let rssPeak = process.memoryUsage().rss
  const samples: { line: string; liveBytes: number; heapBytes: number; abBytes: number; rss: number }[] = []
  const origLog = console.log
  const sample = (line: string): void => {
    if (gcSample) gc()
    const m = process.memoryUsage()
    const l = m.heapUsed + m.arrayBuffers
    if (l > peak) peak = l
    if (m.rss > rssPeak) rssPeak = m.rss
    samples.push({ line, liveBytes: l, heapBytes: m.heapUsed, abBytes: m.arrayBuffers, rss: m.rss })
  }
  console.log = (...args: unknown[]) => {
    const line = args.map(String).join(' ')
    if (line.startsWith('[mdp2]')) {
      sample(line)
      origLog(`${line} | live=${MB(samples[samples.length - 1].liveBytes)}MB`)
    } else origLog(...args)
  }

  const cpuAllStart = process.cpuUsage()
  const tAll = performance.now()
  const perCandidate: { cpuUserMs: number; cpuSysMs: number; wallMs: number }[] = []
  let cpuMark = process.cpuUsage()
  let wallMark = performance.now()
  const { candidates, missingPrices } = solveCandidates(
    { state: blankState, targets, pools },
    {
      prices,
      homogenisingOk: true,
      max: 3,
      seed: 1,
      onCandidate: () => {
        const c = process.cpuUsage(cpuMark)
        perCandidate.push({ cpuUserMs: c.user / 1000, cpuSysMs: c.system / 1000, wallMs: performance.now() - wallMark })
        sample('[cand done]')
        cpuMark = process.cpuUsage()
        wallMark = performance.now()
      },
    },
  )
  const wallAll = performance.now() - tAll
  const cpuAllSeg = process.cpuUsage(cpuAllStart)
  console.log = origLog
  const after = live()
  if (after > peak) peak = after

  const REF = 40680.7976
  const REF_STEPS = '点金石 > 分裂石 > 崇高石 > 遗骨亵渎·古老'
  say(`[b2a] 候选数=${candidates.length} 缺价通货=${missingPrices.length ? missingPrices.join(',') : '无'}`)

  const dump = candidates.map((c: MdpCandidate, i: number) => {
    const cpu = perCandidate[i] ?? { cpuUserMs: NaN, cpuSysMs: NaN, wallMs: NaN }
    const rel = Math.abs(c.expectedCost - REF) / REF
    say(`[b2a] 候选${i + 1} without=[${c.without.join(',')}] V0=${c.expectedCost.toFixed(4)} 轮数=${c.rounds} 收敛=${c.converged}`)
    say(`[b2a]   CPU user=${cpu.cpuUserMs.toFixed(0)}ms sys=${cpu.cpuSysMs.toFixed(0)}ms wall=${cpu.wallMs.toFixed(0)}ms`)
    say(`[b2a]   分段 建图=${c.stats.buildMs} 物化=${c.stats.materializeMs.toFixed(0)} 评估=${c.stats.evaluateMs.toFixed(0)} 改进=${c.stats.improveMs.toFixed(0)} solve合计=${c.stats.solveMs.toFixed(0)} plan=${c.stats.planMs.toFixed(0)} explain=${c.stats.explainMs.toFixed(0)} rollout=${c.stats.rolloutMs.toFixed(0)} moments=${c.stats.momentsMs.toFixed(0)}`)
    say(`[b2a]   热启动 沿用=${c.stats.warmKept} 改选=${c.stats.warmPicked}`)
    say(`[b2a]   详解 阶段数=${c.explain.stages.length} costSum=${c.explain.costSum.toFixed(4)} 恒等式相对差=${(Math.abs(c.explain.costSum - c.explain.expectedTotal) / c.explain.expectedTotal).toExponential(3)} 账单条目=${c.explain.bill.length}`)
    const tN = c.explain.stages[0]?.targetHitRates.length ?? 0
    const net = new Array<number>(tN).fill(0)
    for (const st of c.explain.stages) for (let k = 0; k < tN; k++) net[k] += st.uses * (st.targetGainRates[k] - st.targetLossRates[k])
    say(`[b2a]   每目标净命中(gain−loss) ${JSON.stringify(net.map((x) => +x.toFixed(9)))}`)
    const m = c.moments
    const relMean = Math.abs(m.cost.sampled.mean - m.cost.exact.mean) / m.cost.exact.mean
    const relMeanOps = Math.abs(m.ops.sampled.mean - m.ops.exact.mean) / m.ops.exact.mean
    say(`[b2a]   成本 精确 mean=${m.cost.exact.mean.toFixed(2)} sd=${m.cost.exact.sd.toFixed(2)}`)
    say(`[b2a]   成本 抽样(${m.runs}次, ${m.steps}步) mean=${m.cost.sampled.mean.toFixed(2)} P10=${m.cost.sampled.p10.toFixed(2)} P50=${m.cost.sampled.p50.toFixed(2)} P90=${m.cost.sampled.p90.toFixed(2)}`)
    say(`[b2a]   次数 精确 mean=${m.ops.exact.mean.toFixed(2)} sd=${m.ops.exact.sd.toFixed(2)}`)
    say(`[b2a]   次数 抽样 mean=${m.ops.sampled.mean.toFixed(2)} P10=${m.ops.sampled.p10.toFixed(2)} P50=${m.ops.sampled.p50.toFixed(2)} P90=${m.ops.sampled.p90.toFixed(2)}`)
    say(`[b2a]   均值对拍 成本=${(relMean * 100).toFixed(2)}% 次数=${(relMeanOps * 100).toFixed(2)}%`)
    if (i === 0) {
      say(`[b2a]   前 20 次 rollout 成本 ${JSON.stringify(m.head.map((x) => +x.toFixed(4)))}`)
      const steps = c.plan.steps.slice(0, 4).map((st) => st.action.label).join(' > ')
      say(`[b2a]   首步序列 ${steps}`)
      say(`[b2a]   参考序列 ${REF_STEPS}`)
      say(`[b2a]   V0 相对差=${rel.toExponential(3)}（验收线 1e-5，参考 ${REF}）`)
      say(`[b2a]   步详情 ${JSON.stringify(c.plan.steps.slice(0, 6).map((st) => ({ label: st.action.label, V: +st.expectedTriesHere.toFixed(2), forwardProb: +st.forwardProb.toFixed(6) })))}`)
      say(`[b2a]   账单前 6 ${JSON.stringify(c.explain.bill.slice(0, 6).map((b) => ({ c: b.currency, n: +b.count.toFixed(3) })))}`)
    }
    return {
      index: i + 1, without: c.without, V0: c.expectedCost, relToRef: rel, rounds: c.rounds, converged: c.converged,
      cpu, stats: c.stats, stages: c.explain.stages.length, costSum: c.explain.costSum,
      // 每阶段的目标命中/得失率与去向，验收 4 的详解口径
      stageRates: c.explain.stages.map((st) => ({
        kind: st.kind, gen: st.gen, uses: st.uses,
        targetHitRates: st.targetHitRates, targetGainRates: st.targetGainRates, targetLossRates: st.targetLossRates,
        outcome: st.outcome,
      })),
      // 每目标净命中 = Σ uses×(gain − loss)，恒等于 1
      netHitPerTarget: c.explain.stages.reduce(
        (acc, st) => acc.map((v, k) => v + st.uses * (st.targetGainRates[k] - st.targetLossRates[k])),
        new Array(c.explain.stages[0]?.targetHitRates.length ?? 0).fill(0) as number[],
      ),
      identityRel: Math.abs(c.explain.costSum - c.explain.expectedTotal) / c.explain.expectedTotal,
      moments: c.moments,
      rolloutMeanRel: relMean, rolloutOpsMeanRel: relMeanOps,
      firstSteps: c.plan.steps.slice(0, 6).map((st) => ({ label: st.action.label, v: st.expectedTriesHere, forwardProb: st.forwardProb })),
      bill: c.explain.bill.slice(0, 10),
    }
  })

  const cpuAll = process.cpuUsage(cpu0)
  say(`[b2a] 三候选合计 CPU user=${(cpuAllSeg.user / 1000).toFixed(0)}ms sys=${(cpuAllSeg.system / 1000).toFixed(0)}ms wall=${wallAll.toFixed(0)}ms（验收线：候选1 ≤6000ms、合计 ≤15000ms；共用一张图后目标 ≤9000ms）`)
  say(`[b2a] 全程（含加载 game.db）CPU user=${(cpuAll.user / 1000).toFixed(0)}ms sys=${(cpuAll.system / 1000).toFixed(0)}ms`)
  say(`[b2a] 内存 heapUsed+ab 基线=${MB(base)}MB 峰值=${MB(peak)}MB 增量=${MB(peak - base)}MB 结束=${MB(after)}MB（验收线 60MB）`)
  say(`[b2a] RSS 峰值=${MB(rssPeak)}MB 采样口径=${gcSample ? '强制gc后驻留' : '瞬时'}`)

  writeFileSync(resolve(OUT, 'bench2-all.json'), JSON.stringify({
    ref: REF, refSteps: REF_STEPS, missingPrices,
    candidates: dump,
    totalCpuUserMs: cpuAllSeg.user / 1000, totalCpuSysMs: cpuAllSeg.system / 1000, totalWallMs: wallAll,
    allCpuUserMs: cpuAll.user / 1000,
    memBaseBytes: base, memPeakBytes: peak, memAfterBytes: after, rssPeakBytes: rssPeak, gcSample,
    samples,
  }, null, 2))
  writeFileSync(resolve(OUT, 'bench2-all-log.txt'), log.join('\n') + '\n')
}
main().catch((e) => { console.error(e); process.exit(1) })
