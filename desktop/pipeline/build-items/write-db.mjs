/**
 * 物品域详情 writer（v4 物品中心）：poe2db 各分类页物品 → item 脊柱(base/currency) + item_ref('poe2db-item')
 * + item_base_detail（覆盖全部 poe2db 目录物品，含通货；设计 §9.7 修正 4：保留 slug/cls/grp/icon 目录维度）。
 *
 * 与旧 item_detail 的区别：
 *   - 结构化目录列 slug/cls/grp/icon 无损保留在 item_base_detail（ItemsView 按 cls 分组、slug 作键）；
 *   - name_* 不再冗余存本表，经 item_id JOIN item 取；
 *   - 通货行（grp='currency'）tt_* 置 NULL，读侧 JOIN item_currency_detail 取单源 tt（替代旧 name_en JOIN 语义不变）；
 *   - 物品身份进 item 脊柱（id=itemId hash），class_code 以 poe2db cls 为权威（ON CONFLICT 覆盖 modifier 兜底粗类）。
 * author: wangjie
 */
import { itemId } from '../lib/item-id.mjs'
import { fillSearchKeys } from '../lib/search-key.mjs'
import { enrichItemClasses } from '../lib/class-metadata.mjs'
import { CLASS_LABELS } from '../build-craft/write-db.mjs'
import {
  POE2DB_CLS_TO_CLASS, GENERIC_CLS, GENERIC_CLS_NAME_FALLBACK, POE2DB_CLS_TO_COARSE
} from '../build-item-graph/class-map.mjs'

/**
 * 写入 item 脊柱片（base/currency）+ item_ref('poe2db-item') + item_base_detail。
 * db 已含 SCHEMA_SQL 全表与 item_class（build-modifier/build-craft 先跑）。可重复运行（幂等）。
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {Record<string,{cls:string,group:string,icon?:string,en:{name:string},cn?:object,tw?:object}>} items
 * @returns {number} item_base_detail 写入行数
 */
export function writeItemDetails(db, items) {
  // craft_class 58 细类码（item_class 剔除粗类）——base class_code 名匹配用（同 迁移期 rebuild 脚本 resolveBase）。
  const COARSE = new Set(['Gem', 'Currency', 'Charm', 'Map Fragment', 'Vault Key', 'Jewel', 'Unique', 'Wombgift'])
  const craftClassCodes = new Set(
    db.prepare('SELECT code FROM item_class').all().map((r) => r.code).filter((c) => !COARSE.has(c))
  )
  // poe2db cls → class_code（权威细类 > 泛类名匹配 > 非装备粗类；映射不到落 Currency 兜底，同 迁移期 rebuild 脚本）。
  const resolveBase = (cls, nameEn) => {
    if (POE2DB_CLS_TO_CLASS[cls]) return POE2DB_CLS_TO_CLASS[cls]
    if (GENERIC_CLS.has(cls)) {
      if (craftClassCodes.has(nameEn)) return nameEn
      if (GENERIC_CLS_NAME_FALLBACK[nameEn]) return GENERIC_CLS_NAME_FALLBACK[nameEn]
      return null
    }
    if (POE2DB_CLS_TO_COARSE[cls]) return POE2DB_CLS_TO_COARSE[cls]
    return null
  }

  // item 脊柱 UPSERT：poe2db class_code 权威（ON CONFLICT 覆盖 modifier 兜底粗类）+ 补 icon。
  const upItem = db.prepare(
    `INSERT INTO item (id, kind, class_code, name_en, name_cn, name_tw, base_type_en, base_type_cn, base_type_tw, icon, sort)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET class_code=excluded.class_code, icon=COALESCE(excluded.icon, item.icon),
       name_cn=COALESCE(excluded.name_cn, item.name_cn), name_tw=COALESCE(excluded.name_tw, item.name_tw)`
  )
  const insRef = db.prepare("INSERT OR IGNORE INTO item_ref (source, ext_key, item_id) VALUES ('poe2db-item', ?, ?)")
  const insBase = db.prepare(
    'INSERT OR IGNORE INTO item_base_detail (item_id, slug, cls, grp, icon, tt_en, tt_cn, tt_tw) VALUES (?,?,?,?,?,?,?,?)'
  )

  const insClass = db.prepare(
    'INSERT OR IGNORE INTO item_class (code, group_code, sort, name_en, name_cn, name_tw) VALUES (?,?,?,?,?,?)'
  )
  const existingClasses = new Set(db.prepare('SELECT code FROM item_class').all().map((r) => r.code))
  const ensureClass = (code, groupCode) => {
    if (existingClasses.has(code)) return
    const [cn, tw] = CLASS_LABELS[code] ?? [code, code]
    insClass.run(code, groupCode || 'other', 900 + existingClasses.size, code, cn, tw)
    existingClasses.add(code)
  }

  let n = 0
  let currencyBlanked = 0
  db.exec('BEGIN')
  try {
    db.exec('DELETE FROM item_base_detail')
    for (const [slug, d] of Object.entries(items)) {
      const nameEn = d.en.name
      const isCurrency = d.group === 'currency'
      const kind = isCurrency ? 'currency' : 'base'
      const classCode = isCurrency ? 'Currency' : resolveBase(d.cls, nameEn) ?? 'Currency'
      ensureClass(classCode, d.group)
      const id = itemId(kind, nameEn)
      const icon = d.icon ?? null
      // 三语名取自同页 cn/tw 的 tooltip 标题（先写入的域已有名称时不覆盖）
      upItem.run(id, kind, classCode, nameEn, d.cn?.name ?? null, d.tw?.name ?? null, null, null, null, icon, id)
      if (!isCurrency) insRef.run(slug, id)
      // 通货行 tt_* 置 NULL（读侧 JOIN item_currency_detail 取单源）；base 行存 tooltip JSON。
      const ttEn = isCurrency ? null : JSON.stringify(d.en)
      const ttCn = isCurrency ? null : d.cn ? JSON.stringify(d.cn) : null
      const ttTw = isCurrency ? null : d.tw ? JSON.stringify(d.tw) : null
      if (isCurrency) currencyBlanked++
      const info = insBase.run(id, slug, d.cls, d.group, icon, ttEn, ttCn, ttTw)
      if (info.changes) n++
    }
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  console.log(`[build-items] item_base_detail 写入 ${n} 行（通货行 tt_* 置空 ${currencyBlanked}，读侧 JOIN item_currency_detail 取单源）`)
  enrichItemClasses(db)
  fillSearchKeys(db, ['item', 'item_class'])
  return n
}
