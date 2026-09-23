/**
 * 实验：粗模型（不分档）求解 → 策略提升到分档模型 → 作为热启动。
 * 量：粗模型建图+求解 CPU、提升策略在精确模型上的 V0（首个可用方案）、热启动后的轮数与 CPU、提升策略的起点可达状态数。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import initSqlJs from 'sql.js'
import { loadGameData } from '../../src/shared/gamedb/load'
import { buildGraph, forEachTransition, type MdpGraph } from '../../src/shared/craft-solver/mdp2/graph'
import { solveGraph, SolveWorkspace } from '../../src/shared/craft-solver/mdp2/solve'
import { decodeState, encodeState } from '../../src/shared/craft-solver/mdp2/states'
import { mdpCostItems } from '../../src/shared/craft-solver/mdp/cost'
import type { MdpAction } from '../../src/shared/craft-solver/mdp/actions'
import { buildBenchCase } from './case'

const DESKTOP = resolve(__dirname, '../..')
const REPO = resolve(DESKTOP, '..')
const cpuMs = (a: NodeJS.CpuUsage): number => (a.user + a.system) / 1000

function reach(g: MdpGraph, policy: Int32Array): number {
  const seen = new Uint8Array(g.stateCount)
  const stack = [g.startId]
  seen[g.startId] = 1
  let n = 0
  while (stack.length) {
    const s = stack.pop()!
    n++
    const j = policy[s]
    if (j < 0) continue
    forEachTransition(g, s, g.actStart[s] + j, (t) => { if (t >= 0 && !seen[t]) { seen[t] = 1; stack.push(t) } })
  }
  return n
}

async function main(): Promise<void> {
  const SQL = await initSqlJs({ wasmBinary: readFileSync(resolve(DESKTOP, 'resources/sql-wasm.wasm')) })
  const db = new SQL.Database(readFileSync(resolve(REPO, 'shared/data/game.db')))
  const data = loadGameData(db)
  db.close()
  const cls = data.craft.classes.find((c) => c.code === 'Warstaff')!
  const { state, targets, pools, prices } = buildBenchCase(cls)
  const input = { state, targets, pools }
  const costOf = (a: MdpAction): number => mdpCostItems(a, targets, pools, state.baseCode).reduce((s, it) => s + it.count * (prices[it.currency] ?? Infinity), 0)
  const opts = { costOf, homogenisingOk: true }

  // 1 粗模型
  let c0 = process.cpuUsage()
  process.env.MDP_NO_TIER = '1'
  const gc = buildGraph(input, opts)
  delete process.env.MDP_NO_TIER
  const coarseBuild = cpuMs(process.cpuUsage(c0))
  c0 = process.cpuUsage()
  const rc = solveGraph(gc, { work: new SolveWorkspace() })
  const coarseSolve = cpuMs(process.cpuUsage(c0))
  const coarsePolicy = rc.policy.slice(0, gc.stateCount)
  console.log(`[coarse] states=${gc.stateCount} actions=${gc.actionCount} buildCPU=${coarseBuild.toFixed(0)}ms solveCPU=${coarseSolve.toFixed(0)}ms rounds=${rc.rounds} V0=${rc.value[rc.startId].toFixed(2)}`)

  // 2 精确模型建图
  c0 = process.cpuUsage()
  const g = buildGraph(input, opts)
  const fineBuild = cpuMs(process.cpuUsage(c0))
  console.log(`[fine] states=${g.stateCount} actions=${g.actionCount} buildCPU=${fineBuild.toFixed(0)}ms`)

  // 3 冷启动（内核默认初始策略）
  c0 = process.cpuUsage()
  const cold = solveGraph(g, { work: new SolveWorkspace() })
  const coldCpu = cpuMs(process.cpuUsage(c0))
  const coldV = cold.value[cold.startId]
  const coldPolicy = cold.policy.slice(0, g.stateCount)
  console.log(`[cold] rounds=${cold.rounds} solveCPU=${coldCpu.toFixed(0)}ms V0=${coldV.toFixed(4)} reach=${reach(g, coldPolicy)}`)
  console.log(`[cold] V0 by round: ${cold.stats.rounds.map((r) => (isFinite(r.v0) ? (r.v0 / coldV - 1) * 100 : Infinity).toFixed(2) + '%').join(' ')}`)

  // 4 提升：精确状态的填充低档并入高档 → 粗状态 → 取同编码动作
  c0 = process.cpuUsage()
  const L = g.layout
  const f = new Int32Array(L.fieldCount)
  const lifted = new Int32Array(g.stateCount).fill(-1)
  let noState = 0, noAction = 0, matched = 0
  for (let i = 0; i < g.stateCount; i++) {
    const a0 = g.actStart[i], a1 = g.actStart[i + 1]
    if (a1 === a0) continue
    decodeState(L, g.packed[i], f)
    const b = L.fillBase
    f[b + 1] += f[b]; f[b] = 0
    f[b + 3] += f[b + 2]; f[b + 2] = 0
    const ci = gc.states.find(encodeState(L, f))
    const pj = ci >= 0 ? coarsePolicy[ci] : -1
    if (pj < 0) { noState++; lifted[i] = coldPolicy[i] >= 0 ? 0 : -1; continue }
    const code = gc.actCodeAt(gc.actStart[ci] + pj)
    let hit = -1
    for (let a = a0; a < a1; a++) if (g.actCodeAt(a) === code) { hit = a - a0; break }
    if (hit < 0) { noAction++; hit = 0 } else matched++
    lifted[i] = hit
  }
  const liftCpu = cpuMs(process.cpuUsage(c0))
  console.log(`[lift] matched=${matched} noCoarseState=${noState} noSameAction=${noAction} liftCPU=${liftCpu.toFixed(0)}ms reach=${reach(g, lifted)}`)

  // 5 热启动
  c0 = process.cpuUsage()
  const warm = solveGraph(g, { work: new SolveWorkspace(), initPolicy: lifted })
  const warmCpu = cpuMs(process.cpuUsage(c0))
  const warmV = warm.value[warm.startId]
  console.log(`[warm] rounds=${warm.rounds} solveCPU=${warmCpu.toFixed(0)}ms V0=${warmV.toFixed(4)} relDiffVsCold=${(Math.abs(warmV - coldV) / coldV).toExponential(2)}`)
  console.log(`[warm] V0 by round (vs 最优): ${warm.stats.rounds.map((r) => (isFinite(r.v0) ? (r.v0 / coldV - 1) * 100 : Infinity).toFixed(2) + '%').join(' ')}`)
  console.log(`[warm] per-round ms: ${warm.stats.rounds.map((r) => (r.materializeMs + r.evaluateMs + r.improveMs).toFixed(0)).join(' ')}`)
}

main().catch((e) => { console.error(e); process.exit(1) })
