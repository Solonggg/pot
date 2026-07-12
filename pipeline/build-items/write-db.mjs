/**
 * 物品域详情 writer：item_detail 表 → game.db。与 build-fx-skills/write-db.mjs 同风格
 * （DROP + CREATE + 事务批量 INSERT，可重复运行，复用同一 resources/game.db）。
 *
 * 结构化键做列（slug/cls/grp/icon），三语 tooltip 对象（{name, lines}）序列化成 JSON 文本列 tt_*。
 * tt_en 必填（en），tt_cn/tt_tw 缺省 NULL（运行时回退 en）。icon 为本地素材文件名（缺省 NULL）。
 * 列名用 grp 而非保留字 group。
 * author: wangjie
 */

/**
 * 写入 item_detail 表（slug → 分类/分组/图标 + 三语 tooltip JSON）。
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {Record<string,{cls:string,group:string,icon?:string,en:object,cn?:object,tw?:object}>} items
 * @returns {number} 实际写入行数
 */
export function writeItemDetails(db, items) {
  db.exec('DROP TABLE IF EXISTS item_detail')
  db.exec(`
    CREATE TABLE item_detail (
      slug  TEXT PRIMARY KEY,          -- poe2db href 末段（跨语言一致，如 Crude_Claw）
      cls   TEXT NOT NULL,             -- poe2db 分类 slug（如 Claws / Rings / Body_Armours）
      grp   TEXT NOT NULL,             -- UI 大类分组（weapon/offhand/armour/jewellery/flask/jewel/currency/map/other）
      icon  TEXT,                      -- 本地素材文件名（fx-assets/item-icons/…），缺省 NULL
      tt_en TEXT NOT NULL,             -- { name, lines } JSON（en 必填）
      tt_cn TEXT, tt_tw TEXT           -- 缺省 NULL 运行时回退 en
    ) WITHOUT ROWID
  `)
  const ins = db.prepare(
    'INSERT OR IGNORE INTO item_detail (slug, cls, grp, icon, tt_en, tt_cn, tt_tw) VALUES (?,?,?,?,?,?,?)'
  )
  let n = 0
  db.exec('BEGIN')
  for (const [slug, d] of Object.entries(items)) {
    const info = ins.run(
      slug,
      d.cls,
      d.group,
      d.icon ?? null,
      JSON.stringify(d.en),
      d.cn ? JSON.stringify(d.cn) : null,
      d.tw ? JSON.stringify(d.tw) : null
    )
    if (info.changes) n++
  }
  db.exec('COMMIT')
  return n
}
