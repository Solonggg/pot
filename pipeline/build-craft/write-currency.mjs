/**
 * 做装通货机制参数增量入库（currency_craft 单表）。
 *
 * ⚠️ 独立增量步骤，不并入 pipeline:craft 主命令：只对 resources/game.db 做
 *   DROP TABLE IF EXISTS currency_craft + CREATE + INSERT 这一张表，其余表（modifier_weight/
 *   modifier_exclusion/modifier_tag 等社区快照）零接触——避免误触发全量重建丢社区数据。
 * item_id 软连接（nullable）：能对上 item 脊柱通货物品的挂上，机制条目为 NULL（solver 单一事实源，
 * 行粒度≠物品粒度，见设计 §5.2/§9.5）。POT_CRAFT_DB 可重定向到临时库做非破坏性验证。
 *
 * 源：pipeline/build-craft/data/craft-currency 六 JSON（orbs/essences/omens/bones/runes/special）。
 * 只取 solver/机制相关列（id/name/category/subtype/deterministic/rarity_pre/slot/min_mod_level/
 * direction/since_version/confidence）；effect/wiki/sources/notes 等调研档案字段不入库
 * （运行时通货效果文本由 currency_effect 表承载）。
 *
 * 去重：六文件按固定序 [orbs,essences,omens,bones,runes,special] 首现优先（omens/bones 交叠的
 * 6 条 omen、orbs/special 交叠的 Artificer's Orb / Blacksmith's Whetstone 共 8 组重复，机制字段一致）。
 *
 * 运行：npm run pipeline:craft-currency（幂等，可重跑）。
 * author: wangjie
 */
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { itemId } from '../lib/item-id.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const DATA_DIR = resolve(HERE, 'data/craft-currency')
const DB_PATH = process.env.POT_CRAFT_DB ? resolve(process.env.POT_CRAFT_DB) : resolve(HERE, '../../resources/game.db')
const FILES = ['orbs', 'essences', 'omens', 'bones', 'runes', 'special']

// 与 pipeline/lib/schema.mjs 的 currency_craft 定义一致（零漂移）：id 主键 + nullable item_id 软连接。
const CREATE_SQL = `
CREATE TABLE currency_craft (
  id            TEXT PRIMARY KEY,
  item_id       INTEGER REFERENCES item(id),
  name_en       TEXT NOT NULL,
  name_cn       TEXT,
  name_tw       TEXT,
  category      TEXT NOT NULL,
  subtype       TEXT,
  deterministic INTEGER,
  rarity_pre    TEXT,
  slot          TEXT,
  min_mod_level INTEGER,
  direction     TEXT,
  since_version TEXT,
  confidence    TEXT
) WITHOUT ROWID;`

/** rarity_pre 数组 → 逗号分隔字符串（缺省/空 → NULL） */
const rarity = (v) => (Array.isArray(v) && v.length ? v.join(',') : null)
/** 空串归一为 NULL（subtype/since_version 源里有空串） */
const nz = (v) => (v == null || v === '' ? null : v)

function loadRows() {
  const seen = new Set()
  const out = []
  for (const f of FILES) {
    const j = JSON.parse(readFileSync(resolve(DATA_DIR, `${f}.json`), 'utf8'))
    for (const c of j.currencies ?? []) {
      if (!c.id || seen.has(c.id)) continue // 首现优先
      seen.add(c.id)
      out.push({
        id: c.id,
        name_en: c.name_en,
        name_cn: nz(c.name_cn),
        name_tw: nz(c.name_tw),
        category: c.category,
        subtype: nz(c.subtype),
        deterministic: c.deterministic == null ? null : c.deterministic ? 1 : 0,
        rarity_pre: rarity(c.rarity_pre),
        slot: nz(c.slot),
        min_mod_level: c.min_mod_level == null ? null : Number(c.min_mod_level),
        direction: nz(c.direction),
        since_version: nz(c.since_version),
        confidence: nz(c.confidence)
      })
    }
  }
  return out
}

const rows = loadRows()
const db = new DatabaseSync(DB_PATH)
try {
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('DROP TABLE IF EXISTS currency_craft')
  db.exec(CREATE_SQL)
  // item_id 软连接：itemId('currency', name) 命中已存在 item 脊柱通货物品才挂，否则 NULL（机制条目/未收录通货）。
  const hasItem = db.prepare('SELECT 1 FROM item WHERE id=?')
  const linkItemId = (nameEn) => {
    const id = itemId('currency', nameEn)
    return hasItem.get(id) ? id : null
  }
  const ins = db.prepare(
    `INSERT INTO currency_craft
       (id, item_id, name_en, name_cn, name_tw, category, subtype, deterministic, rarity_pre, slot, min_mod_level, direction, since_version, confidence)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  )
  db.exec('BEGIN')
  let linked = 0
  for (const r of rows) {
    const iid = linkItemId(r.name_en)
    if (iid != null) linked++
    ins.run(
      r.id, iid, r.name_en, r.name_cn, r.name_tw, r.category, r.subtype,
      r.deterministic, r.rarity_pre, r.slot, r.min_mod_level, r.direction, r.since_version, r.confidence
    )
  }
  db.exec('COMMIT')
  const n = db.prepare('SELECT COUNT(*) c FROM currency_craft').get().c
  console.log(`[craft-currency] ✓ 写入 currency_craft ${n} 行（源 ${rows.length}，去重后）；item_id 软连接命中 ${linked}`)
} finally {
  db.close()
}
