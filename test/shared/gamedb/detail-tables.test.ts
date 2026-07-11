/**
 * 游戏内容详情五表读取器单测：sql.js 打开真实 resources/game.db，
 * 断言 fx_skill / fx_gem_detail / currency_detail / unique_detail / atlas_payload
 * 行数阈值 + 一条抽样（tt_en 可解析出 lines 数组、Detonate Dead 四目录）。
 * 迁移前这些数据分散在 5 个 resources/*.json，现统一并入 game.db。
 * author: wangjie
 */
import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import initSqlJs from 'sql.js'

const RES = resolve(__dirname, '../../../resources')

type SqlValue = string | number | Uint8Array | null
interface Db {
  exec(sql: string): { columns: string[]; values: SqlValue[][] }[]
  close(): void
}

let db: Db
beforeAll(async () => {
  const SQL = await initSqlJs({ wasmBinary: readFileSync(resolve(RES, 'sql-wasm.wasm')) })
  db = new SQL.Database(readFileSync(resolve(RES, 'game.db')))
})

/** 单值查询 */
function one(sql: string): SqlValue {
  const r = db.exec(sql)
  return r.length && r[0].values.length ? r[0].values[0][0] : null
}

describe('game.db 游戏内容详情五表', () => {
  it('五表行数达阈值', () => {
    expect(Number(one('SELECT COUNT(*) FROM fx_skill'))).toBeGreaterThanOrEqual(600)
    expect(Number(one('SELECT COUNT(*) FROM fx_gem_detail'))).toBeGreaterThanOrEqual(100)
    expect(Number(one('SELECT COUNT(*) FROM currency_detail'))).toBeGreaterThanOrEqual(200)
    expect(Number(one('SELECT COUNT(*) FROM unique_detail'))).toBeGreaterThanOrEqual(400)
    expect(Number(one('SELECT COUNT(*) FROM atlas_payload'))).toBe(1)
  })

  it('fx_skill：Detonate Dead 关联 4 个目录', () => {
    expect(Number(one("SELECT COUNT(*) FROM fx_skill WHERE gem_id = 'Detonate_Dead'"))).toBe(4)
  })

  it('currency_detail：抽一条 tt_en 可解析出 lines 数组', () => {
    const tt = one('SELECT tt_en FROM currency_detail LIMIT 1')
    const obj = JSON.parse(String(tt))
    expect(Array.isArray(obj.lines)).toBe(true)
    expect(obj.lines.length).toBeGreaterThan(0)
  })

  it('unique_detail：抽一条 tt_en 可解析出 lines 数组', () => {
    const tt = one('SELECT tt_en FROM unique_detail LIMIT 1')
    const obj = JSON.parse(String(tt))
    expect(Array.isArray(obj.lines)).toBe(true)
    expect(obj.lines.length).toBeGreaterThan(0)
  })

  it('atlas_payload：单行 key=data，json 可解析出 mechanics', () => {
    const j = one("SELECT json FROM atlas_payload WHERE key = 'data'")
    const obj = JSON.parse(String(j))
    expect(Array.isArray(obj.mechanics)).toBe(true)
    expect(obj.mechanics.length).toBe(8)
  })
})
