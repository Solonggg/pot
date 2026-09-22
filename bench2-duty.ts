/**
 * mdp2 占空比基准（验收 4）：用 solveCandidatesSliced 按给定节拍跑三候选整段，
 * 进程内每 100ms 用 process.cpuUsage() 采样，窗口占比 = 该窗口 CPU 毫秒 / 墙钟毫秒，
 * 这正是 Activity Monitor 的口径。采样定时器与工作片同线程，会被工作片推迟，
 * 被推迟的窗口墙钟变长、CPU 也按实算，比值照实记录，不做任何补偿。
 *
 * 节拍从环境变量取：DUTY_WORK / DUTY_REST（默认 20 / 60）。
 * 启动段（进程起点 → 求解开始，含 sql.js 与 game.db 加载）单独统计。
 * 运行：DUTY_WORK=20 DUTY_REST=60 node bench-out/bench2-duty.cjs
 * author: wangjie
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import initSqlJs from 'sql.js'
import { loadGameData } from './desktop/src/shared/gamedb/load'
import { solveCandidatesSliced } from './desktop/src/shared/craft-solver/mdp2/candidates'
import { BONE_VARIANTS } from './desktop/src/shared/craft-solver/catalog'
import { MDP_CURRENCY } from './desktop/src/shared/craft-solver/mdp/behaviors/shared'
import type { CraftItemState, CraftRoutePools, SolEssence, SolMod, TargetAffixSpec } from './desktop/src/shared/craft-solver'

const ROOT = __dirname.endsWith('bench-out') ? resolve(__dirname, '..') : __dirname
const OUT = resolve(ROOT, 'bench-out')
mkdirSync(OUT, { recursive: true })

const WORK_MS = Number(process.env.DUTY_WORK ?? 20)
const REST_MS = Number(process.env.DUTY_REST ?? 60)
const SAMPLE_MS = 100

interface Window { tMs: number; wallMs: number; cpuMs: number; ratio: number; phase: 'startup' | 'solve' }

const windows: Window[] = []
let phase: 'startup' | 'solve' = 'startup'
let lastCpu = process.cpuUsage()
let lastT = performance.now()
const timer = setInterval(() => {
  const now = performance.now()
  const cu = process.cpuUsage()
  const cpuMs = (cu.user - lastCpu.user + cu.system - lastCpu.system) / 1000
  const wallMs = now - lastT
  lastCpu = cu
  lastT = now
  if (wallMs > 0) windows.push({ tMs: now, wallMs, cpuMs, ratio: cpuMs / wallMs, phase })
}, SAMPLE_MS)
timer.unref?.()

const quantile = (sorted: number[], q: number): number => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1)))] : NaN)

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
  const prices: Record<string, number> = { ...REAL_PRICES }
  for (const name of BONE_VARIANTS.map((b) => b.name)) prices[name] = realPriceFor(name)
  for (const name of Object.values(MDP_CURRENCY)) prices[name] = realPriceFor(name)
  for (const e of pools.essence) prices[e.essenceName] = realPriceFor(e.essenceName)

  // —— 启动段：进程起点 → 求解开始 ——
  const startupWall = performance.now()
  const startupCpuRaw = process.cpuUsage()
  const startupCpu = (startupCpuRaw.user + startupCpuRaw.system) / 1000
  phase = 'solve'

  const cpuSolve0 = process.cpuUsage()
  const wallSolve0 = performance.now()
  let progressTicks = 0
  // 让出点之间的间隔：超过 25ms 的记下来，用来找没分块的长循环（GC 停顿也会落在这里）
  const gaps: { phase: string; ms: number; tMs: number }[] = []
  let lastYield = process.cpuUsage()
  const { candidates } = await solveCandidatesSliced(
    { state: blankState, targets, pools },
    {
      prices, homogenisingOk: true, max: 3, seed: 1,
      workMs: WORK_MS, restMs: REST_MS,
      onProgress: (p) => {
        progressTicks++
        const cu = process.cpuUsage()
        const d = (cu.user - lastYield.user + cu.system - lastYield.system) / 1000
        if (d > 25) gaps.push({ phase: p.phase, ms: d, tMs: performance.now() })
        lastYield = cu
      },
    },
  )
  const wallSolve = performance.now() - wallSolve0
  const cpuSolveSeg = process.cpuUsage(cpuSolve0)
  const cpuSolve = (cpuSolveSeg.user + cpuSolveSeg.system) / 1000
  clearInterval(timer)

  const startupWindows = windows.filter((w) => w.phase === 'startup')
  const solveWindows = windows.filter((w) => w.phase === 'solve')
  const ratios = solveWindows.map((w) => w.ratio).sort((a, b) => a - b)
  const over30 = solveWindows.filter((w) => w.ratio > 0.3)
  const startupOver30 = startupWindows.filter((w) => w.ratio > 0.3)

  say(`[duty] 节拍 work=${WORK_MS}ms rest=${REST_MS}ms 采样间隔=${SAMPLE_MS}ms 让出点=${progressTicks}`)
  say(`[duty] 候选数=${candidates.length} V0=${candidates.map((c) => c.expectedCost.toFixed(4)).join(' / ')}`)
  say(`[duty] 启动段（进程起点→求解开始，含 sql.js + game.db）墙钟=${startupWall.toFixed(0)}ms CPU=${startupCpu.toFixed(0)}ms 占比=${(startupCpu / startupWall * 100).toFixed(1)}%`)
  say(`[duty] 启动段窗口数=${startupWindows.length} 最大=${(Math.max(0, ...startupWindows.map((w) => w.ratio)) * 100).toFixed(1)}% 超30%窗口=${startupOver30.length}`)
  say(`[duty] 求解段 墙钟=${wallSolve.toFixed(0)}ms CPU=${cpuSolve.toFixed(0)}ms（user=${(cpuSolveSeg.user / 1000).toFixed(0)} sys=${(cpuSolveSeg.system / 1000).toFixed(0)}）整体占比=${(cpuSolve / wallSolve * 100).toFixed(1)}%`)
  say(`[duty] 求解段窗口数=${solveWindows.length} 最大=${(quantile(ratios, 1) * 100).toFixed(1)}% p99=${(quantile(ratios, 0.99) * 100).toFixed(1)}% p50=${(quantile(ratios, 0.5) * 100).toFixed(1)}% 超30%窗口=${over30.length}`)
  if (over30.length) {
    const worst = [...over30].sort((a, b) => b.ratio - a.ratio).slice(0, 5)
    for (const w of worst) say(`[duty]   超线窗口 t=${w.tMs.toFixed(0)}ms 墙钟=${w.wallMs.toFixed(1)}ms CPU=${w.cpuMs.toFixed(1)}ms 占比=${(w.ratio * 100).toFixed(1)}%`)
  }
  say(`[duty] 全程（启动+求解）任意窗口最大=${(Math.max(...windows.map((w) => w.ratio)) * 100).toFixed(1)}% 超30%窗口=${startupOver30.length + over30.length}/${windows.length}`)
  say(`[duty] 让出点之间 CPU 超 25ms 的片段=${gaps.length} 合计=${gaps.reduce((s, x) => s + x.ms, 0).toFixed(0)}ms`)
  const byPhase = new Map<string, { n: number; ms: number; max: number }>()
  for (const gp of gaps) {
    const e = byPhase.get(gp.phase) ?? { n: 0, ms: 0, max: 0 }
    e.n++; e.ms += gp.ms; e.max = Math.max(e.max, gp.ms)
    byPhase.set(gp.phase, e)
  }
  for (const [k, v] of [...byPhase.entries()].sort((a, b) => b[1].ms - a[1].ms)) {
    say(`[duty]   长片段 phase=${k} 次数=${v.n} 合计=${v.ms.toFixed(0)}ms 最长=${v.max.toFixed(0)}ms`)
  }

  const tag = `${WORK_MS}-${REST_MS}`
  writeFileSync(resolve(OUT, `bench2-duty-${tag}.json`), JSON.stringify({
    workMs: WORK_MS, restMs: REST_MS, sampleMs: SAMPLE_MS, progressTicks,
    v0: candidates.map((c) => c.expectedCost),
    startup: {
      wallMs: startupWall, cpuMs: startupCpu, ratio: startupCpu / startupWall,
      windows: startupWindows.length, maxRatio: Math.max(0, ...startupWindows.map((w) => w.ratio)), over30: startupOver30.length,
    },
    solve: {
      wallMs: wallSolve, cpuMs: cpuSolve, ratio: cpuSolve / wallSolve,
      windows: solveWindows.length, maxRatio: quantile(ratios, 1), p99: quantile(ratios, 0.99), p50: quantile(ratios, 0.5), over30: over30.length,
    },
    allWindows: windows,
  }, null, 2))
  writeFileSync(resolve(OUT, `bench2-duty-${tag}-log.txt`), log.join('\n') + '\n')
}
main().catch((e) => { console.error(e); process.exit(1) })
