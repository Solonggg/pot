import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import initSqlJs from 'sql.js'
import { loadGameData } from '../../src/shared/gamedb/load'
import { buildGraph } from '../../src/shared/craft-solver/mdp2/graph'
import { mdpCostItems } from '../../src/shared/craft-solver/mdp/cost'
import type { MdpAction } from '../../src/shared/craft-solver/mdp/actions'
import { buildBenchCase } from './case'
const DESKTOP = resolve(__dirname, '../..')
async function main(): Promise<void> {
  const SQL = await initSqlJs({ wasmBinary: readFileSync(resolve(DESKTOP, 'resources/sql-wasm.wasm')) })
  const db = new SQL.Database(readFileSync(resolve(DESKTOP, '../shared/data/game.db')))
  const data = loadGameData(db); db.close()
  const { state, targets, pools, prices } = buildBenchCase(data.craft.classes.find((c) => c.code === 'Warstaff')!)
  const costOf = (a: MdpAction): number => mdpCostItems(a, targets, pools, state.baseCode).reduce((s, it) => s + it.count * (prices[it.currency] ?? Infinity), 0)
  const c0 = process.cpuUsage()
  const g = buildGraph({ state, targets, pools }, { costOf, homogenisingOk: true })
  const c = process.cpuUsage(c0)
  console.log(`build cpu=${((c.user + c.system) / 1000).toFixed(0)}ms`, JSON.stringify(g.stats).slice(0, 600))
}
main()
