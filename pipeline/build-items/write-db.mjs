/**
 * 物品域详情 writer：item_detail 表 → game.db。与 build-fx-skills/write-db.mjs 同风格
 * （DROP + CREATE + 事务批量 INSERT，可重复运行，复用同一 resources/game.db）。
 *
 * 结构化键做列（slug/cls/grp/icon/name_en），三语 tooltip 对象（{name, lines}）序列化成 JSON 文本列 tt_*。
 * name_en（= tt.en.name）始终写入，供与 currency_detail 单源 JOIN；icon 为本地素材文件名（缺省 NULL）。
 * 列名用 grp 而非保留字 group。
 *
 * 通货详情单源统一：item_detail 与 currency_detail 按英文名重名的行，本表只承担图鉴目录角色
 * （slug/cls/grp/icon/name_en），tt_* 一律置 NULL；读侧 LEFT JOIN currency_detail 取全量通货详情
 * （currency_detail 逐详情页 hover 抓取，比 item_detail 卡片行更全）。避免同一份通货详情存两份且物品侧更浅。
 * 若同库缺 currency_detail（未先跑 build-fx-skills 管线），则回退全量写入 tt 并 console.warn 提示。
 * 因此 tt_en 放开 NOT NULL 约束（置空行为 NULL）。
 * author: wangjie
 */

/**
 * 写入 item_detail 表（slug → 分类/分组/图标 + 英文名 + 三语 tooltip JSON；通货重名行 tt_* 置 NULL 走单源）。
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {Record<string,{cls:string,group:string,icon?:string,en:{name:string},cn?:object,tw?:object}>} items
 * @returns {number} 实际写入行数
 */
export function writeItemDetails(db, items) {
  db.exec('DROP TABLE IF EXISTS item_detail')
  db.exec(`
    CREATE TABLE item_detail (
      slug    TEXT PRIMARY KEY,        -- poe2db href 末段（跨语言一致，如 Crude_Claw）
      cls     TEXT NOT NULL,           -- poe2db 分类 slug（如 Claws / Rings / Body_Armours）
      grp     TEXT NOT NULL,           -- UI 大类分组（weapon/offhand/armour/jewellery/flask/jewel/currency/map/other）
      icon    TEXT,                    -- 本地素材文件名（fx-assets/item-icons/…），缺省 NULL
      name_en TEXT NOT NULL,           -- 英文名（= tt.en.name）；始终写入，供与 currency_detail 单源 JOIN
      tt_en   TEXT,                    -- { name, lines } JSON；通货重名行置 NULL（读侧 JOIN currency_detail 取单源）
      tt_cn   TEXT, tt_tw TEXT         -- 缺省 NULL 运行时回退 en
    ) WITHOUT ROWID
  `)
  // 单源统一：读同库 currency_detail 英文名集合；命中集合的物品行 tt_* 置 NULL（只作图鉴目录），
  // 由读侧 LEFT JOIN currency_detail 取全量通货详情。缺表则跳过统一、全量写入并告警。
  const currencyNames = new Set()
  const hasCurrency = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='currency_detail'")
    .get()
  if (hasCurrency) {
    for (const row of db.prepare('SELECT name_en FROM currency_detail').all()) currencyNames.add(row.name_en)
  } else {
    console.warn(
      '[build-items] 同库缺 currency_detail 表（请先跑 build-fx-skills 管线）：通货详情单源统一跳过，item_detail 全量写入 tt_*'
    )
  }
  const ins = db.prepare(
    'INSERT OR IGNORE INTO item_detail (slug, cls, grp, icon, name_en, tt_en, tt_cn, tt_tw) VALUES (?,?,?,?,?,?,?,?)'
  )
  let n = 0
  let blanked = 0
  db.exec('BEGIN')
  for (const [slug, d] of Object.entries(items)) {
    const nameEn = d.en.name
    const single = currencyNames.has(nameEn) // 通货重名：tt_* 置 NULL 走单源
    if (single) blanked++
    const info = ins.run(
      slug,
      d.cls,
      d.group,
      d.icon ?? null,
      nameEn,
      single ? null : JSON.stringify(d.en),
      single ? null : d.cn ? JSON.stringify(d.cn) : null,
      single ? null : d.tw ? JSON.stringify(d.tw) : null
    )
    if (info.changes) n++
  }
  db.exec('COMMIT')
  console.log(`[build-items] item_detail 写入 ${n} 行（通货重名单源置空 ${blanked} 行）`)
  return n
}
