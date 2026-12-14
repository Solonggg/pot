/**
 * item_class 扩展元数据单一真相源（Schema v5）：
 * 统一计算并回填 item_class 的 6 个结构属性列，消除桌面端与 iOS 端分散的硬编码映射：
 *   - is_coarse：是否为非装备粗类（Gem / Currency / Charm / ...）
 *   - craftable：是否可在词缀库与做装模拟器展示（排除粗类与 PoE2 尚未实装的武器类）
 *   - trade_category：官方 trade2 搜索分类（如 weapon.wand / armour.chest / accessory.ring）
 *   - bone_part：深渊遗骨部位（jawbone / rib / collarbone / cranium / vertebrae / null）
 *   - rare_cap：稀有物品每侧词缀上限（3 / 2 / null=不能升稀有）
 *   - cls_slug：对应 poe2db 物品目录分类 slug（如 Body_Armours / Quarterstaves）
 *
 * 未来 PoE2 大版本开放新武器或新增石板/遗物/珠宝类时，除显式表外还具备后缀规则自动推导，
 * 双端只需从 game.db 动态读取即可零发版适配。
 * author: wangjie
 */
import { COARSE_CLASSES, POE2DB_CLS_TO_CLASS } from '../build-item-graph/class-map.mjs'

const COARSE_SET = new Set(COARSE_CLASSES.map((c) => c.code))

/** 游戏内暂未实装的分类（PoE2 1.0.0 已实装匕首/剑/斧/连枷/陷阱，仅爪类仍未实装）。 */
export const UNRELEASED_CLASS_CODES = new Set(['Claw'])

/** item_class.code → 官方 trade2 type_filters.category */
export const TRADE_CATEGORY_BY_CLASS = {
  Claw: 'weapon.claw',
  Dagger: 'weapon.dagger',
  Wand: 'weapon.wand',
  'One Hand Sword': 'weapon.onesword',
  'One Hand Axe': 'weapon.oneaxe',
  'One Hand Mace': 'weapon.onemace',
  Sceptre: 'weapon.sceptre',
  Spear: 'weapon.spear',
  Flail: 'weapon.flail',
  Bow: 'weapon.bow',
  Staff: 'weapon.staff',
  'Two Hand Sword': 'weapon.twosword',
  'Two Hand Axe': 'weapon.twoaxe',
  'Two Hand Mace': 'weapon.twomace',
  Warstaff: 'weapon.warstaff',
  Crossbow: 'weapon.crossbow',
  TrapTool: 'weapon.trap',
  Talisman: 'weapon.talisman',
  Amulet: 'accessory.amulet',
  Ring: 'accessory.ring',
  Belt: 'accessory.belt',
  Gloves: 'armour.gloves',
  Boots: 'armour.boots',
  'Body Armour': 'armour.chest',
  Helmet: 'armour.helmet',
  Quiver: 'armour.quiver',
  Shield: 'armour.shield',
  TowerShield: 'armour.shield',
  Targe: 'armour.shield',
  CrestShield: 'armour.shield',
  Buckler: 'armour.buckler',
  Focus: 'armour.focus',
  Ruby: 'jewel',
  Emerald: 'jewel',
  Sapphire: 'jewel',
  Diamond: 'jewel',
  'Time-Lost Ruby': 'jewel',
  'Time-Lost Emerald': 'jewel',
  'Time-Lost Sapphire': 'jewel',
  'Time-Lost Diamond': 'jewel',
  Jewel: 'jewel',
  LifeFlask: 'flask.life',
  ManaFlask: 'flask.mana',
  Charm: 'flask.charm'
}

/** 反向映射：item_class.code → poe2db 目录 cls slug */
const CLASS_TO_CLS_SLUG = Object.fromEntries(
  Object.entries(POE2DB_CLS_TO_CLASS).map(([slug, code]) => [code, slug])
)

const BONE_ARMOUR = new Set(['Buckler', 'Focus', 'Shield', 'TowerShield', 'Targe', 'CrestShield', 'Helmet', 'Body Armour', 'Gloves', 'Boots'])
const BONE_JEWELLERY = new Set(['Amulet', 'Ring', 'Belt', 'Talisman'])
const BONE_JEWEL = new Set([
  'Ruby', 'Emerald', 'Sapphire', 'Diamond',
  'Time-Lost Ruby', 'Time-Lost Emerald', 'Time-Lost Sapphire', 'Time-Lost Diamond'
])
const BONE_WAYSTONE = new Set(['Waystone Low', 'Waystone Mid', 'Waystone Top'])

/**
 * 推导单个 item_class 的 v5 扩展元数据。
 * @param {string} code
 * @param {string} [groupCode]
 */
export function classMetadataFor(code, groupCode = '') {
  const isCoarse = COARSE_SET.has(code) ? 1 : 0
  const craftable = isCoarse || UNRELEASED_CLASS_CODES.has(code) ? 0 : 1
  let tradeCategory = TRADE_CATEGORY_BY_CLASS[code] ?? null
  if (!tradeCategory) {
    if (code.startsWith('Time-Lost ') || groupCode === 'jewel') tradeCategory = 'jewel'
    else if (code.endsWith('Tablet') || groupCode === 'tablet') tradeCategory = 'map.tablet'
    else if (code.endsWith('Relic') || groupCode === 'relic') tradeCategory = 'sanctum.relic'
    else if (code.startsWith('Waystone') || groupCode === 'waystone') tradeCategory = 'map.waystone'
  }

  let bonePart = null
  if (!isCoarse) {
    if (BONE_ARMOUR.has(code) || ['gloves', 'boots', 'bodyArmour', 'helmet'].includes(groupCode)) bonePart = 'rib'
    else if (BONE_JEWELLERY.has(code) || ['accessory', 'belt'].includes(groupCode)) bonePart = 'collarbone'
    else if (BONE_JEWEL.has(code) || groupCode === 'jewel') bonePart = 'cranium'
    else if (BONE_WAYSTONE.has(code) || groupCode === 'waystone') bonePart = 'vertebrae'
    else if (!code.endsWith('Flask') && !code.endsWith('Relic') && !code.endsWith('Tablet')) bonePart = 'jawbone'
  }

  let rareCap = null
  if (!isCoarse) {
    if (BONE_JEWEL.has(code) || groupCode === 'jewel' || code.endsWith('Tablet') || groupCode === 'tablet') rareCap = 2
    else if (code.endsWith('Flask') || code.endsWith('Relic') || groupCode === 'flask' || groupCode === 'relic') rareCap = null
    else rareCap = 3
  }

  let clsSlug = CLASS_TO_CLS_SLUG[code] ?? null
  if (!clsSlug) {
    if (code === 'UtilityFlask' || code === 'Charm') clsSlug = 'Charms'
    else if (code === 'Jewel' || groupCode === 'jewel') clsSlug = 'Jewels'
    else if (code.endsWith('Relic') || groupCode === 'relic') clsSlug = 'Relics'
    else if (code.endsWith('Tablet') || groupCode === 'tablet') clsSlug = 'Tablet'
    else if (groupCode === 'waystone') clsSlug = 'Waystones'
    else if (code === 'Vault Key') clsSlug = 'Vault_Keys'
    else if (code === 'Map Fragment') clsSlug = 'Map_Fragments'
  }

  return { is_coarse: isCoarse, craftable, trade_category: tradeCategory, bone_part: bonePart, rare_cap: rareCap, cls_slug: clsSlug }
}

/**
 * 批量回填库内全部 item_class 行的 v5 扩展元数据列（幂等，兼容 node:sqlite 与 sql.js DbWriter）。
 * 若表仍是旧 v4 缺列结构（如老工作副本在运行时同步），安全跳过避免报错。
 */
export function enrichItemClasses(db) {
  const cols = new Set(db.prepare('PRAGMA table_info(item_class)').all().map((r) => r.name))
  if (!cols.has('is_coarse') || !cols.has('craftable')) return 0
  const hasModTable = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='modifier'").get())
  const modClasses = hasModTable
    ? new Set(db.prepare('SELECT DISTINCT class_code FROM modifier').all().map((r) => r.class_code))
    : null
  const rows = db.prepare('SELECT code, group_code FROM item_class').all()
  const upd = db.prepare(
    'UPDATE item_class SET is_coarse=?, craftable=?, trade_category=?, bone_part=?, rare_cap=?, cls_slug=? WHERE code=?'
  )
  let updated = 0
  for (const r of rows) {
    const m = classMetadataFor(r.code, r.group_code)
    // 若 modifier 表已存在但该类尚无词缀池（如 1.0.0 CrestShield 暂缺词缀页），不标记为可打造避免渲染空词缀页
    const craftable = m.craftable && (!modClasses || modClasses.size === 0 || modClasses.has(r.code)) ? 1 : 0
    upd.run(m.is_coarse, craftable, m.trade_category, m.bone_part, m.rare_cap, m.cls_slug, r.code)
    updated++
  }
  return updated
}
