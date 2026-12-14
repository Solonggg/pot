/**
 * 游戏内容详情 writer（v4 物品中心）：宝石 / 技能特效 / 通货 / 暗金 → item 脊柱 + item_ref + 各 detail 子表。
 *   writeFxGemDetails   → item(kind=gem) + item_ref('poe2db-gem') + item_gem_detail（color 由 fx_skill 上移）
 *   writeFxSkills       → item_skill_effect（原 fx_skill；color 去除，item_id 关联宝石可空）
 *   writeCurrencyDetails→ item(kind=currency) + item_ref('poe2db-currency') + item_currency_detail（去 effect_*）
 *   writeUniqueDetails  → item(kind=unique) + item_ref('poe2db-unique') + item_unique_detail（grp/base_/icon）
 *
 * item.id 由 itemId(kind,name) 确定性 hash 派生，与 build-modifier 已插入的 trade2 实体收敛；三语名以 poe2db 为准（覆盖交易站名）。
 * 顺序契约（index.mjs）：writeFxGemDetails 先于 writeFxSkills——技能 item_id 经宝石 item 存在性判定挂接（不违 FK）。
 * 每个 writer 事务批量 UPSERT，与 build-modifier/build-craft 复用同一 game.db（本管线在词库/做装域之后运行）。
 * author: wangjie
 */
import { itemId } from '../lib/item-id.mjs'
import { fillEffectTextsFromTooltip } from '../lib/effect-text-from-tooltip.mjs'
import { fillSearchKeys } from '../lib/search-key.mjs'

/** 宝石详情表（gemId → 三语 tooltip + 属性/类别 + color/hover_bg）。color 优先用 sidecar 映射，缺省回退 poe2db 解析色。 */
export function writeFxGemDetails(db, details, colorByGem = {}, opts = {}) {
  const upItem = db.prepare(
    `INSERT INTO item (id, kind, class_code, name_en, name_cn, name_tw, base_type_en, base_type_cn, base_type_tw, icon, sort)
     VALUES (?,?,'Gem',?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET icon=COALESCE(excluded.icon, item.icon),
       name_cn=COALESCE(excluded.name_cn, item.name_cn), name_tw=COALESCE(excluded.name_tw, item.name_tw)`
  )
  const insRef = db.prepare("INSERT OR IGNORE INTO item_ref (source, ext_key, item_id) VALUES ('poe2db-gem', ?, ?)")
  const insGem = db.prepare(
    'INSERT OR IGNORE INTO item_gem_detail (item_id, attr, gem_kind, color, hover_bg, tt_en, tt_cn, tt_tw) VALUES (?,?,?,?,?,?,?,?)'
  )
  let n = 0
  db.exec('BEGIN')
  try {
    db.exec('DELETE FROM item_gem_detail')
    for (const [gemId, d] of Object.entries(details)) {
      const nameEn = gemId.replace(/_/g, ' ')
      const id = itemId('gem', nameEn)
      const icon = d.icon ?? null
      // 三语名取自 cn/tw 详情页的 tooltip 标题
      upItem.run(id, 'gem', nameEn, d.cn?.name ?? null, d.tw?.name ?? null, null, null, null, icon, id)
      insRef.run(gemId, id)
      const info = insGem.run(
        id, d.attr ?? 'none', d.kind ?? 'active', colorByGem[gemId] ?? d.color ?? null, d.hoverBg ?? null,
        JSON.stringify(d.en), d.cn ? JSON.stringify(d.cn) : null, d.tw ? JSON.stringify(d.tw) : null
      )
      if (info.changes) n++
    }
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  if (!opts.skipSearchKeys) fillSearchKeys(db, ['item'])
  return n
}

/** 技能特效表（目录 → 三语名 + 常用标记 + 关联宝石 item_id + 图标）。color 去除；item_id 经宝石存在性挂接。 */
export function writeFxSkills(db, skills) {
  const hasItem = db.prepare('SELECT 1 FROM item WHERE id=?')
  const ins = db.prepare(
    'INSERT OR IGNORE INTO item_skill_effect (dir, item_id, name_en, name_cn, name_tw, common, icon) VALUES (?,?,?,?,?,?,?)'
  )
  let n = 0
  db.exec('BEGIN')
  try {
    db.exec('DELETE FROM item_skill_effect')
    for (const s of skills) {
      // gemId → 宝石 item（gemId 下划线转空格取名）；命中已存在脊柱物品才挂，否则 NULL（同 迁移期 rebuild 脚本 idOf 语义）。
      let itemIdVal = null
      if (s.gemId) {
        const cand = itemId('gem', String(s.gemId).replace(/_/g, ' '))
        if (hasItem.get(cand)) itemIdVal = cand
      }
      const info = ins.run(s.dir, itemIdVal, s.nameEn, s.nameCn ?? null, s.nameTw ?? null, s.common ? 1 : 0, s.icon ?? null)
      if (info.changes) n++
    }
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  return n
}

/** 从已挂接的旧库整表复制技能特效；旧行指向的宝石在现库不存在时 item_id 置空（不违 FK）。 */
export function restoreFxSkills(db, schema) {
  return db
    .prepare(
      `INSERT OR IGNORE INTO item_skill_effect (dir, item_id, name_en, name_cn, name_tw, common, icon)
       SELECT dir, CASE WHEN item_id IN (SELECT id FROM main.item) THEN item_id END, name_en, name_cn, name_tw, common, icon
       FROM ${schema}.item_skill_effect`
    )
    .run().changes
}

/** 通货详情表（nameEn → 堆叠上限 + variant + 三语 tooltip）。currency 身份进 item 脊柱 + item_ref。 */
export function writeCurrencyDetails(db, details, opts = {}) {
  const upItem = db.prepare(
    `INSERT INTO item (id, kind, class_code, name_en, name_cn, name_tw, base_type_en, base_type_cn, base_type_tw, icon, sort)
     VALUES (?,?,'Currency',?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET name_cn=COALESCE(excluded.name_cn, item.name_cn), name_tw=COALESCE(excluded.name_tw, item.name_tw)`
  )
  const insRef = db.prepare("INSERT OR IGNORE INTO item_ref (source, ext_key, item_id) VALUES ('poe2db-currency', ?, ?)")
  const insCur = db.prepare(
    'INSERT OR IGNORE INTO item_currency_detail (item_id, stack_max, variant, tt_en, tt_cn, tt_tw, category_en, category_cn, category_tw) VALUES (?,?,?,?,?,?,?,?,?)'
  )
  let n = 0
  db.exec('BEGIN')
  try {
    db.exec('DELETE FROM item_currency_detail')
    for (const [nameEn, d] of Object.entries(details)) {
      const id = itemId('currency', nameEn)
      upItem.run(id, 'currency', nameEn, d.nameCn ?? null, d.nameTw ?? null, null, null, null, null, id)
      insRef.run(nameEn, id)
      const info = insCur.run(
        id, d.stackMax ?? null, d.variant ?? null,
        JSON.stringify(d.en), d.cn ? JSON.stringify(d.cn) : null, d.tw ? JSON.stringify(d.tw) : null,
        d.category?.en ?? null, d.category?.cn ?? null, d.category?.tw ?? null
      )
      if (info.changes) n++
    }
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  // 精髓 / 镶嵌物效果译文取自刚写入的 poe2db 详情页原文
  fillEffectTextsFromTooltip(db)
  if (!opts.skipSearchKeys) fillSearchKeys(db, ['item'])
  return n
}

/**
 * 暗金详情表（nameEn → 分组/图标 + 三语基底 + 三语 tooltip）。unique 身份进 item 脊柱 + item_ref。
 * 设计 §9.7 修正 4：grp（weapon/armour/other/cultivated）/base_/icon 目录维度无损保留（ItemsView 暗金分组）。
 */
export function writeUniqueDetails(db, details, opts = {}) {
  // class_code：modifier 已插入 trade2 暗金为 'Unique' 兜底；poe2db-only 暗金新插 'Unique'（细类归属留里程碑 C）。
  const upItem = db.prepare(
    `INSERT INTO item (id, kind, class_code, name_en, name_cn, name_tw, base_type_en, base_type_cn, base_type_tw, icon, sort)
     VALUES (?,?,'Unique',?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET icon=COALESCE(excluded.icon, item.icon),
       name_cn=COALESCE(excluded.name_cn, item.name_cn), name_tw=COALESCE(excluded.name_tw, item.name_tw)`
  )
  const insRef = db.prepare("INSERT OR IGNORE INTO item_ref (source, ext_key, item_id) VALUES ('poe2db-unique', ?, ?)")
  const insUniq = db.prepare(
    'INSERT OR IGNORE INTO item_unique_detail (item_id, grp, base_en, base_cn, base_tw, icon, tt_en, tt_cn, tt_tw) VALUES (?,?,?,?,?,?,?,?,?)'
  )
  let n = 0
  db.exec('BEGIN')
  try {
    db.exec('DELETE FROM item_unique_detail')
    for (const [nameEn, d] of Object.entries(details)) {
      const id = itemId('unique', nameEn)
      const icon = d.icon ?? null
      upItem.run(id, 'unique', nameEn, d.nameCn ?? null, d.nameTw ?? null, d.base ?? null, d.baseCn ?? null, d.baseTw ?? null, icon, id)
      insRef.run(nameEn, id)
      const info = insUniq.run(
        id, d.grp ?? 'other', d.base ?? null, d.baseCn ?? null, d.baseTw ?? null, icon,
        JSON.stringify(d.en), d.cn ? JSON.stringify(d.cn) : null, d.tw ? JSON.stringify(d.tw) : null
      )
      if (info.changes) n++
    }
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  if (!opts.skipSearchKeys) fillSearchKeys(db, ['item'])
  return n
}
