/**
 * game.db Schema v4 → v5 幂等原地升级与元数据补齐脚本：
 *   1. 为 item_class 补齐 6 个 v5 元数据列（is_coarse / craftable / trade_category / bone_part / rare_cap / cls_slug）并回填；
 *   2. 落盘 5 个热点查询二级索引（INDEX_DDL）；
 *   3. 补全 meta 表全域版本标识（game_version / data_rev / schema_version / schema_note）；
 *   4. 升 PRAGMA user_version = 5，执行 ANALYZE + VACUUM + foreign_key_check + quick_check。
 *
 * 用法：node desktop/pipeline/migrate-v5.mjs [--game-version 0.5.5] [--data-rev 20261214.1] [dbPath]
 * author: wangjie
 */
import { DatabaseSync } from 'node:sqlite'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { INDEX_DDL, SCHEMA_VERSION } from './lib/schema.mjs'
import { enrichItemClasses } from './lib/class-metadata.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const DEFAULT_DB = resolve(ROOT, 'shared/data/game.db')

const V5_COLUMNS = [
  ['is_coarse', 'INTEGER NOT NULL DEFAULT 0'],
  ['craftable', 'INTEGER NOT NULL DEFAULT 1'],
  ['trade_category', 'TEXT'],
  ['bone_part', 'TEXT'],
  ['rare_cap', 'INTEGER'],
  ['cls_slug', 'TEXT']
]

export function migrateDbToV5(dbPath = DEFAULT_DB, opts = {}) {
  const db = new DatabaseSync(dbPath)
  try {
    db.exec('PRAGMA foreign_keys = ON')
    const cols = new Set(db.prepare('PRAGMA table_info(item_class)').all().map((r) => r.name))
    const added = []
    for (const [col, ddl] of V5_COLUMNS) {
      if (!cols.has(col)) {
        db.exec(`ALTER TABLE item_class ADD COLUMN ${col} ${ddl}`)
        added.push(col)
      }
    }

    db.exec('BEGIN')
    const enriched = enrichItemClasses(db)
    db.exec(INDEX_DDL)

    const existingMeta = Object.fromEntries(db.prepare('SELECT key, value FROM meta').all().map((r) => [r.key, r.value]))
    const now = new Date().toISOString()
    const today = now.slice(0, 10).replace(/-/g, '')
    const gameVersion = opts.gameVersion ?? existingMeta.game_version ?? '0.5.5'
    const dataRev = opts.dataRev ?? existingMeta.data_rev ?? `${today}.1`
    const upMeta = db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)')
    upMeta.run('game_version', gameVersion)
    upMeta.run('data_rev', dataRev)
    upMeta.run('schema_version', String(SCHEMA_VERSION))
    upMeta.run('data_updated_at', now)
    upMeta.run(
      'schema_note',
      'v5 物品中心 26 表：item_class 下沉双端分类元数据 + 5 热点二级索引 + meta 版本追踪；详见 pipeline/lib/schema.mjs 与 doc/architecture/database/design.md'
    )
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
    db.exec('COMMIT')

    const fk = db.prepare('PRAGMA foreign_key_check').all()
    if (fk.length) throw new Error(`foreign_key_check 发现 ${fk.length} 处违规`)
    const qc = db.prepare('PRAGMA quick_check').get()
    if (qc.quick_check !== 'ok') throw new Error(`quick_check 失败：${qc.quick_check}`)

    db.exec('ANALYZE')
    db.exec('VACUUM')
    return { added, enriched, gameVersion, dataRev, schemaVersion: SCHEMA_VERSION }
  } finally {
    db.close()
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const getFlag = (name) => {
    const i = args.indexOf(name)
    return i >= 0 ? args[i + 1] : undefined
  }
  const positional = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'))
  const target = positional[0] ? resolve(positional[0]) : DEFAULT_DB
  const res = migrateDbToV5(target, {
    gameVersion: getFlag('--game-version'),
    dataRev: getFlag('--data-rev')
  })
  console.log('[migrate-v5] ✓ 升级完成:', res)
}
