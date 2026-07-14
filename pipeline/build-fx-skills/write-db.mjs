/**
 * 游戏内容详情 writer：技能特效 / 宝石 / 通货 / 暗金四表 → game.db。
 * 结构化键做列，嵌套 tooltip 对象（Line[] 等）序列化成 JSON 文本列（tt_*）。
 * 每个 writer 独立 DROP TABLE IF EXISTS + CREATE + 事务批量 INSERT，可重复运行、
 * 与 build-modifier/build-craft 复用同一 resources/game.db（本管线在词库/做装域之后运行）。
 *
 * tt_* 列约定：存该语言 tooltip 对象的 JSON 文本
 *   - fx_gem_detail.tt_*  = GemTooltip { name, headTag?, lines }
 *   - currency_detail.tt_* / unique_detail.tt_* = { lines }
 * 三语 en 必填，cn/tw 缺省为 NULL（运行时回退 en）。
 * author: wangjie
 */

/** 技能特效表（原 fx-skills.json 数据；目录 → 三语名 + 常用标记 + 宝石关联 + 图标/主色）。 */
export function writeFxSkills(db, skills) {
  db.exec('DROP TABLE IF EXISTS fx_skill')
  db.exec(`
    CREATE TABLE fx_skill (
      dir     TEXT PRIMARY KEY,          -- index 内技能目录（metadata/effects/spells/arc）
      name_en TEXT NOT NULL,
      name_tw TEXT, name_cn TEXT,
      common  INTEGER NOT NULL DEFAULT 0, -- 是否常用（置顶）
      gem_id  TEXT,                       -- 关联宝石 id（取 fx_gem_detail 详情）
      icon    TEXT,                       -- 本地素材文件名（fx-assets/…）
      color   TEXT                        -- 宝石主色 red/green/blue（力/敏/智）
    ) WITHOUT ROWID
  `)
  const ins = db.prepare(
    'INSERT OR IGNORE INTO fx_skill (dir, name_en, name_tw, name_cn, common, gem_id, icon, color) VALUES (?,?,?,?,?,?,?,?)'
  )
  let n = 0
  db.exec('BEGIN')
  for (const s of skills) {
    const info = ins.run(
      s.dir,
      s.nameEn,
      s.nameTw ?? null,
      s.nameCn ?? null,
      s.common ? 1 : 0,
      s.gemId ?? null,
      s.icon ?? null,
      s.color ?? null
    )
    if (info.changes) n++
  }
  db.exec('COMMIT')
  return n
}

/** 宝石详情表（原 fx-gem-details.json 数据；gemId → 图标/悬浮底图 + 三语 tooltip JSON）。 */
export function writeFxGemDetails(db, details) {
  db.exec('DROP TABLE IF EXISTS fx_gem_detail')
  db.exec(`
    CREATE TABLE fx_gem_detail (
      gem_id   TEXT PRIMARY KEY,
      icon     TEXT,                 -- 本地素材文件名
      hover_bg TEXT,                 -- 悬浮艺术底图文件名
      attr     TEXT NOT NULL DEFAULT 'none', -- 属性档 str/dex/int/spirit/none（力/敏/智/精神/其他），供技能库过滤
      kind     TEXT NOT NULL DEFAULT 'active', -- 宝石类别 active/support/lineage/meta（主动技能+精神宝石 / 辅助宝石 / 血脉辅助宝石 / 元技能宝石），供技能库过滤
      tt_en    TEXT NOT NULL,        -- GemTooltip JSON（en 必填）
      tt_cn    TEXT, tt_tw TEXT      -- 缺省 NULL 运行时回退 en
    ) WITHOUT ROWID
  `)
  const ins = db.prepare(
    'INSERT OR IGNORE INTO fx_gem_detail (gem_id, icon, hover_bg, attr, kind, tt_en, tt_cn, tt_tw) VALUES (?,?,?,?,?,?,?,?)'
  )
  let n = 0
  db.exec('BEGIN')
  for (const [gemId, d] of Object.entries(details)) {
    const info = ins.run(
      gemId,
      d.icon ?? null,
      d.hoverBg ?? null,
      d.attr ?? 'none',
      d.kind ?? 'active',
      JSON.stringify(d.en),
      d.cn ? JSON.stringify(d.cn) : null,
      d.tw ? JSON.stringify(d.tw) : null
    )
    if (info.changes) n++
  }
  db.exec('COMMIT')
  return n
}

/** 通货详情表（nameEn → 堆叠上限 + 本地化名 + variant + 三语 tooltip JSON）。 */
export function writeCurrencyDetails(db, details) {
  db.exec('DROP TABLE IF EXISTS currency_detail')
  db.exec(`
    CREATE TABLE currency_detail (
      name_en   TEXT PRIMARY KEY,
      stack_max INTEGER,
      name_cn   TEXT, name_tw TEXT,   -- poe2db cn/tw 页 itemName，供显示名链补全
      variant   TEXT,                 -- 'gem'（血脉辅助宝石，头框走宝石条）；通货与未切割宝石为 NULL
      tt_en     TEXT NOT NULL,        -- { lines, headTag? } JSON（en 必填）
      tt_cn     TEXT, tt_tw TEXT
    ) WITHOUT ROWID
  `)
  const ins = db.prepare(
    'INSERT OR IGNORE INTO currency_detail (name_en, stack_max, name_cn, name_tw, variant, tt_en, tt_cn, tt_tw) VALUES (?,?,?,?,?,?,?,?)'
  )
  let n = 0
  db.exec('BEGIN')
  for (const [nameEn, d] of Object.entries(details)) {
    const info = ins.run(
      nameEn,
      d.stackMax ?? null,
      d.nameCn ?? null,
      d.nameTw ?? null,
      d.variant ?? null,
      JSON.stringify(d.en),
      d.cn ? JSON.stringify(d.cn) : null,
      d.tw ? JSON.stringify(d.tw) : null
    )
    if (info.changes) n++
  }
  db.exec('COMMIT')
  return n
}

/**
 * 暗金详情表（nameEn → 分组/图标 + 三语名/基底 + 三语 tooltip JSON）。
 * grp ∈ {weapon,armour,other,cultivated}（物品页传奇分组）；icon 为本地素材文件名（unique-icons/…，缺省 NULL）；
 * name_cn/name_tw 供物品页三语显示名回退；base_* 供头框第二行三语。
 */
export function writeUniqueDetails(db, details) {
  db.exec('DROP TABLE IF EXISTS unique_detail')
  db.exec(`
    CREATE TABLE unique_detail (
      name_en TEXT PRIMARY KEY,
      name_cn TEXT, name_tw TEXT,    -- 三语显示名（物品页网格 + 头框第一行）
      grp     TEXT NOT NULL,         -- 物品页分组 weapon/armour/other/cultivated（单值，栽培覆盖）
      icon    TEXT,                  -- 本地素材文件名（fx-assets/unique-icons/…），缺省 NULL
      base_en TEXT,                  -- us 页基底名（供头框第二行）
      base_cn TEXT, base_tw TEXT,    -- 三语基底名
      tt_en   TEXT NOT NULL,         -- { lines } JSON（en 必填）
      tt_cn   TEXT, tt_tw TEXT
    ) WITHOUT ROWID
  `)
  const ins = db.prepare(
    'INSERT OR IGNORE INTO unique_detail (name_en, name_cn, name_tw, grp, icon, base_en, base_cn, base_tw, tt_en, tt_cn, tt_tw) VALUES (?,?,?,?,?,?,?,?,?,?,?)'
  )
  let n = 0
  db.exec('BEGIN')
  for (const [nameEn, d] of Object.entries(details)) {
    const info = ins.run(
      nameEn,
      d.nameCn ?? null,
      d.nameTw ?? null,
      d.grp ?? 'other',
      d.icon ?? null,
      d.base ?? null,
      d.baseCn ?? null,
      d.baseTw ?? null,
      JSON.stringify(d.en),
      d.cn ? JSON.stringify(d.cn) : null,
      d.tw ? JSON.stringify(d.tw) : null
    )
    if (info.changes) n++
  }
  db.exec('COMMIT')
  return n
}
