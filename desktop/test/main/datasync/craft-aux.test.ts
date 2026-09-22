/**
 * 做装附加数据往返单测（应用内数据同步 · 第二阶段 · 关键坑，v5 换源后语义）：
 * 互斥组（本地维护的游戏机制知识）只活在 game.db 里，运行时同步须先 exportCraftExclusions
 * 导出、再随做装域重写回灌，绝不丢；weights/tags 由 aggregateCraftClasses 聚合 poe2db 直出，
 * writeCraftDb 落 modifier_weight 与 modifier_tag(source='poe2db')（stat 数字键加 'stat_' 前缀）。
 * author: wangjie
 */
import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import initSqlJs from 'sql.js'
import { SCHEMA_SQL } from '../../../pipeline/lib/schema.mjs'
import { writeCraftDb } from '../../../pipeline/build-craft/write-db.mjs'

// craft-domain 经 openGameDb 间接 import electron；exportCraftExclusions 本身纯函数，桩掉 electron 即可。
vi.mock('electron', () => ({ app: { getPath: () => '', getAppPath: () => '' } }))

const { exportCraftExclusions } = await import('@main/datasync/craft-domain')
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
  // modifier_exclusion：两组 [A,B] / [C] → 3 行
  const ex = [
    [0, 'A'],
    [0, 'B'],
    [1, 'C']
  ]
  for (const r of ex) db.run('INSERT INTO modifier_exclusion (group_no,tmpl_key) VALUES (?,?)', r)
  return db
}

const count = (db: RawDb, table: string): number =>
  Number(db.exec(`SELECT COUNT(*) FROM ${table}`)[0].values[0][0])

describe('exportCraftExclusions + writeCraftDb 往返', () => {
  it('导出互斥组 → 清空做装域重写（tags/weights 走聚合直出）→ 三表落库不丢', async () => {
    const db = await seedDb()
    expect(count(db, 'modifier_exclusion')).toBe(3)

    // 1) 互斥组快照（写回前捕获）
    const exclusions = exportCraftExclusions(db)
    expect(exclusions).toEqual([['A', 'B'], ['C']])

    // 2) 清空做装 solver 域并回写：互斥组回灌 + 聚合直出的 tags/weights 一并落库
    //    （stat 数字键写入时加 'stat_' 前缀，与 loadCraft 读侧剥前缀对称）
    const aux = {
      weights: { Wand: { prefix: { '#% INCREASED SPELL DAMAGE': [100, 80, 60] } } },
      tags: { byStat: { '1': ['fire'] }, byFamily: { FamZ: ['a', 'b'] } },
      exclusions
    }
    const writer = createWriterDb(db as never)
    writeCraftDb(writer, { version: 'test', classes: {} }, aux)

    // 3) 三表行数与内容核验
    expect(count(db, 'modifier_exclusion')).toBe(3)
    expect(count(db, 'modifier_weight')).toBe(3)
    expect(count(db, 'modifier_tag')).toBe(3)
    const tagRows = db.exec("SELECT kind, key, tag FROM modifier_tag WHERE source='poe2db' ORDER BY kind, key, tag")[0].values
    expect(tagRows).toEqual([
      ['family', 'FamZ', 'a'],
      ['family', 'FamZ', 'b'],
      ['stat', 'stat_1', 'fire']
    ])
    db.close()
  })

  it('空表导出得空结构（不炸）', async () => {
    const SQL = await initSqlJs({ wasmBinary: WASM })
    const db = new SQL.Database() as unknown as RawDb
    db.run(SCHEMA_SQL)
    expect(exportCraftExclusions(db)).toEqual([])
    db.close()
  })
})
