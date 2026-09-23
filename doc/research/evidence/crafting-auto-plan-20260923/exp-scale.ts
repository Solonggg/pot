/** 实验：目标条数 2–6 时的状态数、动作数、建图与求解 CPU（同步全速，单候选，不含详解与分布） */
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
  const { state, targets: all, pools, prices } = buildBenchCase(data.craft.classes.find((c) => c.code === 'Warstaff')!)
  // 下标：0-2 前缀，3-5 后缀；按前后缀交替加
  const order = [0, 3, 1, 4, 2, 5]
  for (let k = 2; k <= 6; k++) {
    const targets = order.slice(0, k).sort().map((i) => all[i])
    const costOf = (a: MdpAction): number => mdpCostItems(a, targets, pools, state.baseCode).reduce((s, it) => s + it.count * (prices[it.currency] ?? Infinity), 0)
    let c0 = process.cpuUsage()
    const g = buildGraph({ state, targets, pools }, { costOf, homogenisingOk: true })
    const b = ms(process.cpuUsage(c0))
    c0 = process.cpuUsage()
    const r = solveGraph(g, { work: new SolveWorkspace() })
    const s = ms(process.cpuUsage(c0))
    console.log(`[scale] k=${k} states=${g.stateCount} actions=${g.actionCount} buildCPU=${b}ms solveCPU=${s}ms rounds=${r.rounds} V0=${r.value[r.startId].toFixed(1)}`)
  }
}
main()
