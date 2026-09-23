/** 实验：只在起点可达状态上改进（REACH_ONLY）与全量改进的对比 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import initSqlJs from 'sql.js'
import { loadGameData } from '../../src/shared/gamedb/load'
import { buildGraph } from '../../src/shared/craft-solver/mdp2/graph'
import { solveGraph, SolveWorkspace } from '../../src/shared/craft-solver/mdp2/solve'
import { mdpCostItems } from '../../src/shared/craft-solver/mdp/cost'
import type { MdpAction } from '../../src/shared/craft-solver/mdp/actions'
import { buildBenchCase } from './case'
const DESKTOP = resolve(__dirname, '../..')
const ms = (c: NodeJS.CpuUsage): string => ((c.user + c.system) / 1000).toFixed(0)
async function main(): Promise<void> {
  const SQL = await initSqlJs({ wasmBinary: readFileSync(resolve(DESKTOP, 'resources/sql-wasm.wasm')) })
  const db = new SQL.Database(readFileSync(resolve(DESKTOP, '../shared/data/game.db')))
  const data = loadGameData(db); db.close()
  const { state, targets, pools, prices } = buildBenchCase(data.craft.classes.find((c) => c.code === 'Warstaff')!)
  const costOf = (a: MdpAction): number => mdpCostItems(a, targets, pools, state.baseCode).reduce((s, it) => s + it.count * (prices[it.currency] ?? Infinity), 0)
  const g = buildGraph({ state, targets, pools }, { costOf, homogenisingOk: true })
  for (const mode of ['full', 'reach', 'full', 'reach']) {
    if (mode === 'reach') process.env.REACH_ONLY = '1'; else delete process.env.REACH_ONLY
    const c0 = process.cpuUsage()
    const r = solveGraph(g, { work: new SolveWorkspace() })
    const st = r.stats
    console.log(`[reach] mode=${mode} solveCPU=${ms(process.cpuUsage(c0))}ms rounds=${r.rounds} improveMs=${st.improveMs.toFixed(0)} evalMs=${st.evaluateMs.toFixed(0)} V0=${r.value[r.startId].toFixed(4)} converged=${r.converged}`)
  }
}
main()
