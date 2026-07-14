/**
 * 做装社区快照导出-合并往返单测（应用内数据同步 · 第二阶段 · 关键坑）：
 * craft_weight/craft_exclusion/craft_tag 三表数据只活在 game.db 里（assets 三 JSON 已删），
 * 运行时同步须先从生效库导出、再随做装域重写回灌，绝不丢。
 * 造内存库塞三表数据 → exportCraftCommunity 导出 → writeCraftDb 清空做装域并回写 →
 * 重新计数验证三表行数一字不差。
 * author: wangjie
 */
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import initSqlJs from 'sql.js'
import { SCHEMA_SQL } from '../../../pipeline/lib/schema.mjs'
import { writeCraftDb } from '../../../pipeline/build-craft/write-db.mjs'

// craft-domain 经 openGameDb 间接 import electron；exportCraftCommunity 本身纯函数，桩掉 electron 即可。
vi.mock('electron', () => ({ app: { getPath: () => '', getAppPath: () => '' } }))

const { exportCraftCommunity } = await import('@main/datasync/craft-domain')
const { createWriterDb } = await import('@main/datasync/db-writer')

type SqlValue = string | number | Uint8Array | null
interface RawDb {
  run(sql: string, params?: unknown[]): void
  exec(sql: string): { columns: string[]; values: SqlValue[][] }[]
  export(): Uint8Array
  getRowsModified(): number
  prepare(sql: string): unknown
  close(): void
}

const WASM = readFileSync(join(process.cwd(), 'resources/sql-wasm.wasm'))

async function seedDb(): Promise<RawDb> {
  const SQL = await initSqlJs({ wasmBinary: WASM })
  const db = new SQL.Database() as unknown as RawDb
  db.run(SCHEMA_SQL)
  // craft_weight：两 base，tier 数组 [100,80,60] / [50,40] → 5 行
  const w = [
    ['Wand', 'prefix', '#% INCREASED SPELL DAMAGE', 1, 100],
    ['Wand', 'prefix', '#% INCREASED SPELL DAMAGE', 2, 80],
    ['Wand', 'prefix', '#% INCREASED SPELL DAMAGE', 3, 60],
    ['Ring', 'suffix', '+# TO MAXIMUM LIFE', 1, 50],
    ['Ring', 'suffix', '+# TO MAXIMUM LIFE', 2, 40]
  ]
  for (const r of w) db.run('INSERT INTO modifier_weight (base,gen,tmpl_key,tier,weight) VALUES (?,?,?,?,?)', r)
  // modifier_exclusion：两组 [A,B] / [C] → 3 行
  const ex = [
    [0, 'A'],
    [0, 'B'],
    [1, 'C']
  ]
  for (const r of ex) db.run('INSERT INTO modifier_exclusion (group_no,tmpl_key) VALUES (?,?)', r)
  // modifier_tag(source='community')：byStat stat_1→fire / byFamily FamZ→[a,b] → 3 行
  // （stat 数字键在库内存 'stat_' 前缀形态，导出剥回 bare 数字，与 writeCraftDb 回填对称）
  const tg = [
    ['stat', 'stat_1', 'fire'],
    ['family', 'FamZ', 'a'],
    ['family', 'FamZ', 'b']
  ]
  for (const r of tg) db.run("INSERT INTO modifier_tag (kind,key,tag,source) VALUES (?,?,?,'community')", r)
  return db
}

const count = (db: RawDb, table: string): number =>
  Number(db.exec(`SELECT COUNT(*) FROM ${table}`)[0].values[0][0])

describe('exportCraftCommunity + writeCraftDb 往返', () => {
  it('导出社区三表 → 清空做装域重写 → 行数不丢', async () => {
    const db = await seedDb()
    expect(count(db, 'modifier_weight')).toBe(5)
    expect(count(db, 'modifier_exclusion')).toBe(3)
    expect(count(db, 'modifier_tag')).toBe(3)

    // 1) 导出（写回前捕获，等价管线 --community 输入）
    const community = exportCraftCommunity(db)
    // 权重按 base/gen/tmplKey 归一为 tier 数组
    expect(community.weights['Wand']['prefix']['#% INCREASED SPELL DAMAGE']).toEqual([100, 80, 60])
    expect(community.weights['Ring']['suffix']['+# TO MAXIMUM LIFE']).toEqual([50, 40])
    expect(community.exclusions).toEqual([['A', 'B'], ['C']])
    // stat 数字键导出剥回 bare 形态（库内存 'stat_1'）
    expect(community.tags.byStat).toEqual({ '1': ['fire'] })
    expect(community.tags.byFamily).toEqual({ FamZ: ['a', 'b'] })

    // 2) 清空做装 solver 域并回写（classes 空 → 0 mod；三表由 community 回灌，stat 键重加 'stat_' 前缀）
    const writer = createWriterDb(db as never)
    writeCraftDb(writer, { version: 'test', classes: {} }, community)

    // 3) 三表行数与源库一字不差（未丢）
    expect(count(db, 'modifier_weight')).toBe(5)
    expect(count(db, 'modifier_exclusion')).toBe(3)
    expect(count(db, 'modifier_tag')).toBe(3)
    db.close()
  })

  it('空三表导出得空结构（不炸）', async () => {
    const SQL = await initSqlJs({ wasmBinary: WASM })
    const db = new SQL.Database() as unknown as RawDb
    db.run(SCHEMA_SQL)
    const c = exportCraftCommunity(db)
    expect(c.weights).toEqual({})
    expect(c.exclusions).toEqual([])
    expect(c.tags).toEqual({ byStat: {}, byFamily: {} })
    db.close()
  })
})
