/**
 * 词库域 writer：最终 modifier 对象 → game.db 词库域全部表 + currency_alias。
 * 供 build-modifier 正常抓取流程与 --from-json 引导流程共用同一写库路径（零数据漂移）。
 *
 * 入参 modifierObj 为 renderer 现用 modifier.json 同形状：
 *   { version, statGroups:[{id,en,tw,cn}], stats:[[id,group,en,tw,cn,tags]],
 *     filters:[{group,id,en,tw,cn,options:[{id,en,tw,cn}]}],
 *     currencies:[{id,en,tw,cn,image}], items:[[cat,typeEn,nameEn,typeTw,typeCn,nameTw,nameCn,unique]],
 *     leagues:[{id,realm,text}] }
 *
 * currency_alias 三来源合并（优先级 manual > craft-data > modifier）：
 *   modifier 通货 currencies（source=modifier）
 *   + craft-data currencyNames（source=craft-data）
 *   + manual 手工补充（source=manual，即 craft.ts 中 EXTRA_CUR_MANUAL 常量的复制）
 * author: wangjie
 */
import { SCHEMA_SQL } from '../lib/schema.mjs'
import { POE2SCOUT_ALIASES } from '../lib/poe2scout-aliases.mjs'
import { itemId } from '../lib/item-id.mjs'
import { COARSE_CLASSES, TRADE2_CAT_TO_COARSE } from '../build-item-graph/class-map.mjs'

/**
 * EXTRA_CUR_MANUAL —— 从 src/renderer/src/modifier/craft.ts 复制（本阶段不改 craft.ts）。
 * modifier 静态通货缺失的亡骨/机制名/泛称等手工补充，currency_alias 中优先级最高。
 */
const EXTRA_CUR_MANUAL = {
  'Abyssal Bone': { cn: '亡骨', tw: '亡骨' },
  'Exalted Orb': { cn: '崇高石', tw: '崇高石' },
  'Orb of Transmutation': { cn: '蜕变石', tw: '蛻變石' },
  'Orb of Augmentation': { cn: '增幅石', tw: '增幅石' },
  'Orb of Alchemy': { cn: '点金石', tw: '點金石' },
  'Chaos Orb': { cn: '混沌石', tw: '混沌石' },
  'Regal Orb': { cn: '富豪石', tw: '富豪石' },
  'Orb of Annulment': { cn: '无效石', tw: '無效石' },
  'Fracturing Orb': { cn: '分裂石', tw: '分裂石' },
  'Divine Orb': { cn: '神圣石', tw: '神聖石' },
  "Blacksmith's Whetstone": { cn: '磨刀石', tw: '磨刀石' },
  "Armourer's Scrap": { cn: '护甲片', tw: '護甲片' },
  'Vaal Orb': { cn: '瓦尔宝珠', tw: '瓦爾寶珠' },
  'Greater Exalted Orb': { cn: '高阶崇高石', tw: '高階崇高石' },
  'Perfect Exalted Orb': { cn: '完美崇高石', tw: '完美崇高石' },
  'Omen of Greater Exaltation': { cn: '盛大崇高预兆', tw: '盛大崇高預兆' },
  'Omen of Dextral Exaltation': { cn: '右手崇高预兆', tw: '右手崇高預兆' },
  'Omen of Sinistral Exaltation': { cn: '左手崇高预兆', tw: '左手崇高預兆' },
  'Omen of Homogenising Exaltation': { cn: '同化崇高预兆', tw: '同化崇高預兆' },
  'Omen of Dextral Annulment': { cn: '右手无效预兆', tw: '右手無效預兆' },
  'Omen of Sinistral Annulment': { cn: '左手无效预兆', tw: '左手無效預兆' },
  'Omen of Whittling': { cn: '磨损预兆', tw: '磨損預兆' },
  'Omen of Dextral Erasure': { cn: '右手抹除预兆', tw: '右手抹除預兆' },
  'Omen of Sinistral Erasure': { cn: '左手抹除预兆', tw: '左手抹除預兆' },
  'Omen of Dextral Crystallisation': { cn: '右手结晶预兆', tw: '右手結晶預兆' },
  'Omen of Sinistral Crystallisation': { cn: '左手结晶预兆', tw: '左手結晶預兆' },
  Essence: { cn: '精华', tw: '精華' },
  'Perfect Essence': { cn: '完美精华', tw: '完美精華' },
  Catalyst: { cn: '催化剂', tw: '催化劑' },
  'Fractured Base (with target mod)': { cn: '已带该词的分裂底材(买/自roll)', tw: '已帶該詞的分裂底材(買/自roll)' }
}

/**
 * 建库并写入词库域全部表 + currency_alias。db 为空库（调用方已 rm 旧文件）。
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {object} modifierObj  modifier.json 同形状对象
 * @param {Record<string,{cn:string,tw:string}>} craftCurrencyNames  craft-data currencyNames（source=craft-data）
 * @param {Record<string,{en:string|null,cn:string|null,tw:string|null,source:string}>} craftCurrencyEffects  craft-data 通货游戏内表述
 * @param {{ createSchema?: boolean }} [opts]  createSchema=false 时跳过 SCHEMA_SQL（调用方已备好词库域表结构，
 *   如运行时 datasync 已 DROP + MODIFIER_DDL 重建）——避免在已含做装/异界域的实库上重复 CREATE 报错
 * @returns {object} 统计摘要
 */
export function writeModifierDb(db, modifierObj, craftCurrencyNames = {}, craftCurrencyEffects = {}, opts = {}) {
  const { createSchema = true } = opts
  if (createSchema) db.exec(SCHEMA_SQL)

  const stat = { statGroups: 0, statBase: 0, statTags: 0, items: 0, currencies: 0, filters: 0, filterOptions: 0, leagues: 0, alias: 0, effects: 0 }

  db.exec('BEGIN')

  // ---- item_class（粗类：Gem/Currency/Charm/... 8 类）：trade2 脊柱片的 class_code FK 兜底。
  // 58 装备类由 build-craft 写入（INSERT OR IGNORE 跨域共享，先到不覆盖）。datasync 单域重跑时已存在→忽略。
  const insClass = db.prepare('INSERT OR IGNORE INTO item_class (code, group_code, sort, name_en, name_cn, name_tw) VALUES (?,?,?,?,?,?)')
  for (const cc of COARSE_CLASSES) insClass.run(cc.code, cc.group_code, cc.sort, cc.name_en, cc.name_cn, cc.name_tw)

  // ---- modifier_stat_group ----
  // 源数据现实：statGroups（官方分组 label）与 stats 的 group/type 字段并非完全同集
  // （如 label 有 'rune' 无 stat 引用，stats 用 'augment' 却无对应 label 行）。
  // 为保 FK 干净且不丢任何 stat：先写 statGroups，再补齐被 stats 引用但缺失的分组（name_en=id 占位）。
  const insGroup = db.prepare('INSERT OR IGNORE INTO modifier_stat_group (id, sort, name_en, name_cn, name_tw) VALUES (?,?,?,?,?)')
  const declaredGroups = new Set()
  ;(modifierObj.statGroups ?? []).forEach((g, i) => {
    insGroup.run(g.id, i, g.en, g.cn ?? null, g.tw ?? null)
    declaredGroups.add(g.id)
    stat.statGroups++
  })
  let sortCursor = (modifierObj.statGroups ?? []).length
  const seenExtra = new Set()
  for (const r of modifierObj.stats ?? []) {
    const gid = r[1]
    if (gid && !declaredGroups.has(gid) && !seenExtra.has(gid)) {
      seenExtra.add(gid)
      insGroup.run(gid, sortCursor++, gid, null, null)
      stat.statGroups++
    }
  }

  // ---- stat_base（归属布尔列透视）+ stat_tag（Schema v3）----
  // 每行 id = 前缀.核心hash：剥前缀后同 (hash, text_en, translated) 只存一份 stat_base 行，
  // 命中的前缀置 in_<prefix>=1（多前缀归属合并到同一行）；sort=首次出现的官方序（组内重建序）；
  // tag 挂核心 hash（跨前缀一致已实证）。旧 stat_group_map 逐前缀行已废除。
  const IN_COLS = {
    pseudo: 'in_pseudo', explicit: 'in_explicit', implicit: 'in_implicit', fractured: 'in_fractured',
    crafted: 'in_crafted', enchant: 'in_enchant', rune: 'in_rune', desecrated: 'in_desecrated',
    sanctum: 'in_sanctum', skill: 'in_skill'
  }
  const insBase = db.prepare(
    'INSERT OR IGNORE INTO modifier_stat (hash, text_en, translated, text_cn, text_tw, sort) VALUES (?,?,?,?,?,?)'
  )
  // 每前缀一条置位语句（UPDATE 对应 in_<prefix> 列）——前缀集固定，预编译复用
  const setIn = {}
  for (const [p, col] of Object.entries(IN_COLS)) {
    setIn[p] = db.prepare(`UPDATE modifier_stat SET ${col}=1 WHERE hash=? AND text_en=? AND translated=?`)
  }
  // modifier_tag 与 community 共表，只重建 trade2 行（datasync 单域重跑不丢 community）。
  db.exec("DELETE FROM modifier_tag WHERE source='trade2'")
  const insTag = db.prepare("INSERT OR IGNORE INTO modifier_tag (kind, key, tag, source) VALUES ('stat',?,?,'trade2')")
  ;(modifierObj.stats ?? []).forEach((r, i) => {
    // r: [id, group, en, tw, cn, tags]；id = 前缀.hash（无点=无前缀）
    const [id, , en, tw, cn, tags] = r
    const dot = id.indexOf('.')
    const prefix = dot >= 0 ? id.slice(0, dot) : ''
    const hash = dot >= 0 ? id.slice(dot + 1) : id
    const translated = tw != null || cn != null ? 1 : 0
    // 首次出现即建行（sort=i 记首次出现序）；重复出现仅置位归属列
    const info = insBase.run(hash, en, translated, cn ?? null, tw ?? null, i)
    if (info.changes) stat.statBase++
    const setter = setIn[prefix]
    if (setter) setter.run(hash, en, translated)
    else if (prefix) throw new Error(`未知 stat 前缀 "${prefix}"（id=${id}）——请补充 IN_COLS`)
    for (const t of tags ?? []) {
      const tinfo = insTag.run(hash, t)
      if (tinfo.changes) stat.statTags++
    }
  })

  // ---- trade_item（现 trade2 item 改名，扁平搜索查找表；喂 GameData.modifier.items）----
  const insItem = db.prepare(
    'INSERT INTO trade_item (id, category, is_unique, sort, type_en, type_cn, type_tw, name_en, name_cn, name_tw) VALUES (?,?,?,?,?,?,?,?,?,?)'
  )
  // ---- item 脊柱片（trade2 实体）：base/gem/currency/unique UPSERT item + item_ref（INSERT OR IGNORE 收敛）----
  // class_code 为 provisional：gem→Gem，currency/unique→粗类，base→trade2 category 粗映射兜底（Currency 为底）；
  // poe2db 权威细类由 build-items 经 ON CONFLICT 修正（equiv 不校验 item.class_code，仅需 FK 有效）。
  const insSpine = db.prepare(
    'INSERT OR IGNORE INTO item (id, kind, class_code, name_en, name_cn, name_tw, base_type_en, base_type_cn, base_type_tw, icon, sort) VALUES (?,?,?,?,?,?,?,?,?,?,?)'
  )
  const insRef = db.prepare('INSERT OR IGNORE INTO item_ref (source, ext_key, item_id) VALUES (?,?,?)')
  const spine = (kind, cls, name, nameCn, nameTw, baseEn, baseCn, baseTw) => {
    const id = itemId(kind, name)
    insSpine.run(id, kind, cls, name, nameCn ?? null, nameTw ?? null, baseEn ?? null, baseCn ?? null, baseTw ?? null, null, id)
    return id
  }
  ;(modifierObj.items ?? []).forEach((r, i) => {
    // r: [category, typeEn, nameEn, typeTw, typeCn, nameTw, nameCn, unique]
    const [category, typeEn, nameEn, typeTw, typeCn, nameTw, nameCn, uniq] = r
    insItem.run(i, category, uniq === 1 ? 1 : 0, i, typeEn, typeCn ?? null, typeTw ?? null, nameEn ?? null, nameCn ?? null, nameTw ?? null)
    stat.items++
    if (uniq === 1) {
      const id = spine('unique', 'Unique', nameEn, nameCn, nameTw, typeEn, typeCn, typeTw)
      insRef.run('trade2-unique', nameEn, id)
    } else if (category === 'gem') {
      const id = spine('gem', 'Gem', typeEn, typeCn, typeTw)
      insRef.run('trade2-item', typeEn, id)
    } else if (category === 'currency') {
      spine('currency', 'Currency', typeEn, typeCn, typeTw) // trade2 item(currency) 无 item_ref（同 rebuild）
    } else {
      const id = spine('base', TRADE2_CAT_TO_COARSE[category] ?? 'Currency', typeEn, typeCn, typeTw)
      insRef.run('trade2-item', typeEn, id)
    }
  })

  // ---- currency（trade2 通货扁平列表；喂 GameData.modifier.currencies + currencyImages）----
  const insCur = db.prepare('INSERT OR IGNORE INTO currency (id, sort, name_en, name_cn, name_tw, image) VALUES (?,?,?,?,?,?)')
  ;(modifierObj.currencies ?? []).forEach((c, i) => {
    insCur.run(c.id, i, c.en, c.cn ?? null, c.tw ?? null, c.image ?? null)
    stat.currencies++
    // 通货身份进 item 脊柱 + item_ref('trade2-currency', currency.id)
    const id = spine('currency', 'Currency', c.en, c.cn, c.tw)
    insRef.run('trade2-currency', c.id, id)
  })

  // ---- filter + filter_option ----
  const insFilter = db.prepare('INSERT OR IGNORE INTO filter (group_id, id, sort, name_en, name_cn, name_tw) VALUES (?,?,?,?,?,?)')
  const insOpt = db.prepare(
    'INSERT INTO filter_option (group_id, filter_id, option_id, sort, name_en, name_cn, name_tw) VALUES (?,?,?,?,?,?,?)'
  )
  ;(modifierObj.filters ?? []).forEach((f, i) => {
    insFilter.run(f.group, f.id, i, f.en ?? null, f.cn ?? null, f.tw ?? null)
    stat.filters++
    ;(f.options ?? []).forEach((o, j) => {
      insOpt.run(f.group, f.id, o.id ?? null, j, o.en ?? null, o.cn ?? null, o.tw ?? null)
      stat.filterOptions++
    })
  })

  // ---- league ----
  const insLeague = db.prepare('INSERT OR IGNORE INTO league (id, realm, sort, text) VALUES (?,?,?,?)')
  ;(modifierObj.leagues ?? []).forEach((l, i) => {
    insLeague.run(l.id, l.realm, i, l.text)
    stat.leagues++
  })

  // ---- currency_alias（三来源合并，manual > craft-data > modifier）----
  // 先低优先级写入，再高优先级覆盖（UPSERT 覆盖名与 source）。
  const upAlias = db.prepare(
    `INSERT INTO currency_alias (name_en, name_cn, name_tw, source) VALUES (?,?,?,?)
     ON CONFLICT(name_en) DO UPDATE SET name_cn=excluded.name_cn, name_tw=excluded.name_tw, source=excluded.source`
  )
  // 来源 1：modifier 通货（en → cn/tw）
  for (const c of modifierObj.currencies ?? []) {
    if (c.en) upAlias.run(c.en, c.cn ?? null, c.tw ?? null, 'modifier')
  }
  // 来源 2：craft-data currencyNames
  for (const [en, v] of Object.entries(craftCurrencyNames)) {
    upAlias.run(en, v.cn ?? null, v.tw ?? null, 'craft-data')
  }
  // 来源 3：poe2scout 命名映射（§28，实时物价三语；碑牌/基底裸名等与官方命名差异条目）
  for (const [en, v] of Object.entries(POE2SCOUT_ALIASES)) {
    upAlias.run(en, v.cn ?? null, v.tw ?? null, 'poe2scout-map')
  }
  // 来源 4：manual（最高优先级）
  for (const [en, v] of Object.entries(EXTRA_CUR_MANUAL)) {
    upAlias.run(en, v.cn, v.tw, 'manual')
  }
  stat.alias = db.prepare('SELECT COUNT(*) c FROM currency_alias').get().c

  // ---- currency_effect（craft-data 六文件 poe2db_effect_*，无 effect 条目已在 loader 跳过）----
  const insEffect = db.prepare('INSERT OR IGNORE INTO currency_effect (name_en, effect_en, effect_cn, effect_tw, source) VALUES (?,?,?,?,?)')
  for (const [en, v] of Object.entries(craftCurrencyEffects)) {
    const info = insEffect.run(en, v.en ?? null, v.cn ?? null, v.tw ?? null, v.source ?? 'craft-data')
    if (info.changes) stat.effects++
  }

  // ---- meta ----
  const insMeta = db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?,?)')
  insMeta.run('modifier_version', modifierObj.version ?? '')
  insMeta.run('modifier_built_at', new Date().toISOString())
  insMeta.run('schema_note', 'v4 物品中心 26 表：item 脊柱(itemId hash) + modifier_stat/modifier_tag(source) + trade_item；详见 pipeline/lib/schema.mjs 与 doc/architecture/database/design.md')

  db.exec('COMMIT')
  return stat
}

export { EXTRA_CUR_MANUAL }
